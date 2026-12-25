/*
 * MovieBox Redesign provider (h5-api.aoneroom.com BFF)
 * Classic ES5 only: var / function / Promises (no ES module export/import).
 */

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'moviebox-redesign';

var VERSION = '1.2';
var SITE = 'https://moviebox.ph';
var LOGO_URL = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/moviebox-redesign/logo.png';
var API_BASE = 'https://h5-api.aoneroom.com/wefeed-h5api-bff';
var API_HOSTS = [
  { base: 'https://h5-api.aoneroom.com/wefeed-h5api-bff', host: 'h5.aoneroom.com', supportsSearch: true },
  { base: 'https://moviebox.ph/wefeed-h5api-bff', host: 'moviebox.ph', supportsSearch: false }
];
var DEFAULT_REFERER = 'https://h5.aoneroom.com/';
var DEFAULT_ORIGIN = 'https://h5.aoneroom.com';
var PLAY_ORIGIN = 'https://netfilm.world';
var PLAY_REFERER_PREFIX = 'https://netfilm.world/spa/videoPlayPage/movies/';
var CDN_REFERER = 'https://netfilm.world/';
var CLIENT_VERSION = '3.0.6';
var CLIENT_TYPE = 'web';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var FETC_HEADER = 'h5sec\u00a0';

function getInfo() {
  return {
    name: 'MovieBox Redesign',
    lang: 'en',
    baseUrl: API_BASE,
    logo: LOGO_URL,
    type: 'movie',
    version: VERSION,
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

/* ---------- helpers ---------- */

function _isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function _str(v) { return v === null || typeof v === 'undefined' ? '' : String(v); }
function _trim(v) { return _str(v).replace(/^\s+|\s+$/g, ''); }
function _num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
function _has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function _slug(s) {
  return _str(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'row';
}

function _timezone() {
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) return String(tz);
    }
  } catch (e) {}
  return 'Asia/Kolkata';
}

function _isLegacyNotice(body) {
  return /discontinued soon|SUPPORT ENDING|OLD APP PACKAGE|Service Update/i.test(_str(body));
}

function _headers(extra, requireFetc) {
  var h = {
    'User-Agent': UA,
    'Accept': 'application/json',
    'Referer': DEFAULT_REFERER,
    'Origin': DEFAULT_ORIGIN,
    'x-request-lang': 'en',
    'x-client-version': CLIENT_VERSION,
    'x-app-version': CLIENT_VERSION,
    'x-client': CLIENT_TYPE,
    'x-tr-channel': CLIENT_TYPE,
    'x-client-info': JSON.stringify({
      timezone: _timezone(),
      epoch: 1,
      version: CLIENT_VERSION,
      clientType: CLIENT_TYPE
    })
  };
  if (requireFetc !== false) {
    h['x-fetc-url'] = FETC_HEADER;
  }
  if (extra) {
    for (var k in extra) {
      if (_has(extra, k)) h[k] = extra[k];
    }
  }
  return h;
}

function _api(path, opts) {
  opts = opts || {};
  var hosts = [];
  for (var i = 0; i < API_HOSTS.length; i++) {
    if (opts.searchOnly && !API_HOSTS[i].supportsSearch) continue;
    hosts.push(API_HOSTS[i]);
  }
  if (!hosts.length) hosts.push(API_HOSTS[0]);

  var sep = path.indexOf('?') === -1 ? '?' : '&';
  var noticeSeen = false;

  return new Promise(function (resolve, reject) {
    function attempt(idx) {
      if (idx >= hosts.length) {
        reject(new Error(noticeSeen
          ? 'MovieBox retired this client version - update CLIENT_VERSION'
          : 'MovieBox API unreachable'));
        return;
      }
      var target = hosts[idx];
      var url = target.base + path;
      if (opts.appendHost !== false && path.indexOf('host=') === -1) {
        url += sep + 'host=' + encodeURIComponent(target.host);
      }
      var reqOpts = {
        method: opts.method || 'GET',
        headers: _headers(opts.headers, opts.requireFetc),
        timeoutMs: opts.timeoutMs || 12000
      };
      if (opts.body) reqOpts.body = opts.body;

      fetch(url, reqOpts).then(function (r) {
        if (r && r.body && _isLegacyNotice(r.body)) {
          noticeSeen = true;
          attempt(idx + 1);
          return;
        }
        if (!r || !r.body || r.status < 200 || r.status >= 300) {
          attempt(idx + 1);
          return;
        }
        var json;
        try { json = JSON.parse(r.body); } catch (e) { attempt(idx + 1); return; }
        if (json && typeof json.code === 'number' && json.code !== 0) {
          attempt(idx + 1);
          return;
        }
        resolve(json);
      }, function () {
        attempt(idx + 1);
      });
    }
    attempt(0);
  });
}

