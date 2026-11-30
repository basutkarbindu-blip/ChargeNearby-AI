# ChargeNearby AI

ChargeNearby AI is a voice-first EV charging assistant prototype for India. The interface supports browser speech input, spoken assistant replies, and live OpenStreetMap station discovery.

## Run with Docker Compose

**Prerequisite:** Install and start Docker Desktop (or another Docker Engine with the Compose plugin).

From the project folder, run:

```powershell
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). Compose builds the Vite application and serves its generated `dist` files through Nginx on host port 3000. The container serves this ChargeNearby AI build, not the default Nginx welcome page.

Stop the foreground service with `Ctrl+C`. To stop and remove the Compose container, run:

```powershell
docker compose down
```

No `.env` file, secret, or API key is required. The optional `.env.example` shows how to override the public Overpass endpoint list at build time. To use it, copy it to `.env`, then rebuild with `docker compose up --build`. Keep the list to a few public HTTPS Overpass endpoints; rate limiting and service availability are controlled by their operators.

For a detached start, use `docker compose up --build -d`; view output with `docker compose logs -f chargenearby-ai`.

## Run locally without Docker

Install Node.js 22 or newer, then run:

```powershell
npm.cmd ci
npm.cmd run dev
```

Vite prints the local development URL, normally [http://localhost:5173](http://localhost:5173). To create a production build or run the configured checks:

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test
```

## Discovery data and limitations

The app requests browser location when the user asks to search nearby. Manual place lookup and live station discovery use public OpenStreetMap services and require network access. Public Overpass instances are best-effort and may time out or rate-limit requests. If discovery fails, the app explains that actual station results could not be retrieved and displays no station cards.

Live OSM records may omit connector, capacity, and price information. OSM does not provide verified live charger availability in this prototype. Displayed distances are approximate straight-line distances, not driving routes. The map attributes OpenStreetMap contributors.

## Docker files

- `Dockerfile` builds the Vite app in Node.js and copies the production output into Nginx.
- `docker-compose.yml` publishes Nginx container port 80 on host port 3000.
- `nginx.conf` serves the built application and supports client-side routes.
- `.dockerignore` omits dependencies, build output, Git metadata, and local environment files from the build context.
