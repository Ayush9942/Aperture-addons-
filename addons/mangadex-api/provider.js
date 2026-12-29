/**
 * MangaDex API addon — api.mangadex.org (REST API v5)
 * Classic ES5 only. Uses official MangaDex v5 endpoints:
 *   - GET /manga (catalogs & search)
 *   - GET /manga/{id} (detail)
 *   - GET /manga/{id}/feed (chapter list, English readable chapters, deduped)
 *   - GET /at-home/server/{chapterId} (page server & image URLs)
 * version 1.2
 */

var VERSION = '1.2';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'mangadex-api';
var API_BASE = 'https://api.mangadex.org';
var SITE_BASE = 'https://mangadex.org';
var UPLOADS_BASE = 'https://uploads.mangadex.org';
var UA = 'ApertureMangaDex/' + VERSION + ' (https://github.com/Ayush9942/Aperture-addons-)';
var PAGE_LIMIT = 20;
var FEED_LIMIT = 500;
var MAX_FEED_PAGES = 6;
var UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

var IMAGE_HEADERS = {
  'User-Agent': UA,
  'Referer': SITE_BASE + '/'
};

var ROWS = [
  { id: 'popular', name: 'Popular', query: 'order[followedCount]=desc' },
  { id: 'latest', name: 'Latest Updates', query: 'order[latestUploadedChapter]=desc' },
  { id: 'top_rated', name: 'Top Rated', query: 'order[rating]=desc' },
  { id: 'newest', name: 'Recently Added', query: 'order[createdAt]=desc' }
];

var CONTENT_RATING_QS = 'contentRating[]=safe&contentRating[]=suggestive';

/* ---------------------------------------------------------------- helpers */

function _has(o, k) {
  return o && Object.prototype.hasOwnProperty.call(o, k);
}

function _isArr(v) {
  return Object.prototype.toString.call(v) === '[object Array]';
}

function _trim(s) {
  return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
}

function _enc(s) {
  return encodeURIComponent(String(s == null ? '' : s));
}

function _getJson(url) {
  return fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json'
    },
    timeoutMs: 25000
  }).then(function (r) {
    if (!r) throw new Error('Empty response from MangaDex API');
    var st = r.status || 0;
    if (st && (st < 200 || st >= 400)) throw new Error('HTTP ' + st);
    var body = typeof r.text === 'function' ? r.text() : (r.body == null ? '' : String(r.body));
    return Promise.resolve(body).then(function (txt) {
      try {
        return JSON.parse(txt);
      } catch (e) {
        throw new Error('Invalid JSON from MangaDex API');
      }
    });
  });
}

function _extractUuid(raw) {
  var m = UUID_RE.exec(String(raw || ''));
  return m ? m[0].toLowerCase() : '';
}

function _pickLocale(obj, preferEn) {
  if (!obj || typeof obj !== 'object') return '';
  if (preferEn && obj.en) return _trim(obj.en);
  if (obj['en-us']) return _trim(obj['en-us']);
  if (obj['en-gb']) return _trim(obj['en-gb']);
  if (obj['ja-ro']) return _trim(obj['ja-ro']);
  if (obj['ko-ro']) return _trim(obj['ko-ro']);
  if (obj['zh-ro']) return _trim(obj['zh-ro']);
  if (obj.ja) return _trim(obj.ja);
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

function _pickDescription(attrs) {
  if (!attrs) return '';
  return _pickLocale(attrs.description, true);
}

function _coverUrl(manga) {
  if (!manga || !manga.id || !_isArr(manga.relationships)) return '';
  for (var i = 0; i < manga.relationships.length; i++) {
    var rel = manga.relationships[i];
    if (rel && rel.type === 'cover_art' && rel.attributes && rel.attributes.fileName) {
      return UPLOADS_BASE + '/covers/' + manga.id + '/' + rel.attributes.fileName + '.512.jpg';
    }
  }
  return '';
}

function _authorName(manga) {
  if (!manga || !_isArr(manga.relationships)) return '';
  var names = [];
  for (var i = 0; i < manga.relationships.length; i++) {
    var rel = manga.relationships[i];
    if (rel && (rel.type === 'author' || rel.type === 'artist') && rel.attributes && rel.attributes.name) {
      var n = _trim(rel.attributes.name);
      if (n && names.indexOf(n) === -1) names.push(n);
    }
  }
  return names.join(', ');
}

function _genres(attrs) {
  var out = [];
  var tags = attrs && attrs.tags;
  if (!_isArr(tags)) return out;
  for (var i = 0; i < tags.length; i++) {
    var name = _pickLocale(tags[i] && tags[i].attributes && tags[i].attributes.name, true);
    if (name && out.indexOf(name) === -1) out.push(name);
    if (out.length >= 16) break;
  }
  return out;
}

function _mapItem(m) {
  if (!m || !m.id) return null;
  var attrs = m.attributes || {};
  var itemUrl = SITE_BASE + '/title/' + m.id;
  return {
    id: itemUrl,
    url: itemUrl,
    title: _pickTitle(attrs),
    cover: _coverUrl(m),
    type: 'manga',
    year: attrs.year ? (parseInt(attrs.year, 10) || null) : null,
    sourceId: SOURCE_ID
  };
}

function _mapList(data) {
  var out = [];
  var seen = {};
  var list = (data && _isArr(data.data)) ? data.data : [];
  for (var i = 0; i < list.length; i++) {
    var it = _mapItem(list[i]);
    if (!it || seen[it.id]) continue;
    seen[it.id] = 1;
    out.push(it);
  }
  return out;
}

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

function _fetchListUrl(extraQuery, page) {
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  var offset = (p - 1) * PAGE_LIMIT;
  return API_BASE + '/manga'
    + '?limit=' + PAGE_LIMIT
    + '&offset=' + offset
    + '&includes[]=cover_art'
    + '&includes[]=author'
    + '&' + CONTENT_RATING_QS
    + '&availableTranslatedLanguage[]=en'
    + '&hasAvailableChapters=true'
    + (extraQuery ? '&' + extraQuery : '');
}

/* ------------------------------------------------------------------- info */

function getInfo() {
  var homeRows = [];
  for (var i = 0; i < ROWS.length; i++) {
    homeRows.push({ id: ROWS[i].id, name: ROWS[i].name, title: ROWS[i].name });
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
    homeRows: homeRows
  });
}

