# Aperture Addons

Multi-addon repository hosting standalone, declarative JSON manifests for **Aperture** (`com.aperture.app`).

## Contents

- `index.html` — Static multi-addon catalog website (search, type filter, one-click copy URL/JSON, download, and validator). Works on GitHub Pages with zero build step or locally via `npm run dev`.
- `addons/<slug>/manifest.json` — Individual addon manifests (e.g. `addons/anipm/manifest.json`).
- `addons/index.json` — Auto-generated registry index read by `index.html` on static hosts.
- `schemas/addon-manifest.schema.json` — JSON Schema matching Aperture's `data/addon/AddonModels.kt` contract.
- `scripts/validate-manifest.mjs` — Zero-dependency validator enforcing `<= 64 KB`, public HTTPS URLs, private/CGNAT IP rejection, tracker host checks, and declarative-only rules.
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