function _pack(prefix, obj) {
  return prefix + encodeURIComponent(JSON.stringify(obj));
}

function _unpack(raw, prefix) {
  try { return JSON.parse(decodeURIComponent(_str(raw).slice(prefix.length))); }
  catch (e) { return null; }
}

function _detailUrl(id, detailPath) {
  var u = SITE + '/detail/-/' + encodeURIComponent(id);
  if (detailPath) u += '?detailPath=' + encodeURIComponent(detailPath);
  return u;
}

function _parseDetailUrl(u) {
  var s = _trim(u);
  if (s.indexOf('mbd://') === 0) {
    var d = _unpack(s, 'mbd://');
    if (d && d.id) return { id: _str(d.id), detailPath: _str(d.detailPath) };
  }
  var dpMatch = s.match(/[?&]detail(?:Path|_path)=([^&]+)/i);
  var detailPath = dpMatch ? decodeURIComponent(dpMatch[1]) : '';
  var m = s.match(/\/(?:detail|play)\/-\/([^\/?#]+)/i) || s.match(/[?&]subjectId=([^&]+)/i);
  var id = m ? decodeURIComponent(m[1]) : '';
  if (!id && /^\d{6,}$/.test(s)) id = s;
  return { id: id, detailPath: detailPath };
}

function _coverOf(o) {
  var c = o && (o.cover || o.coverUrl || o.poster || o.posterUrl || o.image || o.thumbnail);
  if (c && typeof c === 'object') c = c.url || c.src || c.image;
  return _trim(c) || null;
}

function _typeOf(o) {
  var t = o && o.subjectType;
  if (t === 2 || t === '2' || t === 'series' || t === 'tv' || t === 'TV_SERIES') return 'series';
  return 'movie';
}

function _yearOf(o) {
  var m = _str(o && (o.releaseDate || o.release_date || o.year || '')).match(/(\d{4})/);
  return m ? m[1] : null;
}

function _mapSubject(s) {
  if (!s || (!s.subjectId && !s.id)) return null;
  var id = _str(s.subjectId || s.id);
  var detailPath = _str(s.detailPath || s.detail_path || '');
  var title = _trim(s.title || s.name || '');
  if (!title) return null;
  return {
    id: _detailUrl(id, detailPath),
    title: title,
    cover: _coverOf(s),
    url: _detailUrl(id, detailPath),
    type: _typeOf(s),
    year: _yearOf(s),
    sourceId: SOURCE_ID
  };
}

function _mapSubjects(list) {
  var out = [], seen = {};
  if (!_isArr(list)) return out;
  for (var i = 0; i < list.length; i++) {
    var item = _mapSubject(list[i]);
    if (item && !seen[item.id]) {
      seen[item.id] = 1;
      out.push(item);
    }
  }
  return out;
}

/* ---------- catalog ---------- */

function _homeRows() {
  return _api('/home', { requireFetc: false }).then(function (json) {
    var ops = (json && json.data && json.data.operatingList) || [];
    var rows = [], usedIds = {};
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (!op || !_isArr(op.subjects) || !op.subjects.length) continue;
      var items = _mapSubjects(op.subjects);
      if (!items.length) continue;
      var title = _trim(op.title || 'Featured');
      var baseId = _slug(title);
      var rid = baseId;
      var suffix = 2;
      while (usedIds[rid]) {
        rid = baseId + '-' + suffix;
        suffix++;
      }
      usedIds[rid] = 1;
      rows.push({ title: title, id: rid, items: items });
    }
    return rows;
  });
}

function getHome(opts) {
  return _homeRows().then(function (rows) {
    if (rows.length) return rows.slice(0, 12);
    return Promise.all([
      search('popular', 1, opts),
      search('action', 1, opts)
    ]).then(function (res) {
      return [
        { title: 'Popular', id: 'kw:popular', items: res[0] },
        { title: 'Action', id: 'kw:action', items: res[1] }
      ];
    });
  }).catch(function () { return []; });
}

function getHomePage(rowId, page, opts) {
  var safePage = Math.max(1, _num(page, 1));
  var rid = _str(rowId);
  if (rid.indexOf('kw:') === 0) return search(rid.slice(3), safePage, opts);
  if (safePage > 1) return search(rid.replace(/-/g, ' '), safePage, opts);
  return _homeRows().then(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === rid) return rows[i].items;
    }
    return [];
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var safePage = Math.max(1, _num(page, 1));
  var body = JSON.stringify({
    keyword: q,
    page: safePage,
    perPage: 24,
    subjectType: 0
  });
  return _api('/subject/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body,
    requireFetc: false,
    searchOnly: true
  }).then(function (json) {
    var items = (json && json.data && json.data.items) || [];
    return _mapSubjects(items);
  }).catch(function () { return []; });
}

