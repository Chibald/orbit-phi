# orbit server

Cloudflare Worker with a D1 database: the facts shown next to the music, shared between screens.
Deploy it to your own Cloudflare account; the URL is yours.

- `GET /facts?artist=…&title=…&lang=nl` gives the bio and facts; `POST /facts/hide` removes a wrong one.
- `GET /search?q=…` gives everything stored about matching artists and songs (at most 20).
- `GET /go?to=192.168.1.5:8898` is the one address without a code: it sends a phone on to orbit on the local network (only addresses of a home or office network), so the scan link of "meedoen" is a normal https link.
- Every other request needs `Authorization: Bearer <code>`. The codes are Worker secrets (`ORBIT_CODE`, `ADMIN_CODE`).
- A screen reads `facts-server.json` (`{"url": "…", "code": "…"}`) from orbit's data folder.
- With the secret `ANTHROPIC_API_KEY` the Worker writes missing facts itself with Claude Haiku
  (at most 200 artists or songs a day). Set it with `npx wrangler secret put ANTHROPIC_API_KEY`.

## Commands

- `npm test`
- `npm run deploy` uses `wrangler.local.toml`: a copy of `wrangler.toml` with your own D1 database id. It stays on your computer, not in git.
- `node seed/collect.js` fetches Wikipedia texts for the songs in the history.
- `node seed/upload.js` uploads the facts in `seed/data/facts/`.

Secrets stay in `.dev.vars` and listening data in `seed/data/`; neither is in git.
