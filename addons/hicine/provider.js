/**
 * Hicine provider — metadata & catalog scraper for https://hicine.one/
 *
 * Pure JavaScript. No DOM, no dependencies, no headless browser.
 * Works against the server-rendered HTML and the public /hapi JSON endpoints.
 *
 * Two site-specific facts drive the whole design:
 *   1. Every catalog route is gated. Without `?from=hicine&verified=true`
 *      the site serves a static verification shell with zero content.
 *   2. Cards are server-rendered `<a class="pcard" href=".../title/<id>">`.
 *      No JS execution is required to read them.
 *
 * @module provider
 */

'use strict';

/* ------------------------------------------------------------------ *
 * Configuration
 * ------------------------------------------------------------------ */

const DEFAULTS = {
  /** Source domain. Override to track mirrors (hicine.bar, hicine.lol, ...). */
  baseUrl: 'https://hicine.one',
  /** Per-request timeout in ms. */
  timeout: 15000,
  /** Extra attempts after the first failure. */
  retries: 2,
  /** Backoff base in ms (exponential, capped). */
  backoff: 400,
  /** Minimum spacing between requests in ms (politeness / rate limit). */
  minInterval: 250,
  /** Cache TTL in ms. */
  cacheTtl: 5 * 60 * 1000,
  /** Cache entry cap before oldest eviction. */
  cacheMax: 200,
  /** Query params the gate requires on every catalog request. */
  gateParams: { from: 'hicine', verified: 'true' },
  /** Sent with every request; the JSON API 403s without a same-origin referer. */
  headers: {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
      'Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  },
  /** Page size used by the site. */
  pageSize: 28,
};

const config = { ...DEFAULTS, headers: { ...DEFAULTS.headers } };

/** Apply overrides at runtime. */
function configure(options = {}) {
  if (options.baseUrl) config.baseUrl = String(options.baseUrl).replace(/\/+$/, '');
  for (const key of ['timeout', 'retries', 'backoff', 'minInterval', 'cacheTtl', 'cacheMax']) {
    if (Number.isFinite(options[key])) config[key] = options[key];
  }
  if (options.headers) config.headers = { ...config.headers, ...options.headers };
  if (options.gateParams) config.gateParams = { ...config.gateParams, ...options.gateParams };
  cache.clear();
}

/* ------------------------------------------------------------------ *
 * Errors
 * ------------------------------------------------------------------ */

class ProviderError extends Error {
  /**
   * @param {string} code  Stable machine code.
   * @param {string} message Human readable.
   * @param {object} [meta] Extra context (url, status).
   */
  constructor(code, message, meta = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    Object.assign(this, meta);
  }
}

const CODES = {
  INVALID_URL: 'INVALID_URL',
  NOT_FOUND: 'NOT_FOUND',
  TIMEOUT: 'TIMEOUT',
  NETWORK: 'NETWORK',
  HTTP: 'HTTP',
  RATE_LIMITED: 'RATE_LIMITED',
  GATE: 'GATE',
  PARSE: 'PARSE',
};

/* ------------------------------------------------------------------ *
 * Cache (TTL + LRU-ish eviction)
 * ------------------------------------------------------------------ */

const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  // Refresh recency.
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function cacheSet(key, value) {
  if (cache.size >= config.cacheMax) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + config.cacheTtl });
}

/* ------------------------------------------------------------------ *
 * Rate limiter — serialises requests to at least minInterval apart
 * ------------------------------------------------------------------ */

let queueTail = Promise.resolve();
let lastStarted = 0;

