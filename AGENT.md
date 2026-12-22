# AGENT.md — Aperture Declarative Addon Contract

This repository (`Ayush9942/Aperture-addons-`) hosts **standalone, declarative JSON addon manifests** for **Aperture** (`com.aperture.app`). The main Android app source lives in a separate repository; never commit addon manifests inside the main Aperture repo.

## Aperture App Storage & Existing Architecture

- **Storage**: Dedicated DataStore `"aperture_addons"` (`stringPreferencesKey("installed_addons_json")`). Room stays at **version 4** (`aperture.db`) — do NOT add a v4→v5 migration.
- **Core App Files** (already present in Aperture):
  - `data/addon/AddonModels.kt`, `AddonRepository.kt`, `RestEmbedAddonClient.kt`
  - `EmbedPlayerScreen.kt` on route `embed_player` (via `PlaybackSessionHolder.currentEmbedPayload`)
  - `AddonsSection.kt` in Settings above Playback Providers
  - R8 keep rules for `com.aperture.app.data.addon.**` (`android.enableR8.fullMode=true`)
- **Still pending in Aperture**: Wiring `SearchViewModel` and `DetailsScreen` to auto-surface addon catalog items.

## Manifest Schema (Exact Match to `AddonModels.kt`)

All manifests must pass `schemas/addon-manifest.schema.json` and `node scripts/validate-manifest.mjs`:

| Field | Rule |
|---|---|
| `id` | 3–80 chars: letters, digits, `.`, `_`, `-` |
| `name` | 1–80 chars |
| `version` | String (default `"1.0.0"`) |
| `description` | String (default `""`, max 240 chars) |
| `type` | `"REST_EMBED"` or `"REST_DIRECT"` |
| `baseUrl` | Public HTTPS URL (rejects `http`, `localhost`, private/link-local/CGNAT IPs, and `TrackerBlocker` hosts) |
| `capabilities` | List of strings (e.g. `["search", "detail", "lookup", "embed_playback"]`) |
| `safetyParam` | Optional `{ "query": "adult", "safeValue": "0" }` (appended whenever `allowNsfwContent == false`) |
| `endpoints` | `{ searchPath, detailPath, lookupPath, embedSdkUrl, embedPageTemplate }` |
| `allowedEmbedHosts` | Bare lowercase hostnames (exact or subdomain HTTPS match only) |
| `supportsDirectDownload` | Boolean (default `false`) |

## Non-Negotiable Security Rules

1. **Pure declarative JSON only**: No `.dex`, `.jar`, `.apk`, `.so`, or arbitrary runtime code loading.
2. **Manifest size cap**: `<= 64 KB` (`65536` bytes), bounded stream read in `AddonRepository.kt`.
3. **Zero scraping**: Use only official documented Partner REST APIs and Embed SDKs.
4. **Tracker & network protection**: `RestEmbedAddonClient` uses the singleton `OkHttpClient` (inherits `TrackerBlockInterceptor`, `DNT: 1`, `Sec-GPC: 1`). `ani.pm` and `anipm.pk` are allowed; tracker subdomains (e.g. `ads.ani.pm`) are blocked.
5. **Embed WebView sandbox** (`EmbedPlayerScreen.kt`):
   - `allowFileAccess = false`, `allowContentAccess = false`, `javaScriptCanOpenWindowsAutomatically = false`, `setSupportMultipleWindows(false)`, `mixedContentMode = MIXED_CONTENT_NEVER_ALLOW`, `databaseEnabled = false`.
   - `shouldOverrideUrlLoading` enforces `AddonValidator.isHostAllowedForEmbed(url, allowedEmbedHosts)`.
   - `shouldInterceptRequest` blocks any URL matching `TrackerBlocker.isBlockedUrl(url)` with an empty HTTP 403 response.
   - Escape SDK parameters via `JSONObject.quote(...)` and leave ExoPlayer untouched for direct-stream providers.
6. **Do not modify**: `signingConfigs`, `debug.keystore`, `.github/workflows/build.yml`, or `InstallationTracker` in the Android app.

## Versioning Rule

- All addons start at version `"1.1"`.
- Every time any addon is modified (`manifest.json` or `provider.js`), increment its `version` by `+0.1` (e.g., `1.1` → `1.2` → `1.3`) in both `manifest.json` and `provider.js` (when present), then rebuild `addons/index.json` with `npm run build`.

## Ani.pm (`pm.ani.official`) Status

- Manifest path: `addons/anipm/manifest.json`
- Partner REST API base: `https://ani.pm/api/partner/v1`
- Embed SDK: `https://ani.pm/embed/sdk/v1.js`
- `allowedEmbedHosts`: `["ani.pm", "anipm.pk"]` (do NOT add unverified CDN hosts until confirmed from real DevTools network captures)
- `embedPageTemplate`: `""` (empty until confirmed from live Ani.pm docs or browser network captures)
