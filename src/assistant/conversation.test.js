import assert from 'node:assert/strict'
import test from 'node:test'
import { completeDiscovery, createInitialConversation, handleUserMessage } from './conversation.js'

test('nearby request asks for a missing vehicle, then connector, one question at a time', () => {
  const request = handleUserMessage(createInitialConversation(), 'Find a nearby charger')
  assert.equal(request.effect, null)
  assert.equal(request.state.pendingField, 'vehicle')
  assert.match(request.state.messages.at(-1).text, /Which EV do you drive/)

  const vehicle = handleUserMessage(request.state, 'Tata Nexon EV', 'voice')
  assert.equal(vehicle.effect, null)
  assert.equal(vehicle.state.details.vehicle.model, 'Nexon EV')
  assert.equal(vehicle.state.pendingField, 'connector')
  assert.match(vehicle.state.messages.at(-1).text, /charging connector/)

  const connector = handleUserMessage(vehicle.state, 'CCS2', 'text')
  assert.equal(connector.effect, 'get-location')
  assert.equal(connector.state.pendingField, 'locationLookup')
  assert.equal(connector.state.details.connector, 'CCS2')
})

test('a complete request skips follow-ups and keeps manual city lookup', () => {
  const result = handleUserMessage(
    createInitialConversation(),
    'Find a DC charger in Hyderabad for my Tata Nexon EV with CCS2, within 5 km.',
  )
  assert.equal(result.effect, 'geocode-location')
  assert.equal(result.state.details.location.label, 'Hyderabad')
  assert.equal(result.state.details.vehicle.model, 'Nexon EV')
  assert.equal(result.state.details.connector, 'CCS2')
  assert.equal(result.state.details.chargingType, 'DC')
  assert.equal(result.state.details.maxDistanceKm, 5)
})

test('search anyway continues without optional vehicle or connector details', () => {
  const request = handleUserMessage(createInitialConversation(), 'Find chargers near me')
  const result = handleUserMessage(request.state, 'Search anyway', 'voice')
  assert.equal(result.effect, 'get-location')
  assert.equal(result.state.pendingField, 'locationLookup')
  assert.deepEqual(result.state.skippedOptionalDetails, { vehicle: true, connector: true })
  assert.equal(result.state.details.vehicle.model, null)
  assert.equal(result.state.details.connector, null)
})

test('a correction reuses the current location and starts a new filtered search', () => {
  let state = createInitialConversation()
  let result = handleUserMessage(state, 'Find a CCS2 charger for my Tata Nexon EV near me')
  assert.equal(result.effect, 'get-location')
  state = completeDiscovery(result.state, { latitude: 17.385, longitude: 78.486, label: 'Current location', source: 'device' }, [])

  result = handleUserMessage(state, 'Actually, switch to Type 2')
  assert.equal(result.effect, 'search-location')
  assert.equal(result.state.details.connector, 'Type 2')
  assert.equal(result.state.details.location.latitude, 17.385)
})

test('typed and recognized answers follow the same conversation logic', () => {
  const start = createInitialConversation()
  const typed = handleUserMessage(handleUserMessage(start, 'Find a charger near me', 'text').state, 'Tata Nexon EV', 'text')
  const spoken = handleUserMessage(handleUserMessage(start, 'Find a charger near me', 'voice').state, 'Tata Nexon EV', 'voice')
  assert.equal(typed.state.pendingField, 'connector')
  assert.equal(spoken.state.pendingField, 'connector')
  assert.equal(typed.state.details.vehicle.model, spoken.state.details.vehicle.model)
  assert.equal(typed.state.messages.at(-1).text, spoken.state.messages.at(-1).text)
})