function schedule(task) {
  const run = queueTail.then(async () => {
    const wait = config.minInterval - (Date.now() - lastStarted);
    if (wait > 0) await sleep(wait);
    lastStarted = Date.now();
    return task();
  });
  // Keep the chain alive even if a task rejects.
  queueTail = run.catch(() => {});
  return run;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */

/**
 * Build a URL with the gate params merged in.
 * @param {string} path Path or absolute URL.
 * @param {object} [params]
 * @returns {string}
 */
function buildUrl(path, params = {}) {
  const url = new URL(path, config.baseUrl + '/');
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  for (const [key, value] of Object.entries(config.gateParams)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

/**
 * GET with timeout, retry/backoff, gate-param injection and caching.
 * @param {string} path
 * @param {{params?: object, json?: boolean, cache?: boolean, referer?: string}} [opts]
 * @returns {Promise<string|object>}
 */
async function request(path, opts = {}) {
  const url = buildUrl(path, opts.params);
  const useCache = opts.cache !== false;
  const cacheKey = `${opts.json ? 'json' : 'html'}:${url}`;

  if (useCache) {
    const hit = cacheGet(cacheKey);
    if (hit !== null) return hit;
  }

  let lastError;

  for (let attempt = 0; attempt <= config.retries; attempt += 1) {
    if (attempt > 0) {
      await sleep(Math.min(config.backoff * 2 ** (attempt - 1), 4000));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeout);

    try {
      const response = await schedule(() =>
        fetch(url, {
          signal: controller.signal,
          redirect: 'follow',
          headers: {
            ...config.headers,
            Referer: opts.referer || `${config.baseUrl}/`,
          },
        }),
      );

      if (response.status === 429) {
        lastError = new ProviderError(CODES.RATE_LIMITED, `Rate limited on ${url}`, { url });
        continue;
      }
      if (response.status === 404) {
        throw new ProviderError(CODES.NOT_FOUND, `Not found: ${url}`, { url, status: 404 });
      }
      if (!response.ok) {
        lastError = new ProviderError(CODES.HTTP, `HTTP ${response.status} for ${url}`, {
          url,
          status: response.status,
        });
        // 4xx other than 429 will not improve on retry.
        if (response.status >= 400 && response.status < 500) break;
        continue;
      }

      const text = await response.text();
      const payload = opts.json ? parseJson(text, url) : text;
      if (useCache) cacheSet(cacheKey, payload);
      return payload;
    } catch (error) {
      if (error instanceof ProviderError && error.code === CODES.NOT_FOUND) throw error;
      lastError =
        error.name === 'AbortError'
          ? new ProviderError(CODES.TIMEOUT, `Timed out after ${config.timeout}ms: ${url}`, { url })
          : new ProviderError(CODES.NETWORK, `Network failure for ${url}: ${error.message}`, { url });
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new ProviderError(CODES.NETWORK, `Request failed: ${url}`, { url });
}

function parseJson(text, url) {
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError(CODES.PARSE, `Expected JSON from ${url}`, { url });
  }
}

/**
 * Fetch a catalog page, transparently stepping over the verification shell.
 * @param {string} path
 * @param {object} [opts]
 * @returns {Promise<string>}
 */
async function requestHtml(path, opts = {}) {
  const html = await request(path, opts);
  if (isGatePage(html)) {
    // The gate strips query params on some hops; retry once on the same path.
    const retried = await request(path, { ...opts, cache: false });
    if (isGatePage(retried)) {
      throw new ProviderError(CODES.GATE, `Verification shell served for ${path}`, { path });
    }
    return retried;
  }
  return html;
}

/** The gate shell is identifiable by its unlock button and SEO article. */
function isGatePage(html) {
  return (
    typeof html === 'string' &&
    html.includes('id="mainBtn"') &&
    html.includes('class="card-title"') &&
    !html.includes('class="pcard"')
  );
}

/* ------------------------------------------------------------------ *
 * URL helpers
 * ------------------------------------------------------------------ */

const TITLE_ID_RE = /^[0-9a-f]{8,32}$/i;
const TITLE_PATH_RE = /\/title\/([0-9a-f]{8,32})/i;

/**
 * Extract a title id from a URL, path or bare id.
 * @param {string} input
 * @returns {string}
 */
function extractTitleId(input) {
  const raw = String(input || '').trim();
  const match = raw.match(TITLE_PATH_RE) || (TITLE_ID_RE.test(raw) ? [raw, raw] : null);
  if (!match) {
    throw new ProviderError(CODES.INVALID_URL, `Not a Hicine title URL or id: ${input}`, { input });
  }
  return match[1].toLowerCase();
}

const titleUrl = (id) => `${config.baseUrl}/title/${id}`;
const absolute = (url) => (url ? new URL(url, config.baseUrl + '/').toString() : null);

/* ------------------------------------------------------------------ *
 * HTML primitives
 * ------------------------------------------------------------------ */

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  '#39': "'", '#x27': "'", '#34': '"', '#x22': '"',
};

function decodeEntities(value) {
  return String(value || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
    const key = name.toLowerCase();
    if (ENTITIES[key] !== undefined) return ENTITIES[key];
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
    return whole;
  });
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Read an attribute from an opening tag string. */
function attr(tag, name) {
  const match = String(tag || '').match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return match ? decodeEntities(match[1]) : null;
}

/** First capture of a pattern, or null. */
function pick(source, pattern) {
  const match = String(source || '').match(pattern);
  return match ? (match[1] ?? null) : null;
}

/** All non-empty trimmed matches of a pattern. */
function pickAll(source, pattern) {
  const out = [];
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  let match;
  while ((match = re.exec(String(source || ''))) !== null) {
    const value = (match[1] ?? '').trim();
    if (value) out.push(value);
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Vocabulary — parsed out of the `full` release string
 * ------------------------------------------------------------------ */

const LANGUAGES = [
  'Hindi', 'English', 'Punjabi', 'Tamil', 'Telugu', 'Korean', 'Bengali', 'Malayalam',
  'Marathi', 'Kannada', 'Gujarati', 'Chinese', 'Japanese', 'German', 'French',
  'Spanish', 'Indonesian', 'Hungarian', 'Russian', 'Arabic', 'Turkish', 'Thai',
];

const PLATFORMS = [
  'Netflix', 'NetFlix', 'PrimeVideo', 'Prime Video', 'AMZN', 'JioHotstar', 'Jio-Hotstar',
  'Hotstar', 'ZEE5', 'SonyLIV', 'SonyLiV', 'Apple TV', 'MX Player', 'Hoichoi', 'ULLU',
  'Voot', 'ALTBalaji', 'Kooku', 'Lionsgate', 'DS4K', 'Paramount+', 'Cine7',
];

const QUALITIES = [
  ['4K', /\b4K\b/i], ['1080p', /\b1080p\b/i], ['720p', /\b720p\b/i], ['480p', /\b480p\b/i],
];

const SOURCES = [
  'BluRay', 'Blu-Ray', 'WEB-DL', 'WeB-DL', 'WEBRip', 'HDRip', 'HDTC', 'TELESYNC',
  'DVDRip', 'PRE-DVD',
];

/**
 * Pull structured hints out of a raw release title.
 * @param {string} full
 */
function parseReleaseString(full) {
  const text = String(full || '');

  const year = Number(pick(text, /\((\d{4})\)/)) || null;
  const seasonRange = pick(text, /Season\s*(\d+(?:\s*[–\-]\s*\d+)?)/i);
  const episodeRange = pick(text, /\bE(?:p(?:isode)?)?\s*[-–]?\s*(\d+)\s*(?:-|to|–)\s*(\d+)/i);

  const languages = LANGUAGES.filter((language) =>
    new RegExp(`\\b${language.replace(/[+]/g, '\\+')}\\b`, 'i').test(text),
  );
  const platforms = PLATFORMS.filter((platform) =>
    new RegExp(platform.replace(/[+]/g, '\\+'), 'i').test(text),
  );
  const quality = QUALITIES.find(([, re]) => re.test(text))?.[0] || null;
  const source = SOURCES.find((candidate) => new RegExp(candidate, 'i').test(text)) || null;

  const dualAudio = /dual[\s-]?audio|multi[\s-]?audio/i.test(text);
  const dubbed = /\bdubbed\b/i.test(text);
  const subtitles = /\b(?:esub|esubs|subtitles)\b/i.test(text);
  const adult = /\[18\+\]|\b18\+\s*adult\b/i.test(text);
  const cam = /\b(?:HDTC|TELESYNC|CAM|HDRip)\b/i.test(text);

  return {
    year,
    seasonRange,
    episodeRange: episodeRange ? [Number(episodeRange[1]), Number(episodeRange[2])] : null,
    languages,
    platforms,
    quality,
    source,
    dualAudio,
    dubbed,
    subtitles,
    adult,
    cam,
  };
}

/** Cut the clean title out of a release string. */
function cleanTitle(full) {
  return String(full || '')
    .split(/\s+\((?:Season|\d{4})/i)[0]
    .split(/\s+\[/)[0]
    .replace(/\s*\((?:Season[^)]*)\)\s*$/i, '')
    .replace(/[\s\-–:|]+$/, '')
    .trim();
}

/* ------------------------------------------------------------------ *
 * Card parsing (verified markup)
 * ------------------------------------------------------------------ */

const ANCHOR_RE =
  /<a\b([^>]*href="[^"]*\/title\/[0-9a-f]{8,32}"[^>]*)>([\s\S]*?)<\/a>/gi;

const IMG_RE = /<img\b([^>]*)>/i;
const BADGE_RE = /<span\b[^>]*class="[^"]*\bbadge\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i;
const TITLE_DIV_RE = /<div\b[^>]*class="\bt\b"[^>]*>([\s\S]*?)<\/div>/i;
const META_DIV_RE = /<div\b[^>]*class="\bm\b"[^>]*>([\s\S]*?)<\/div>/i;

/**
 * Parse every card anchor in a document.
 * @param {string} html
 * @returns {object[]} Raw cards.
 */
function parseCards(html) {
  const cards = [];
  const source = String(html || '');
  ANCHOR_RE.lastIndex = 0;

  let match;
  while ((match = ANCHOR_RE.exec(source)) !== null) {
    const [whole, tagAttrs, inner] = match;

    const href = attr(tagAttrs, 'href');
    let id;
    try {
      id = extractTitleId(href);
    } catch {
      continue;
    }

    const imgTag = inner.match(IMG_RE);
    const imageAttrs = imgTag ? imgTag[1] : '';
    // Lazy-load guard: prefer a real source over a placeholder data URI.
    const poster =
      attr(imageAttrs, 'src') ||
      attr(imageAttrs, 'data-src') ||
      attr(imageAttrs, 'data-lazy-src') ||
      null;

    const full = attr(tagAttrs, 'title') || stripTags(inner);
    const badge = stripTags(pick(inner, BADGE_RE) || '');
    const titleDiv = stripTags(pick(inner, TITLE_DIV_RE) || '');
    const metaDiv = stripTags(pick(inner, META_DIV_RE) || '');

    const release = parseReleaseString(full);
    const kind =
      /series|anime/i.test(badge) || /\bseries\b/i.test(metaDiv) ? 'series' : 'movie';

    cards.push({
      id,
      url: titleUrl(id),
      title: titleDiv || cleanTitle(full) || null,
      full,
      poster: poster ? absolute(poster) : null,
      kind,
      year: release.year || Number(pick(metaDiv, /\b(\d{4})\b/)) || null,
      badge,
      metaLine: metaDiv,
      seasonRange: release.seasonRange,
      latest: /S\d+\s*E\d+/i.test(badge) ? badge.match(/S\d+\s*E\d+/i)[0] : null,
      release,
    });

    if (whole.length === 0) ANCHOR_RE.lastIndex += 1;
  }

  return cards;
}

/* ------------------------------------------------------------------ *
 * Item normalisation
 * ------------------------------------------------------------------ */

/**
 * Normalise a card or API item into the provider item shape.
 * @param {object} raw
 * @returns {object}
 */
function toItem(raw) {
  const full = raw.full || raw.title || '';
  const release = raw.release || parseReleaseString(full);
  const kind = raw.kind || (raw.season ? 'series' : 'movie');

  const seasonRange = raw.season || raw.seasonRange || null;
  const [seasonFrom, seasonTo] = parseSeasonRange(seasonRange);

  return {
    id: raw.id,
    url: raw.url || titleUrl(raw.id),
    title: raw.title || cleanTitle(full) || 'Untitled',
    altTitle: raw.altTitle || (full && full !== raw.title ? full : null),
    type: kind === 'series' ? 'series' : 'movie',
    poster: raw.poster ? absolute(raw.poster) : null,
    backdrop: raw.backdrop ? absolute(raw.backdrop) : null,
    year: raw.year || release.year || null,
    releaseDate: raw.releaseDate || null,
    description: raw.description || null,
    genres: raw.genres || [],
    languages: raw.languages || release.languages,
    platforms: raw.platforms || release.platforms,
    quality: raw.quality || release.quality,
    source: raw.source || release.source,
    rating: raw.rating ?? null,
    votes: raw.votes ?? null,
    cast: raw.cast || [],
    director: raw.director || null,
    imdb: raw.imdb || null,
    latest: raw.latest || null,
    seasonFrom,
    seasonTo,
    seasonLabel: seasonRange,
    flags: {
      adult: raw.adult ?? release.adult,
      dualAudio: release.dualAudio,
      dubbed: release.dubbed,
      subtitles: release.subtitles,
      cam: release.cam,
    },
  };
}

function parseSeasonRange(value) {
  if (!value) return [null, null];
  const match = String(value).match(/(\d+)(?:\s*[–\-]\s*(\d+))?/);
  if (!match) return [null, null];
  return [Number(match[1]), Number(match[2] || match[1])];
}

/* ------------------------------------------------------------------ *
 * Section parsing
 * ------------------------------------------------------------------ */

const SECTION_RE = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi;
const HEADING_RE = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i;

/**
 * Parse a home/browse document into labelled sections.
 * @param {string} html
 */
function parseSections(html) {
  const sections = [];
  const source = String(html || '');
  SECTION_RE.lastIndex = 0;

  let match;
  while ((match = SECTION_RE.exec(source)) !== null) {
    const [, tagAttrs, inner] = match;
    const items = parseCards(inner);
    if (items.length === 0) continue;

    const heading = stripTags(pick(inner, HEADING_RE) || '')
      .replace(/^[\s·]+/, '')
      .trim();

    sections.push({
      id: attr(tagAttrs, 'id') || slug(heading || `section-${sections.length}`),
      title: heading || 'Latest',
      items: items.map(toItem),
    });
  }

  return sections;
}

const slug = (value) =>
  String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';

/* ------------------------------------------------------------------ *
 * JSON-LD / meta extraction (detail pages)
 * ------------------------------------------------------------------ */

/**
 * Collect and flatten every JSON-LD block on the page.
 * @param {string} html
 * @returns {object[]}
 */
function parseJsonLd(html) {
  const blocks = pickAll(
    html,
    /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i,
  );
  const out = [];

  for (const block of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(block.trim());
    } catch {
      continue;
    }
    const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      out.push(node);
      if (Array.isArray(node['@graph'])) queue.push(...node['@graph']);
      if (node.mainEntity) queue.push(node.mainEntity);
    }
  }

  return out;
}

function jsonLdValue(nodes, keys) {
  for (const node of nodes) {
    for (const key of keys) {
      const value = node[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number') return String(value);
      if (Array.isArray(value)) {
        const names = value
          .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
          .filter(Boolean);
        if (names.length) return names.join(', ');
      }
      if (value && typeof value === 'object' && value.name) return String(value.name);
    }
  }
  return null;
}

function metaContent(html, key) {
  const tag = pick(html, new RegExp(`<meta\\b[^>]*(?:property|name)="${key}"[^>]*>`, 'i'));
  return tag ? attr(tag, 'content') : null;
}

/* ------------------------------------------------------------------ *
 * Label/value rows (provisional — several markup shapes supported)
 * ------------------------------------------------------------------ */

const LABELS = [
  'Genre', 'Genres', 'Language', 'Languages', 'Quality', 'Size', 'Year',
  'Rating', 'Cast', 'Starring', 'Director', 'Directed by', 'Release Date',
  'Released', 'Country', 'Runtime', 'Duration', 'Platform', 'Network',
];

/**
 * Read `Label: value` pairs from definition lists, table rows and
 * label/value class pairs.
 * @param {string} html
 * @returns {Record<string,string>}
 */
function parseLabelRows(html) {
  const out = {};
  const labelAlt = LABELS.map((label) => label.replace(/\s+/g, '\\s+')).join('|');

  const patterns = [
    new RegExp(`<dt\\b[^>]*>\\s*(${labelAlt})\\s*:?\\s*<\\/dt>\\s*<dd\\b[^>]*>([\\s\\S]*?)<\\/dd>`, 'gi'),
    new RegExp(`<th\\b[^>]*>\\s*(${labelAlt})\\s*:?\\s*<\\/th>\\s*<td\\b[^>]*>([\\s\\S]*?)<\\/td>`, 'gi'),
    new RegExp(`<span\\b[^>]*class="[^"]*\\blabel\\b[^"]*"[^>]*>\\s*(${labelAlt})\\s*:?\\s*<\\/span>\\s*<span\\b[^>]*>([\\s\\S]*?)<\\/span>`, 'gi'),
    new RegExp(`<(?:strong|b|em)\\b[^>]*>\\s*(${labelAlt})\\s*:?\\s*<\\/(?:strong|b|em)>\\s*([\\s\\S]{0,240}?)(?:<br|</p|</div|</li)`, 'gi'),
  ];

  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(html)) !== null) {
      const key = match[1].toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');
      const value = stripTags(match[2]);
      if (value && !out[key]) out[key] = value;
    }
  }

  return out;
}

function splitList(value) {
  if (!value) return [];
  return value
    .split(/\s*(?:,|\/|\||·|•)\s*/)
    .map((entry) => entry.trim())
    .filter((entry) => entry && entry.length <= 40);
}

/* ------------------------------------------------------------------ *
 * Title page parsing
 * ------------------------------------------------------------------ */

/**
 * Extract a full metadata record from a title page.
 * Layered: JSON-LD → og/meta → labelled rows → structural heuristics.
 * @param {string} html
 * @param {string} id
 */
function parseTitlePage(html, id) {
  const ld = parseJsonLd(html);
  const rows = parseLabelRows(html);

  const heading = stripTags(
    pick(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || '',
  ) || null;

  const full =
    heading ||
    metaContent(html, 'og:title') ||
    jsonLdValue(ld, ['name', 'headline']) ||
    null;

  const release = parseReleaseString(full);

  const poster =
    metaContent(html, 'og:image') ||
    jsonLdValue(ld, ['image']) ||
    pick(html, /<img\b[^>]*class="[^"]*\bposter\b[^"]*"[^>]*src="([^"]+)"/i) ||
    pick(html, /<img\b[^>]*src="(https:\/\/image\.tmdb\.org[^"]+)"/i) ||
    pick(html, /<img\b[^>]*src="(https:\/\/images\.metahub\.space[^"]+)"/i);

  const backdrop =
    pick(html, /<img\b[^>]*class="[^"]*\bbackdrop\b[^"]*"[^>]*src="([^"]+)"/i) ||
    pick(html, /<div\b[^>]*class="[^"]*\bhero\b[^"]*"[^>]*style="[^"]*url\(['"]?([^'")]+)/i) ||
    jsonLdValue(ld, ['thumbnailUrl']);

  const description =
    metaContent(html, 'og:description') ||
    jsonLdValue(ld, ['description']) ||
    pick(html, /<div\b[^>]*class="[^"]*\b(?:synopsis|plot|desc|overview)\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i) ||
    pick(html, /<p\b[^>]*class="[^"]*\b(?:synopsis|plot|desc|overview)\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);

  const ratingText =
    pick(html, /class="[^"]*\bstar\b[^"]*"[^>]*>\s*[★☆]?\s*([0-9]+(?:\.[0-9]+)?)/i) ||
    jsonLdValue(ld, ['ratingValue']) ||
    rows.rating ||
    null;

  const kindHint = (
    jsonLdValue(ld, ['@type']) ||
    rows.platform ||
    ''
  ).toLowerCase();

  const kind =
    /tvseries|tvshow|series/.test(kindHint) ||
    /series|anime|season/i.test(full || '') ||
    Boolean(pick(html, /\bSeason\s*\d+/i))
      ? 'series'
      : 'movie';

  const year =
    Number(pick(full || '', /\((\d{4})\)/)) ||
    Number(rows.year) ||
    Number((jsonLdValue(ld, ['datePublished']) || '').slice(0, 4)) ||
    release.year ||
    null;

  const genres = splitList(rows.genre || jsonLdValue(ld, ['genre']));

  const cast = splitList(rows.cast || rows.starring).concat(
    pickAll(html, /<a\b[^>]*href="[^"]*\/person\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i).map(stripTags),
  );

  const director = rows.director || null;

  const releaseDate =
    (jsonLdValue(ld, ['datePublished']) || '').slice(0, 10) ||
    rows.releaseDate ||
    rows.released ||
    null;

  return {
    id,
    url: titleUrl(id),
    title: full ? cleanTitle(full) : null,
    full,
    type: kind,
    poster: poster ? absolute(poster) : null,
    backdrop: backdrop ? absolute(backdrop) : null,
    description: description ? stripTags(description) : null,
    year,
    releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(releaseDate || '') ? releaseDate : null,
    genres: [...new Set(genres)].filter(Boolean),
    languages: splitList(rows.language).length
      ? splitList(rows.language)
      : release.languages,
    platforms: release.platforms,
    quality: rows.quality || release.quality,
    source: release.source,
    rating: ratingText ? Number(Number(ratingText).toFixed(1)) || null : null,
    cast: [...new Set(cast)].filter(Boolean),
    director,
    imdb: pick(html, /\b(tt\d{6,10})\b/) || null,
    seasonLabel: release.seasonRange,
    seasonFrom: parseSeasonRange(release.seasonRange)[0],
    seasonTo: parseSeasonRange(release.seasonRange)[1],
    flags: {
      adult: release.adult,
      dualAudio: release.dualAudio,
      dubbed: release.dubbed,
      subtitles: release.subtitles,
      cam: release.cam,
    },
  };
}

