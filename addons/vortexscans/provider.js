/**
 * VortexScans addon — vortexscans.org, catalog/info/chapters via manga-scrape-api.vercel.app
 * and chapter pages extracted directly from vortexscans.org HTML (upstream API returns empty pages),
 * with API proxy fallback for images.
 * version 1.1
 */
var VERSION = '1.1';
var API = 'https://manga-scrape-api.vercel.app';
var CFG = {
  id: 'vortexscans',
  name: 'VortexScans',
  kind: 'manga',
  origin: 'https://vortexscans.org',
  itemPath: '/series/{id}',
  chapterPath: '/series/{id}/chapter-{n}',
  imageHeaders: { 'Referer': 'https://vortexscans.org/' }
};
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : CFG.id;
var KIND = CFG.kind;
var UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var HAS_TIMER = typeof setTimeout === 'function';

var ROWS = [
  { id: 'latest', name: 'Latest Updates', seeds: ['return', 'regressed', 'awakened', 'rebirth'] },
  { id: 'action', name: 'Action', seeds: ['blade', 'guild', 'monster', 'cultivation'] },
  { id: 'fantasy', name: 'Fantasy', seeds: ['magic', 'immortal', 'kingdom', 'prophecy'] }
];

function _has(o, k) { return o && Object.prototype.hasOwnProperty.call(o, k); }
function _arr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function _trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
function _cleanTitle(s) { return _trim(String(s == null ? '' : s).replace(/\s+/g, ' ')); }
function _decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
}
function _stripHtml(s) {
  var t = String(s == null ? '' : s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  t = _decodeEntities(t);
  return _trim(t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'));
}
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function _sleep(ms) {
  if (!HAS_TIMER || ms <= 0) return Promise.resolve();
  return new Promise(function (r) { setTimeout(r, ms); });
}
function _qs(o) {
  var p = [];
  for (var k in o) {
    if (_has(o, k) && o[k] != null && o[k] !== '') p.push(k + '=' + _enc(o[k]));
  }
  return p.join('&');
}

function _req(url, accept, tries) {
  tries = tries || 0;
  return fetch(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, 'Accept': accept || 'application/json' },
    timeoutMs: 8000
  }).then(function (r) {
    var st = (r && r.status) || 0;
    if (st && (st === 429 || st >= 500) && tries < 1) {
      return _sleep(300).then(function () { return _req(url, accept, tries + 1); });
    }
    if (!r) throw new Error('empty response');
    if (st && (st < 200 || st >= 400)) throw new Error('HTTP ' + st);
    return typeof r.text === 'function' ? r.text() : Promise.resolve(r.body == null ? '' : String(r.body));
  }, function (e) {
    if (tries < 1) return _sleep(300).then(function () { return _req(url, accept, tries + 1); });
    throw e;
  });
}

function _json(url) {
  return _req(url, 'application/json').then(function (t) {
    try { return JSON.parse(t); } catch (e) { return null; }
  });
}

var _cache = {};
function _cached(k, ttl, fn) {
  var h = _cache[k];
  if (h && Date.now() - h.at < ttl) return Promise.resolve(h.val);
  return fn().then(function (v) { _cache[k] = { at: Date.now(), val: v }; return v; });
}

function _api(op, p) {
  var q = _qs(p || {});
  var base = API + '/api/scrape/' + op;
  return base + '?' + (q ? q + '&' : '') + 'provider=' + _enc(CFG.id);
}