/* ---------- detail & seasons ---------- */

function _parseAllEp(allEp, maxEp) {
  var nums = [], seen = {};
  var raw = _trim(allEp);
  if (raw) {
    var parts = raw.split(',');
    for (var i = 0; i < parts.length; i++) {
      var n = _num(_trim(parts[i]), 0);
      if (n > 0 && !seen[n]) {
        seen[n] = 1;
        nums.push(n);
      }
    }
    if (nums.length) {
      nums.sort(function (a, b) { return a - b; });
      return nums;
    }
  }
  var count = _num(maxEp, 0);
  for (var e = 1; e <= count; e++) nums.push(e);
  return nums;
}

function _buildEpisodes(id, detailPath, title, type, resource) {
  var seasons = (resource && _isArr(resource.seasons) && resource.seasons) || [];
  var out = [];
  if (type === 'series' && seasons.length) {
    var sorted = seasons.slice().sort(function (a, b) {
      return _num(a && a.se, 0) - _num(b && b.se, 0);
    });
    for (var i = 0; i < sorted.length; i++) {
      var sn = sorted[i];
      var se = _num(sn && sn.se, 0);
      if (se <= 0) continue;
      var epNums = _parseAllEp(sn.allEp, sn.maxEp);
      for (var j = 0; j < epNums.length; j++) {
        var ep = epNums[j];
        out.push({
          id: 'S' + se + 'E' + ep,
          season: se,
          number: ep,
          title: 'S' + se + ' E' + ep + ' - Episode ' + ep,
          url: _pack('mbr://', { id: id, detailPath: detailPath, se: se, ep: ep })
        });
      }
    }
  }
  if (!out.length) {
    out.push({
      id: 'movie',
      number: 1,
      title: title || 'Movie',
      url: _pack('mbr://', { id: id, detailPath: detailPath, se: 0, ep: 0 })
    });
  }
  return out;
}

function getDetail(url, opts) {
  var parsed = _parseDetailUrl(url);
  if (!parsed.id) return Promise.reject(new Error('MovieBox Redesign: missing subject id'));

  var q = '/detail?subjectId=' + encodeURIComponent(parsed.id);
  if (parsed.detailPath) q += '&detailPath=' + encodeURIComponent(parsed.detailPath);

  return _api(q).then(function (json) {
    var d = (json && json.data) || {};
    var s = d.subject || d;
    if (!s || (!s.title && !s.name)) {
      throw new Error('MovieBox Redesign: title not found');
    }
    var id = _str(s.subjectId || parsed.id);
    var detailPath = _str(s.detailPath || parsed.detailPath || '');
    var title = _trim(s.title || s.name || 'Untitled');
    var type = _typeOf(s);
    var episodes = _buildEpisodes(id, detailPath, title, type, d.resource);
    var genres = [];
    if (_isArr(s.genre)) {
      genres = s.genre;
    } else if (typeof s.genre === 'string' && _trim(s.genre)) {
      var gp = s.genre.split(',');
      for (var i = 0; i < gp.length; i++) {
        var g = _trim(gp[i]);
        if (g) genres.push(g);
      }
    }
    var studios = [];
    if (_trim(s.countryName)) studios.push(_trim(s.countryName));
    var canonicalUrl = _detailUrl(id, detailPath);

    var detail = {
      id: canonicalUrl,
      title: title,
      cover: _coverOf(s),
      url: canonicalUrl,
      description: _trim(s.description || (d.metadata && d.metadata.description) || ''),
      status: type === 'series' ? 'ongoing' : 'released',
      genres: genres,
      studios: studios,
      type: type,
      sourceId: SOURCE_ID,
      episodes: episodes,
      year: _yearOf(s),
      subCount: episodes.length,
      dubCount: 0
    };
    if (s.imdbId && /^tt\d+$/i.test(_str(s.imdbId))) {
      detail.imdbId = _str(s.imdbId);
    }
    return detail;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return (d && d.episodes) || [];
  });
}

/* ---------- streams & subtitles ---------- */

function _formatBytes(b) {
  var n = parseFloat(b);
  if (!n || isNaN(n) || n <= 0) return '';
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return Math.round(n / 1048576) + ' MB';
  return '';
}

