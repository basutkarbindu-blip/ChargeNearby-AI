import { extractRequestDetails, hasRequestUpdates, mergeRequestDetails } from './requestParser.js'

let messageId = 0

function makeMessage(role, text, source = null) {
  messageId += 1
  return { id: messageId, role, text, source }
}

function addAssistantMessage(state, text) {
  return { ...state, messages: [...state.messages, makeMessage('assistant', text)] }
}

const optionalDetailFields = ['vehicle', 'connector']

function hasVehicle(vehicle) {
  return Boolean(vehicle?.brand || vehicle?.model || vehicle?.category)
}

function isGeneralSearchRequest(text) {
  return /^(?:skip|search|search now|search anyway|search generally|continue|continue without (?:it|them|one)|not sure|i don't know|i do not know|no thanks|any vehicle|any connector)[.! ]*$/i.test(text.trim())
}

function beginSearch(state, patch) {
  const location = state.details.location
  if (patch.location) {
    return { state: addAssistantMessage({ ...state, pendingField: 'locationLookup' }, `I’ll look for charging stations near ${patch.location}.`), effect: 'geocode-location' }
  }
  if (location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude)) {
    return { state: addAssistantMessage({ ...state, pendingField: 'locationLookup' }, 'I have your location. I’ll search for nearby charging stations now.'), effect: 'search-location' }
  }
  if (location?.query || location?.source === 'manual-place') {
    return { state: addAssistantMessage({ ...state, pendingField: 'locationLookup' }, `I’ll look for charging stations near ${location.label ?? location.query}.`), effect: 'geocode-location' }
  }
  return { state: addAssistantMessage({ ...state, pendingField: 'locationLookup' }, 'I’ll request your current location and search for nearby charging stations.'), effect: 'get-location' }
}

function askForNextOptionalDetail(state) {
  if (!hasVehicle(state.details.vehicle) && !state.skippedOptionalDetails?.vehicle) {
    return { state: addAssistantMessage({ ...state, pendingField: 'vehicle' }, 'Which EV do you drive? You can say “search anyway” to continue without vehicle details.'), effect: null }
  }
  if (!state.details.connector && !state.skippedOptionalDetails?.connector) {
    return { state: addAssistantMessage({ ...state, pendingField: 'connector' }, 'Do you know its charging connector, such as CCS2 or Type 2? You can say “search anyway” to continue.'), effect: null }
  }
  return null
}

export function createInitialConversation() {
  return {
    messages: [makeMessage('assistant', 'Hi! I can find OpenStreetMap-listed charging stations near you. Say “Find an AC charger near me,” or enter a city, area, or coordinates.')],
    details: {
      intent: false,
      vehicle: { brand: null, model: null, category: null },
      connector: null,
      chargingType: null,
      location: null,
      nearMe: false,
      maxDistanceKm: null,
      budget: null,
      batteryLevel: null,
    },
    pendingField: null,
    skippedOptionalDetails: { vehicle: false, connector: false },
    searchComplete: false,
    results: [],
    discoveryState: 'idle',
    discoveryMessage: null,
    discoveryError: null,
    fromCache: false,
  }
}

export function handleUserMessage(state, text, source = 'text') {
  const cleanText = text.trim()
  if (!cleanText) return { state, effect: null }
  let next = { ...state, messages: [...state.messages, makeMessage('user', cleanText, source)] }
  const answeringOptionalDetail = optionalDetailFields.includes(state.pendingField)
  const recoveringLocation = state.pendingField === 'locationText'
  const continueGenerally = answeringOptionalDetail && isGeneralSearchRequest(cleanText)
  let patch = extractRequestDetails(cleanText)

  if (state.pendingField === 'locationText' && !patch.location && !patch.nearMe) {
    patch = { ...patch, location: cleanText }
  }
  const updated = hasRequestUpdates(patch)
  next.details = mergeRequestDetails(next.details, patch)
  if (continueGenerally) {
    next.details = { ...next.details, intent: true }
    next.skippedOptionalDetails = { vehicle: true, connector: true }
  } else if (patch.vehicle) {
    next.skippedOptionalDetails = { ...next.skippedOptionalDetails, vehicle: false }
  } else if (patch.connector) {
    next.skippedOptionalDetails = { ...next.skippedOptionalDetails, connector: false }
  }
  if (state.searchComplete && updated) {
    next = { ...next, searchComplete: false, results: [], discoveryState: 'idle', discoveryError: null }
  }

  const hasActiveSearchIntent = state.details.intent || patch.intent || answeringOptionalDetail
  if (!next.details.intent && !hasActiveSearchIntent && !patch.location && !patch.nearMe) {
    if (updated) return { state: addAssistantMessage(next, 'Got it. Ask me to find nearby chargers whenever you’re ready.'), effect: null }
    return { state: addAssistantMessage(next, 'Tell me what you need, such as “Find an AC charger near me,” or enter a city or coordinates.'), effect: null }
  }
  next.details = { ...next.details, intent: true }

  if (!continueGenerally && !recoveringLocation && (patch.intent || updated || answeringOptionalDetail) && (!state.searchComplete || updated)) {
    const followUp = askForNextOptionalDetail(next)
    if (followUp) return followUp
  }
  if (!updated && state.searchComplete && !continueGenerally) {
    return { state: addAssistantMessage(next, 'I can update your search. Tell me AC or DC, a connector, or a distance such as “within 5 km.”'), effect: null }
  }
  return beginSearch(next, patch)
}

export function completeDiscovery(state, location, stations, fromCache = false) {
  const details = { ...state.details, location, intent: true, maxDistanceKm: state.details.maxDistanceKm ?? 10 }
  let response
  if (!stations.length) {
    const typeText = details.chargingType ? ` tagged as ${details.chargingType}` : ''
    const connectorText = details.connector ? ` with ${details.connector}` : ''
    response = `I found no OpenStreetMap charging records${typeText}${connectorText} within ${details.maxDistanceKm} km of ${location.label}. Try a wider radius, another connector, or a nearby area. OpenStreetMap coverage may be incomplete.`
  } else {
    const closest = stations[0]
    const nearestName = closest.name || 'the closest station with no name listed'
    response = `I found ${stations.length} OpenStreetMap-listed charging station${stations.length === 1 ? '' : 's'} within ${details.maxDistanceKm} km of ${location.label}. The closest is ${nearestName}, about ${closest.distanceKm.toFixed(1)} km away in a straight line. OpenStreetMap does not provide verified live availability here, so check with the operator before travelling.`
  }
  if (fromCache) response += ' These results came from a recent cached OpenStreetMap query.'
  return {
    ...addAssistantMessage({ ...state, details, pendingField: null, searchComplete: true, results: stations, discoveryState: 'success', discoveryMessage: null, discoveryError: null, fromCache }, response),
  }
}

export function failDiscovery(state, message, location = state.details.location) {
  return {
    ...addAssistantMessage({ ...state, details: { ...state.details, location }, pendingField: 'locationText', searchComplete: false, results: [], discoveryState: 'error', discoveryMessage: null, discoveryError: message, fromCache: false }, message),
  }
}
