export const DEFAULT_OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]
const PHOTON_URL = 'https://photon.komoot.io/api/'
const CACHE_TTL_MS = 10 * 60 * 1000
const ENDPOINT_TIMEOUT_MS = 12_000
const RETRY_BACKOFF_MS = 350

export class OverpassUnavailableError extends Error {
  constructor(message, attempts = []) {
    super(message)
    this.name = 'OverpassUnavailableError'
    this.attempts = attempts
  }
}

function configuredEndpoints(override) {
  const configured = override ?? import.meta.env?.VITE_OVERPASS_ENDPOINTS
  const entries = Array.isArray(configured)
    ? configured.length ? configured : DEFAULT_OVERPASS_ENDPOINTS
    : typeof configured === 'string' && configured.trim() ? configured.split(/[\s,;]+/) : DEFAULT_OVERPASS_ENDPOINTS
  const valid = entries.map((entry) => String(entry).trim()).filter(Boolean).filter((entry) => {
    try { return new URL(entry).protocol === 'https:' } catch { return false }
  })
  return [...new Set(valid)].slice(0, 3)
}

function readCache(key) {
  try {
    const item = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    return item && item.expiresAt > Date.now() ? item.value : null
  } catch {
    return null
  }
}

function writeCache(key, value, ttl = CACHE_TTL_MS) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ expiresAt: Date.now() + ttl, value }))
  } catch {
    // Private browsing or a full storage quota should not prevent a live lookup.
  }
}

function makeAbortTimer(milliseconds) {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), milliseconds)
  return { controller, clear: () => globalThis.clearTimeout(timer) }
}

function wait(milliseconds) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds))
}

export function parseCoordinates(input) {
  const match = input.trim().match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/)
  if (!match) return null
  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude, label: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, source: 'manual-coordinates' }
}

export async function geocodePlace(place) {
  const cleanPlace = place.trim()
  const coordinates = parseCoordinates(cleanPlace)
  if (coordinates) return coordinates

  const key = `cna-photon:${cleanPlace.toLocaleLowerCase()}`
  const cached = readCache(key)
  if (cached) return cached

  const timer = makeAbortTimer(10_000)
  try {
    const url = new URL(PHOTON_URL)
    url.searchParams.set('q', /\bindia\b/i.test(cleanPlace) ? cleanPlace : `${cleanPlace}, India`)
    url.searchParams.set('limit', '1')
    url.searchParams.set('lang', 'en')
    const response = await fetch(url, { signal: timer.controller.signal })
    if (!response.ok) throw new Error(response.status === 429 ? 'Location search is rate-limited. Try again shortly, or enter coordinates.' : 'The location search service is unavailable. Try coordinates instead.')
    const data = await response.json()
    const feature = data.features?.[0]
    if (!feature) throw new Error(`I couldn't find “${cleanPlace}”. Try a more specific city or area, or enter latitude and longitude.`)
    const [longitude, latitude] = feature.geometry.coordinates
    const properties = feature.properties ?? {}
    const label = [properties.name, properties.city, properties.state, properties.country].filter((part, index, values) => part && values.indexOf(part) === index).join(', ') || cleanPlace
    const result = { latitude, longitude, label, source: 'manual-place' }
    writeCache(key, result, 24 * 60 * 60 * 1000)
    return result
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Location search timed out. Try again or enter latitude and longitude.')
    throw error
  } finally {
    timer.clear()
  }
}

