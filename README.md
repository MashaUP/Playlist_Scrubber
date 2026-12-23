# PlaylistScrubber

**Finds the songs and videos that no longer play in your Spotify and YouTube playlists, shows them to you, and removes them. A small distributed system in eight containers.**

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![RabbitMQ 4](https://img.shields.io/badge/RabbitMQ-4-FF6600?logo=rabbitmq&logoColor=white)
![MongoDB 8](https://img.shields.io/badge/MongoDB-8-47A248?logo=mongodb&logoColor=white)
![nginx](https://img.shields.io/badge/nginx-009639?logo=nginx&logoColor=white)

![A preview: 84 tracks checked, 3 no longer available](docs/img/anteprima.png)

You link Spotify or Google, paste the link of one of your playlists and ask for a preview. The request goes into a queue; a worker reads the whole playlist and lists what is gone. If you agree, it removes those entries and keeps the titles, so you can look for a replacement.

## How it fits together

```mermaid
flowchart TB
    B([Browser or API client]) -->|HTTPS| N[nginx]
    N --> W[2 web nodes]
    W -->|job number| Q{{RabbitMQ}}
    Q --> A[3 workers]
    W -->|users, sessions| M[(MongoDB)]
    A -->|results| M
    W -->|OAuth 2.0| P([Spotify and Google])
    A -->|read, remove| P
```

- **nginx** ends TLS and shares the traffic between two identical web nodes. Sessions live in MongoDB, so either node can answer, and one can stop without anyone noticing.
- **Web nodes** (Express, EJS) handle accounts, OAuth and the REST API. They answer at once with `202 Accepted` and never do the slow work.
- **RabbitMQ** holds the jobs. A message carries only the job number: no tokens, no names.
- **Three workers** take one job each. A message is confirmed only when the job is over, so if a worker dies another one takes its job.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it

You need [Docker](https://docs.docker.com/get-docker/) with Compose, and the keys of at least one of the two services. Without keys the site starts anyway, with that service switched off.

**1. Get the keys.** The redirect address must be copied exactly as it is. `localhost` does not work: Spotify only accepts `127.0.0.1`.

| Service | Where | Redirect address | Good to know |
|:--|:--|:--|:--|
| Spotify | [Developer dashboard](https://developer.spotify.com/dashboard) | `https://127.0.0.1:8443/oauth/spotify/callback` | The owner of the app needs Spotify Premium. Up to five other people can use it, added in *User Management* |
| YouTube | [Google Cloud console](https://console.cloud.google.com/apis/credentials), *OAuth client ID*, type *Web application* | `https://127.0.0.1:8443/oauth/google/login` | Enable the *YouTube Data API v3* and add your address as a test user |

**2. Fill in the configuration.**

```bash
cp .env.example .env
openssl rand -hex 32        # paste the result after SECRET=
```

Add the keys to `.env`. The file is in `.gitignore` and must never be published.

**3. Start.**

```bash
docker compose up --build -d
```

Open <https://127.0.0.1:8443>. The browser warns about the certificate because nginx makes its own the first time: accept it. `docker compose down` stops everything and keeps the data; add `-v` to delete the data too.

## What counts as gone

| | Removed | Kept |
|:--|:--|:--|
| **Spotify** | Tracks and episodes that Spotify says cannot be played in your country | Local files, tracks hidden by your explicit-content setting or by your plan |
| **YouTube** | Videos that YouTube no longer returns: deleted, or made private by someone else | Your own private videos |

Only your own playlists can be cleaned. An entry that has lost its code cannot be removed from here: the result says how many there are.

## API

Get a token from `/oauth/login/api` and send it in the `x-access-token` header. It lasts one hour. With the site running, the full description is at `/api-docs`.

| Method | Path | What it does |
|:--|:--|:--|
| `POST` | `/oauth/signup/api` | Creates an account (`uname`, `pword`) |
| `POST` | `/oauth/login/api` | Returns `accessToken` |
| `GET` | `/user/data/api` | User name and linked services |
| `POST` | `/spotify/scrub_playlist/api`, `/youtube/scrub_playlist/api` | Queues a playlist (`playlist_id`: link or id). With `"anteprima": true` nothing is removed |
| `GET` | `/jobs/api`, `/jobs/:id/api` | State and result of the requests |
| `DELETE` | `/spotify/delete_access_data/api`, `/youtube/delete_access_data/api` | Unlinks the service |
| `DELETE` | `/oauth/delete/api` | Deletes the account (`uname`, `pword`) |

## If something goes wrong

| What you see | What to do |
|:--|:--|
| `INVALID_CLIENT: Invalid redirect URI` (Spotify) or `redirect_uri_mismatch` (Google) | The address registered in the dashboard is not identical to the one in the table above |
| Spotify "does not let you read this playlist" | The playlist must be yours. If it is, check *User Management* and that the owner of the app has Premium |
| Google asks to link again every week | Normal while the Google app is in *Testing*: the permission expires after seven days |
| "La coda non risponde" | RabbitMQ is restarting: wait a few seconds. `docker compose logs rabbitmq` tells more |
| Port 8443 is taken | Change it in `docker-compose.yml`, in `BASE_URL` and in the two dashboards |

*Stato e aggiornamenti*, at the bottom of every page, shows the state of the system, checks for a new version and prepares a report without personal data.

## Tests

```bash
npm ci
npm test                       # checks, linter and unit tests
npm run test:integrazione      # needs MongoDB and RabbitMQ on this computer
npm run test:e2e               # a real browser, needs Playwright for Python
```

Spotify and Google are replaced by a local stand-in, written from their documentation. What the tests cover, and what they do not, is in [docs/TEST_PLAN.md](docs/TEST_PLAN.md).

## Layout

| Path | Content |
|:--|:--|
| `server/` | Web nodes: routes, pages, styles |
| `worker/` | The job: read, compare, remove, report |
| `common/` | Shared code: configuration, encryption, models, queue, Spotify and YouTube clients |
| `nginx/` | Reverse proxy, TLS, test certificate |
| `test/` | Unit, integration and browser tests, stand-in services |

The interface, the comments and the other documents are in Italian.

## About

Born in 2023 as a group project for the Computer Networks course at university. Version 2 keeps the idea, the architecture and the addresses of the API, and rewrites the code: the [changelog](CHANGELOG.md) says what changed and why.
