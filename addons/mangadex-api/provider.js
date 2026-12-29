/**
 * MangaDex addon — api.mangadex.org (REST API v5)
 * Classic ES5 only. Endpoints used:
 *   GET /manga                      catalogs & operator search
 *   GET /manga/random               random pick
 *   GET /manga/tag                  tag index (name -> uuid), cached 1h
 *   GET /manga/{id}                 detail (+ cover/author/artist includes)
 *   GET /statistics/manga/{id}      rating & follow counts
 *   GET /manga/{id}/relation        related titles (+ batched cover lookup)
 *   GET /manga/{id}/feed            chapter list, any language, deduped
 *   GET /author                     author/artist name -> uuid lookup
 *   GET /chapter/{id}               chapter -> manga resolution
 *   GET /at-home/server/{id}        page server (40 req/min budget)
 *
 * URL options (survive through the chapter URLs it emits):
 *   ?lang=es  ?order=desc  ?quality=saver  ?all=1  ?ext=1
 *
 * version 2.1
 */

var VERSION = '2.1';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'mangadex-api';
var API_BASE = 'https://api.mangadex.org';
var SITE_BASE = 'https://mangadex.org';
var UPLOADS_BASE = 'https://uploads.mangadex.org';
var UA = 'ApertureMangaDex/' + VERSION + ' (https://github.com/Ayush9942/Aperture-addons-)';

var PAGE_LIMIT = 24;
var MAX_PAGE = 410;          // API ceiling is offset+limit <= 10000
var FEED_LIMIT = 500;        // API maximum
var MAX_FEED_PAGES = 8;
var MAX_CONCURRENT = 4;
var MIN_GAP = 220;           // ms between API calls (~4.5/s, under the 5/s cap)
var MIN_GAP_ATHOME = 1600;   // ~37/min, under the 40/min cap
var UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
var UUID_EXACT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var HAS_TIMER = (typeof setTimeout === 'function');

var CFG = (typeof __CONFIG !== 'undefined' && __CONFIG && typeof __CONFIG === 'object') ? __CONFIG : {};
var DEFAULT_LANG = String(CFG.language || 'en').toLowerCase();
var DATA_SAVER = (CFG.dataSaver !== false);
var DEFAULT_ORDER = String(CFG.chapterOrder || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
var SHOW_ALL_GROUPS = !!CFG.showAllGroups;
var ALL_RATINGS = ['safe', 'suggestive', 'erotica', 'pornographic'];
var BASE_RATINGS = (_isArr(CFG.contentRatings) && CFG.contentRatings.length)
  ? CFG.contentRatings
  : ['safe', 'suggestive'];

var LANGUAGES = [
  'en', 'es', 'es-la', 'pt-br', 'pt', 'fr', 'de', 'it', 'ru', 'uk',
  'pl', 'tr', 'ar', 'id', 'vi', 'th', 'zh', 'zh-hk', 'ja', 'ko', 'hi', 'nl'
];

var IMAGE_HEADERS = {
  'User-Agent': UA,
  'Referer': SITE_BASE + '/',
  'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8'
};

var SORTS = {
  relevance: 'relevance', follows: 'followedCount', rating: 'rating',
  latest: 'latestUploadedChapter', updated: 'updatedAt', newest: 'createdAt',
  title: 'title', year: 'year'
};

var STATUSES = ['ongoing', 'completed', 'hiatus', 'cancelled'];
var DEMOS = ['shounen', 'shoujo', 'seinen', 'josei', 'none'];

var LINK_BUILDERS = {
  al: function (v) { return 'https://anilist.co/manga/' + v; },
  ap: function (v) { return 'https://www.anime-planet.com/manga/' + v; },
  bw: function (v) { return 'https://bookwalker.jp/' + v; },
  mu: function (v) { return 'https://www.mangaupdates.com/series.html?id=' + v; },
  nu: function (v) { return 'https://www.novelupdates.com/series/' + v; },
  kt: function (v) { return 'https://kitsu.io/manga/' + v; },
  amz: function (v) { return 'https://www.amazon.com/dp/' + v; },
  ebj: function (v) { return 'https://ebookjapan.yahoo.co.jp/books/' + v; },
  mal: function (v) { return 'https://myanimelist.net/manga/' + v; },
  cdj: function (v) { return 'https://www.cdjapan.co.jp/product/' + v; },
  raw: function (v) { return v; },
  engtl: function (v) { return v; }
};

var LINK_LABELS = {
  al: 'AniList', ap: 'Anime-Planet', bw: 'BookWalker', mu: 'MangaUpdates',
  nu: 'NovelUpdates', kt: 'Kitsu', amz: 'Amazon', ebj: 'ebookjapan',
  mal: 'MyAnimeList', cdj: 'CDJapan', raw: 'Raw', engtl: 'Official English'
};

function _row(id, name, tags, build) {
  return { id: id, name: name, tags: tags || null, build: build || null };
}

var ROWS = [
  _row('popular', 'Popular', null, function () { return { 'order[followedCount]': 'desc' }; }),
  _row('trending', 'Trending This Week', null, function () {
    return { 'order[followedCount]': 'desc', 'updatedAtSince': _daysAgo(7) };
  }),
  _row('latest', 'Latest Updates', null, function () { return { 'order[latestUploadedChapter]': 'desc' }; }),
  _row('recently_updated', 'Recently Updated', null, function () { return { 'order[updatedAt]': 'desc' }; }),
  _row('top_rated', 'Top Rated', null, function () { return { 'order[rating]': 'desc' }; }),
  _row('newest', 'Recently Added', null, function () { return { 'order[createdAt]': 'desc' }; }),
  _row('completed', 'Completed & Well Rated', null, function () {
    return { 'order[rating]': 'desc', 'status[]': ['completed'] };
  }),
  _row('oneshots', 'Oneshots', ['Oneshot'], function () { return { 'order[followedCount]': 'desc' }; }),
  _row('manhwa', 'Manhwa', null, function () {
    return { 'order[followedCount]': 'desc', 'originalLanguage[]': ['ko'] };
  }),
  _row('manhua', 'Manhua', null, function () {
    return { 'order[followedCount]': 'desc', 'originalLanguage[]': ['zh', 'zh-hk'] };
  }),
  _row('doujinshi', 'Doujinshi', ['Doujinshi'], function () { return { 'order[followedCount]': 'desc' }; }),
  _row('random', 'Random Pick', null, null)
];

/* ---------------------------------------------------------------- helpers */

function _has(o, k) { return o && Object.prototype.hasOwnProperty.call(o, k); }
function _isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function _trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }

