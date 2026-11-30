import assert from 'node:assert/strict'
import test from 'node:test'
import { completeDiscovery, createInitialConversation, failDiscovery } from './conversation.js'
import { findNearbyChargingStations, haversineKm, OverpassUnavailableError, parseChargingStationElements } from './openStreetMap.js'

const origin = { latitude: 17.385, longitude: 78.486 }
const fixtureElements = [
  { type: 'node', id: 101, lat: 17.386, lon: 78.486, tags: { name: 'Fixture Type 2', amenity: 'charging_station', 'socket:type2': '2', maxpower: '22 kW', operator: 'Fixture Operator' } },
  { type: 'way', id: 202, center: { lat: 17.387, lon: 78.486 }, tags: { amenity: 'charging_station', 'socket:type2_combo': '1', 'charging_station:output': '50 kW' } },
  { type: 'node', id: 303, lat: 0, lon: 0, tags: { amenity: 'charging_station', 'socket:type2': '1' } },
  { type: 'way', id: 404, center: { lat: 17.386, lon: 78.486 }, tags: { amenity: 'charging_station', 'socket:type2': '1' } },
]

function mockResponse(elements, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ elements }) }
}

test('Haversine distance is deterministic and approximately one degree at the equator', () => {
  assert.ok(Math.abs(haversineKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }) - 111.195) < 0.02)
})

test('station parser handles node and way centers, classifies sockets, filters radius and sorts by distance', () => {
  const parsed = parseChargingStationElements(fixtureElements, origin, { radiusKm: 5 })
  assert.equal(parsed.length, 3)
  assert.equal(parsed[0].name, 'Fixture Type 2')
  assert.equal(parsed[0].chargingType, 'AC')
  assert.equal(parsed[0].connectors[0].name, 'Type 2')
  assert.equal(parsed[0].capacity, '22 kW')
  const ccs2Station = parsed.find((station) => station.osmId === 202)
  assert.equal(ccs2Station.chargingType, 'DC')
  assert.equal(ccs2Station.name, null)
  assert.ok(parsed[0].distanceKm < parsed.at(-1).distanceKm)
})

test('station parser filters AC and requested connector only when tagged', () => {
  const parsed = parseChargingStationElements(fixtureElements, origin, { radiusKm: 5, chargingType: 'AC', connector: 'Type 2' })
  assert.deepEqual(parsed.map((station) => station.osmId), [101, 404])
})

test('successful mock Overpass response reaches the conversation as retrieved OSM records', async () => {
  const result = await findNearbyChargingStations({
    ...origin,
    radiusKm: 5,
    chargingType: 'AC',
    endpoints: ['https://mock-overpass.test/api/interpreter'],
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://mock-overpass.test/api/interpreter')
      assert.equal(options.method, 'POST')
      return mockResponse(fixtureElements)
    },
    useCache: false,
  })
  const conversation = completeDiscovery(createInitialConversation(), { ...origin, label: 'Fixture location', source: 'device' }, result.stations)
  assert.equal(conversation.discoveryState, 'success')
  assert.equal(conversation.results.length, 2)
  assert.equal(conversation.results[0].osmId, 101)
  assert.match(conversation.messages.at(-1).text, /OpenStreetMap-listed/)
})

test('a transient 502 retries sequentially and succeeds on the next configured instance', async () => {
  const calls = []
  const retries = []
  const result = await findNearbyChargingStations({
    ...origin,
    endpoints: ['https://primary.test/interpreter', 'https://backup.test/interpreter'],
    fetchImpl: async (url) => {
      calls.push(url)
      return url.includes('primary') ? mockResponse([], 502) : mockResponse(fixtureElements)
    },
    onRetry: (details) => retries.push(details),
    useCache: false,
  })
  assert.deepEqual(calls, ['https://primary.test/interpreter', 'https://backup.test/interpreter'])
  assert.equal(retries.length, 1)
  assert.equal(retries[0].delayMs, 350)
  assert.equal(result.endpoint, 'https://backup.test/interpreter')
  assert.equal(result.stations.length, 3)
})

test('a timed-out endpoint is abandoned before trying the next configured instance', async () => {
  const calls = []
  const result = await findNearbyChargingStations({
    ...origin,
    endpoints: ['https://slow.test/interpreter', 'https://backup.test/interpreter'],
    timeoutMs: 15,
    backoffMs: 0,
    fetchImpl: async (url, { signal }) => {
      calls.push(url)
      if (url.includes('slow')) return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }))
      return mockResponse(fixtureElements)
    },
    useCache: false,
  })
  assert.deepEqual(calls, ['https://slow.test/interpreter', 'https://backup.test/interpreter'])
  assert.equal(result.endpoint, 'https://backup.test/interpreter')
})

test('unavailable instances produce an error state with no fake station records', async () => {
  await assert.rejects(
    findNearbyChargingStations({
      ...origin,
      endpoints: ['https://primary.test/interpreter', 'https://backup.test/interpreter'],
      fetchImpl: async () => mockResponse([], 503),
      useCache: false,
    }),
    (error) => {
      assert.ok(error instanceof OverpassUnavailableError)
      assert.equal(error.attempts.length, 2)
      const failed = failDiscovery(createInitialConversation(), error.message, { ...origin, label: 'Fixture location' })
      assert.equal(failed.discoveryState, 'error')
      assert.equal(failed.searchComplete, false)
      assert.deepEqual(failed.results, [])
      assert.equal(failed.discoveryError, error.message)
      assert.equal('resultMode' in failed, false)
      return true
    },
  )
})

test('a rate-limit response does not fan out to other public services', async () => {
  const calls = []
  await assert.rejects(
    findNearbyChargingStations({
      ...origin,
      endpoints: ['https://primary.test/interpreter', 'https://backup.test/interpreter'],
      fetchImpl: async (url) => { calls.push(url); return mockResponse([], 429) },
      useCache: false,
    }),
    /rate-limited/,
  )
  assert.deepEqual(calls, ['https://primary.test/interpreter'])
})