/* ------------------------------------------------------------------ *
 * Episode parsing
 * ------------------------------------------------------------------ */

const EPISODE_LINK_RE =
  /<a\b([^>]*(?:href|data-k)="[^"]*(?:\/hapi\/(?:go|dl)\?k=|\/episode\/)[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;

const SEASON_HEADING_RE = /<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]>/i;

/**
 * Parse episode links, grouped into seasons.
 * Season comes from the enclosing season heading when present, else the label.
 * @param {string} html
 */
function parseEpisodes(html) {
  const source = String(html || '');
  const seasons = new Map();

  // Split the document on season headings so each link inherits its season.
  const chunks = [];
  let cursor = 0;
  const headingRe = new RegExp(SEASON_HEADING_RE.source, 'gi');
  let headingMatch;

  while ((headingMatch = headingRe.exec(source)) !== null) {
    chunks.push({ season: parseSeasonLabel(headingMatch[1]), body: source.slice(cursor, headingMatch.index) });
    cursor = headingMatch.index;
  }
  chunks.push({ season: null, body: source.slice(cursor) });

  for (const chunk of chunks) {
    EPISODE_LINK_RE.lastIndex = 0;
    let match;
    while ((match = EPISODE_LINK_RE.exec(chunk.body)) !== null) {
      const [, tagAttrs, inner] = match;

      const href = attr(tagAttrs, 'href') || attr(tagAttrs, 'data-k');
      const key = pick(href || '', /[?&]k=([^&]+)/);
      if (!key) continue;

      const label = stripTags(inner) || attr(tagAttrs, 'title') || '';
      const episodeNumber =
        Number(pick(label, /\bE(?:p(?:isode)?)?\s*[-–]?\s*(\d{1,4})\b/i)) ||
        Number(pick(label, /\b(\d{1,4})\b/)) ||
        null;

      if (!episodeNumber) continue;

      const season =
        parseSeasonLabel(label) ||
        chunk.season ||
        parseSeasonRange(pick(label, /\bS(\d{1,2})/i))[0] ||
        1;

      if (!seasons.has(season)) seasons.set(season, []);
      const bucket = seasons.get(season);

      if (bucket.some((entry) => entry.number === episodeNumber)) continue;

      bucket.push({
        number: episodeNumber,
        title: label || `Episode ${episodeNumber}`,
        key,
        url: absolute(href) || `${config.baseUrl}/hapi/go?k=${encodeURIComponent(key)}`,
        season,
      });
    }
  }

  return [...seasons.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, episodes]) => ({
      season,
      title: `Season ${season}`,
      episodes: episodes.sort((a, b) => a.number - b.number),
    }))
    .filter((season) => season.episodes.length > 0);
}

