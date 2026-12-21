# AGENT.md — Aperture Declarative Addon Contract

This repository (`Ayush9942/Aperture-addons-`) hosts **standalone, declarative JSON addon manifests** for the Android app **Aperture** (`com.aperture.app`). The main Android app source lives in a separate repository.

## Non-Negotiable Rules

1. **Zero Arbitrary Code Execution**: Addons are pure declarative JSON manifests only. Never include, reference, or load `.dex`, `.jar`, `.apk`, `.so`, or arbitrary remote code execution hooks.
2. **Zero Scraping / Official APIs Only**: Do not scrape HTML, extract hidden stream URLs, or bypass embed protections or bot challenges. Use only official documented REST APIs and Embed SDKs.
3. **Manifest Limits & Validation**:
   - File size must be `<= 64 KB` (`65536` bytes).
   - All URLs (`baseUrl`, `sdkUrl`, `pageUrlTemplate`, `allowedNavigationOrigins`, and the manifest install URL itself) must use `https://`.
   - Reject loopback, private, and link-local hosts (`localhost`, `127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
   - Run manifest URLs and all runtime requests through `TrackerBlocker` / `TrackerBlockInterceptor`.
   - Do not modify `signingConfigs`, `debug.keystore`, `.github/workflows/build.yml`, or `InstallationTracker` in the Android app.
4. **Content Safety Enforcement**:
   - Every addon manifest must declare `safetyParam` (e.g., `{ "query": "adult", "safeValue": "0" }`).
   - Whenever Aperture's `prefs.allowNsfwContent` is `false`, `RestEmbedAddonProvider` must unconditionally inject that query parameter on catalog, search, details, and lookup requests.
5. **Embed Player WebView Sandbox (`EmbedPlayerView`)**:
   - `allowFileAccess = false`
   - `allowContentAccess = false`
   - `javaScriptCanOpenWindowsAutomatically = false`
   - `setSupportMultipleWindows(false)`
   - Enforce an explicit origin allowlist in both `shouldOverrideUrlLoading` and `shouldInterceptRequest`, and pass every URL through `TrackerBlocker.isBlockedUrl(...)`.
   - Scope any JavaScript / `postMessage` bridge strictly to the manifest's `postMessageNamespace` (for Ani.pm: `ns: "anipm.player"`).
   - Disable offline downloads when `supportsDirectDownload` is `false`.
   - Leave ExoPlayer untouched for direct-stream providers.
6. **Do Not Guess Live Schemas**:
   - Always inspect real API JSON responses and SDK source/docs before defining Kotlin DTOs or bridge control payloads in the Android app.
   - All endpoint schemas follow `schemas/addon-manifest.schema.json`.
   - Run `node scripts/validate-manifest.mjs` after adding or editing any manifest under `addons/`.

## Required Manifest Fields (`schemaVersion: "1.0"`)

| Field | Rule |
|---|---|
| `id` | Reverse-DNS lowercase identifier (e.g. `pm.ani.official`) |
| `name` | Human-readable display name |
| `version` | Semantic version (`X.Y.Z`) |
| `type` | `REST_EMBED` or `REST_DIRECT` |
| `baseUrl` | HTTPS base URL (no trailing whitespace) |
| `capabilities` | Non-empty unique array (`search`, `catalog`, `details`, `episodes`, `lookup_mal`, `embed_player`, `direct_stream`, `subtitles`) |
| `safetyParam` | `{ "query": "<param>", "safeValue": "<value>" }` |
| `endpoints` | Read-only `GET` templates (`search`, `details`, optional `catalog`/`lookupMal`) + optional `embed` block |
| `supportsDirectDownload` | Boolean (`false` for embed-only providers) |

## Ani.pm (`pm.ani.official`) Notes

- Manifest path: `addons/anipm/manifest.json`
- Partner REST API base: `https://ani.pm/api/partner/v1` (read-only, no auth required)
- Version header: `X-AniPM-API-Version`
- Error JSON envelope: `{ "error": { "code", "message" } }`
- Safety param: `adult=0` when `allowNsfwContent == false`
- Embed SDK: `https://ani.pm/embed/sdk/v1.js` (`new AniPM.Player(container, { anime, episode })`, `postMessage` namespace `anipm.player`)
- Pending verification: `mediaCdnAllowlistVerified` is `false` and `pageUrlTemplate` is `null` until real API responses, CDN origins, and SDK options are captured from a network not blocked by Cloudflare.