function _delay(fn, ms) {
  if (HAS_TIMER) setTimeout(fn, ms);
  else fn();
}

function _sleep(ms) {
  return new Promise(function (r) { _delay(r, ms); });
}

function _pad2(n) { return n < 10 ? ('0' + n) : String(n); }

// MangaDex requires YYYY-MM-DDTHH:MM:SS without fractional seconds or trailing Z
function _daysAgo(n) {
  var d = new Date(Date.now() - n * 86400000);
  return d.getUTCFullYear() + '-' + _pad2(d.getUTCMonth() + 1) + '-' + _pad2(d.getUTCDate()) +
    'T' + _pad2(d.getUTCHours()) + ':' + _pad2(d.getUTCMinutes()) + ':' + _pad2(d.getUTCSeconds());
}

function _qParam(s, name) {
  var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(String(s || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

function _page(p) {
  var n = parseInt(p, 10) || 1;
  if (n < 1) n = 1;
  if (n > MAX_PAGE) n = MAX_PAGE;
  return n;
}

function _serialize(obj) {
  var parts = [];
  for (var k in obj) {
    if (!_has(obj, k)) continue;
    var v = obj[k];
    if (v == null || v === '') continue;
    if (_isArr(v)) {
      for (var i = 0; i < v.length; i++) {
        if (v[i] == null || v[i] === '') continue;
        parts.push(k + '=' + _enc(v[i]));
      }
    } else {
      parts.push(k + '=' + _enc(v));
    }
  }
  return parts.join('&');
}

function _hdr(r, name) {
  try {
    if (r && r.headers) {
      if (typeof r.headers.get === 'function') {
        var v = r.headers.get(name);
        if (v) return String(v);
      }
      if (_has(r.headers, name)) return String(r.headers[name]);
      var low = String(name).toLowerCase();
      for (var k in r.headers) {
        if (_has(r.headers, k) && String(k).toLowerCase() === low) return String(r.headers[k]);
      }
    }
  } catch (e) { /* ignore */ }
  return '';
}

/* ------------------------------------------------------------- throttling */

var _active = 0;
var _nextAt = 0;
var _nextAtHome = 0;

function _throttle(kind) {
  var athome = kind === 'athome';
  return new Promise(function (resolve) {
    function attempt() {
      var now = Date.now();
      if (HAS_TIMER && _active >= MAX_CONCURRENT) { setTimeout(attempt, 30); return; }
      var gate = athome ? _nextAtHome : _nextAt;
      if (HAS_TIMER && now < gate) { setTimeout(attempt, Math.min(gate - now, 250)); return; }
      _active++;
      if (athome) _nextAtHome = now + MIN_GAP_ATHOME;
      else _nextAt = now + MIN_GAP;
      resolve();
    }
    attempt();
  });
}

function _release() { _active--; if (_active < 0) _active = 0; }

function _request(url, kind) {
  var attempt = 0;
  function run() {
    return _throttle(kind)
      .then(function () {
        return fetch(url, {
          method: 'GET',
          headers: {
            'User-Agent': UA,
            'Accept': 'application/json',
            'Accept-Encoding': 'gzip'
          },
          timeoutMs: 25000
        });
      })
      .then(function (r) {
        _release();
        var st = (r && r.status) || 0;
        var retryable = st === 429 || st === 408 || (st >= 500 && st < 600);
        var maxStatusRetries = kind === 'athome' ? 1 : 2;
        if (retryable && attempt < maxStatusRetries) {
          var ra = parseInt(_hdr(r, 'x-ratelimit-retry-after') || _hdr(r, 'retry-after'), 10);
          var wait = ra > 0 ? Math.min(ra * 1000, 3000) : (attempt + 1) * 600;
          attempt++;
          return _sleep(wait + Math.random() * 150).then(run);
        }
        return r;
      }, function (err) {
        _release();
        var maxErrRetries = kind === 'athome' ? 0 : 1;
        if (attempt < maxErrRetries) {
          attempt++;
          return _sleep(400 + Math.random() * 150).then(run);
        }
        throw err;
      });
  }
  return run();
}

function _getJson(url, kind) {
  return _request(url, kind).then(function (r) {
    if (!r) throw new Error('Empty response from MangaDex');
    var st = r.status || 0;
    if (st && (st < 200 || st >= 300)) throw new Error('HTTP ' + st);
    var body = typeof r.text === 'function' ? r.text() : (r.body == null ? '' : String(r.body));
    return Promise.resolve(body).then(function (txt) {
      if (!txt) return null;
      try { return JSON.parse(txt); } catch (e) { throw new Error('Invalid JSON from MangaDex'); }
    });
  });
}

/* ------------------------------------------------------------------ cache */

var _cache = {};

function _cached(key, ttl, producer) {
  var hit = _cache[key];
  if (hit && Date.now() - hit.at < ttl) return Promise.resolve(hit.val);
  return producer().then(function (val) {
    _cache[key] = { at: Date.now(), val: val };
    return val;
  });
}

/* ------------------------------------------------------------ url parsing */

function _defaultTarget(lang) {
  return {
    kind: '',
    id: '',
    lang: (lang || DEFAULT_LANG).toLowerCase(),
    order: DEFAULT_ORDER,
    quality: DATA_SAVER ? 'data-saver' : 'data',
    all: SHOW_ALL_GROUPS,
    ext: false
  };
}

function _parseTarget(raw) {
  var s = String(raw == null ? '' : raw);
  var lang = (_qParam(s, 'lang') || DEFAULT_LANG).toLowerCase();
  var orderParam = _qParam(s, 'order');
  var order = orderParam ? (orderParam.toLowerCase() === 'desc' ? 'desc' : 'asc') : DEFAULT_ORDER;
  var qualParam = _qParam(s, 'quality').toLowerCase();
  var quality = (qualParam === 'full' || (qualParam === 'data' && !DATA_SAVER)) ? 'data' : ((qualParam === 'saver' || DATA_SAVER) ? 'data-saver' : 'data');
  var out = {
    kind: '', id: '', lang: lang, order: order, quality: quality,
    all: _qParam(s, 'all') === '1' || SHOW_ALL_GROUPS,
    ext: _qParam(s, 'ext') === '1'
  };
  var m = /\/(chapter|title)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(s);
  if (m) { out.kind = m[1].toLowerCase() === 'chapter' ? 'chapter' : 'manga'; out.id = m[2].toLowerCase(); return out; }
  m = /\/manga\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(s);
  if (m) { out.kind = 'manga'; out.id = m[1].toLowerCase(); return out; }
  m = UUID_RE.exec(s);
  if (m) {
    out.kind = /at-home|chapter/i.test(s) ? 'chapter' : 'manga';
    out.id = m[0].toLowerCase();
  }
  return out;
}

function _targetQuery(t) {
  var lang = (t && t.lang) ? t.lang : DEFAULT_LANG;
  var order = (t && t.order === 'desc') ? 'desc' : ((t && t.order === 'asc') ? 'asc' : DEFAULT_ORDER);
  var qual = (t && t.quality) ? (t.quality === 'data-saver' ? 'saver' : 'data') : (DATA_SAVER ? 'saver' : 'data');
  var q = 'lang=' + _enc(lang) + '&order=' + order + '&quality=' + qual;
  if (t && t.all) q += '&all=1';
  if (t && t.ext) q += '&ext=1';
  return q;
}

function _mangaUrl(id, t) { return SITE_BASE + '/title/' + id + '?' + _targetQuery(t); }
function _chapterUrl(id, t) { return API_BASE + '/at-home/server/' + id + '?' + _targetQuery(t); }

function _relId(entity, type) {
  if (!entity || !_isArr(entity.relationships)) return '';
  for (var i = 0; i < entity.relationships.length; i++) {
    var r = entity.relationships[i];
    if (r && r.type === type && r.id) return String(r.id);
  }
  return '';
}

/* ------------------------------------------------------------ field picks */

function _pickLocale(obj, preferEn) {
  if (!obj || typeof obj !== 'object') return '';
  if (preferEn && obj.en) return _trim(obj.en);
  var order = ['en-us', 'en-gb', 'ja-ro', 'ko-ro', 'zh-ro', 'ja', 'ko', 'zh'];
  for (var i = 0; i < order.length; i++) {
    if (obj[order[i]]) return _trim(obj[order[i]]);
  }
  for (var k in obj) {
    if (_has(obj, k) && obj[k]) return _trim(obj[k]);
  }
  return '';
}

function _pickTitle(attrs) {
  if (!attrs) return 'Untitled';
  var t = attrs.title || {};
  if (t.en) return _trim(t.en);
  var alts = attrs.altTitles;
  if (_isArr(alts)) {
    for (var i = 0; i < alts.length; i++) {
      var a = alts[i];
      if (a && a.en) return _trim(a.en);
    }
  }
  return _pickLocale(t, true) || 'Untitled';
}

function _allTitles(attrs) {
  var out = [];
  function push(v) {
    var s = _trim(v);
    if (s && out.indexOf(s) === -1) out.push(s);
  }
  var t = (attrs && attrs.title) || {};
  for (var k in t) { if (_has(t, k)) push(t[k]); }
  var alts = attrs && attrs.altTitles;
  if (_isArr(alts)) {
    for (var i = 0; i < alts.length; i++) {
      var a = alts[i];
      for (var j in a) { if (_has(a, j)) push(a[j]); }
    }
  }
  return out.slice(0, 24);
}

function _coverUrl(manga, size) {
  if (!manga || !manga.id || !_isArr(manga.relationships)) return '';
  for (var i = 0; i < manga.relationships.length; i++) {
    var rel = manga.relationships[i];
    if (rel && rel.type === 'cover_art' && rel.attributes && rel.attributes.fileName) {
      return UPLOADS_BASE + '/covers/' + manga.id + '/' + rel.attributes.fileName + '.' + (size || 512) + '.jpg';
    }
  }
  return '';
}

function _people(manga, type) {
  var out = [];
  if (!manga || !_isArr(manga.relationships)) return out;
  for (var i = 0; i < manga.relationships.length; i++) {
    var rel = manga.relationships[i];
    if (rel && rel.type === type && rel.attributes && rel.attributes.name) {
      var n = _trim(rel.attributes.name);
      if (n && out.indexOf(n) === -1) out.push(n);
    }
  }
  return out;
}

function _tagsOf(attrs) {
  var out = [];
  var tags = attrs && attrs.tags;
  if (!_isArr(tags)) return out;
  for (var i = 0; i < tags.length; i++) {
    var a = tags[i] && tags[i].attributes;
    var name = _pickLocale(a && a.name, true);
    if (!name) continue;
    out.push({ name: name, group: _trim((a && a.group) || '') });
  }
  return out;
}

function _genres(attrs) {
  var tags = _tagsOf(attrs), out = [];
  for (var i = 0; i < tags.length && out.length < 20; i++) {
    if (tags[i].name && out.indexOf(tags[i].name) === -1) out.push(tags[i].name);
  }
  return out;
}

function _links(attrs) {
  var raw = (attrs && attrs.links) || {};
  var out = [];
  for (var k in raw) {
    if (!_has(raw, k) || !raw[k]) continue;
    var fn = LINK_BUILDERS[k];
    if (!fn) continue;
    var url = fn(String(raw[k]));
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({ site: LINK_LABELS[k] || k, url: url });
  }
  return out;
}

function _mapItem(m, t) {
  if (!m || !m.id) return null;
  var attrs = m.attributes || {};
  var url = _mangaUrl(m.id, t);
  var rating = _trim(attrs.contentRating || '');
  return {
    id: url,
    url: url,
    title: _pickTitle(attrs),
    cover: _coverUrl(m, 512),
    type: 'manga',
    year: attrs.year ? (parseInt(attrs.year, 10) || null) : null,
    status: _trim(attrs.status || ''),
    rating: rating || null,
    isNsfw: rating === 'erotica' || rating === 'pornographic',
    sourceId: SOURCE_ID
  };
}

function _mapList(data, t) {
  var out = [], seen = {};
  var list = (data && _isArr(data.data)) ? data.data : (data && data.data ? [data.data] : []);
  for (var i = 0; i < list.length; i++) {
    var it = _mapItem(list[i], t);
    if (!it || seen[it.id]) continue;
    seen[it.id] = 1;
    out.push(it);
  }
  return out;
}

/* -------------------------------------------------------------- tag index */

var _tagIndex = { at: 0, map: null, list: null };

function _slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function _tags() {
  if (_tagIndex.map && Date.now() - _tagIndex.at < 3600000) return Promise.resolve(_tagIndex.map);
  return _getJson(API_BASE + '/manga/tag').then(function (j) {
    var map = {}, list = [];
    var data = (j && _isArr(j.data)) ? j.data : [];
    for (var i = 0; i < data.length; i++) {
      var a = data[i].attributes || {};
      var names = a.name || {};
      var primary = names.en || '';
      for (var k in names) {
        if (_has(names, k) && names[k]) map[String(names[k]).toLowerCase()] = data[i].id;
      }
      if (primary) map[_slug(primary)] = data[i].id;
      list.push({ id: data[i].id, name: primary || _pickLocale(names, true), group: _trim(a.group || '') });
    }
    _tagIndex = { at: Date.now(), map: map, list: list };
    return map;
  }).catch(function () { return _tagIndex.map || {}; });
}

function _resolvePeopleIds(values) {
  var ids = [], names = [];
  for (var i = 0; i < values.length; i++) {
    var v = _trim(values[i]);
    if (!v) continue;
    if (UUID_EXACT_RE.test(v)) ids.push(v.toLowerCase());
    else names.push(v);
  }
  if (!names.length) return Promise.resolve(ids);
  var jobs = names.map(function (name) {
    return _cached('author:' + name.toLowerCase(), 3600000, function () {
      return _getJson(API_BASE + '/author?' + _serialize({ name: name, limit: 10 })).then(function (j) {
        var list = (j && _isArr(j.data)) ? j.data : [];
        var found = [];
        for (var k = 0; k < list.length; k++) {
          if (list[k] && list[k].id) found.push(String(list[k].id));
        }
        return found;
      });
    }).catch(function () { return []; });
  });
  return Promise.all(jobs).then(function (results) {
    for (var j = 0; j < results.length; j++) {
      for (var m = 0; m < results[j].length; m++) {
        if (ids.indexOf(results[j][m]) === -1) ids.push(results[j][m]);
      }
    }
    return ids;
  });
}

/* ---------------------------------------------------------------- listing */

function _withDefaults(params) {
  var q = {
    'limit': PAGE_LIMIT,
    'includes[]': ['cover_art', 'author', 'artist'],
    'hasAvailableChapters': 'true'
  };
  if (!params || !_isArr(params['contentRating[]']) || !params['contentRating[]'].length) {
    q['contentRating[]'] = BASE_RATINGS;
  }
  if (!params || !_isArr(params['availableTranslatedLanguage[]']) || !params['availableTranslatedLanguage[]'].length) {
    q['availableTranslatedLanguage[]'] = [DEFAULT_LANG];
  }
  if (params) {
    for (var k in params) { if (_has(params, k)) q[k] = params[k]; }
  }
  return q;
}

function _listUrl(params, page) {
  var p = _page(page);
  var q = _withDefaults(params);
  q['offset'] = (p - 1) * PAGE_LIMIT;
  return API_BASE + '/manga?' + _serialize(q);
}

function _rowParams(row, t) {
  var p = row.build ? row.build() : {};
  if (t && t.lang) p['availableTranslatedLanguage[]'] = [t.lang];
  if (!row.tags || !row.tags.length) return Promise.resolve(p);
  return _tags().then(function (map) {
    var ids = [];
    for (var i = 0; i < row.tags.length; i++) {
      var id = map[String(row.tags[i]).toLowerCase()];
      if (id) ids.push(id);
    }
    if (ids.length) p['includedTags[]'] = ids;
    return p;
  });
}

// Note: /manga/random does NOT accept hasAvailableChapters
function _randomManga() {
  var url = API_BASE + '/manga/random?' + _serialize({
    'includes[]': ['cover_art', 'author'],
    'contentRating[]': BASE_RATINGS
  });
  return _getJson(url, 'athome').then(function (j) {
    return (j && j.data) ? [j.data] : [];
  }).catch(function () { return []; });
}

function _findRow(rowId) {
  for (var i = 0; i < ROWS.length; i++) {
    if (ROWS[i].id === rowId) return ROWS[i];
  }
  return null;
}

/* ------------------------------------------------------------------- info */

function getInfo() {
  var rows = [];
  for (var i = 0; i < ROWS.length; i++) {
    rows.push({ id: ROWS[i].id, name: ROWS[i].name, title: ROWS[i].name });
  }
  return Promise.resolve({
    id: SOURCE_ID,
    name: 'MangaDex API',
    contentType: 'manga',
    version: VERSION,
    defaultOrigin: SITE_BASE,
    defaultReferer: SITE_BASE + '/',
    requiresReferer: true,
    imageHeaders: IMAGE_HEADERS,
    supportsSearch: true,
    supportsDirectDownload: true,
    languages: LANGUAGES.slice(),
    contentRatings: ALL_RATINGS.slice(),
    statuses: STATUSES.slice(),
    demographics: DEMOS.slice(),
    sorts: Object.keys(SORTS),
    homeRows: rows
  });
}

function getFilters() {
  return _tags().then(function () {
    return {
      contentRatings: ALL_RATINGS.slice(),
      statuses: STATUSES.slice(),
      demographics: DEMOS.slice(),
      sorts: Object.keys(SORTS),
      tags: (_tagIndex.list || []).map(function (t) {
        return { id: t.id, name: t.name, group: t.group };
      })
    };
  });
}

function getGenres() {
  return _tags().then(function () {
    return (_tagIndex.list || []).filter(function (t) {
      return t.group === 'genre';
    }).map(function (t) { return t.name; });
  });
}

/* ------------------------------------------------------------------- home */

function getHome() {
  var t = _defaultTarget(DEFAULT_LANG);
  var jobs = ROWS.map(function (row) {
    var base = { id: row.id, name: row.name, title: row.name, items: [] };
    if (row.id === 'random') {
      return _randomManga().then(function (raw) {
        base.items = _mapList({ data: raw }, t);
        return base;
      }).catch(function () { return base; });
    }
    return _rowParams(row, t)
      .then(function (params) { return _getJson(_listUrl(params, 1)); })
      .then(function (j) { base.items = _mapList(j, t); return base; })
      .catch(function () { return base; });
  });
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].items.length) out.push(rows[i]);
    }
    if (!out.length) throw new Error('MangaDex returned no catalog rows');
    return out;
  });
}