function parseSeasonLabel(value) {
  const match = String(value || '').match(/\bS(?:eason)?\s*0*(\d{1,2})\b/i);
  return match ? Number(match[1]) : null;
}

/* ------------------------------------------------------------------ *
 * API response parsing (tolerant)
 * ------------------------------------------------------------------ */

/**
 * Walk an unknown JSON payload and collect item-like objects.
 * @param {unknown} payload
 * @returns {object[]}
 */
function collectItems(payload) {
  const found = [];
  const seen = new Set();

  const walk = (node, depth = 0) => {
    if (!node || depth > 6) return;

    if (Array.isArray(node)) {
      for (const entry of node) walk(entry, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;

    if (typeof node.id === 'string' && (node.title || node.full)) {
      if (!seen.has(node.id)) {
        seen.add(node.id);
        found.push(node);
      }
      return;
    }
    for (const value of Object.values(node)) walk(value, depth + 1);
  };

  walk(payload);
  return found;
}

/** Collect labelled arrays from an unknown JSON payload into sections. */
function collectSections(payload) {
  const sections = [];

  const walk = (node, depth = 0) => {
    if (!node || depth > 3) return;

    if (Array.isArray(node)) {
      const items = node.filter((entry) => entry && typeof entry.id === 'string');
      if (items.length) {
        sections.push({ id: `section-${sections.length}`, title: 'Latest', items });
      }
      return;
    }
    if (typeof node !== 'object') return;

    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value)) {
        const items = value.filter((entry) => entry && typeof entry.id === 'string');
        if (items.length) {
          sections.push({
            id: slug(key),
            title: titleize(key),
            items,
          });
          continue;
        }
      }
      walk(value, depth + 1);
    }
  };

  walk(payload);
  return sections;
}

