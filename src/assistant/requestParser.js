const knownVehicles = [
  { brand: 'Tata', model: 'Nexon EV', category: 'car', pattern: /\b(?:tata\s+)?nexon(?:\s+ev)?\b/i },
  { brand: 'Tata', model: 'Punch EV', category: 'car', pattern: /\b(?:tata\s+)?punch\s+ev\b/i },
  { brand: 'Tata', model: 'Tiago EV', category: 'car', pattern: /\b(?:tata\s+)?tiago\s+ev\b/i },
  { brand: 'MG', model: 'ZS EV', category: 'car', pattern: /\b(?:mg\s+)?zs\s+ev\b/i },
  { brand: 'MG', model: 'Comet EV', category: 'car', pattern: /\b(?:mg\s+)?comet\s+ev\b/i },
  { brand: 'Mahindra', model: 'XUV400', category: 'car', pattern: /\b(?:mahindra\s+)?xuv\s*400\b/i },
  { brand: 'BYD', model: 'Atto 3', category: 'car', pattern: /\b(?:byd\s+)?atto\s*3\b/i },
  { brand: 'Hyundai', model: 'Kona Electric', category: 'car', pattern: /\b(?:hyundai\s+)?kona(?:\s+electric)?\b/i },
  { brand: 'Ather', model: '450X', category: 'scooter', pattern: /\bather\s*450\s*x\b/i },
  { brand: 'TVS', model: 'iQube', category: 'scooter', pattern: /\btvs\s+iqube\b/i },
  { brand: 'Ola', model: 'S1 Pro', category: 'scooter', pattern: /\bola\s+s1\s+pro\b/i },
  { brand: 'Bajaj', model: 'Chetak', category: 'scooter', pattern: /\bbajaj\s+chetak\b/i },
  { brand: 'Revolt', model: 'RV400', category: 'motorcycle', pattern: /\brevolt\s+rv\s*400\b/i },
  { brand: 'Ultraviolette', model: 'F77', category: 'motorcycle', pattern: /\bultraviolette\s+f77\b/i },
]

const connectorPatterns = [
  { name: 'CCS2', pattern: /\bccs\s*-?\s*2\b/i },
  { name: 'Type 2', pattern: /\btype\s*-?\s*2\b/i },
  { name: 'CHAdeMO', pattern: /\bchademo\b/i },
  { name: 'GB/T', pattern: /\bgb\s*\/\s*t\b/i },
]

const locations = [
  ['Jubilee Hills', /\bjubilee\s+hills\b/i],
  ['Hitech City', /\bhi\s*-?\s*tech\s+city\b/i],
  ['Madhapur', /\bmadhapur\b/i],
  ['Gachibowli', /\bgachibowli\b/i],
  ['Hyderabad', /\bhyderabad\b/i],
  ['Bengaluru', /\b(?:bengaluru|bangalore)\b/i],
  ['Chennai', /\bchennai\b/i],
  ['Delhi', /\b(?:new\s+)?delhi\b/i],
  ['Mumbai', /\bmumbai\b/i],
  ['Pune', /\bpune\b/i],
  ['Ahmedabad', /\bahmedabad\b/i],
  ['Kolkata', /\bkolkata\b/i],
]

const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, fifty: 50 }

function getVehicle(text) {
  const matches = knownVehicles
    .map((vehicle) => ({ vehicle, index: text.search(vehicle.pattern) }))
    .filter(({ index }) => index >= 0)
    .sort((first, second) => first.index - second.index)
  const correction = /\b(actually|instead|correction|switch|change|now)\b/i.test(text)
  const matched = correction ? matches.at(-1)?.vehicle : matches[0]?.vehicle
  if (matched) return { brand: matched.brand, model: matched.model, category: matched.category }

  const categoryMatch = text.match(/\b(scooter|motorcycle|motorbike|bike|car|suv|sedan|hatchback)\b/i)?.[1]?.toLowerCase()
  const category = categoryMatch
    ? ['scooter'].includes(categoryMatch) ? 'scooter' : ['motorcycle', 'motorbike', 'bike'].includes(categoryMatch) ? 'motorcycle' : 'car'
    : null
  const brandNames = ['Tata', 'MG', 'Mahindra', 'Ather', 'TVS', 'Ola', 'Bajaj', 'Hero', 'Revolt', 'BYD', 'Hyundai', 'Kia', 'Simple', 'Ultraviolette', 'Ampere']
  const brand = brandNames.find((name) => new RegExp(`\\b${name}\\b`, 'i').test(text)) ?? null
  return brand || category ? { brand, model: null, category } : null
}

function getConnector(text) {
  const preferred = text.match(/\b(?:use|switch to|change to|make it|go with|prefer)\s*(ccs\s*-?\s*2|type\s*-?\s*2|chademo|gb\s*\/\s*t)\b/i)?.[1]
  if (preferred) return connectorPatterns.find(({ pattern }) => pattern.test(preferred))?.name ?? null
  const matches = connectorPatterns
    .map((connector) => ({ ...connector, index: text.search(connector.pattern) }))
    .filter(({ index }) => index >= 0)
    .sort((first, second) => first.index - second.index)
  const positive = matches.filter(({ name, index }) => {
    const lead = text.slice(Math.max(0, index - 16), index)
    return !new RegExp(`(?:not|without|instead of)\\s+(?:${name.replace(/[/.]/g, '\\$&')})?\\s*$`, 'i').test(lead)
  })
  return (positive[0] ?? matches[0])?.name ?? null
}

