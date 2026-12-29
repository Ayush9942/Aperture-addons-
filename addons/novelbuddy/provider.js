/**
 * NovelBuddy addon — api.novelbuddy.me + novelbuddy.me (__NEXT_DATA__ for catalog/search)
 * Uses direct JSON API for novel metadata, FULL chapter lists (all chapters, not just
 * the 50 preview links in HTML), and clean chapter text.
 * version 1.1
 */
var VERSION = '1.1';
var API = 'https://api.novelbuddy.me';
var SITE = 'https://novelbuddy.me';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'novelbuddy';
var UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var HAS_TIMER = typeof setTimeout === 'function';

var ROWS = [
  { id: 'popular', name: 'Popular', path: '/popular' },
  { id: 'system', name: 'System & LitRPG', seed: 'system' },
  { id: 'cultivation', name: 'Cultivation', seed: 'immortal' }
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
    .replace(/&#8217;/g, '\u2019').replace(/&#8216;/g, '\u2018')
    .replace(/&#8211;/g, '\u2013').replace(/&#8212;/g, '\u2014')
    .replace(/&#8220;/g, '\u201c').replace(/&#8221;/g, '\u201d')
    .replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '\u2014').replace(/&hellip;/g, '\u2026')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
}

function _strip(s) {
  var t = String(s == null ? '' : s)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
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
  else if (s.charAt(0) === '/') s = SITE + s;
  return s;
}

function _req(url, accept, timeoutMs, tries) {
  tries = tries || 0;
  return fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': UA,
      'Accept': accept || 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': SITE + '/',
      'Origin': SITE
    },
    timeoutMs: timeoutMs || 8000
  }).then(function (r) {
    var st = (r && r.status) || 0;
    if (st && (st === 429 || st >= 500) && tries < 1) {
      return _sleep(300).then(function () { return _req(url, accept, timeoutMs, tries + 1); });
    }
    if (!r) throw new Error('empty response');
    if (st && (st < 200 || st >= 400)) throw new Error('HTTP ' + st);
    return typeof r.text === 'function' ? r.text() : Promise.resolve(r.body == null ? '' : String(r.body));
  }, function (e) {
    if (tries < 1) return _sleep(300).then(function () { return _req(url, accept, timeoutMs, tries + 1); });
    throw e;
  });
}

function _json(url, timeoutMs) {
  return _req(url, 'application/json', timeoutMs || 8000).then(function (t) {
    try { return JSON.parse(t); } catch (e) { return null; }
  });
}

function _nextData(url) {
  return _req(url, 'text/html,application/xhtml+xml', 8000).then(function (html) {
    var m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(String(html || ''));
    if (!m) return null;
    try {
      var parsed = JSON.parse(m[1]);
      return (parsed && parsed.props && parsed.props.pageProps) ? parsed.props.pageProps : null;
    } catch (e) {
      return null;
    }
  });
}

var _cache = {};
function _cached(k, ttl, fn) {
  var h = _cache[k];
  if (h && Date.now() - h.at < ttl) return Promise.resolve(h.val);
  return fn().then(function (v) { _cache[k] = { at: Date.now(), val: v }; return v; });
}

function _absUrl(path) {
  var s = _trim(path);
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  return SITE + (s.charAt(0) === '/' ? s : '/' + s);
}