const titleize = (value) =>
  String(value)
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^\w/, (character) => character.toUpperCase())
    .trim();

/* ------------------------------------------------------------------ *
 * Public API
 * ------------------------------------------------------------------ */

/** Provider identity. */
function getInfo() {
  return {
    name: 'Hicine',
    id: 'hicine',
    version: '1.1',
    logo: 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/hicine/logo.png',
    language: 'en',
    baseUrl: config.baseUrl,
    contentTypes: ['movie', 'series'],
    supports: {
      home: true,
      homePage: true,
      search: true,
      detail: true,
      episodes: true,
      pagination: true,
    },
    capabilities: {
      adult: true,
      anime: true,
      filters: ['type', 'genre', 'language', 'year', 'platform', 'industry'],
    },
  };
}

/**
 * Homepage: sections of curated lists.
 * @returns {Promise<{sections: object[]}>}
 */
async function getHome() {
  try {
    const payload = await request('/hapi/home', { json: true });
    const sections = collectSections(payload)
      .map((section, index) => ({
        id: section.id || `section-${index}`,
        title: section.title,
        items: section.items.map(toItem),
      }))
      .filter((section) => section.items.length);

    if (sections.length) return { sections };
  } catch {
    // Fall through to HTML.
  }

  const html = await requestHtml('/');
  const sections = parseSections(html);
  if (!sections.length) {
    throw new ProviderError(CODES.PARSE, 'Homepage contained no recognisable sections');
  }
  return { sections };
}