function getHomePage(rowId, page) {
  var row = _findRow(rowId);
  if (!row) row = ROWS[0];
  var t = _defaultTarget(DEFAULT_LANG);
  var p = _page(page);
  if (row.id === 'random') {
    return _randomManga().then(function (raw) {
      return { items: _mapList({ data: raw }, t), hasNextPage: true };
    }).catch(function () { return { items: [], hasNextPage: false }; });
  }
  return _rowParams(row, t)
    .then(function (params) { return _getJson(_listUrl(params, p)); })
    .then(function (j) {
      var items = _mapList(j, t);
      var total = (j && typeof j.total === 'number') ? j.total : 0;
      return { items: items, hasNextPage: (p - 1) * PAGE_LIMIT + items.length < total && items.length > 0 };
    })
    .catch(function () { return { items: [], hasNextPage: false }; });
}

function getRandom() {
  var t = _defaultTarget(DEFAULT_LANG);
  return _randomManga().then(function (raw) {
    var items = _mapList({ data: raw }, t);
    return items[0] || null;
  });
}

/* ----------------------------------------------------------------- search */

function _tokenize(s) {
  var toks = [], buf = '', quote = false, c;
  for (var i = 0; i < s.length; i++) {
    c = s.charAt(i);
    if (c === '"') { quote = !quote; continue; }
    if (c === ' ' && !quote) { if (buf) { toks.push(buf); buf = ''; } continue; }
    buf += c;
  }
  if (buf) toks.push(buf);
  return toks;
}