function _itemHsid(url) {
  var m = /\/titles\/([A-Za-z0-9]+)(?:[-/?#]|$)/.exec(String(url || ''));
  return m ? m[1] : '';
}

function _chapParts(url) {
  var m = /\/titles\/([A-Za-z0-9]+)[^\/?#]*\/([A-Za-z0-9]+)(?:[-/?#]|$)/.exec(String(url || ''));
  return m ? { mangaId: m[1], chapId: m[2] } : null;
}

function _chapNum(seg) {
  var m = /chapter-(\d+(?:\.\d+)?)/i.exec(String(seg || ''));
  if (m) return parseFloat(m[1]);
  m = /^(\d+(?:\.\d+)?)/.exec(String(seg || ''));
  return m ? parseFloat(m[1]) : 0;
}

function _mapItem(r) {
  if (!r || !r.id) return null;
  var u = _absUrl(r.url || ('/titles/' + r.id));
  var rating = typeof r.rating === 'number' ? Math.round(r.rating * 100) / 100 : null;
  return {
    id: u,
    url: u,
    title: _trim(r.name || r.title || r.id),
    cover: _normalizeImg(r.cover || ''),
    type: 'novel',
    status: _trim(r.status || ''),
    rating: rating,
    isNsfw: !!(r.isAdult || r.is_adult),
    sourceId: SOURCE_ID
  };
}

function _mapItems(list) {
  var out = [], seen = {};
  if (!_arr(list)) return out;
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
    name: 'NovelBuddy',
    contentType: 'novel',
    version: VERSION,
    defaultOrigin: SITE,
    defaultReferer: SITE + '/',
    requiresReferer: true,
    imageHeaders: IMAGE_HEADERS,
    supportsSearch: true,
    homeRows: rows
  });
}

function _loadRow(row, page) {
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  var url = row.path
    ? (SITE + row.path + (p > 1 ? '?page=' + p : ''))
    : (SITE + '/search?q=' + _enc(row.seed) + (p > 1 ? '&page=' + p : ''));
  return _cached('r:' + row.id + ':' + p, 300000, function () {
    return _nextData(url).then(function (pp) {
      if (!pp) return { items: [], hasNextPage: false };
      var raw = pp.items || pp.ssrItems || [];
      var pag = pp.pagination || pp.ssrPagination || {};
      var items = _mapItems(raw);
      return { items: items, hasNextPage: !!(pag.has_next && items.length > 0) };
    }).catch(function () { return { items: [], hasNextPage: false }; });
  });
}

function getHome() {
  return Promise.all(ROWS.map(function (row) {
    return _loadRow(row, 1).then(function (res) {
      return { id: row.id, name: row.name, title: row.name, items: res.items };
    }).catch(function () {
      return { id: row.id, name: row.name, title: row.name, items: [] };
    });
  })).then(function (rows) {
    var out = rows.filter(function (r) { return r.items.length; });
    if (!out.length) throw new Error('NovelBuddy returned no rows');
    return out;
  });
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < ROWS.length; i++) if (ROWS[i].id === rowId) row = ROWS[i];
  if (!row) row = ROWS[0];
  return _loadRow(row, page || 1);
}

function search(q, page) {
  var query = _trim(q || '');
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  if (!query) return getHomePage('popular', p);
  var url = SITE + '/search?q=' + _enc(query) + (p > 1 ? '&page=' + p : '');
  return _nextData(url).then(function (pp) {
    if (!pp) return { items: [], hasNextPage: false };
    var items = _mapItems(pp.ssrItems || pp.items || []);
    var pag = pp.ssrPagination || pp.pagination || {};
    return { items: items, hasNextPage: !!(pag.has_next && items.length > 0) };
  }).catch(function () { return { items: [], hasNextPage: false }; });
}

function getChapters(url) {
  var hsid = _itemHsid(url);
  if (!hsid) return Promise.resolve([]);
  return _cached('c:' + hsid, 300000, function () {
    return _json(API + '/titles/' + _enc(hsid) + '/chapters', 10000).catch(function () { return null; });
  }).then(function (j) {
    var list = (j && j.data && _arr(j.data.chapters)) ? j.data.chapters : [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.id) continue;
      if (seen[c.id]) continue;
      seen[c.id] = 1;
      var num = typeof c.number === 'number' ? c.number : parseFloat(c.number);
      if (isNaN(num) || num <= 0) num = _chapNum(c.slug || c.name || '');
      if (!num) num = list.length - i;
      var label = _trim(c.name || '') || ('Chapter ' + num);
      var cu = _absUrl(c.url || ('/titles/' + hsid + '/' + c.id));
      out.push({
        id: cu,
        url: cu,
        name: label,
        title: label,
        number: num,
        pages: 0,
        language: 'en',
        date: c.updated_at ? String(c.updated_at).slice(0, 10) : null
      });
    }
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  }).catch(function () { return []; });
}