export function haversineKm(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180
  const dLat = radians(second.latitude - first.latitude)
  const dLon = radians(second.longitude - first.longitude)
  const lat1 = radians(first.latitude)
  const lat2 = radians(second.latitude)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function tagIsPresent(value) {
  return value !== undefined && value !== null && value !== '' && !/^(no|none|unknown|0|false|\?)$/i.test(String(value).trim())
}

const socketNames = [
  ['socket:type2_combo', 'CCS2'], ['socket:ccs2', 'CCS2'], ['socket:chademo', 'CHAdeMO'],
  ['socket:ccs', 'CCS'], ['socket:type2', 'Type 2'], ['socket:type1', 'Type 1'],
  ['socket:gb_t', 'GB/T'], ['socket:tesla_supercharger', 'Tesla Supercharger'],
  ['socket:schuko', 'Schuko'], ['socket:cee_blue', 'CEE blue'], ['socket:cee_red', 'CEE red'],
]

function classifySockets(tags) {
  return socketNames.filter(([key]) => tagIsPresent(tags[key])).map(([key, name]) => ({
    name,
    count: /^\d+$/.test(String(tags[key])) ? Number(tags[key]) : null,
    current: tags[`${key}:current`] ?? null,
    output: tags[`${key}:output`] ?? null,
  }))
}

function classifyCurrent(tags, connectors) {
  const values = [tags.current, ...connectors.map((connector) => connector.current)].filter(Boolean).join(' ').toLowerCase()
  if (values.includes('dc')) return 'DC'
  if (values.includes('ac')) return 'AC'
  if (connectors.some(({ name }) => ['CCS2', 'CCS', 'CHAdeMO', 'Tesla Supercharger'].includes(name))) return 'DC'
  if (connectors.some(({ name }) => ['Type 2', 'Type 1', 'Schuko', 'CEE blue', 'CEE red'].includes(name))) return 'AC'
  return null
}

function toStation(element, origin) {
  const tags = element.tags ?? {}
  const point = element.type === 'node' ? { latitude: element.lat, longitude: element.lon } : {
    latitude: element.center?.lat,
    longitude: element.center?.lon,
  }
  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return null
  const connectors = classifySockets(tags)
  const distanceKm = haversineKm(origin, point)
  const capacity = tags['charging_station:output'] ?? tags['socket:output'] ?? tags.maxpower ?? tags.output ?? connectors.map((c) => c.output).find(Boolean) ?? null
  const price = tags.charge ?? tags['charge:fee'] ?? null
  return {
    id: `osm-${element.type}-${element.id}`,
    name: tags.name?.trim() || null,
    latitude: point.latitude,
    longitude: point.longitude,
    distanceKm,
    chargingType: classifyCurrent(tags, connectors),
    connectors,
    capacity,
    price,
    availability: null,
    tags,
    osmType: element.type,
    osmId: element.id,
    osmUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
  }
}

export function parseChargingStationElements(elements, origin, { radiusKm = 10, chargingType = null, connector = null } = {}) {
  const boundedRadius = Math.max(1, Math.min(Number(radiusKm) || 10, 30))
  const normalizedConnector = connector?.toLowerCase().replace(/\s+/g, '') ?? ''
  return (elements ?? [])
    .map((element) => toStation(element, origin))
    .filter(Boolean)
    .filter((station) => station.distanceKm <= boundedRadius)
    .filter((station) => !chargingType || station.chargingType === chargingType)
    .filter((station) => !normalizedConnector || station.connectors.some((item) => item.name.toLowerCase().replace(/\s+/g, '') === normalizedConnector))
    .sort((a, b) => a.distanceKm - b.distanceKm)
}

async function requestEndpoint(endpoint, query, fetchImpl, timeoutMs) {
  const timer = makeAbortTimer(timeoutMs)
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ data: query }),
      signal: timer.controller.signal,
    })
    if (!response.ok) {
      const error = new Error(response.status === 429
        ? 'Rate limited (HTTP 429).'
        : response.status === 502 || response.status === 503 || response.status === 504
          ? `Overpass is temporarily unavailable (HTTP ${response.status}).`
          : `Overpass returned HTTP ${response.status}.`)
      error.status = response.status
      throw error
    }
    const data = await response.json()
    if (!data || !Array.isArray(data.elements)) throw new Error('Overpass returned an invalid response.')
    return data
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`Request timed out after ${timeoutMs / 1000} seconds.`)
    throw error
  } finally {
    timer.clear()
  }
}

export async function findNearbyChargingStations({
  latitude,
  longitude,
  radiusKm = 10,
  chargingType = null,
  connector = null,
  endpoints,
  fetchImpl = globalThis.fetch,
  onRetry = () => {},
  useCache = true,
  timeoutMs = ENDPOINT_TIMEOUT_MS,
  backoffMs = RETRY_BACKOFF_MS,
}) {
  const boundedRadius = Math.max(1, Math.min(Number(radiusKm) || 10, 30))
  const normalizedConnector = connector?.toLowerCase().replace(/\s+/g, '') ?? ''
  const cacheKey = `cna-overpass:${latitude.toFixed(4)}:${longitude.toFixed(4)}:${boundedRadius}:${chargingType ?? 'all'}:${normalizedConnector}`
  const cached = useCache ? readCache(cacheKey) : null
  if (cached !== null) {
    const stations = cached
      .map((station) => ({ ...station, distanceKm: haversineKm({ latitude, longitude }, station) }))
      .filter((station) => station.distanceKm <= boundedRadius)
      .sort((a, b) => a.distanceKm - b.distanceKm)
    return { stations, fromCache: true }
  }

  const radiusMeters = Math.round(boundedRadius * 1000)
  const query = `[out:json][timeout:20];(nwr["amenity"="charging_station"](around:${radiusMeters},${latitude},${longitude});nwr["man_made"="charge_point"](around:${radiusMeters},${latitude},${longitude}););out center tags;`
  const endpointList = configuredEndpoints(endpoints)
  if (!endpointList.length) throw new OverpassUnavailableError('No valid HTTPS Overpass endpoints are configured.')
  const attempts = []

  for (let index = 0; index < endpointList.length; index += 1) {
    const endpoint = endpointList[index]
    try {
      const data = await requestEndpoint(endpoint, query, fetchImpl, timeoutMs)
      const stations = parseChargingStationElements(data.elements, { latitude, longitude }, { radiusKm: boundedRadius, chargingType, connector })
      if (useCache) writeCache(cacheKey, stations)
      return { stations, fromCache: false, endpoint }
    } catch (error) {
      const status = error.status ?? null
      attempts.push({ endpoint, status, message: error.message })
      const nextEndpoint = endpointList[index + 1]
      if (!nextEndpoint) break
      const retryable = status === null || status === 408 || (status >= 500 && status <= 599) || /timed out|temporarily unavailable|invalid response/i.test(error.message)
      if (!retryable) break
      const delayMs = backoffMs * (index + 1)
      onRetry({ endpoint, nextEndpoint, attempt: index + 1, total: endpointList.length, delayMs, message: error.message })
      await wait(delayMs)
    }
  }

  const lastAttempt = attempts.at(-1)
  const reason = lastAttempt?.status === 429
    ? 'OpenStreetMap search is rate-limited at the available public instances. Please wait before trying again.'
    : lastAttempt?.message?.includes('timed out')
      ? 'The available OpenStreetMap instances timed out. Try again later or use a smaller radius.'
      : 'OpenStreetMap charging search is temporarily unavailable. No live station results were loaded; please try again later.'
  throw new OverpassUnavailableError(reason, attempts)
}