function _splitList(v) {
  return String(v || '').split(',').map(_trim).filter(function (x) { return !!x; });
}

function _parseQuery(raw) {
  var q = {
    words: [], tags: [], notTags: [], authors: [], artists: [], ids: [],
    langs: [], ratings: [], statuses: [], demos: [], origins: [], years: [],
    sort: '', hasChapters: false, all: false, ext: false, saver: false
  };
  var toks = _tokenize(String(raw || ''));
  for (var i = 0; i < toks.length; i++) {
    var tok = toks[i];
    var m = /^(-)?([a-z_]+):(.+)$/i.exec(tok);
    if (!m) { q.words.push(tok); continue; }
    var neg = !!m[1];
    var op = m[2].toLowerCase();
    var val = m[3];
    var handled = true;
    if (op === 'tag') (neg ? q.notTags : q.tags).push.apply(neg ? q.notTags : q.tags, _splitList(val));
    else if (op === 'author' && !neg) q.authors.push.apply(q.authors, _splitList(val));
    else if (op === 'artist' && !neg) q.artists.push.apply(q.artists, _splitList(val));
    else if (op === 'id' && !neg) q.ids.push.apply(q.ids, _splitList(val));
    else if (op === 'lang' && !neg) q.langs.push.apply(q.langs, _splitList(val));
    else if (op === 'rating' && !neg) q.ratings.push.apply(q.ratings, _splitList(val));
    else if (op === 'status' && !neg) q.statuses.push.apply(q.statuses, _splitList(val));
    else if (op === 'demo' && !neg) q.demos.push.apply(q.demos, _splitList(val));
    else if (op === 'orig' && !neg) q.origins.push.apply(q.origins, _splitList(val));
    else if (op === 'year' && !neg) q.years.push.apply(q.years, _splitList(val));
    else if (op === 'sort' && !neg) q.sort = _splitList(val)[0] || '';
    else if (op === 'has' && !neg) q.hasChapters = true;
    else if (op === 'all' && !neg) q.all = true;
    else if (op === 'ext' && !neg) q.ext = true;
    else if (op === 'saver' && !neg) q.saver = true;
    else handled = false;
    if (!handled) q.words.push(tok);
  }
  return q;
}