function getDetail(url) {
  var hsid = _itemHsid(url);
  var full = _absUrl(url);
  if (!hsid) {
    return Promise.resolve({
      id: full, url: full, title: '', cover: '', description: '', genres: [], status: '',
      author: '', chapters: [], episodes: [], type: 'novel', contentType: 'novel', sourceId: SOURCE_ID
    });
  }
  var infoJob = _cached('i:' + hsid, 600000, function () {
    return _json(API + '/titles/' + _enc(hsid), 8000);
  }).then(function (j) {
    var t = j && j.data && j.data.title;
    if (!t) throw new Error('novel not found');
    var canonUrl = _absUrl(t.url || full);
    var genres = [], rawG = _arr(t.genres) ? t.genres : [];
    for (var i = 0; i < rawG.length && genres.length < 16; i++) {
      var g = typeof rawG[i] === 'string' ? rawG[i] : (rawG[i] && rawG[i].name);
      if (g) genres.push(_trim(g));
    }
    var author = '';
    if (_arr(t.authors) && t.authors.length) {
      var names = [];
      for (var a = 0; a < t.authors.length; a++) {
        var an = typeof t.authors[a] === 'string' ? t.authors[a] : (t.authors[a] && t.authors[a].name);
        if (an) names.push(_trim(an));
      }
      author = names.join(', ');
    }
    var alts = [];
    if (_arr(t.alt_names)) {
      for (var k = 0; k < t.alt_names.length; k++) {
        var al = typeof t.alt_names[k] === 'string' ? t.alt_names[k] : (t.alt_names[k] && t.alt_names[k].name);
        if (al) alts.push(_trim(al));
      }
    }
    return {
      id: canonUrl,
      url: canonUrl,
      title: _trim(t.name || hsid),
      altTitles: alts,
      cover: _normalizeImg(t.cover || ''),
      description: _strip(t.summary || ''),
      genres: genres,
      status: _trim(String(t.status || '')).toLowerCase(),
      author: author,
      rating: typeof t.rating === 'number' ? Math.round(t.rating * 100) / 100 : null,
      isNsfw: !!t.is_adult,
      chapters: [],
      episodes: [],
      type: 'novel',
      contentType: 'novel',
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
      author: '', chapters: [], episodes: [], type: 'novel', contentType: 'novel', sourceId: SOURCE_ID
    };
  });
}

function _chapterText(url) {
  var p = _chapParts(url);
  if (!p) return Promise.resolve(null);
  return _cached('x:' + p.mangaId + ':' + p.chapId, 900000, function () {
    return _json(API + '/titles/' + _enc(p.mangaId) + '/chapters/' + _enc(p.chapId), 8000)
      .catch(function () { return null; });
  }).then(function (j) {
    var d = j && j.data;
    var ch = d && d.chapter;
    if (!ch) return null;
    return {
      content: _strip(ch.content || ''),
      title: _trim(ch.name || ''),
      nextChapter: d.next_chapter && d.next_chapter.url ? _absUrl(d.next_chapter.url) : null,
      prevChapter: d.previous_chapter && d.previous_chapter.url ? _absUrl(d.previous_chapter.url) : null,
      wordCount: ch.word_count || 0,
      readingTimeMinutes: ch.reading_time_minutes || 0
    };
  }).catch(function () { return null; });
}

function getPages(url) {
  return _chapterText(url).then(function (j) {
    return { content: j ? j.content : '' };
  });
}

function getStreams() { return Promise.resolve([]); }

function getChapterContent(url) {
  return _chapterText(url).then(function (j) {
    return {
      content: j ? j.content : '',
      title: j ? j.title : '',
      nextChapter: j ? j.nextChapter : null,
      prevChapter: j ? j.prevChapter : null
    };
  });
}
