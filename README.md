# Aperture Addons

Standalone, GitHub-hostable declarative JSON addon manifests for **Aperture** (`com.aperture.app`).

## Contents

- `addons/anipm/manifest.json` — Official Ani.pm Partner REST API & Embed Player SDK addon (`pm.ani.official`), matched 1:1 to Aperture's `data/addon/AddonModels.kt` contract.
- `schemas/addon-manifest.schema.json` — JSON Schema matching `AddonModels.kt`.
- `scripts/validate-manifest.mjs` — Zero-dependency validator enforcing size (`<= 64 KB`), public HTTPS URLs, private/CGNAT IP rejection, tracker host checks, and non-executable rules.
- `server.js` — Lightweight local preview and JSON server (`npm run dev` on port `3000`).
- `AGENT.md` — Addon contract and security rules for future manifests.

## Install URL in Aperture (Settings → Addons)

```text
https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/anipm/manifest.json
```

## Validate Locally

```bash
npm run lint
```

## Pending Live Verification (Ani.pm)

Once you capture real outputs from a network not blocked by Cloudflare, paste:
- `GET https://ani.pm/api/partner/v1/titles?q=frieren&limit=5`
- `GET https://ani.pm/api/partner/v1/series/154587`
- `GET https://ani.pm/api/partner/v1/lookup?mal=52991,21`
- `GET https://ani.pm/embed/sdk/v1.js`
- Any confirmed `embedPageTemplate` URL and video/image CDN hostnames from DevTools to add to `allowedEmbedHosts`.
