import { useEffect, useRef } from 'react'
import { useChargingAssistant } from './assistant/useChargingAssistant.js'
import { StationMap } from './assistant/StationMap.jsx'
import './App.css'

function Icon({ name, size = 20 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  const paths = {
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5m-4 0h8" /></>,
    bolt: <path d="m13 2-3 8h7L9 22l2-9H5l8-11Z" />,
    plug: <><path d="M12 22v-5m-5-9V3m10 5V3M7 8h10v4a5 5 0 0 1-10 0V8Z" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
    waveform: <path d="M3 12h2l2-7 4 14 3-10 2 6 2-3h3" />,
    volume: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>,
    volumeOff: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="m16 9 5 6m0-6-5 6" /></>,
  }
  return <svg {...common}>{paths[name]}</svg>
}

function Logo() {
  return <a className="brand" href="#home" aria-label="ChargeNearby AI home"><span className="brand-mark"><Icon name="bolt" size={20} /></span><span>charge<span className="brand-light">nearby</span><small>AI</small></span></a>
}

function ConversationPanel({ messages, pendingUserMessage, liveTranscript, status, statusMessage, speechSupported, speechSynthesisSupported, spokenResponsesEnabled, spokenResponseVoiceName, toggleSpokenResponses, pendingField, draft, setDraft, sendMessage }) {
  const endRef = useRef(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, pendingUserMessage, liveTranscript])

  const statusLabel = {
    idle: 'Ready', listening: 'Listening', finalizing: 'Finishing', processing: 'Processing', responding: 'Responding', error: 'Needs attention', unsupported: 'Voice unavailable',
  }[status]

  return (
    <section className="assistant-panel" aria-label="ChargeNearby charging assistant">
      <header className="assistant-panel-head">
        <div className="assistant-identity"><span className="assistant-avatar"><Icon name="bolt" size={16} /></span><span><strong>Charging assistant</strong><small>Local prototype · no AI service connected</small></span></div>
        <div className="assistant-panel-tools">
          <span className={`assistant-state state-${status}`}><i />{statusLabel}</span>
          <button className="spoken-response-toggle" type="button" onClick={toggleSpokenResponses} disabled={!speechSynthesisSupported} aria-pressed={speechSynthesisSupported && spokenResponsesEnabled} aria-label={speechSynthesisSupported ? `${spokenResponsesEnabled ? 'Mute' : 'Unmute'} spoken assistant replies` : 'Spoken replies unavailable'} title={`Selected speech voice: ${spokenResponseVoiceName ?? 'browser default'}`}>
            <Icon name={spokenResponsesEnabled && speechSynthesisSupported ? 'volume' : 'volumeOff'} size={15} />
            <span>{speechSynthesisSupported ? (spokenResponsesEnabled ? 'Voice replies on' : 'Voice replies muted') : 'Voice replies unavailable'}</span>
          </button>
        </div>
      </header>
      <div className="assistant-thread" role="log" aria-live="polite" aria-relevant="additions text">
        {messages.map((message) => <article className={`chat-message message-${message.role}`} key={message.id}><div className="message-bubble"><p>{message.text}</p>{message.source && <small className="message-source">{message.source === 'voice' ? 'VOICE' : 'TEXT'}</small>}</div></article>)}
        {pendingUserMessage && <article className="chat-message message-user"><div className="message-bubble"><p>{pendingUserMessage.text}</p><small className="message-source">{pendingUserMessage.source === 'voice' ? 'VOICE' : 'TEXT'}</small></div></article>}
        {status === 'processing' && <div className="assistant-typing"><span /><span /><span />{statusMessage || 'Processing…'}</div>}
        {liveTranscript && <p className="live-transcript"><Icon name="waveform" size={14} /> Hearing: “{liveTranscript}”</p>}
        <div ref={endRef} />
      </div>
      {statusMessage && status !== 'idle' && <p className={`assistant-status-message state-${status}`} role="status" aria-live="polite">{statusMessage}</p>}
      {!speechSupported && <p className="assistant-browser-note">Speech recognition is unavailable in this browser. Continue by typing; no AI model or Wispr Flow integration is used.</p>}
      {!speechSynthesisSupported && <p className="assistant-browser-note">Spoken assistant replies are unavailable in this browser. Responses will remain visible in the chat.</p>}
      <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(draft, 'text') }}>
        <label className="sr-only" htmlFor="assistant-reply">Type a message to the charging assistant</label>
        <input id="assistant-reply" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={pendingField === 'locationText' ? 'Enter a city, area, or latitude, longitude…' : 'Type a request or your answer…'} autoComplete="off" />
        <button type="submit" aria-label="Send message" disabled={!draft.trim() || status === 'processing'}><Icon name="arrow" size={18} /></button>
      </form>
      <p className="assistant-local-note">Browser speech · local request matching · retrieved OpenStreetMap results</p>
    </section>
  )
}

