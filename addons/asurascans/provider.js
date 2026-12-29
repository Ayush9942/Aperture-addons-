/**
 * AsuraScans addon — api.asurascans.com (direct, no proxy required for API)
 * Fixes live API quirks: sort=popular|rating (default latest), limit/offset pagination,
 * top-level detail payload ({ series, recommended_series }), cover_url on recs,
 * double-escaped HTML descriptions, safe timers, and proxy fallbacks for CDN images.
 * version 1.2
 */
var VERSION = '1.2';
var API = 'https://api.asurascans.com';
var PROXY = 'https://manga-scrape-api.vercel.app';
var SITE = 'https://asurascans.com';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'asurascans';
var UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var HAS_TIMER = typeof setTimeout === 'function';

var ROWS = [
  { id: 'popular', name: 'Popular', sort: 'popular' },
  { id: 'latest', name: 'Latest Updates', sort: '' },
  { id: 'top', name: 'Top Rated', sort: 'rating' }
];

var IMAGE_HEADERS = { 'Referer': SITE + '/', 'User-Agent': UA };

function _arr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function _trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function _sleep(ms) {
  if (!HAS_TIMER || ms <= 0) return Promise.resolve();
  return new Promise(function (r) { setTimeout(r, ms); });
}

function _dec(s) {
  return String(s == null ? '' : s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#8217;/g, '\u2019').replace(/&#8211;/g, '\u2013')
    .replace(/&#8220;/g, '\u201c').replace(/&#8221;/g, '\u201d')
    .replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '\u2014').replace(/&hellip;/g, '\u2026')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
}

function _strip(s) {
  var t = _dec(String(s == null ? '' : s));
  t = t.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  t = _dec(t);
  return t.replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+|\s+$/g, '');
}

function _normalizeImg(u) {
  var s = _trim(u);
  if (!s) return '';
  if (s.indexOf('//') === 0) s = 'https:' + s;
  else if (s.indexOf('http://') === 0) s = 'https://' + s.slice(7);
  return s.replace(/^(https:\/\/[^\/]+)\/\/+/, '$1/');
}
function _proxyImg(u) { return u ? PROXY + '/api/proxy/image?url=' + _enc(u) : ''; }

