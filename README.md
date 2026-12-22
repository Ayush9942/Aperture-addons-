# Aperture Addons

Multi-addon repository hosting declarative JSON manifests and extended addon support providers (with provider logos) for **Aperture** (`com.aperture.app`).

## Contents

- `index.html` — Static multi-addon catalog website (search, type filter, provider logos, one-click copy URL/JSON, download, and validator). Works on GitHub Pages with zero build step or locally via `npm run dev`.
- `addons/<slug>/manifest.json` — Individual addon manifests (e.g. `addons/anipm/manifest.json`, `addons/moviebox/manifest.json`, `addons/extended-pack/manifest.json`, and individual extended addon support providers with `provider.js` and `logo.png`).
- `addons/index.json` — Auto-generated registry index read by `index.html` on static hosts.
- `schemas/addon-manifest.schema.json` — JSON Schema matching Aperture's `data/addon/AddonModels.kt` contract (`REST_EMBED`, `REST_DIRECT`, and `PROVIDER_REPO`).
- `scripts/validate-manifest.mjs` — Zero-dependency validator enforcing `<= 64 KB`, public HTTPS URLs, private/CGNAT IP rejection, tracker host checks, and forbidden executable extension rejection.
- `scripts/generate-registry.mjs` — Scans `addons/*/manifest.json` and updates `addons/index.json`.
- `server.js` — Local preview and JSON server (`npm run dev` on port `3000`).
- `AGENT.md` — Addon contract and security rules for contributors.

## Adding a New Addon

1. Create `addons/<your-addon>/manifest.json` following `schemas/addon-manifest.schema.json`.
2. Run validation and regenerate the static registry index:
   ```bash
   npm run build
   ```
3. Push to GitHub — the website (`index.html`) will list, search, validate, copy, and download it automatically.
