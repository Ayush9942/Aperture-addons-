// Hicine — movies, series & anime catalog + direct stream resolver for https://hicine.one/
//
// Classic ES5 script compatible with Aperture's NuvioJsRunner WebView sandbox
// (no ES module `export`/`import`, bridged `fetch()` returning `{ status, headers, body }`).
// Uses Hicine's public /hapi JSON endpoints with `?from=hicine&verified=true`:
//   home/browse/search -> /hapi/t?c={id} -> /hapi/g?k={group.k}
//   -> /hapi/dl?k={host.k} -> /hapi/go?k={opt.k} (302 Location -> direct R2/Pixeldrain)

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
    version: '1.3',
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

function _quality(s) {
  var m = String(s || '').match(/(\d{3,4})[pP]/);
  return m ? (m[1] + 'p') : null;
}

function _getJson(path, ref, timeoutMs) {
  var sep = path.indexOf('?') === -1 ? '?' : '&';
  var url = BASE_URL + path + sep + GATE_QS;
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Referer': ref || (BASE_URL + '/')
    },
    timeoutMs: timeoutMs || 10000
  }).then(function (r) {
    if (!r || (r.status && r.status >= 400)) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  }).catch(function () { return null; });
}

function _getRedirect(path, ref) {
  var url = BASE_URL + path;
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Referer': ref || (BASE_URL + '/')
    },
    followRedirects: false,
    timeoutMs: 8000
  }).then(function (r) {
    if (!r) return '';
    var h = r.headers || {};
    var loc = h['location'] || h['Location'] || '';
    if (loc) return _trim(loc);
    return '';
  }).catch(function () { return ''; });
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

// ── catalog API ──────────────────────────────────────────────────────────────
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

// ── episode packing ──────────────────────────────────────────────────────────
function _pack(prefix, obj) {
  return prefix + encodeURIComponent(JSON.stringify(obj));
}

function _unpack(url, prefix) {
  try { return JSON.parse(decodeURIComponent(String(url || '').slice(prefix.length))); }
  catch (e) { return null; }
}

function _seriesEpisodes(groups, id, pageUrl) {
  var usable = [];
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    if (g && g.k && !(g.zip && g.zip.length)) usable.push(g);
  }
  if (!usable.length) usable = groups.slice(0, 3);
  else usable = usable.slice(0, 3);

  return Promise.all(usable.map(function (g) {
    return _getJson('/hapi/g?k=' + encodeURIComponent(g.k), pageUrl, 8000).then(function (gj) {
      return { group: g, items: (gj && !gj.zip && gj.items) || [] };
    });
  })).then(function (results) {
    var map = {}, order = [];
    for (var r = 0; r < results.length; r++) {
      var res = results[r];
      var season = res.group.season || 1;
      for (var j = 0; j < res.items.length; j++) {
        var it = res.items[j];
        var hosts = (it && it.hosts) || [];
        var picked = null;
        for (var h = 0; h < hosts.length; h++) {
          if (hosts[h].id === 'vcloud' && hosts[h].k) { picked = hosts[h]; break; }
        }
        if (!picked) {
          for (var h2 = 0; h2 < hosts.length; h2++) {
            if (hosts[h2].id !== 'vdrive' && hosts[h2].k) { picked = hosts[h2]; break; }
          }
        }
        if (!picked) continue;
        var epNum = parseInt(it.ep, 10) || (j + 1);
        var key = 'S' + season + 'E' + epNum;
        if (!map[key]) {
          map[key] = { season: season, ep: epNum, hosts: [] };
          order.push(key);
        }
        map[key].hosts.push({
          k: String(picked.k),
          quality: res.group.quality || _quality(res.group.head) || 'auto',
          size: res.group.size || ''
        });
      }
    }
    order.sort(function (a, b) {
      var x = map[a], y = map[b];
      return x.season !== y.season ? x.season - y.season : x.ep - y.ep;
    });
    var eps = [];
    for (var k = 0; k < order.length; k++) {
      var o = map[order[k]];
      eps.push({
        id: 'S' + o.season + 'E' + o.ep,
        number: o.ep,
        title: 'S' + o.season + ' E' + o.ep + ' - Episode ' + o.ep,
        url: _pack('hice://', { id: id, hosts: o.hosts })
      });
    }
    return eps;
  }).catch(function () { return []; });
}

function _movieEpisodes(groups, id, title) {
  var list = [];
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    if (!g || !g.k || (g.zip && g.zip.length)) continue;
    list.push({
      k: String(g.k),
      quality: g.quality || _quality(g.head) || 'auto',
      size: g.size || ''
    });
  }
  if (!list.length) return [];
  return [{
    id: 'movie',
    number: 1,
    title: title || 'Movie',
    url: _pack('hicm://', { id: id, groups: list.slice(0, 6) })
  }];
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
    var title = _trim(data.title || meta.name || data.full || 'Untitled');
    var groups = (data && data.groups) || [];
    var year = data.year ? String(data.year) : null;
    if (!year && data.full) {
      var ym = String(data.full).match(/\b(19|20)\d{2}\b/);
      if (ym) year = ym[0];
    }

    var epsJob = isSeries
      ? _seriesEpisodes(groups, id, pageUrl)
      : Promise.resolve(_movieEpisodes(groups, id, title));

    return epsJob.then(function (episodes) {
      var detail = {
        id: pageUrl,
        title: title,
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
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return (d && d.episodes) || [];
  });
}

