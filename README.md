# Aperture Addons

Standalone, GitHub-hostable declarative JSON manifests for **Aperture** (`com.aperture.app`).

## Contents

- `addons/anipm/manifest.json` — Official Ani.pm Partner REST API & Embed Player SDK addon (`pm.ani.official`).
- `schemas/addon-manifest.schema.json` — JSON Schema (`1.0`) for all declarative Aperture addons.
- `scripts/validate-manifest.mjs` — Zero-dependency validator enforcing size, HTTPS, safety parameter, and non-executable manifest rules.
- `AGENT.md` — Addon architecture contract and WebView sandbox rules for contributors and automation.

## Raw Manifest URL (Ani.pm)

```text
https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/anipm/manifest.json
```

## Validate Manifests

```bash
node scripts/validate-manifest.mjs
```

## Next Steps for Android Integration (`com.aperture.app`)

The main Aperture Android codebase is not in this repository, and `ani.pm` returns a Cloudflare HTTP 403 challenge to automated cloud requests. To generate exact Kotlin DTOs, `RestEmbedAddonProvider`, `EmbedPlayerView`, and unit tests without guessing any field names:

1. Capture live outputs from a normal network/browser:
   ```bash
   curl -i "https://ani.pm/api/partner/v1/titles?q=frieren&limit=5"
   curl -i "https://ani.pm/api/partner/v1/series/154587"
   curl -i "https://ani.pm/api/partner/v1/lookup?mal=52991,21"
   curl -i "https://ani.pm/embed/sdk/v1.js"
   ```
2. Open the main `Aperture` Android project alongside those responses so the addon loader, DTOs, `EmbedPlayerView`, `TrackerBlocker` allowlist, and Gradle unit tests match your real codebase.