var ITEM_RE = /\/series\/([^/?#]+)(?:[/?#]|$)/;
var CHAP_RE = /\/series\/([^/?#]+)\/chapter-([^/?#]+)(?:[/?#]|$)/;

function _itemUrl(id) { return CFG.origin + CFG.itemPath.replace('{id}', id); }
function _chapUrl(id, n) { return CFG.origin + CFG.chapterPath.replace('{id}', id).replace('{n}', n); }
function _itemId(url) { var m = ITEM_RE.exec(String(url || '')); return m ? m[1] : ''; }
function _chapParts(url) { var m = CHAP_RE.exec(String(url || '')); return m ? { id: m[1], n: m[2] } : null; }

function _normalizeImg(u) {
  var s = _trim(u);
  if (!s) return '';
  if (s.indexOf('//') === 0) s = 'https:' + s;
  else if (s.indexOf('http://') === 0) s = 'https://' + s.slice(7);
  return s.replace(/^(https:\/\/[^\/]+)\/\/+/, '$1/');
}
function _proxyImg(u) { return u ? API + '/api/proxy/image?url=' + _enc(u) : ''; }

function _mapItem(r) {
  if (!r || !r.id) return null;
  var sid = String(r.id);
  // Skip empty novel entries mixed into manga search results
  if (/-novel$/i.test(sid) || /novel/i.test(String(r.subtype || ''))) return null;
  var u = _itemUrl(sid);
  return {
    id: u,
    url: u,
    title: _cleanTitle(r.title) || sid,
    cover: _normalizeImg(r.image),
    type: KIND,
    status: _trim(r.status || ''),
    rating: typeof r.rating === 'number' ? r.rating : null,
    sourceId: SOURCE_ID
  };
}

function _mapList(j) {
  var out = [], seen = {}, list = (j && _arr(j.results)) ? j.results : [];
  for (var i = 0; i < list.length; i++) {
    var it = _mapItem(list[i]);
    if (!it || seen[it.id]) continue;
    seen[it.id] = 1;
    out.push(it);
  }
  return out;
}

function getInfo() {
  var rows = [];
  for (var i = 0; i < ROWS.length; i++) rows.push({ id: ROWS[i].id, name: ROWS[i].name, title: ROWS[i].name });
  return Promise.resolve({
    id: SOURCE_ID,
    name: CFG.name,
    contentType: KIND,
    version: VERSION,
    defaultOrigin: CFG.origin,
    defaultReferer: CFG.origin + '/',
    requiresReferer: true,
    imageHeaders: CFG.imageHeaders,
    supportsSearch: true,
    homeRows: rows
  });
}

function _seedSearch(seed) {
  return _cached('s:' + seed, 300000, function () {
    return _json(_api('search', { query: seed })).then(_mapList).catch(function () { return []; });
  });
}

function _merge(seeds) {
  return Promise.all(seeds.map(_seedSearch)).then(function (lists) {
    var out = [], seen = {};
    for (var i = 0; i < lists.length; i++) {
      for (var j = 0; j < lists[i].length; j++) {
        var it = lists[i][j];
        if (seen[it.id]) continue;
        seen[it.id] = 1;
        out.push(it);
      }
    }
    return out.slice(0, 24);
  });
}

function getHome() {
  return Promise.all(ROWS.map(function (row) {
    return _merge(row.seeds.slice(0, 2))
      .then(function (items) { return { id: row.id, name: row.name, title: row.name, items: items }; })
      .catch(function () { return { id: row.id, name: row.name, title: row.name, items: [] }; });
  })).then(function (rows) {
    var out = rows.filter(function (r) { return r.items.length; });
    if (!out.length) throw new Error('No catalog rows from ' + CFG.name);
    return out;
  });
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < ROWS.length; i++) if (ROWS[i].id === rowId) row = ROWS[i];
  if (!row) row = ROWS[0];
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  var start = Math.min(1 + (p - 1), row.seeds.length - 1);
  var slice = row.seeds.slice(start, start + 2);
  if (!slice.length) return Promise.resolve({ items: [], hasNextPage: false });
  return _merge(slice).then(function (items) {
    return { items: items, hasNextPage: start + 2 < row.seeds.length && items.length > 0 };
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

function search(q, page) {
  var query = _cleanTitle(q || '');
  if (!query) return getHomePage('latest', page || 1);
  var p = parseInt(page, 10) || 1;
  var params = { query: query };
  if (p > 1) params.page = p;
  return _json(_api('search', params)).then(function (j) {
    var items = _mapList(j);
    return { items: items, hasNextPage: items.length >= 20 };
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

function getChapters(url) {
  var id = _itemId(url);
  if (!id) return Promise.resolve([]);
  return _cached('c:' + id, 300000, function () {
    return _json(_api('chapters', { id: id })).catch(function () { return null; });
  }).then(function (j) {
    var list = (j && _arr(j.chapters)) ? j.chapters : [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      var num = typeof c.number === 'number' ? c.number : parseFloat(c.number);
      if (isNaN(num)) num = i + 1;
      var key = String(num);
      if (seen[key]) continue;
      seen[key] = 1;
      var label = _cleanTitle(c.title) || ('Chapter ' + num);
      var slug = '';
      if (c.url) {
        var cm = /\/chapter-([^/?#]+)/.exec(String(c.url));
        if (cm) slug = cm[1];
      }
      if (!slug) slug = String(num);
      var cu = _chapUrl(id, slug);
      out.push({
        id: cu,
        url: cu,
        name: label,
        title: label,
        number: num,
        volume: c.volume != null ? String(c.volume) : null,
        scanlator: _cleanTitle(c.group || c.scanlator || '') || null,
        language: _trim(c.lang || 'en'),
        pages: parseInt(c.pages, 10) || 0,
        date: c.publishedAt ? String(c.publishedAt).slice(0, 10) : null
      });
    }
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  }).catch(function () { return []; });
}

function getDetail(url) {
  var id = _itemId(url);
  var full = id ? _itemUrl(id) : String(url || '');
  if (!id) {
    return Promise.resolve({
      id: full, url: full, title: '', cover: '', description: '', genres: [], status: '',
      author: '', chapters: [], episodes: [], type: KIND, contentType: KIND, sourceId: SOURCE_ID
    });
  }
  var infoJob = _cached('i:' + id, 600000, function () {
    return _json(_api('info', { id: id }));
  }).then(function (j) {
    var d = j || {};
    var g = [];
    if (_arr(d.genres)) {
      for (var i = 0; i < d.genres.length && g.length < 16; i++) {
        var gn = _cleanTitle(d.genres[i]);
        if (gn) g.push(gn);
      }
    }
    return {
      id: full,
      url: full,
      title: _cleanTitle(d.title) || id,
      altTitles: _arr(d.altTitles) ? d.altTitles : [],
      cover: _normalizeImg(d.image),
      description: _stripHtml(d.description),
      genres: g,
      status: _trim(d.status || ''),
      author: _cleanTitle(d.author || ''),
      artist: _cleanTitle(d.artist || ''),
      rating: typeof d.rating === 'number' ? d.rating : null,
      subtype: _trim(d.subtype || ''),
      totalChapters: parseInt(d.totalChapters, 10) || null,
      chapters: [],
      episodes: [],
      type: KIND,
      contentType: KIND,
      sourceId: SOURCE_ID
    };
  });

  return Promise.all([infoJob, getChapters(full)]).then(function (res) {
    var det = res[0];
    det.chapters = res[1] || [];
    det.episodes = det.chapters;
    return det;
  }).catch(function () {
    return {
      id: full, url: full, title: '', cover: '', description: '', genres: [], status: '',
      author: '', chapters: [], episodes: [], type: KIND, contentType: KIND, sourceId: SOURCE_ID
    };
  });
}

function _extractVortexPages(html) {
  var unesc = String(html || '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  var re = /https:\/\/storage\.vortexscans\.org\/+upload\/series\/[^"'\s<>\\)]+\.(?:webp|jpg|jpeg|png|gif)/gi;
  var images = [], fallbacks = [], seen = {}, m;
  while ((m = re.exec(unesc)) !== null) {
    var clean = _normalizeImg(m[0]);
    if (!clean || seen[clean]) continue;
    seen[clean] = 1;
    if (/\/(featured|outro|intro|cover|thumbnail|banner|promo|avatar|logo)\//i.test(clean)) continue;
    images.push(clean);
    fallbacks.push(_proxyImg(clean));
  }
  return { images: images, fallbacks: fallbacks };
}

function _pages(url) {
  var parts = _chapParts(url);
  if (!parts) return Promise.resolve({ images: [], fallbacks: [] });
  return _cached('p:' + parts.id + ':' + parts.n, 600000, function () {
    var chapterPageUrl = _chapUrl(parts.id, parts.n);
    return _req(chapterPageUrl, 'text/html')
      .then(_extractVortexPages)
      .catch(function () { return { images: [], fallbacks: [] }; })
      .then(function (res) {
        if (res.images.length) return res;
        return _json(_api('pages', { id: parts.id, chapterNumber: parts.n }))
          .then(function (j) {
            var list = (j && _arr(j.pages)) ? j.pages : [];
            var images = [], fallbacks = [];
            for (var i = 0; i < list.length; i++) {
              var clean = _normalizeImg(list[i] && (list[i].url || list[i]));
              if (!clean) continue;
              images.push(clean);
              fallbacks.push(_proxyImg(clean));
            }
            return { images: images, fallbacks: fallbacks };
          })
          .catch(function () { return { images: [], fallbacks: [] }; });
      });
  });
}

function getPages(url) {
  return _pages(url);
}

function getStreams(url) {
  return _pages(url).then(function (res) {
    var out = [];
    for (var i = 0; i < res.images.length; i++) {
      out.push({
        name: 'Page ' + (i + 1),
        url: res.images[i],
        fallbackUrl: res.fallbacks[i] || '',
        type: 'image',
        headers: CFG.imageHeaders
      });
    }
    return out;
  });
}