// ── stream resolution ────────────────────────────────────────────────────────
function _isBadHost(url, optId, optName) {
  var u = String(url || '').toLowerCase();
  var tag = (String(optId || '') + ' ' + String(optName || '')).toLowerCase();
  if (/gofile|megaup|gdflix|gdtot|telegram|tbox|mgt|filepress|filebee|vikingfile/.test(tag)) return true;
  if (/gofile\.io|megaup\.net|transfer\.it|\/drive\/zd\/|\/tg\/(?:go|bot)|pages\.dev|gdflix|gdtot|vikingfile/.test(u)) return true;
  return false;
}

function _toPixelDirect(url) {
  var m = String(url || '').match(/^(https?:\/\/[^/]+)\/u\/([A-Za-z0-9]+)/i);
  return m ? (m[1] + '/api/file/' + m[2] + '?download') : url;
}

function _src(url, quality, label) {
  var hls = /\.m3u8(\?|$)/i.test(url);
  return {
    url: url,
    quality: quality || 'auto',
    container: hls ? 'hls' : 'mp4',
    headers: { 'User-Agent': UA },
    kind: 'sub',
    audioLang: '',
    subtitles: [],
    label: _trim(label || 'Hicine')
  };
}

function _labelFor(opt, quality, size) {
  var server = _trim(opt.name || opt.id || 'Server');
  var out = 'Hicine [' + server + ']';
  if (quality && quality !== 'auto') out += ' ' + quality;
  if (size) out += ' [' + size + ']';
  return out;
}

function _resolveHost(hostKey, quality, size, pageUrl) {
  return _getJson('/hapi/dl?k=' + encodeURIComponent(hostKey), pageUrl, 8000).then(function (dj) {
    var options = (dj && dj.options) || [];
    if (!options.length) return [];
    var q = quality || _quality(dj && dj.file) || 'auto';
    var sz = size || (dj && dj.size) || '';
    var jobs = [];
    for (var i = 0; i < options.length; i++) {
      (function (opt) {
        if (!opt || !opt.k || _isBadHost('', opt.id, opt.name)) return;
        var isPixel = /pixel/i.test(String(opt.id || '') + ' ' + String(opt.name || ''));
        if (opt.kind !== 'direct' && !isPixel) return;
        jobs.push(_getRedirect('/hapi/go?k=' + encodeURIComponent(opt.k) + '&' + GATE_QS, pageUrl).then(function (loc) {
          if (!loc || !/^https?:\/\//i.test(loc) || _isBadHost(loc, opt.id, opt.name)) return null;
          var finalUrl = isPixel ? _toPixelDirect(loc) : loc;
          return _src(finalUrl, q, _labelFor(opt, q, sz));
        }));
      })(options[i]);
    }
    return Promise.all(jobs).then(function (list) {
      var out = [];
      for (var j = 0; j < list.length; j++) if (list[j]) out.push(list[j]);
      return out;
    });
  }).catch(function () { return []; });
}

function _seekTier(s) {
  var u = String((s && s.url) || '').toLowerCase();
  var l = String((s && s.label) || '').toLowerCase();
  if (/googleusercontent|pages\.dev/.test(u)) return 3;
  if (s && s.container === 'hls') return 0;
  if (/r2\.dev|r2\.cloudflarestorage\.com/.test(u) || /fsl|s3|10gb/.test(l)) return 0;
  if (/pixeldra/.test(u) || /pixel/.test(l)) return 2;
  return 1;
}

function _finalize(lists) {
  var out = [], seen = {};
  for (var i = 0; i < lists.length; i++) {
    var arr = lists[i] || [];
    for (var j = 0; j < arr.length; j++) {
      var s = arr[j];
      if (s && s.url && !seen[s.url]) {
        seen[s.url] = 1;
        out.push({ s: s, i: out.length, t: _seekTier(s) });
      }
    }
  }
  if (!out.length) throw new Error('Hicine: no playable streams resolved');
  out.sort(function (a, b) { return a.t !== b.t ? a.t - b.t : a.i - b.i; });
  return out.map(function (x) { return x.s; });
}

function getVideoSources(episodeUrl) {
  var raw = String(episodeUrl || '');
  if (raw.indexOf('hice://') === 0) {
    var ep = _unpack(raw, 'hice://');
    if (!ep || !ep.hosts || !ep.hosts.length) return Promise.reject(new Error('Hicine: missing episode links'));
    var epRef = _titleUrl(ep.id || '');
    return Promise.all(ep.hosts.map(function (h) {
      return _resolveHost(h.k, h.quality, h.size, epRef);
    })).then(_finalize);
  }
  if (raw.indexOf('hicm://') === 0) {
    var mv = _unpack(raw, 'hicm://');
    if (!mv || !mv.groups || !mv.groups.length) return Promise.reject(new Error('Hicine: missing movie links'));
    var mvRef = _titleUrl(mv.id || '');
    return Promise.all(mv.groups.map(function (g) {
      return _getJson('/hapi/g?k=' + encodeURIComponent(g.k), mvRef, 8000).then(function (gj) {
        var items = (gj && gj.items) || [];
        var hosts = (items[0] && items[0].hosts) || [];
        var picked = null;
        for (var i = 0; i < hosts.length; i++) {
          if (hosts[i].id === 'vcloud' && hosts[i].k) { picked = hosts[i]; break; }
        }
        if (!picked) {
          for (var j = 0; j < hosts.length; j++) {
            if (hosts[j].id !== 'vdrive' && hosts[j].k) { picked = hosts[j]; break; }
          }
        }
        if (!picked) return [];
        return _resolveHost(picked.k, g.quality, g.size, mvRef);
      });
    })).then(_finalize);
  }
  return Promise.reject(new Error('Hicine: unsupported episode URL'));
}