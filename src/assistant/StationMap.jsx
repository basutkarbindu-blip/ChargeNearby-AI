import { useEffect, useMemo, useRef, useState } from 'react'

function worldPoint(latitude, longitude, zoom) {
  const size = 256 * (2 ** zoom)
  const clampedLatitude = Math.max(-85.0511, Math.min(85.0511, latitude))
  const sin = Math.sin(clampedLatitude * Math.PI / 180)
  return {
    x: ((longitude + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  }
}

function wrapTileX(x, zoom) {
  const edge = 2 ** zoom
  return ((x % edge) + edge) % edge
}

export function StationMap({ location, stations, radiusKm = 10 }) {
  const mapRef = useRef(null)
  const [size, setSize] = useState({ width: 720, height: 320 })
  const [zoom, setZoom] = useState(radiusKm <= 5 ? 12 : radiusKm <= 10 ? 11 : radiusKm <= 20 ? 10 : 9)
  const [selectedId, setSelectedId] = useState(null)
  const [tilesUnavailable, setTilesUnavailable] = useState(false)
  const center = location ?? stations[0]
  const centerPoint = useMemo(() => worldPoint(center.latitude, center.longitude, zoom), [center.latitude, center.longitude, zoom])

  useEffect(() => {
    if (!mapRef.current) return undefined
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(mapRef.current)
    return () => observer.disconnect()
  }, [])

  const tiles = useMemo(() => {
    const firstX = Math.floor((centerPoint.x - size.width / 2) / 256)
    const lastX = Math.floor((centerPoint.x + size.width / 2) / 256)
    const firstY = Math.floor((centerPoint.y - size.height / 2) / 256)
    const lastY = Math.floor((centerPoint.y + size.height / 2) / 256)
    const results = []
    for (let x = firstX; x <= lastX; x += 1) {
      for (let y = firstY; y <= lastY; y += 1) {
        if (y < 0 || y >= 2 ** zoom) continue
        results.push({ key: `${x}-${y}`, x: x * 256 - centerPoint.x + size.width / 2, y: y * 256 - centerPoint.y + size.height / 2, url: `https://tile.openstreetmap.org/${zoom}/${wrapTileX(x, zoom)}/${y}.png` })
      }
    }
    return results
  }, [centerPoint, size, zoom])

  const project = (point) => {
    const pixel = worldPoint(point.latitude, point.longitude, zoom)
    return { left: pixel.x - centerPoint.x + size.width / 2, top: pixel.y - centerPoint.y + size.height / 2 }
  }

  return (
    <section className="station-map-section" aria-label="Map of OpenStreetMap charging station results">
      <div className="map-title-row"><div><h3>Charging stations on the map</h3><p>Markers use OpenStreetMap coordinates; the center pin is your search location.</p></div><div className="map-zoom-controls"><button type="button" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(3, value - 1))}>−</button><button type="button" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(18, value + 1))}>+</button></div></div>
      <div className="station-map" ref={mapRef}>
        {tiles.map((tile) => <img className="map-tile" key={tile.key} src={tile.url} alt="" draggable="false" onError={() => setTilesUnavailable(true)} style={{ left: tile.x, top: tile.y }} />)}
        {tilesUnavailable && <div className="map-tile-error">The map background is unavailable. Station markers and verified coordinates remain listed below.</div>}
        {stations.map((station, index) => {
          const position = project(station)
          return <button className={`station-map-marker ${selectedId === station.id ? 'is-selected' : ''}`} key={station.id} type="button" style={position} onClick={() => setSelectedId(selectedId === station.id ? null : station.id)} aria-label={`${station.name || 'Unnamed charging station'} ${station.distanceKm.toFixed(1)} kilometers away`} title={station.name || 'Name not listed in OpenStreetMap'}><span>{index + 1}</span>{selectedId === station.id && <small>{station.name || 'Name not listed'} · {station.distanceKm.toFixed(1)} km</small>}</button>
        })}
        <span className="map-origin-marker" style={project(location)} aria-label="Search location" title="Search location"><i /></span>
        <a className="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      </div>
    </section>
  )
}
