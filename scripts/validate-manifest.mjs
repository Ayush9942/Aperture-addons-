import fs from 'node:fs';
import path from 'node:path';

const MAX_MANIFEST_BYTES = 64 * 1024;
const ALLOWED_TYPES = new Set(['REST_EMBED', 'REST_DIRECT', 'PROVIDER_REPO']);
const ALLOWED_TOP_LEVEL = new Set([
  'id',
  'name',
  'version',
  'description',
  'type',
  'ecosystem',
  'baseUrl',
  'websiteUrl',
  'logoUrl',
  'capabilities',
  'types',
  'catalogs',
  'contentType',
  'providers',
  'safetyParam',
  'endpoints',
  'requestHeaders',
  'playHeaders',
  'streamHeaders',
  'defaultReferer',
  'defaultOrigin',
  'detailPathParam',
  'appendHostParam',
  'skipTimings',
  'allowedEmbedHosts',
  'supportsDirectDownload',
  'isNsfw',
]);
const ALLOWED_ENDPOINTS = new Set([
  'homePath',
  'searchPath',
  'detailPath',
  'streamPath',
  'lookupPath',
  'embedSdkUrl',
  'embedPageTemplate',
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
const TRACKER_LABELS = new Set(['ads', 'adserver', 'analytics', 'telemetry', 'track', 'tracking', 'pixel']);
const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

function isDisallowedHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '[::1]') return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^0\./.test(host)) return true;
  const match172 = /^172\.(\d{1,3})\./.exec(host);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  const match100 = /^100\.(\d{1,3})\./.exec(host);
  if (match100) {
    const second = Number(match100[1]);
    if (second >= 64 && second <= 127) return true;
  }
  if (/^(fc|fd|fe80:)/i.test(host.replace(/^\[|\]$/g, ''))) return true;
  return false;
}

function isTrackerHost(hostname) {
  const host = hostname.toLowerCase();
  if (TRACKER_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) return true;
  return host.split('.').some((label) => TRACKER_LABELS.has(label));
}

function validateHttpsUrl(label, value, errors) {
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
  if (isDisallowedHost(parsed.hostname)) {
    errors.push(`${label} must not target loopback, private, link-local, or CGNAT hosts: ${parsed.hostname}`);
  }
  if (isTrackerHost(parsed.hostname)) {
    errors.push(`${label} targets a blocked tracker host: ${parsed.hostname}`);
  }
  if (FORBIDDEN_EXTENSIONS.test(parsed.pathname)) {
    errors.push(`${label} references a forbidden executable extension: ${parsed.pathname}`);
  }
}