function StationCard({ station }) {
  const area = [station.tags['addr:suburb'], station.tags['addr:city'], station.tags['addr:state']].filter(Boolean).join(', ')
  const additionalTags = [['Operator', station.tags.operator], ['Access', station.tags.access], ['Hours', station.tags.opening_hours], ['Fee tag', station.tags.fee], ['Payment', station.tags.payment]].filter(([, value]) => value)
  return (
    <article className="station-card">
      <div className={`station-logo ${station.tone ?? 'tone-cyan'}`}>{station.initials ?? <Icon name="bolt" size={18} />}</div>
      <div className="station-main">
        <div className="station-title-row"><h3>{station.name || 'Name not listed in OpenStreetMap'}</h3><a className="osm-record-link" href={station.osmUrl} target="_blank" rel="noreferrer">OSM record ↗</a></div>
        <p className="station-area"><Icon name="pin" size={15} />{area || `${station.latitude.toFixed(5)}, ${station.longitude.toFixed(5)}`}</p>
        <div className="station-details">
          <span><Icon name="plug" size={15} />{station.connectors.length ? station.connectors.map((connector) => connector.name).join(', ') : 'Connector not listed'}</span>
          <span><Icon name="bolt" size={15} />{station.chargingType ? `${station.chargingType} · OSM tagged` : 'AC/DC type not tagged'}</span>
          <span><Icon name="pin" size={14} />{station.distanceKm.toFixed(1)} km · straight-line</span>
          <span><Icon name="waveform" size={14} />{station.capacity ? `${station.capacity} · OSM tagged` : 'Capacity not listed'}</span>
          <span>{station.price ? `Price tag: ${station.price}` : 'Price not listed'}</span>
          <span>Availability not reported by OSM</span>
        </div>
        {additionalTags.length > 0 && <div className="station-extra-tags">{additionalTags.map(([label, value]) => <span key={label}><b>{label}:</b> {value}</span>)}</div>}
        {Object.keys(station.tags).length > 1 && <details className="osm-tags-details"><summary>View OpenStreetMap tags ({Object.keys(station.tags).length})</summary><div>{Object.entries(station.tags).filter(([key]) => key !== 'name').map(([key, value]) => <span key={key}><b>{key}:</b> {value}</span>)}</div></details>}
      </div>
      <div className="station-side"><span className="osm-data-badge">OpenStreetMap</span></div>
    </article>
  )
}

function PreferenceSummary({ details }) {
  const preferences = [['Location', details.location?.label], ['Radius', `${details.maxDistanceKm ?? 10} km`]]
  if (details.chargingType) preferences.push(['Current', details.chargingType])
  if (details.connector) preferences.push(['Connector', details.connector])
  if (details.vehicle?.brand || details.vehicle?.model) preferences.push(['Vehicle', `${details.vehicle.brand ?? ''} ${details.vehicle.model ?? ''}`.trim()])
  if (details.budget) preferences.push(['Budget', details.budget.label])
  if (details.batteryLevel !== null) preferences.push(['Battery', `${details.batteryLevel}%`])
  return <div className="preference-summary" aria-label="Search preferences">{preferences.map(([label, value]) => <span className="preference-chip" key={label}><small>{label}</small><strong>{value}</strong></span>)}</div>
}