/* ------------------------------------------------------------------- home */

function getHome() {
  var jobs = [];
  for (var i = 0; i < ROWS.length; i++) {
    jobs.push((function (row) {
      return _getJson(_fetchListUrl(row.query, 1))
        .then(function (j) {
          return { id: row.id, name: row.name, title: row.name, items: _mapList(j) };
        })
        .catch(function () {
          return { id: row.id, name: row.name, title: row.name, items: [] };
        });
    })(ROWS[i]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].items && rows[i].items.length) out.push(rows[i]);
    }
    if (!out.length) throw new Error('MangaDex API returned no catalog rows');
    return out;
  });
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < ROWS.length; i++) {
    if (ROWS[i].id === rowId) { row = ROWS[i]; break; }
  }
  if (!row) row = ROWS[0];
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  return _getJson(_fetchListUrl(row.query, p)).then(function (j) {
    var items = _mapList(j);
    var total = (j && typeof j.total === 'number') ? j.total : 0;
    var offset = (p - 1) * PAGE_LIMIT;
    return { items: items, hasNextPage: offset + items.length < total && items.length > 0 };
  }).catch(function () {
    return { items: [], hasNextPage: false };
  });
}

/* ----------------------------------------------------------------- search */

function search(q, page) {
  var query = _trim(q || '');
  var p = parseInt(page, 10) || 1;
  if (p < 1) p = 1;
  if (!query) return getHomePage('popular', p);
  var url = _fetchListUrl('title=' + _enc(query) + '&order[relevance]=desc', p);
  return _getJson(url).then(function (j) {
    var items = _mapList(j);
    var total = (j && typeof j.total === 'number') ? j.total : 0;
    var offset = (p - 1) * PAGE_LIMIT;
    return { items: items, hasNextPage: offset + items.length < total && items.length > 0 };
  }).catch(function () {
    return { items: [], hasNextPage: false };
  });
}

/* --------------------------------------------------------------- chapters */

function _fetchFeedPages(mangaId, lang) {
  var all = [];
  function load(pageIdx) {
    var offset = pageIdx * FEED_LIMIT;
    var url = API_BASE + '/manga/' + mangaId + '/feed'
      + '?limit=' + FEED_LIMIT
      + '&offset=' + offset
      + '&includeExternalUrl=0'
      + '&includeEmptyPages=0'
      + '&order[chapter]=asc'
      + '&order[volume]=asc'
      + '&includes[]=scanlation_group'
      + '&' + CONTENT_RATING_QS
      + (lang ? '&translatedLanguage[]=' + _enc(lang) : '');
    return _getJson(url).then(function (j) {
      var list = (j && _isArr(j.data)) ? j.data : [];
      for (var i = 0; i < list.length; i++) all.push(list[i]);
      var total = (j && typeof j.total === 'number') ? j.total : all.length;
      if (list.length === FEED_LIMIT && offset + list.length < total && pageIdx + 1 < MAX_FEED_PAGES) {
        return load(pageIdx + 1);
      }
      return all;
    });
  }
  return load(0);
}