function getChargingType(text) {
  const dc = /\b(?:dc|direct current|fast charging|fast charger)\b/i.test(text)
  const ac = /\b(?:ac|alternating current)\b/i.test(text)
  if (dc && !ac) return 'DC'
  if (ac && !dc) return 'AC'
  return null
}

function getLocation(text) {
  const coordinates = text.match(/\b-?\d{1,2}\.\d+\s*[, ]\s*-?\d{1,3}\.\d+\b/)
  if (coordinates) return coordinates[0].replace(/\s+/g, '')
  for (const [name, pattern] of locations) {
    if (pattern.test(text)) return name
  }
  const match = text.match(/\b(?:in|around|at|near)\s+(?!me\b|my\b|the\b|a\b|an\b)([A-Z][a-z]+(?:[ -][A-Z][a-z]+){0,2})\b/i)
  return match?.[1] ?? null
}

function readNumber(value) {
  return Number(value) || numberWords[value?.toLowerCase()] || null
}

function getDistance(text) {
  const match = text.match(/\b(?:within|under|up to|maximum(?: distance)?(?: of)?|no more than|less than)\s+(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|fifty)\s*(?:km|kilomet(?:er|re)s?)\b/i)
    ?? text.match(/\b(\d+(?:\.\d+)?)\s*(?:km|kilomet(?:er|re)s?)\b/i)
  return match ? readNumber(match[1]) : null
}

function getBudget(text) {
  const perKwh = text.match(/\b(?:under|below|up to|maximum|budget(?: of| is)?)\s*₹?\s*(\d+(?:\.\d+)?)\s*(?:rupees?\s*)?(?:per\s*kwh|\/\s*kwh|a\s*kwh)\b/i)
    ?? text.match(/₹\s*(\d+(?:\.\d+)?)\s*(?:per\s*kwh|\/\s*kwh)\b/i)
  if (perKwh) return { amount: Number(perKwh[1]), unit: 'kWh', label: `Up to ₹${perKwh[1]}/kWh` }
  const general = text.match(/\b(?:budget(?: of| is)?|under|below)\s*₹?\s*(\d+(?:\.\d+)?)\s*(?:rupees?)?\b/i)
  return general ? { amount: Number(general[1]), unit: 'session', label: `About ₹${general[1]} per session` } : null
}

export function extractRequestDetails(text) {
  const intent = /\b(charger|chargers|station|stations|charging station|charging stations|charge point|charge points|charging point|charging points|connector|need to charge|find a charge|find me a charge)\b/i.test(text)
  const battery = text.match(/\b(\d{1,3})\s*%/)
  const explicitlyAllowsLocation = /\b(?:use|access|share|get)\s+(?:my\s+)?(?:current\s+)?location\b/i.test(text)
    && !/\b(?:don't|do not|never)\s+(?:use|access|share|get)\b/i.test(text)

  return {
    intent,
    vehicle: getVehicle(text),
    connector: getConnector(text),
    chargingType: getChargingType(text),
    location: getLocation(text),
    nearMe: /\bnear me\b|\bnearby\b|\bcurrent location\b/i.test(text),
    explicitlyAllowsLocation,
    maxDistanceKm: getDistance(text),
    budget: getBudget(text),
    batteryLevel: battery && Number(battery[1]) <= 100 ? Number(battery[1]) : null,
  }
}

export function mergeRequestDetails(current, patch) {
  return {
    ...current,
    intent: current.intent || patch.intent,
    vehicle: patch.vehicle
      ? { ...current.vehicle, ...Object.fromEntries(Object.entries(patch.vehicle).filter(([, value]) => value)) }
      : current.vehicle,
    connector: patch.connector ?? current.connector,
    chargingType: patch.chargingType ?? current.chargingType,
    location: patch.location ? { label: patch.location, query: patch.location, source: 'manual-place' } : current.location,
    nearMe: current.nearMe || patch.nearMe,
    maxDistanceKm: patch.maxDistanceKm ?? current.maxDistanceKm,
    budget: patch.budget ?? current.budget,
    batteryLevel: patch.batteryLevel ?? current.batteryLevel,
  }
}

export function hasRequestUpdates(patch) {
  return Boolean(patch.vehicle || patch.connector || patch.chargingType || patch.location || patch.nearMe || patch.maxDistanceKm !== null || patch.budget || patch.batteryLevel !== null)
}

export function isAffirmative(text) {
  return /^\s*(yes|yeah|yep|sure|okay|ok|please do|go ahead|use it|that'?s fine)\b/i.test(text)
}

export function isNegative(text) {
  return /^\s*(no|nope|not now|don'?t|do not|skip|prefer not)\b/i.test(text)
}

export function isHelpRequest(text) {
  return /\b(help|don't know|do not know|not sure|unsure|identify it|identify my connector)\b/i.test(text)
}