/**
 * Paginated category listing.
 * @param {string} category `movie` | `series` | `anime` | `all`
 * @param {number} [page]
 * @param {{genre?:string, language?:string, year?:string, platform?:string, industry?:string}} [filters]
 * @returns {Promise<{items: object[], page: number, hasMore: boolean}>}
 */
async function getHomePage(category = 'movie', page = 1, filters = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const type = normaliseCategory(category);

  const apiParams = {
    type,
    page: safePage,
    prov: filters.platform,
    genre: filters.genre,
    lang: filters.language,
    year: filters.year,
    industry: filters.industry,
  };

  try {
    const payload = await request('/hapi/browse', { json: true, params: apiParams });
    const items = collectItems(payload).map(toItem);
    if (items.length) {
      return {
        items,
        page: safePage,
        hasMore: inferHasMore(payload, items.length),
      };
    }
  } catch {
    // Fall through to HTML.
  }

  const htmlPath = `/${type === 'all' ? 'explore' : type}`;
  const html = await requestHtml(htmlPath, {
    params: {
      page: safePage,
      genre: filters.genre,
      lang: filters.language,
      year: filters.year,
      prov: filters.platform,
      industry: filters.industry,
    },
  });

  let items = parseCards(html).map(toItem);
  const hasLoadMore = /class="[^"]*\bloadmore\b/i.test(html);

  // The HTML `page` param is not honoured by the site; emulate paging by
  // walking the list API when a real page > 1 was requested.
  if (safePage > 1 && items.length) {
    const paged = await listPage(type, safePage).catch(() => null);
    if (paged?.length) items = paged;
  }

  return { items, page: safePage, hasMore: hasLoadMore };
}