function _req(url, tries) {
  tries = tries || 0;
  return fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json, text/plain, */*',
      'Referer': SITE + '/',
      'Origin': SITE
    },
    timeoutMs: 8000
  }).then(function (r) {
    var st = (r && r.status) || 0;
    if (st && (st === 429 || st >= 500) && tries < 1) {
      return _sleep(300).then(function () { return _req(url, tries + 1); });
    }
    if (!r) throw new Error('empty response');
    if (st && (st < 200 || st >= 400)) throw new Error('HTTP ' + st);
    return typeof r.text === 'function' ? r.text() : Promise.resolve(r.body == null ? '' : String(r.body));
  }, function (e) {
    if (tries < 1) return _sleep(300).then(function () { return _req(url, tries + 1); });
    throw e;
  });
}

function _json(url) {
  return _req(url).then(function (t) {
    try { return JSON.parse(t); } catch (e) { return null; }
  });
}

var _cache = {};
function _cached(k, ttl, fn) {
  var h = _cache[k];
  if (h && Date.now() - h.at < ttl) return Promise.resolve(h.val);
  return fn().then(function (v) { _cache[k] = { at: Date.now(), val: v }; return v; });
}

function _itemUrl(slug) { return SITE + '/series/' + slug; }
function _chapUrl(slug, n) { return SITE + '/series/' + slug + '/' + n; }
function _slugOf(url) {
  var m = /\/series\/([^/?#]+)/.exec(String(url || ''));
  return m ? m[1] : '';
}
function _chapParts(url) {
  var m = /\/series\/([^/?#]+)\/([^/?#]+)/.exec(String(url || ''));
  return m ? { slug: m[1], n: m[2] } : null;
}

function _mapItem(r) {
  if (!r || !r.slug) return null;
  var u = _itemUrl(r.slug);
  return {
    id: u,
    url: u,
    title: _trim(r.title) || r.slug,
    cover: _normalizeImg(r.cover || r.cover_url || ''),
    type: 'manga',
    status: _trim(r.status || ''),
    rating: typeof r.rating === 'number' ? Math.round(r.rating * 100) / 100 : null,
    year: r.release_year || null,
    sourceId: SOURCE_ID
  };
}

function _mapList(j) {
  var out = [], seen = {}, list = (j && _arr(j.data)) ? j.data : [];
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
    name: 'AsuraScans',
    contentType: 'manga',
    version: VERSION,
    defaultOrigin: SITE,
    defaultReferer: SITE + '/',
    requiresReferer: true,
    imageHeaders: IMAGE_HEADERS,
    supportsSearch: true,
    homeRows: rows
  });
}

function _browse(sort, page) {
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  var limit = 20;
  var offset = (p - 1) * limit;
  var url = API + '/api/series?limit=' + limit + '&offset=' + offset + (sort ? '&sort=' + _enc(sort) : '');
  return _cached('b:' + (sort || 'latest') + ':' + p, 180000, function () {
    return _json(url);
  });
}

function getHome() {
  return Promise.all(ROWS.map(function (row) {
    return _browse(row.sort, 1).then(function (j) {
      return { id: row.id, name: row.name, title: row.name, items: _mapList(j) };
    }).catch(function () {
      return { id: row.id, name: row.name, title: row.name, items: [] };
    });
  })).then(function (rows) {
    var out = rows.filter(function (r) { return r.items.length; });
    if (!out.length) throw new Error('AsuraScans returned no rows');
    return out;
  });
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < ROWS.length; i++) if (ROWS[i].id === rowId) row = ROWS[i];
  if (!row) row = ROWS[0];
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  return _browse(row.sort, p).then(function (j) {
    var items = _mapList(j);
    var total = (j && j.meta && typeof j.meta.total === 'number') ? j.meta.total : 0;
    var hasMore = total ? (p * 20 < total) : (items.length >= 20);
    return { items: items, hasNextPage: hasMore && items.length > 0 };
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

function search(q, page) {
  var query = _trim(q || '');
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  if (!query) return getHomePage('popular', p);
  return _json(API + '/api/search?q=' + _enc(query) + '&limit=30').then(function (j) {
    var items = _mapList(j);
    return { items: items, hasNextPage: false };
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

function getChapters(url) {
  var slug = _slugOf(url);
  if (!slug) return Promise.resolve([]);
  return _cached('c:' + slug, 180000, function () {
    return _json(API + '/api/series/' + _enc(slug) + '/chapters').catch(function () { return null; });
  }).then(function (j) {
    var list = (j && _arr(j.data)) ? j.data : [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || c.number == null) continue;
      var num = typeof c.number === 'number' ? c.number : parseFloat(c.number);
      if (isNaN(num)) continue;
      if (seen[num]) continue;
      seen[num] = 1;
      var title = _trim(c.title || '');
      var label = title ? ('Chapter ' + num + ' - ' + title) : ('Chapter ' + num);
      var cu = _chapUrl(slug, num);
      out.push({
        id: cu,
        url: cu,
        name: label,
        title: label,
        number: num,
        pages: parseInt(c.page_count, 10) || 0,
        language: 'en',
        date: c.published_at ? String(c.published_at).slice(0, 10) : null,
        premium: !!c.is_premium
      });
    }
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  }).catch(function () { return []; });
}

function getDetail(url) {
  var slug = _slugOf(url);
  var full = slug ? _itemUrl(slug) : String(url || '');
  if (!slug) {
    return Promise.resolve({
      id: full, url: full, title: '', cover: '', description: '', genres: [], status: '',
      author: '', chapters: [], episodes: [], type: 'manga', contentType: 'manga', sourceId: SOURCE_ID
    });
  }
  var infoJob = _cached('i:' + slug, 600000, function () {
    return _json(API + '/api/series/' + _enc(slug));
  }).then(function (j) {
    // Live API returns { series, recommended_series, linked_novel } at top level (no data wrapper)
    var root = (j && j.series) ? j : (j && j.data ? j.data : null);
    var s = root && root.series;
    if (!s) throw new Error('series not found');
    var genres = [], tags = _arr(s.genres) ? s.genres : [];
    for (var i = 0; i < tags.length; i++) {
      var gname = typeof tags[i] === 'string' ? tags[i] : (tags[i] && tags[i].name);
      if (gname) genres.push(_trim(gname));
    }
    var related = [];
    var rec = (root && _arr(root.recommended_series)) ? root.recommended_series : [];
    for (var r = 0; r < rec.length; r++) {
      var ri = _mapItem(rec[r]);
      if (ri) related.push(ri);
    }
    return {
      id: full,
      url: full,
      title: _trim(s.title) || slug,
      altTitles: _arr(s.alt_titles) ? s.alt_titles : (_arr(s.alternative_titles) ? s.alternative_titles : []),
      cover: _normalizeImg(s.cover || s.cover_url || ''),
      description: _strip(s.description),
      genres: genres,
      status: _trim(s.status || ''),
      author: _trim(s.author || ''),
      artist: _trim(s.artist || ''),
      rating: typeof s.rating === 'number' ? Math.round(s.rating * 100) / 100 : null,
      subtype: _trim(s.type || ''),
      year: s.release_year || null,
      bookmarkCount: s.bookmark_count || null,
      related: related,
      chapters: [],
      episodes: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID
    };
  });

  return Promise.all([infoJob, getChapters(full)]).then(function (res) {
    var det = res[0];
    det.chapters = res[1] || [];
    det.episodes = det.chapters;
    det.chapterCount = det.chapters.length;
    return det;
  }).catch(function () {
    return {
      id: full, url: full, title: '', cover: '', description: '', genres: [], status: '',
      author: '', chapters: [], episodes: [], type: 'manga', contentType: 'manga', sourceId: SOURCE_ID
    };
  });
}

function _pages(url) {
  var p = _chapParts(url);
  if (!p) return Promise.resolve({ images: [], fallbacks: [] });
  return _cached('p:' + p.slug + ':' + p.n, 600000, function () {
    return _json(API + '/api/series/' + _enc(p.slug) + '/chapters/' + _enc(p.n)).catch(function () { return null; });
  }).then(function (j) {
    var ch = (j && j.data && j.data.chapter) || (j && j.chapter);
    var list = (ch && _arr(ch.pages)) ? ch.pages : [];
    var images = [], fallbacks = [];
    for (var i = 0; i < list.length; i++) {
      var u = _normalizeImg(list[i] && (list[i].url || list[i]));
      if (!u) continue;
      images.push(u);
      fallbacks.push(_proxyImg(u));
    }
    return { images: images, fallbacks: fallbacks };
  }).catch(function () { return { images: [], fallbacks: [] }; });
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
        headers: IMAGE_HEADERS
      });
    }
    return out;
  });
}

function getChapterContent(url) { return getPages(url); }