function _mapChapters(rawList) {
  // Deduplicate multiple scanlations of the same chapter number, keeping the
  // entry with the most pages (tie-break: newest publishAt).
  var byKey = {};
  var order = [];
  for (var i = 0; i < rawList.length; i++) {
    var ch = rawList[i];
    if (!ch || !ch.id) continue;
    var attrs = ch.attributes || {};
    if (attrs.externalUrl) continue;
    var pages = parseInt(attrs.pages, 10) || 0;
    if (pages <= 0) continue;
    var numStr = attrs.chapter != null && attrs.chapter !== '' ? String(attrs.chapter) : '';
    var key = numStr ? ('ch:' + numStr) : ('id:' + ch.id);
    var existing = byKey[key];
    if (!existing || pages > existing.pages || (pages === existing.pages && String(attrs.publishAt || '') > existing.pub)) {
      var num = numStr !== '' ? parseFloat(numStr) : 0;
      if (isNaN(num)) num = 0;
      var chTitle = _trim(attrs.title || '');
      var grp = _groupName(ch);
      var label = numStr ? ('Chapter ' + numStr) : (chTitle || 'Oneshot');
      if (numStr && chTitle) label += ' - ' + chTitle;
      var chUrl = API_BASE + '/at-home/server/' + ch.id;
      byKey[key] = {
        pages: pages,
        pub: String(attrs.publishAt || ''),
        item: {
          id: chUrl,
          url: chUrl,
          name: label,
          title: label,
          number: num,
          volume: attrs.volume ? String(attrs.volume) : null,
          scanlator: grp || null,
          date: attrs.publishAt ? String(attrs.publishAt).slice(0, 10) : null
        }
      };
      if (!existing) order.push(key);
    }
  }
  var out = [];
  for (var j = 0; j < order.length; j++) {
    out.push(byKey[order[j]].item);
  }
  out.sort(function (a, b) {
    return a.number !== b.number ? a.number - b.number : String(a.title).localeCompare(String(b.title));
  });
  return out;
}

function getChapters(url) {
  var id = _extractUuid(url);
  if (!id) return Promise.resolve([]);
  return _fetchFeedPages(id, 'en')
    .then(function (raw) {
      var mapped = _mapChapters(raw);
      if (mapped.length) return mapped;
      // Fallback: if no English readable chapters exist, surface any readable language
      return _fetchFeedPages(id, '').then(_mapChapters);
    })
    .catch(function () {
      return [];
    });
}

/* ----------------------------------------------------------------- detail */

function getDetail(url) {
  var id = _extractUuid(url);
  var fullUrl = id ? (SITE_BASE + '/title/' + id) : String(url || '');
  if (!id) {
    return Promise.resolve({
      id: fullUrl,
      url: fullUrl,
      title: '',
      cover: '',
      description: '',
      genres: [],
      status: '',
      author: '',
      chapters: [],
      episodes: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID
    });
  }
  var metaUrl = API_BASE + '/manga/' + id + '?includes[]=cover_art&includes[]=author&includes[]=artist';
  var detailJob = _getJson(metaUrl).then(function (j) {
    var m = j && j.data;
    if (!m) throw new Error('Manga not found');
    var attrs = m.attributes || {};
    return {
      id: fullUrl,
      url: fullUrl,
      title: _pickTitle(attrs),
      cover: _coverUrl(m),
      description: _pickDescription(attrs),
      genres: _genres(attrs),
      status: attrs.status ? _trim(attrs.status) : '',
      author: _authorName(m),
      year: attrs.year ? (parseInt(attrs.year, 10) || null) : null,
      chapters: [],
      episodes: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID
    };
  });
  return Promise.all([detailJob, getChapters(id)]).then(function (res) {
    var det = res[0];
    det.chapters = res[1] || [];
    return det;
  });
}

/* ------------------------------------------------------------------ pages */

function collectPages(chapterUrl) {
  var cid = _extractUuid(chapterUrl);
  if (!cid) return Promise.resolve([]);
  var apiUrl = API_BASE + '/at-home/server/' + cid;
  return _getJson(apiUrl).then(function (j) {
    if (!j || !j.baseUrl || !j.chapter || !j.chapter.hash) return [];
    var base = String(j.baseUrl).replace(/\/+$/, '');
    var hash = String(j.chapter.hash);
    var files = (_isArr(j.chapter.data) && j.chapter.data.length)
      ? { mode: 'data', list: j.chapter.data }
      : { mode: 'data-saver', list: (_isArr(j.chapter.dataSaver) ? j.chapter.dataSaver : []) };
    var out = [];
    for (var i = 0; i < files.list.length; i++) {
      var fn = files.list[i];
      if (!fn) continue;
      out.push(base + '/' + files.mode + '/' + hash + '/' + fn);
    }
    return out;
  }).catch(function () {
    return [];
  });
}

function getPages(chapterUrl) {
  return collectPages(chapterUrl).then(function (images) {
    return { images: images };
  });
}

function getStreams(chapterUrl) {
  return collectPages(chapterUrl).then(function (images) {
    var out = [];
    for (var i = 0; i < images.length; i++) {
      out.push({ name: 'Page ' + (i + 1), url: images[i], type: 'image', headers: IMAGE_HEADERS });
    }
    return out;
  });
}

function getChapterContent(chapterUrl) {
  return getPages(chapterUrl);
}