/**
 * Walk a list page through the internal list endpoint.
 * @param {string} type
 * @param {number} page
 */
async function listPage(type, page) {
  const payload = await request('/hapi/list', {
    json: true,
    params: { src: type, cat: type, page },
  });
  return collectItems(payload).map(toItem);
}

/**
 * Search movies and series.
 * @param {string} query
 * @param {number} [page]
 * @param {{type?: 'movie'|'series'|'all'}} [opts]
 * @returns {Promise<{items: object[], page: number, hasMore: boolean, total?: number}>}
 */
async function search(query, page = 1, opts = {}) {
  const term = String(query || '').trim();
  const safePage = Math.max(1, Number(page) || 1);

  if (!term) return { items: [], page: safePage, hasMore: false, total: 0 };

  let items;
  let hasMore = false;
  let total;

  try {
    const payload = await request('/hapi/search', {
      json: true,
      params: { q: term, page: safePage },
    });
    items = collectItems(payload).map(toItem);
    hasMore = inferHasMore(payload, items.length);
    total = Number(payload?.total ?? payload?.count) || undefined;
  } catch {
    const html = await requestHtml('/search', { params: { q: term, page: safePage } });
    items = parseCards(html).map(toItem);
    hasMore = /class="[^"]*\bloadmore\b/i.test(html);
    total = Number(pick(html, /([\d,]+)\+?\s*results/i)?.replace(/,/g, '')) || undefined;
  }

  if (opts.type && opts.type !== 'all') {
    items = items.filter((item) => item.type === opts.type);
  }

  return { items, page: safePage, hasMore, total };
}