function App() {
  const assistant = useChargingAssistant()
  const { conversation } = assistant
  const visibleStations = conversation.results
  const stationHeading = conversation.searchComplete ? 'Nearby OpenStreetMap results'
    : ['loading', 'retrying'].includes(conversation.discoveryState) ? 'Searching OpenStreetMap…'
      : conversation.discoveryState === 'error' ? 'Live search unavailable'
        : 'Explore nearby chargers'

  return (
    <div className="site-shell" id="home">
      <header className="topbar page-wrap">
        <Logo />
        <nav className="main-nav" aria-label="Main navigation"><a href="#stations">Explore chargers</a><a href="#how-it-works">How it works</a></nav>
        <a className="nav-cta" href="#stations">Find a charger <Icon name="arrow" size={16} /></a>
      </header>

      <main>
        <section className="hero page-wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-spark">✦</span> YOUR NEXT CHARGE, MADE SIMPLE</div>
            <h1>Good trips start<br />with a <span>full charge.</span></h1>
            <p className="hero-description">Talk through what you drive and what you need. I’ll ask one question at a time and keep your answers as we go.</p>
            <div className="hero-actions">
              <button className={`voice-button ${assistant.status === 'listening' ? 'is-listening' : ''}`} type="button" onClick={assistant.startOrStopVoice} disabled={assistant.status === 'processing' || assistant.status === 'finalizing'} aria-pressed={assistant.status === 'listening'} aria-label={assistant.status === 'listening' ? 'Stop listening' : 'Speak to the charging assistant'}>
                <span className="mic-icon"><Icon name={assistant.status === 'listening' ? 'waveform' : 'mic'} size={25} /></span>
                <span className="voice-copy"><strong>{assistant.status === 'listening' ? 'Stop listening' : assistant.status === 'finalizing' ? 'Finishing…' : assistant.status === 'processing' ? 'Processing…' : assistant.status === 'responding' ? 'Assistant is responding' : 'Find chargers near me'}</strong><small>{assistant.status === 'listening' ? 'Tap to finish and send your words' : assistant.status === 'finalizing' ? 'Preparing the recognized words…' : assistant.speechSupported ? 'Tap to speak · English (India)' : 'Use the conversation box below'}</small></span>
                <span className="voice-arrow"><Icon name={assistant.status === 'listening' ? 'check' : 'arrow'} size={18} /></span>
              </button>
              <ConversationPanel {...assistant} messages={conversation.messages} pendingField={conversation.pendingField} />
            </div>
            <div className="hero-proof"><span><Icon name="check" size={16} />Built for Indian EV journeys</span><b /> <span>One conversation, step by step</span></div>
          </div>
          <div className="hero-art" aria-label="Illustration of an electric vehicle charging">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="art-label label-top"><span className="live-dot" /> MAP PREVIEW</div>
            <div className="charge-card"><div className="charge-card-top"><span className="mini-pin"><Icon name="pin" size={15} /></span><span>CHARGING MAP PREVIEW</span><span className="card-menu">···</span></div><div className="map-art"><div className="map-road road-a" /><div className="map-road road-b" /><div className="map-road road-c" /><div className="map-road road-d" /><span className="map-pin pin-a"><Icon name="bolt" size={16} /></span><span className="map-pin pin-b"><Icon name="bolt" size={14} /></span><span className="map-pin pin-c"><Icon name="bolt" size={14} /></span><div className="map-center"><span className="map-pulse" /><div className="car-icon">EV</div></div><span className="map-label">ILLUSTRATION</span></div><div className="charge-card-bottom"><span className="nearby-count"><strong>EV</strong><small>map preview</small></span><span className="card-range">Illustration</span></div></div>
            <div className="floating-chip chip-left"><span className="chip-icon cyan"><Icon name="bolt" size={16} /></span><span><strong>Quick charge</strong><small>Find your fit</small></span></div>
            <div className="floating-chip chip-right"><span className="chip-icon green"><Icon name="check" size={16} /></span><span><strong>Easy to find</strong><small>All in one place</small></span></div>
            <div className="art-caption"><span className="caption-line" /> More range. Less range anxiety.</div>
          </div>
        </section>

        <section className="station-section page-wrap" id="stations">
          <div className="section-heading"><div><div className="eyebrow"><span className="eyebrow-spark">✦</span> A GOOD PLACE TO PLUG IN</div><h2>{stationHeading}</h2><p>{conversation.searchComplete ? 'Live OpenStreetMap records matched to your search.' : conversation.discoveryState === 'error' ? 'Actual station results could not be retrieved.' : ['loading', 'retrying'].includes(conversation.discoveryState) ? 'The live OpenStreetMap request is in progress.' : 'Station cards appear only after live OpenStreetMap records are retrieved.'}</p></div><a href="#stations" className="view-all">Explore all stations <Icon name="arrow" size={16} /></a></div>
          {conversation.searchComplete
            ? <p className="simulation-note"><span className="osm-data-badge">OpenStreetMap data</span> Distances are approximate straight-line calculations. Availability is not real-time; price and capacity appear only when tagged.</p>
            : conversation.discoveryState === 'error'
              ? <p className="simulation-note"><span className="osm-data-badge">No live records</span><span>Actual station results could not be retrieved. No station cards are shown.</span></p>
              : <p className="simulation-note">Station results appear only after a live OpenStreetMap search.</p>}
          {conversation.discoveryState === 'error' && <div className="discovery-error" role="alert"><strong>Actual station results could not be retrieved.</strong><span>{conversation.discoveryError}</span><div className="discovery-actions"><button type="button" onClick={assistant.retryLiveDiscovery}>Retry live search</button></div></div>}
          {conversation.discoveryState === 'retrying' && <div className="discovery-loading" role="status"><span className="loading-spinner" />{conversation.discoveryMessage ?? 'Retrying the OpenStreetMap request…'}</div>}
          {conversation.searchComplete && <PreferenceSummary details={conversation.details} />}
          {conversation.searchComplete && <StationMap location={conversation.details.location} stations={conversation.results} radiusKm={conversation.details.maxDistanceKm ?? 10} />}
          <div className="station-list">
            {['loading', 'retrying'].includes(conversation.discoveryState) ? <div className="discovery-loading" role="status"><span className="loading-spinner" />{conversation.discoveryMessage ?? `Searching OpenStreetMap for charging stations near ${conversation.details.location?.label ?? 'your location'}…`}</div>
              : conversation.discoveryState === 'error' ? <div className="empty-state">Live search is unavailable, so there are no verified station results to display. You can retry later or enter another location.</div>
              : visibleStations.length ? visibleStations.map((station) => <StationCard station={station} key={station.id} />)
                : conversation.searchComplete ? <div className="empty-state">No OpenStreetMap charging stations matched this search. Coverage and charging details may be incomplete. Try a wider radius or another location.</div>
                  : <div className="empty-state">No station results yet. Ask the assistant to search nearby or enter a city or area.</div>}
          </div>
          {conversation.searchComplete && conversation.details.vehicle?.model && <p className="simulation-note">Vehicle compatibility has not been verified unless the station record lists a matching connector; confirm compatibility with the charging operator.</p>}
        </section>

        <section className="how-section" id="how-it-works"><div className="page-wrap"><div className="how-heading"><div className="eyebrow"><span className="eyebrow-spark">✦</span> THREE STEPS. ZERO FUSS.</div><h2>Charging, made easy.</h2><p>From “I need a charge” to back on the road, simply.</p></div><div className="steps"><article className="step"><span className="step-number">01</span><div className="step-icon"><Icon name="mic" size={24} /></div><h3>Tell us what you need</h3><p>Speak a request or type your vehicle, connector, and location.</p></article><article className="step"><span className="step-number">02</span><div className="step-icon"><Icon name="pin" size={24} /></div><h3>Review retrieved stations</h3><p>Compare available OpenStreetMap connector tags, straight-line distance, and any tagged prices.</p></article><article className="step"><span className="step-number">03</span><div className="step-icon"><Icon name="bolt" size={24} /></div><h3>Plan your next step</h3><p>Check details with the station operator before travelling. Booking is not connected.</p></article></div></div></section>
      </main>
      <footer className="footer page-wrap"><Logo /><span>Made for the road ahead. <span className="footer-india">✦</span> India</span><a href="#home">Back to top ↑</a></footer>
    </div>
  )
}

export default App
