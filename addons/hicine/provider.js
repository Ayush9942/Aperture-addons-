// Hicine — metadata & catalog provider for https://hicine.one/
//
// Classic ES5 script compatible with Aperture's NuvioJsRunner WebView sandbox
// (no ES module `export`/`import`, bridged `fetch()` returning `{ status, headers, body }`).
// Uses Hicine's public /hapi JSON endpoints with `?from=hicine&verified=true`.
// Note: Catalog/metadata only — no direct stream extractor is declared.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'hicine';

var BASE_URL = 'https://hicine.one';
var LOGO_URL = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/hicine/logo.png';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var GATE_QS = 'from=hicine&verified=true';

function getInfo() {
  return {
    name: 'Hicine',
    lang: 'en',
    baseUrl: BASE_URL,
    logo: LOGO_URL,
    type: 'movie',
    version: '1.2',
    skipTimings: {
      provider: 'theintrodb',
      baseUrl: 'https://api.theintrodb.org/v4',
      pathTemplate: '/media?tmdb_id={tmdbId}&season={season}&episode={episode}',
      moviePathTemplate: '/media?tmdb_id={tmdbId}',
      idSource: 'tmdbId',
      fallback: {
        provider: 'introdb',
        baseUrl: 'https://api.introdb.app',
        pathTemplate: '/segments?imdb_id={imdbId}&season={season}&episode={episode}',
        moviePathTemplate: '/segments?imdb_id={imdbId}&is_movie=true',
        idSource: 'imdbId'
      }
    }
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────
function _trim(s) {
  return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
}

function _slug(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'row';
}

function _extractId(input) {
  var raw = _trim(input);
  var m = raw.match(/\/title\/([0-9a-f]{8,32})/i) || raw.match(/[?&]c=([0-9a-f]{8,32})/i);
  if (m) return m[1].toLowerCase();
  if (/^[0-9a-f]{8,32}$/i.test(raw)) return raw.toLowerCase();
  return '';
}

function _titleUrl(id) {
  return BASE_URL + '/title/' + id;
}

function _abs(u) {
  var s = _trim(u);
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE_URL + s;
  return BASE_URL + '/' + s;
}

function _getJson(path, ref) {
  var sep = path.indexOf('?') === -1 ? '?' : '&';
  var url = BASE_URL + path + sep + GATE_QS;
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Referer': ref || (BASE_URL + '/')
    },
    timeoutMs: 12000
  }).then(function (r) {
    if (!r || (r.status && r.status >= 400)) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  }).catch(function () { return null; });
}

function _mapItem(raw) {
  if (!raw || !raw.id) return null;
  var id = String(raw.id);
  var isSeries = String(raw.kind || '').toLowerCase() === 'series' || Boolean(raw.season);
  var url = _titleUrl(id);
  return {
    id: url,
    title: _trim(raw.title || raw.full || 'Untitled'),
    cover: _abs(raw.poster || null),
    url: url,
    type: isSeries ? 'series' : 'movie',
    year: raw.year ? String(raw.year) : null,
    sourceId: SOURCE_ID
  };
}

function _mapItems(list) {
  var out = [];
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var item = _mapItem(list[i]);
    if (item) out.push(item);
  }
  return out;
}

function _rowId(row, idx) {
  var key = (row && (row.title || row.id || row.cat)) || ('row-' + idx);
  return _slug(key);
}

// ── public API ───────────────────────────────────────────────────────────────
function getHome(opts) {
  return _getJson('/hapi/home').then(function (data) {
    var rows = (data && data.rows) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var items = _mapItems((r && r.items) || []);
      if (!items.length) continue;
      out.push({
        title: _trim((r && r.title) || 'Latest'),
        id: _rowId(r, i),
        items: items
      });
    }
    return out;
  }).catch(function () { return []; });
}

function _browseType(rowId) {
  var id = String(rowId || '').toLowerCase();
  if (id.indexOf('anime') !== -1) return 'anime';
  if (id.indexOf('series') !== -1 || id.indexOf('drama') !== -1 || id.indexOf('korean') !== -1) return 'series';
  if (id.indexOf('movie') !== -1) return 'movies';
  return 'explore';
}

function getHomePage(rowId, page, opts) {
  var safePage = Math.max(1, parseInt(page, 10) || 1);
  var type = _browseType(rowId);
  return _getJson('/hapi/browse?type=' + encodeURIComponent(type) + '&page=' + safePage).then(function (data) {
    return _mapItems((data && data.items) || []);
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  var term = _trim(query);
  if (!term) return Promise.resolve([]);
  var safePage = Math.max(1, parseInt(page, 10) || 1);
  return _getJson('/hapi/search?q=' + encodeURIComponent(term) + '&page=' + safePage).then(function (data) {
    return _mapItems((data && data.items) || []);
  }).catch(function () { return []; });
}

function _mapEpisodes(data, id) {
  var groups = (data && data.groups) || [];
  var out = [];
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i] || {};
    var label = _trim(g.head || ((g.season ? ('Season ' + g.season + ' ') : '') + (g.quality || ('Item ' + (i + 1)))));
    var k = g.k ? String(g.k) : '';
    out.push({
      id: k ? ('hicine-' + id + '-' + i) : ('E' + (i + 1)),
      number: i + 1,
      title: label,
      url: k ? (BASE_URL + '/hapi/go?k=' + encodeURIComponent(k) + '&' + GATE_QS) : _titleUrl(id)
    });
  }
  return out;
}

function getDetail(url, opts) {
  var id = _extractId(url);
  if (!id) return Promise.reject(new Error('Hicine: invalid title URL'));
  var pageUrl = _titleUrl(id);
  return _getJson('/hapi/t?c=' + encodeURIComponent(id), pageUrl).then(function (data) {
    if (!data || (!data.title && !data.full)) {
      throw new Error('Hicine: title not found');
    }
    var meta = data.meta || {};
    var isSeries = String(data.kind || '').toLowerCase() === 'series';
    var episodes = _mapEpisodes(data, id);
    var year = data.year ? String(data.year) : null;
    if (!year && data.full) {
      var ym = String(data.full).match(/\b(19|20)\d{2}\b/);
      if (ym) year = ym[0];
    }
    var detail = {
      id: pageUrl,
      title: _trim(data.title || meta.name || data.full || 'Untitled'),
      cover: _abs(meta.poster || null),
      url: pageUrl,
      description: _trim(meta.description || data.plot || ''),
      status: 'unknown',
      genres: [],
      studios: [],
      type: isSeries ? 'series' : 'movie',
      sourceId: SOURCE_ID,
      episodes: episodes,
      year: year,
      subCount: episodes.length,
      dubCount: 0
    };
    if (data.imdb && /^tt\d+$/i.test(String(data.imdb))) {
      detail.imdbId = String(data.imdb);
    }
    return detail;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return (d && d.episodes) || [];
  });
}

function getVideoSources(episodeUrl) {
  return Promise.reject(new Error('Hicine is catalog/metadata only'));
}