function search(raw, page) {
  var q = _parseQuery(raw);
  var t = {
    lang: q.langs.length ? q.langs[0].toLowerCase() : DEFAULT_LANG,
    order: DEFAULT_ORDER,
    quality: (q.saver || DATA_SAVER) ? 'data-saver' : 'data',
    all: q.all || SHOW_ALL_GROUPS,
    ext: q.ext
  };
  var text = _trim(q.words.join(' '));
  var p = _page(page);

  if (!text && !q.tags.length && !q.notTags.length && !q.authors.length && !q.artists.length &&
      !q.ids.length && !q.langs.length && !q.ratings.length && !q.statuses.length &&
      !q.demos.length && !q.origins.length && !q.years.length) {
    return getHomePage('popular', p);
  }

  return Promise.all([
    _tags(),
    q.authors.length ? _resolvePeopleIds(q.authors) : Promise.resolve([]),
    q.artists.length ? _resolvePeopleIds(q.artists) : Promise.resolve([])
  ]).then(function (resolved) {
    var map = resolved[0];
    var authorIds = resolved[1];
    var artistIds = resolved[2];

    if (q.authors.length && !authorIds.length && !text) {
      return { items: [], hasNextPage: false };
    }
    if (q.artists.length && !artistIds.length && !text) {
      return { items: [], hasNextPage: false };
    }

    var params = {};
    if (text) params['title'] = text;
    if (q.ids.length) params['ids[]'] = q.ids.map(function (x) { return _extractUuid(x); }).filter(function (x) { return !!x; });

    var inc = [], dropped = [];
    for (var i = 0; i < q.tags.length; i++) {
      var id = map[q.tags[i].toLowerCase()];
      if (id) inc.push(id); else dropped.push(q.tags[i]);
    }
    var exc = [];
    for (var j = 0; j < q.notTags.length; j++) {
      var eid = map[q.notTags[j].toLowerCase()];
      if (eid) exc.push(eid);
    }
    if (inc.length) { params['includedTags[]'] = inc; params['includedTagsMode'] = 'AND'; }
    if (exc.length) { params['excludedTags[]'] = exc; params['excludedTagsMode'] = 'OR'; }
    if (dropped.length) params['title'] = _trim((params['title'] || '') + ' ' + dropped.join(' '));

    if (authorIds.length) params['authors[]'] = authorIds;
    if (artistIds.length) params['artists[]'] = artistIds;
    if (q.langs.length) params['availableTranslatedLanguage[]'] = q.langs;
    if (q.origins.length) params['originalLanguage[]'] = q.origins;
    if (q.years.length) params['year'] = q.years[0];
    if (q.demos.length) params['publicationDemographic[]'] = q.demos;
    if (q.statuses.length) params['status[]'] = q.statuses;
    if (q.ratings.length) {
      params['contentRating[]'] = q.ratings.filter(function (r) { return ALL_RATINGS.indexOf(r) >= 0; });
      if (!params['contentRating[]'].length) delete params['contentRating[]'];
    }
    if (q.hasChapters) params['hasAvailableChapters'] = 'true';

    var sortKey = SORTS[q.sort] || (text ? 'relevance' : 'followedCount');
    params['order[' + sortKey + ']'] = 'desc';

    return _getJson(_listUrl(params, p)).then(function (j) {
      var items = _mapList(j, t);
      var total = (j && typeof j.total === 'number') ? j.total : 0;
      return { items: items, hasNextPage: (p - 1) * PAGE_LIMIT + items.length < total && items.length > 0 };
    });
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

/* --------------------------------------------------------------- chapters */

function _groupName(ch) {
  if (!ch || !_isArr(ch.relationships)) return '';
  for (var i = 0; i < ch.relationships.length; i++) {
    var rel = ch.relationships[i];
    if (rel && rel.type === 'scanlation_group' && rel.attributes && rel.attributes.name) {
      return _trim(rel.attributes.name);
    }
  }
  return '';
}

function _feedPage(mangaId, t, pageIdx) {
  var q = {
    'limit': FEED_LIMIT,
    'offset': pageIdx * FEED_LIMIT,
    'order[chapter]': t.order,
    'order[volume]': t.order,
    'includes[]': ['scanlation_group'],
    'contentRating[]': ALL_RATINGS,
    'translatedLanguage[]': t.lang ? [t.lang] : null
  };
  // On MangaDex v5: includeExternalUrl=0 excludes external links; omitting returns both.
  // External chapters report pages=0, so only filter empty pages when !t.ext.
  if (!t.ext) {
    q['includeExternalUrl'] = '0';
    q['includeEmptyPages'] = '0';
  }
  var url = API_BASE + '/manga/' + mangaId + '/feed?' + _serialize(q);
  return _getJson(url);
}

function _fetchFeed(mangaId, t) {
  var all = [];
  function step(idx) {
    return _feedPage(mangaId, t, idx).then(function (j) {
      var list = (j && _isArr(j.data)) ? j.data : [];
      for (var i = 0; i < list.length; i++) all.push(list[i]);
      var total = (j && typeof j.total === 'number') ? j.total : all.length;
      if (list.length === FEED_LIMIT && idx * FEED_LIMIT + list.length < total && idx + 1 < MAX_FEED_PAGES) {
        return step(idx + 1);
      }
      return all;
    });
  }
  return step(0);
}

function _mapChapters(rawList, t) {
  var byKey = {}, keys = [];
  var showAll = !!(t && t.all) || SHOW_ALL_GROUPS;
  for (var i = 0; i < rawList.length; i++) {
    var ch = rawList[i];
    if (!ch || !ch.id) continue;
    var a = ch.attributes || {};
    var external = !!a.externalUrl;
    if (external && !(t && t.ext)) continue;
    var pages = parseInt(a.pages, 10) || 0;
    if (!external && pages <= 0) continue;

    var numStr = (a.chapter != null && a.chapter !== '') ? String(a.chapter) : '';
    var volStr = (a.volume != null && a.volume !== '') ? String(a.volume) : '';
    var baseKey = numStr ? ('v' + volStr + '|c' + numStr) : ('id:' + ch.id);
    var pub = String(a.publishAt || '');
    var score = (external ? 0 : 1000) + (pages > 900 ? 900 : pages);

    var storeKey = baseKey;
    var existing = byKey[baseKey];
    if (existing && !showAll) {
      if (existing.score > score) continue;
      if (existing.score === score && existing.pub >= pub) continue;
    } else if (existing && showAll) {
      storeKey = baseKey + '|' + ch.id;
    }

    var num = numStr ? parseFloat(numStr) : 0;
    if (isNaN(num)) num = 0;
    var title = _trim(a.title || '');
    var label = '';
    if (volStr) label += 'Vol. ' + volStr + ' ';
    label += numStr ? ('Chapter ' + numStr) : (title || 'Oneshot');
    if (numStr && title) label += ' - ' + title;
    label = _trim(label);

    var chUrl = _chapterUrl(ch.id, t);
    var item = {
      id: chUrl,
      url: external ? String(a.externalUrl) : chUrl,
      name: label,
      title: label,
      number: num,
      volume: volStr || null,
      scanlator: _groupName(ch) || null,
      language: _trim(a.translatedLanguage || '') || t.lang,
      pages: pages,
      external: external,
      date: pub ? pub.slice(0, 10) : null
    };
    var isNew = !byKey[storeKey];
    byKey[storeKey] = { score: score, pub: pub, item: item };
    if (isNew) keys.push(storeKey);
  }

  var out = [];
  for (var j = 0; j < keys.length; j++) {
    if (byKey[keys[j]]) out.push(byKey[keys[j]].item);
  }
  out.sort(function (x, y) {
    if (x.number !== y.number) return x.number - y.number;
    var xv = x.volume == null ? Infinity : (parseFloat(x.volume) || Infinity);
    var yv = y.volume == null ? Infinity : (parseFloat(y.volume) || Infinity);
    if (xv !== yv) return xv - yv;
    return String(x.title).localeCompare(String(y.title));
  });
  if (t.order === 'desc') out.reverse();
  return out;
}

function getChapters(url) {
  var t = _parseTarget(url);
  if (!t.id) return Promise.resolve([]);
  return _fetchFeed(t.id, t)
    .then(function (raw) {
      var mapped = _mapChapters(raw, t);
      if (mapped.length || t.lang === 'en') return mapped;
      var fallback = { lang: 'en', order: t.order, quality: t.quality, all: t.all, ext: t.ext };
      return _fetchFeed(t.id, fallback).then(function (raw2) {
        return _mapChapters(raw2, fallback);
      });
    })
    .catch(function () { return []; });
}

/* ----------------------------------------------------------------- detail */

function _extractUuid(raw) {
  var m = UUID_RE.exec(String(raw || ''));
  return m ? m[0].toLowerCase() : '';
}

function _resolveMangaId(url) {
  var t = _parseTarget(url);
  if (t.kind === 'manga') return Promise.resolve(t.id);
  if (t.kind === 'chapter') {
    return _getJson(API_BASE + '/chapter/' + t.id + '?includes[]=manga')
      .then(function (j) { return _relId(j && j.data, 'manga'); })
      .catch(function () { return ''; });
  }
  return Promise.resolve('');
}

function _emptyDetail(fullUrl) {
  return {
    id: fullUrl, url: fullUrl, title: '', cover: '', description: '',
    genres: [], status: '', author: '', chapters: [], episodes: [],
    type: 'manga', contentType: 'manga', sourceId: SOURCE_ID
  };
}

// Official endpoint is /statistics/manga/{id} (NOT /manga/{id}/statistics)
function _stats(id) {
  return _cached('stats:' + id, 300000, function () {
    return _getJson(API_BASE + '/statistics/manga/' + id).then(function (j) {
      var root = (j && j.statistics) || {};
      var s = root[id] || root;
      var rating = s.rating || {};
      return {
        average: typeof rating.average === 'number' ? rating.average : null,
        bayesian: typeof rating.bayesian === 'number' ? rating.bayesian : null,
        follows: typeof s.follows === 'number' ? s.follows : null
      };
    });
  }).catch(function () { return { average: null, bayesian: null, follows: null }; });
}

// /manga/{id}/relation does NOT accept limit; batch-fetch covers via /manga?ids[]=...
function _related(id, t) {
  return _cached('rel:' + id, 600000, function () {
    return _getJson(API_BASE + '/manga/' + id + '/relation').then(function (j) {
      var rels = (j && _isArr(j.data)) ? j.data : [];
      var relMap = {}, ids = [];
      for (var i = 0; i < rels.length && ids.length < 20; i++) {
        var r = rels[i];
        var targetId = _relId(r, 'manga');
        if (!targetId || relMap[targetId]) continue;
        relMap[targetId] = _trim((r.attributes && r.attributes.relation) || '');
        ids.push(targetId);
      }
      if (!ids.length) return [];
      return _getJson(API_BASE + '/manga?' + _serialize({
        'ids[]': ids,
        'limit': ids.length,
        'includes[]': ['cover_art'],
        'contentRating[]': BASE_RATINGS
      })).then(function (mj) {
        var list = (mj && _isArr(mj.data)) ? mj.data : [];
        var out = [];
        for (var k = 0; k < list.length; k++) {
          var it = _mapItem(list[k], t);
          if (!it) continue;
          it.relation = relMap[list[k].id] || '';
          out.push(it);
        }
        return out;
      });
    });
  }).catch(function () { return []; });
}

function getDetail(url) {
  var t = _parseTarget(url);
  var fullUrl = t.id ? _mangaUrl(t.id, t) : String(url || '');
  return _resolveMangaId(url).then(function (id) {
    if (!id) return _emptyDetail(fullUrl);
    var canonicalUrl = _mangaUrl(id, t);

    var metaUrl = API_BASE + '/manga/' + id + '?' + _serialize({
      'includes[]': ['cover_art', 'author', 'artist']
    });
    var detailJob = _getJson(metaUrl).then(function (j) {
      var m = j && j.data;
      if (!m) throw new Error('Manga not found');
      var a = m.attributes || {};
      return {
        id: canonicalUrl,
        url: canonicalUrl,
        title: _pickTitle(a),
        altTitles: _allTitles(a),
        cover: _coverUrl(m, 512),
        coverSmall: _coverUrl(m, 256),
        description: _pickLocale(a.description, true),
        genres: _genres(a),
        tags: _tagsOf(a),
        status: _trim(a.status || ''),
        author: _people(m, 'author').join(', '),
        artist: _people(m, 'artist').join(', '),
        year: a.year ? (parseInt(a.year, 10) || null) : null,
        contentRating: _trim(a.contentRating || ''),
        isNsfw: a.contentRating === 'erotica' || a.contentRating === 'pornographic',
        demographic: _trim(a.publicationDemographic || ''),
        originalLanguage: _trim(a.originalLanguage || ''),
        lastChapter: _trim(a.lastChapter || ''),
        lastVolume: _trim(a.lastVolume || ''),
        links: _links(a),
        availableLanguages: _isArr(a.availableTranslatedLanguages) ? a.availableTranslatedLanguages : [],
        chapters: [],
        episodes: [],
        type: 'manga',
        contentType: 'manga',
        sourceId: SOURCE_ID
      };
    });

    return Promise.all([detailJob, getChapters(canonicalUrl), _stats(id), _related(id, t)])
      .then(function (res) {
        var det = res[0];
        det.chapters = res[1] || [];
        det.episodes = det.chapters;
        det.chapterCount = det.chapters.length;
        det.rating = res[2].bayesian;
        det.ratingAverage = res[2].average;
        det.follows = res[2].follows;
        det.related = res[3] || [];
        return det;
      });
  }).catch(function () {
    return _emptyDetail(fullUrl);
  });
}

/* ------------------------------------------------------------------ pages */

function _buildPages(serverJson, quality) {
  if (!serverJson || !serverJson.baseUrl || !serverJson.chapter || !serverJson.chapter.hash) return [];
  var base = String(serverJson.baseUrl).replace(/\/+$/, '');
  var hash = String(serverJson.chapter.hash);
  var mode = quality === 'data-saver' ? 'data-saver' : 'data';
  var list = (mode === 'data-saver' ? serverJson.chapter.dataSaver : serverJson.chapter.data) || [];
  if (!_isArr(list) || !list.length) {
    mode = 'data';
    list = serverJson.chapter.data || [];
  }
  var out = [];
  for (var i = 0; i < list.length; i++) {
    if (!list[i]) continue;
    out.push({
      url: base + '/' + mode + '/' + hash + '/' + list[i],
      fallback: UPLOADS_BASE + '/' + mode + '/' + hash + '/' + list[i]
    });
  }
  return out;
}

function _collect(chapterUrl) {
  var t = _parseTarget(chapterUrl);
  if (!t.id) return Promise.resolve([]);
  var apiUrl = API_BASE + '/at-home/server/' + t.id;
  return _cached('athome:' + t.id, 240000, function () {
    return _getJson(apiUrl, 'athome');
  }).then(function (j) {
    return _buildPages(j, t.quality);
  }).catch(function () { return []; });
}

function getPages(chapterUrl) {
  return _collect(chapterUrl).then(function (pages) {
    return {
      images: pages.map(function (p) { return p.url; }),
      fallbacks: pages.map(function (p) { return p.fallback; })
    };
  });
}

function getStreams(chapterUrl) {
  return _collect(chapterUrl).then(function (pages) {
    var out = [];
    for (var i = 0; i < pages.length; i++) {
      out.push({
        name: 'Page ' + (i + 1),
        url: pages[i].url,
        fallbackUrl: pages[i].fallback,
        type: 'image',
        headers: IMAGE_HEADERS
      });
    }
    return out;
  });
}

function getChapterContent(chapterUrl) {
  return getPages(chapterUrl);
}

/* -------------------------------------------------------------- utilities */

function getRelated(url) {
  var t = _parseTarget(url);
  if (!t.id) return Promise.resolve([]);
  return _related(t.id, t);
}

function getRandomManga() { return getRandom(); }
