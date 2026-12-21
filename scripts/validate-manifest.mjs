import fs from 'node:fs';
import path from 'node:path';

const MAX_MANIFEST_BYTES = 64 * 1024;
const ALLOWED_TYPES = new Set(['REST_EMBED', 'REST_DIRECT']);
const ALLOWED_CAPABILITIES = new Set([
  'search',
  'catalog',
  'details',
  'episodes',
  'lookup_mal',
  'embed_player',
  'direct_stream',
  'subtitles',
]);
const ALLOWED_TOP_LEVEL = new Set([
  'schemaVersion',
  'id',
  'name',
  'version',
  'type',
  'description',
  'baseUrl',
  'capabilities',
  'safetyParam',
  'auth',
  'headers',
  'errorFormat',
  'endpoints',
  'sourceBadge',
  'supportsDirectDownload',
  'downloadDisabledReason',
]);
const FORBIDDEN_EXTENSIONS = /\.(dex|jar|apk|so|exe|dll|sh|bat)$/i;
const TRACKER_HOST_SUFFIXES = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'google-analytics.com',
  'googletagmanager.com',
  'facebook.net',
  'popads.net',
  'propellerads.com',
  'adsterra.com',
];

function isPrivateOrLoopbackHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  const match172 = /^172\.(\d{1,3})\./.exec(host);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function validateHttpsUrl(label, value, errors, requireOriginOnly = false) {
  if (typeof value !== 'string') {
    errors.push(`${label} must be a string`);
    return;
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    errors.push(`${label} is not a valid URL: ${value}`);
    return;
  }
  if (parsed.protocol !== 'https:') {
    errors.push(`${label} must use https:// (got ${parsed.protocol})`);
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    errors.push(`${label} must not target loopback or private hosts: ${parsed.hostname}`);
  }
  if (TRACKER_HOST_SUFFIXES.some((s) => parsed.hostname === s || parsed.hostname.endsWith(`.${s}`))) {
    errors.push(`${label} targets a blocked tracker host: ${parsed.hostname}`);
  }
  if (FORBIDDEN_EXTENSIONS.test(parsed.pathname)) {
    errors.push(`${label} references a forbidden executable extension: ${parsed.pathname}`);
  }
  if (requireOriginOnly && (parsed.pathname !== '/' || parsed.search || parsed.hash)) {
    errors.push(`${label} must be an origin only (no path, query, or fragment): ${value}`);
  }
}

function findManifestFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...findManifestFiles(full));
    else if (entry.name === 'manifest.json') results.push(full);
  }
  return results;
}

const manifests = findManifestFiles(path.resolve('addons'));
if (manifests.length === 0) {
  console.error('No manifest.json files found under addons/');
  process.exit(1);
}

let failed = false;
for (const file of manifests) {
  const errors = [];
  const raw = fs.readFileSync(file);
  if (raw.length > MAX_MANIFEST_BYTES) {
    errors.push(`Manifest exceeds 64 KB limit (${raw.length} bytes)`);
  }

  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    errors.push(`Invalid JSON: ${err.message}`);
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of Object.keys(data)) {
      if (!ALLOWED_TOP_LEVEL.has(key)) errors.push(`Unexpected top-level field: ${key}`);
    }
    if (data.schemaVersion !== '1.0') errors.push('schemaVersion must be "1.0"');
    if (typeof data.id !== 'string' || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(data.id)) {
      errors.push('id must be lowercase reverse-DNS (e.g., pm.ani.official)');
    }
    if (typeof data.name !== 'string' || data.name.trim().length === 0) {
      errors.push('name must be a non-empty string');
    }
    if (typeof data.version !== 'string' || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(data.version)) {
      errors.push('version must follow semver (X.Y.Z)');
    }
    if (!ALLOWED_TYPES.has(data.type)) {
      errors.push(`type must be one of: ${[...ALLOWED_TYPES].join(', ')}`);
    }
    validateHttpsUrl('baseUrl', data.baseUrl, errors);

    if (!Array.isArray(data.capabilities) || data.capabilities.length === 0) {
      errors.push('capabilities must be a non-empty array');
    } else {
      const seen = new Set();
      for (const cap of data.capabilities) {
        if (!ALLOWED_CAPABILITIES.has(cap)) errors.push(`Unknown capability: ${cap}`);
        if (seen.has(cap)) errors.push(`Duplicate capability: ${cap}`);
        seen.add(cap);
      }
    }

    if (
      !data.safetyParam ||
      typeof data.safetyParam.query !== 'string' ||
      !data.safetyParam.query.trim() ||
      typeof data.safetyParam.safeValue !== 'string' ||
      !data.safetyParam.safeValue.trim()
    ) {
      errors.push('safetyParam must define non-empty query and safeValue strings');
    }

    if (typeof data.supportsDirectDownload !== 'boolean') {
      errors.push('supportsDirectDownload must be a boolean');
    }

    const endpoints = data.endpoints;
    if (!endpoints || typeof endpoints !== 'object') {
      errors.push('endpoints object is required');
    } else {
      for (const key of ['search', 'catalog', 'details', 'lookupMal']) {
        const ep = endpoints[key];
        if (!ep) {
          if (key === 'search' || key === 'details') errors.push(`endpoints.${key} is required`);
          continue;
        }
        if (ep.method !== 'GET') errors.push(`endpoints.${key}.method must be "GET"`);
        if (typeof ep.path !== 'string' || !ep.path.startsWith('/')) {
          errors.push(`endpoints.${key}.path must start with "/"`);
        }
      }
      if (endpoints.embed) {
        validateHttpsUrl('endpoints.embed.sdkUrl', endpoints.embed.sdkUrl, errors);
        if (typeof endpoints.embed.postMessageNamespace !== 'string' || !endpoints.embed.postMessageNamespace.trim()) {
          errors.push('endpoints.embed.postMessageNamespace must be non-empty');
        }
        if (!Array.isArray(endpoints.embed.allowedNavigationOrigins) || endpoints.embed.allowedNavigationOrigins.length === 0) {
          errors.push('endpoints.embed.allowedNavigationOrigins must be a non-empty array');
        } else {
          for (const origin of endpoints.embed.allowedNavigationOrigins) {
            validateHttpsUrl('endpoints.embed.allowedNavigationOrigins[]', origin, errors, true);
          }
        }
        if (endpoints.embed.pageUrlTemplate !== null && endpoints.embed.pageUrlTemplate !== undefined) {
          validateHttpsUrl('endpoints.embed.pageUrlTemplate', endpoints.embed.pageUrlTemplate, errors);
        }
      }
    }
  } else if (data !== undefined) {
    errors.push('Manifest root must be a JSON object');
  }

  if (errors.length > 0) {
    failed = true;
    console.error(`FAIL ${path.relative(process.cwd(), file)}:`);
    for (const err of errors) console.error(`  - ${err}`);
  } else {
    console.log(`PASS ${path.relative(process.cwd(), file)} (${raw.length} bytes)`);
  }
}

if (failed) process.exit(1);