function validateBareEmbedHost(label, value, errors) {
  if (typeof value !== 'string' || !HOSTNAME_RE.test(value)) {
    errors.push(`${label} must be a lowercase bare hostname (no scheme/path): ${value}`);
    return;
  }
  if (isDisallowedHost(value)) {
    errors.push(`${label} must not target loopback, private, link-local, or CGNAT hosts: ${value}`);
  }
  if (isTrackerHost(value)) {
    errors.push(`${label} targets a blocked tracker host: ${value}`);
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
    if (typeof data.id !== 'string' || !/^[A-Za-z0-9._-]{3,80}$/.test(data.id)) {
      errors.push('id must be 3-80 chars containing letters, digits, ".", "_", or "-"');
    }
    if (typeof data.name !== 'string' || data.name.trim().length < 1 || data.name.length > 80) {
      errors.push('name must be 1-80 characters');
    }
    if (data.version !== undefined && (typeof data.version !== 'string' || data.version.trim().length === 0 || data.version.length > 40)) {
      errors.push('version must be 1-40 characters');
    }
    if (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 240)) {
      errors.push('description must be at most 240 characters');
    }
    if (!ALLOWED_TYPES.has(data.type)) {
      errors.push(`type must be one of: ${[...ALLOWED_TYPES].join(', ')}`);
    }
    validateHttpsUrl('baseUrl', data.baseUrl, errors);

    if (data.capabilities !== undefined) {
      if (!Array.isArray(data.capabilities)) {
        errors.push('capabilities must be an array of strings');
      } else {
        const seen = new Set();
        for (const cap of data.capabilities) {
          if (typeof cap !== 'string' || cap.trim().length === 0) {
            errors.push('capabilities entries must be non-empty strings');
          } else if (seen.has(cap)) {
            errors.push(`Duplicate capability: ${cap}`);
          } else {
            seen.add(cap);
          }
        }
      }
    }

    if (data.types !== undefined) {
      if (!Array.isArray(data.types) || data.types.some((t) => typeof t !== 'string' || !t.trim())) {
        errors.push('types must be an array of non-empty strings');
      }
    }

    if (data.contentType !== undefined) {
      if (typeof data.contentType !== 'string' || !data.contentType.trim() || data.contentType.length > 32) {
        errors.push('contentType must be a non-empty string (max 32 chars)');
      }
    }

    if (data.catalogs !== undefined) {
      if (!Array.isArray(data.catalogs)) {
        errors.push('catalogs must be an array of objects');
      } else {
        for (const cat of data.catalogs) {
          if (
            !cat ||
            typeof cat !== 'object' ||
            Array.isArray(cat) ||
            typeof cat.type !== 'string' || !cat.type.trim() ||
            typeof cat.id !== 'string' || !cat.id.trim() ||
            typeof cat.name !== 'string' || !cat.name.trim()
          ) {
            errors.push('catalogs entries must define non-empty string type, id, and name');
          }
        }
      }
    }

    if (data.safetyParam !== undefined && data.safetyParam !== null) {
      if (
        typeof data.safetyParam !== 'object' ||
        typeof data.safetyParam.query !== 'string' ||
        !data.safetyParam.query.trim() ||
        typeof data.safetyParam.safeValue !== 'string' ||
        !data.safetyParam.safeValue.trim()
      ) {
        errors.push('safetyParam must define non-empty query and safeValue strings');
      }
    }

    if (data.supportsDirectDownload !== undefined && typeof data.supportsDirectDownload !== 'boolean') {
      errors.push('supportsDirectDownload must be a boolean');
    }
    if (data.appendHostParam !== undefined && typeof data.appendHostParam !== 'boolean') {
      errors.push('appendHostParam must be a boolean');
    }
    if (data.detailPathParam !== undefined && (typeof data.detailPathParam !== 'string' || !data.detailPathParam.trim() || data.detailPathParam.length > 64)) {
      errors.push('detailPathParam must be a non-empty string (max 64 chars)');
    }
    for (const key of ['defaultReferer', 'defaultOrigin']) {
      const value = data[key];
      if (value !== undefined && value !== null && value !== '') {
        validateHttpsUrl(key, value, errors);
      }
    }
    for (const mapKey of ['requestHeaders', 'playHeaders', 'streamHeaders']) {
      const hdrs = data[mapKey];
      if (hdrs === undefined || hdrs === null) continue;
      if (typeof hdrs !== 'object' || Array.isArray(hdrs)) {
        errors.push(`${mapKey} must be an object mapping header names to string values`);
        continue;
      }
      for (const [k, v] of Object.entries(hdrs)) {
        if (!k || typeof k !== 'string') errors.push(`${mapKey} has an empty header name`);
        if (typeof v !== 'string') {
          errors.push(`${mapKey}.${k} must be a string`);
        } else if ((k.toLowerCase() === 'referer' || k.toLowerCase() === 'origin') && v !== '') {
          // Allow {placeholder} templates inside Referer/Origin values.
          validateHttpsUrl(`${mapKey}.${k}`, v.replace(/\{[A-Za-z0-9_]+\}/g, 'sample'), errors);
        }
      }
    }

    if (data.logoUrl !== undefined && data.logoUrl !== null && data.logoUrl !== '') {
      validateHttpsUrl('logoUrl', data.logoUrl, errors);
    }
    if (data.websiteUrl !== undefined && data.websiteUrl !== null && data.websiteUrl !== '') {
      validateHttpsUrl('websiteUrl', data.websiteUrl, errors);
    }
    if (data.skipTimings !== undefined && data.skipTimings !== null) {
      const validateSkipConfig = (label, cfg) => {
        if (typeof cfg !== 'object' || Array.isArray(cfg)) {
          errors.push(`${label} must be an object`);
          return;
        }
        if (typeof cfg.provider !== 'string' || !cfg.provider.trim()) {
          errors.push(`${label}.provider is required`);
        }
        validateHttpsUrl(`${label}.baseUrl`, cfg.baseUrl, errors);
        if (typeof cfg.pathTemplate !== 'string' || !cfg.pathTemplate.startsWith('/')) {
          errors.push(`${label}.pathTemplate must start with "/"`);
        }
        if (cfg.moviePathTemplate !== undefined && (typeof cfg.moviePathTemplate !== 'string' || !cfg.moviePathTemplate.startsWith('/'))) {
          errors.push(`${label}.moviePathTemplate must start with "/"`);
        }
      };
      validateSkipConfig('skipTimings', data.skipTimings);
      if (data.skipTimings.fallback !== undefined && data.skipTimings.fallback !== null) {
        validateSkipConfig('skipTimings.fallback', data.skipTimings.fallback);
      }
    }
    if (data.isNsfw !== undefined && typeof data.isNsfw !== 'boolean') {
      errors.push('isNsfw must be a boolean');
    }

    if (data.type === 'PROVIDER_REPO') {
      if (!Array.isArray(data.providers) || data.providers.length === 0) {
        errors.push('PROVIDER_REPO manifests must include a non-empty providers array');
      } else {
        for (const p of data.providers) {
          if (!p || typeof p !== 'object') {
            errors.push('providers[] entries must be objects');
            continue;
          }
          if (typeof p.id !== 'string' || !p.id.trim()) errors.push('providers[].id is required');
          if (typeof p.name !== 'string' || !p.name.trim()) errors.push('providers[].name is required');
          if (p.url) validateHttpsUrl(`providers[${p.id || '?'}].url`, p.url, errors);
          if (p.logo) validateHttpsUrl(`providers[${p.id || '?'}].logo`, p.logo, errors);
        }
      }
    }

    const endpoints = data.endpoints;
    if (data.type !== 'PROVIDER_REPO') {
      if (!endpoints || typeof endpoints !== 'object' || Array.isArray(endpoints)) {
        errors.push('endpoints object is required');
      } else {
        for (const key of Object.keys(endpoints)) {
          if (!ALLOWED_ENDPOINTS.has(key)) errors.push(`Unexpected endpoints field: ${key}`);
        }
        for (const key of ['homePath', 'searchPath', 'detailPath', 'streamPath', 'lookupPath']) {
          const value = endpoints[key];
          if (value !== undefined && (typeof value !== 'string' || (value !== '' && !value.startsWith('/')))) {
            errors.push(`endpoints.${key} must start with "/" when provided`);
          }
        }
        for (const key of ['embedSdkUrl', 'embedPageTemplate']) {
          const value = endpoints[key];
          if (value !== undefined && value !== null && value !== '') {
            validateHttpsUrl(`endpoints.${key}`, value, errors);
          }
        }
      }
    } else if (endpoints && typeof endpoints === 'object' && !Array.isArray(endpoints)) {
      for (const key of Object.keys(endpoints)) {
        if (!ALLOWED_ENDPOINTS.has(key)) errors.push(`Unexpected endpoints field: ${key}`);
      }
    }

    if (data.allowedEmbedHosts !== undefined) {
      if (!Array.isArray(data.allowedEmbedHosts)) {
        errors.push('allowedEmbedHosts must be an array of hostnames');
      } else {
        const seen = new Set();
        for (const host of data.allowedEmbedHosts) {
          validateBareEmbedHost('allowedEmbedHosts[]', host, errors);
          if (seen.has(host)) errors.push(`Duplicate host in allowedEmbedHosts: ${host}`);
          seen.add(host);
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