function _containerOf(url, fmt) {
  var f = _trim(fmt).toUpperCase();
  if (f === 'HLS' || /\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (f === 'DASH' || /\.mpd(\?|$)/i.test(url)) return 'dash';
  return 'mp4';
}

function _qualityOf(val) {
  var s = _trim(val);
  var m = s.match(/(\d{3,4})\s*p?/i);
  if (m) return m[1] + 'p';
  return s || 'auto';
}

function _fetchCaptions(id, streamId, fmt, playRef) {
  if (!streamId) return Promise.resolve([]);
  var path = '/subject/caption?format=' + encodeURIComponent(fmt || 'MP4') +
             '&id=' + encodeURIComponent(streamId) +
             '&subjectId=' + encodeURIComponent(id);
  return _api(path, {
    appendHost: false,
    timeoutMs: 6000,
    headers: {
      'Referer': playRef,
      'Origin': PLAY_ORIGIN
    }
  }).then(function (json) {
    var list = (json && json.data && json.data.captions) || [];
    var subs = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.url || !/^https?:\/\//i.test(_str(c.url))) continue;
      subs.push({
        url: _str(c.url),
        lang: _trim(c.lan || c.lang || 'und'),
        label: _trim(c.lanName || c.lan || 'Subtitle')
      });
    }
    return subs;
  }).catch(function () { return []; });
}

function _isPlaceholderStream(s) {
  var u = _str(s && s.url).toLowerCase();
  if (/macdn\.aoneroom\.com\/other\//.test(u)) return true;
  var dur = _num(s && s.duration, 0);
  var sz = parseFloat(s && s.size) || 0;
  if (dur > 0 && dur <= 30 && sz > 0 && sz < 2000000) return true;
  return false;
}

function _collectEntries(d) {
  var out = [];
  var lists = [
    { arr: (d && d.streams) || [], defFmt: 'MP4' },
    { arr: (d && d.hls) || [], defFmt: 'HLS' },
    { arr: (d && d.dash) || [], defFmt: 'DASH' }
  ];
  for (var i = 0; i < lists.length; i++) {
    var arr = lists[i].arr;
    if (!_isArr(arr)) continue;
    for (var j = 0; j < arr.length; j++) {
      var s = arr[j];
      if (!s || !s.url || !/^https?:\/\//i.test(_str(s.url))) continue;
      if (_isPlaceholderStream(s)) continue;
      out.push({
        id: _str(s.id || ''),
        url: _str(s.url),
        format: _str(s.format || lists[i].defFmt),
        res: _str(s.resolutions || s.resolution || s.quality || ''),
        size: s.size || 0
      });
    }
  }
  return out;
}

function _parsePlayRef(episodeUrl) {
  var raw = _trim(episodeUrl);
  if (raw.indexOf('mbr://') === 0) {
    var obj = _unpack(raw, 'mbr://');
    if (obj && obj.id) {
      return {
        id: _str(obj.id),
        detailPath: _str(obj.detailPath || ''),
        se: _num(obj.se, 0),
        ep: _num(obj.ep, 0)
      };
    }
  }
  var parsed = _parseDetailUrl(raw);
  var seM = raw.match(/[?&]se=(\d+)/i);
  var epM = raw.match(/[?&]ep=(\d+)/i);
  return {
    id: parsed.id,
    detailPath: parsed.detailPath,
    se: seM ? _num(seM[1], 0) : 0,
    ep: epM ? _num(epM[1], 0) : 0
  };
}

function getVideoSources(episodeUrl) {
  var p = _parsePlayRef(episodeUrl);
  if (!p.id) return Promise.reject(new Error('MovieBox Redesign: missing subject id'));

  var playRef = p.detailPath
    ? (PLAY_REFERER_PREFIX + p.detailPath)
    : (PLAY_ORIGIN + '/');

  var path = '/subject/play?subjectId=' + encodeURIComponent(p.id) +
             '&se=' + p.se +
             '&ep=' + p.ep;
  if (p.detailPath) path += '&detail_path=' + encodeURIComponent(p.detailPath);

  return _api(path, {
    appendHost: false,
    headers: {
      'Referer': playRef,
      'Origin': PLAY_ORIGIN
    }
  }).then(function (json) {
    var d = (json && json.data) || {};
    var entries = _collectEntries(d);
    if (!entries.length) {
      throw new Error('MovieBox Redesign: no playable streams available');
    }
    var first = entries[0];
    return _fetchCaptions(p.id, first.id, first.format, playRef).then(function (subs) {
      var seen = {}, out = [];
      var streamHeaders = {
        'User-Agent': UA,
        'Referer': CDN_REFERER
      };
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (seen[e.url]) continue;
        seen[e.url] = 1;
        var container = _containerOf(e.url, e.format);
        var quality = _qualityOf(e.res);
        var sz = _formatBytes(e.size);
        var label = 'MovieBox Redesign ' + quality + ' (' + container.toUpperCase() + ')';
        if (sz) label += ' [' + sz + ']';
        out.push({
          url: e.url,
          quality: quality,
          container: container,
          headers: streamHeaders,
          kind: 'sub',
          audioLang: 'en',
          subtitles: subs,
          label: label
        });
      }
      out.sort(function (a, b) {
        var qa = parseInt(a.quality, 10) || 0;
        var qb = parseInt(b.quality, 10) || 0;
        return qb - qa;
      });
      return out;
    });
  });
}