/**
 * Full metadata for a title.
 * @param {string} urlOrId
 * @returns {Promise<object>}
 */
async function getDetail(urlOrId) {
  const id = extractTitleId(urlOrId);

  // Preferred: the JSON detail endpoint (needs a same-origin referer).
  try {
    const payload = await request('/hapi/g', {
      json: true,
      params: { k: id },
      referer: titleUrl(id),
    });
    const node = collectItems(payload)[0] || payload?.item || payload?.data || payload;
    if (node && (node.title || node.full)) {
      const merged = toItem({
        ...node,
        id,
        description: node.synopsis || node.overview || node.description || node.plot,
      });
      merged.episodes = extractApiEpisodes(payload);
      return merged;
    }
  } catch {
    // Fall through to HTML.
  }

  const html = await requestHtml(`/title/${id}`);
  const record = parseTitlePage(html, id);
  if (!record.title) {
    throw new ProviderError(CODES.PARSE, `Title page had no usable metadata: ${id}`, { id });
  }

  const item = toItem(record);
  item.episodes = parseEpisodes(html);
  return item;
}

function extractApiEpisodes(payload) {
  const groups = [];
  const candidates = collectItems(payload).filter(
    (node) => node.season !== undefined || node.episode !== undefined || node.ep !== undefined,
  );

  for (const node of candidates) {
    const season = Number(node.season ?? 1) || 1;
    const number = Number(node.episode ?? node.ep ?? node.number) || null;
    if (!number) continue;

    let group = groups.find((entry) => entry.season === season);
    if (!group) {
      group = { season, title: `Season ${season}`, episodes: [] };
      groups.push(group);
    }
    group.episodes.push({
      number,
      title: node.title || `Episode ${number}`,
      key: node.k || node.key || null,
      url: node.url ? absolute(node.url) : null,
      season,
    });
  }

  return groups.sort((a, b) => a.season - b.season);
}

/**
 * Seasons and episodes for a series.
 * @param {string} urlOrId
 * @returns {Promise<{seasons: object[], totalEpisodes: number}>}
 */
async function getEpisodes(urlOrId) {
  const id = extractTitleId(urlOrId);

  try {
    const payload = await request('/hapi/t', {
      json: true,
      params: { c: id },
      referer: titleUrl(id),
    });
    const seasons = extractApiEpisodes(payload);
    if (seasons.length) {
      return { seasons, totalEpisodes: seasons.reduce((sum, s) => sum + s.episodes.length, 0) };
    }
  } catch {
    // Fall through to HTML.
  }

  const html = await requestHtml(`/title/${id}`);
  const seasons = parseEpisodes(html);

  if (!seasons.length) {
    // A movie legitimately has no episodes; only fail if the page itself is empty.
    if (!parseCards(html).length && !/<h1\b/i.test(html)) {
      throw new ProviderError(CODES.NOT_FOUND, `No episode data for ${id}`, { id });
    }
  }

  return { seasons, totalEpisodes: seasons.reduce((sum, s) => sum + s.episodes.length, 0) };
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function normaliseCategory(category) {
  const value = String(category || '').toLowerCase();
  if (value === 'movies' || value === 'movie') return 'movies';
  if (value === 'series' || value === 'tv') return 'series';
  if (value === 'anime') return 'anime';
  return 'explore';
}

function inferHasMore(payload, received) {
  if (typeof payload?.hasMore === 'boolean') return payload.hasMore;
  if (typeof payload?.has_more === 'boolean') return payload.has_more;
  if (Number.isFinite(payload?.totalPages) && Number.isFinite(payload?.page)) {
    return payload.page < payload.totalPages;
  }
  return received >= config.pageSize;
}

/* ------------------------------------------------------------------ *
 * Exports
 * ------------------------------------------------------------------ */

const provider = {
  getInfo,
  getHome,
  getHomePage,
  search,
  getDetail,
  getEpisodes,
  configure,
  ProviderError,
  CODES,
  _internal: {
    parseCards,
    parseSections,
    parseTitlePage,
    parseEpisodes,
    parseReleaseString,
    parseSeasonRange,
    cleanTitle,
    buildUrl,
    isGatePage,
    extractTitleId,
    cache,
  },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = provider;
}
if (typeof globalThis !== 'undefined') {
  globalThis.HicineProvider = provider;
}

export {
  getInfo,
  getHome,
  getHomePage,
  search,
  getDetail,
  getEpisodes,
  configure,
  ProviderError,
  CODES,
};
export default provider;