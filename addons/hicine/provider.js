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
    version: '1.6',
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

function _pickHost(hosts) {
  if (!hosts || !hosts.length) return null;
  for (var i = 0; i < hosts.length; i++) {
    if (hosts[i] && hosts[i].id === 'vcloud' && hosts[i].k) return hosts[i];
  }
  for (var j = 0; j < hosts.length; j++) {
    if (hosts[j] && hosts[j].id !== 'vdrive' && hosts[j].k) return hosts[j];
  }
  return null;
}

function _runBatched(items, limit, fn) {
  var out = new Array(items.length);
  var idx = 0;
  function nextBatch() {
    if (idx >= items.length) return Promise.resolve(out);
    var start = idx;
    var end = Math.min(items.length, start + limit);
    idx = end;
    var jobs = [];
    for (var i = start; i < end; i++) {
      (function (pos) {
        jobs.push(fn(items[pos]).then(function (val) {
          out[pos] = val;
        }, function () {
          out[pos] = null;
        }));
      })(i);
    }
    return Promise.all(jobs).then(nextBatch);
  }
  return nextBatch();
}

function _seasonNum(g) {
  var s = parseInt(g && g.season, 10);
  if (s > 0) return s;
  var m = String((g && g.head) || '').match(/\bseason\s*0*(\d+)\b/i) ||
          String((g && g.head) || '').match(/\bS0*(\d+)\b/i);
  return m ? (parseInt(m[1], 10) || 1) : 1;
}

function _groupQualityRank(g) {
  var q = String((g && g.quality) || _quality(g && g.head) || '').toLowerCase();
  if (q === '720p') return 0;
  if (q === '1080p') return 1;
  if (q === '480p') return 2;
  if (q === '2160p' || q === '4k') return 3;
  return 4;
}

function _audioTag(text) {
  var s = String(text || '');
  if (/\bDDP[ .]?5(?:\.1)?\b/i.test(s)) return 'DDP5.1';
  if (/\bDD[ .]?5(?:\.1)?\b/i.test(s)) return 'DD5.1';
  if (/\bE-?AC-?3\b/i.test(s)) return 'EAC3';
  if (/\bDDP(?:\d(?:\.\d)?)?\b/i.test(s)) return 'DDP';
  if (/\bDD\d(?:\.\d)?\b/i.test(s)) return 'DD';
  if (/\bAC-?3\b/i.test(s)) return 'AC3';
  if (/\bTRUEHD\b/i.test(s)) return 'TrueHD';
  if (/\bATMOS\b/i.test(s)) return 'Atmos';
  if (/\bDTS(?:-?HD)?\b/i.test(s)) return 'DTS';
  if (/\bAAC\b/i.test(s)) return 'AAC';
  return '';
}

function _isSurroundAudio(tagOrLabel) {
  return /\b(?:DDP(?:\d(?:\.\d)?)?|DD\d(?:\.\d)?|E-?AC-?3|AC-?3|TRUEHD|ATMOS|DTS(?:-?HD)?)\b/i.test(String(tagOrLabel || ''));
}

function _packGroupMeta(g) {
  var meta = {
    k: String(g.k),
    quality: g.quality || _quality(g.head) || 'auto',
    size: g.size || ''
  };
  var audio = _audioTag(g.head);
  if (audio) meta.audio = audio;
  return meta;
}

function _seriesEpisodes(groups, id, pageUrl) {
  var bySeason = {}, seasonKeys = [], seenK = {};
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    if (!g || !g.k || seenK[g.k]) continue;
    seenK[g.k] = 1;
    var sn = _seasonNum(g);
    if (!bySeason[sn]) {
      bySeason[sn] = [];
      seasonKeys.push(sn);
    }
    bySeason[sn].push(g);
  }
  if (!seasonKeys.length) return Promise.resolve([]);
  seasonKeys.sort(function (a, b) { return a - b; });

  var total = 0;
  for (var s = 0; s < seasonKeys.length; s++) {
    bySeason[seasonKeys[s]].sort(function (a, b) {
      return _groupQualityRank(a) - _groupQualityRank(b);
    });
    total += bySeason[seasonKeys[s]].length;
  }

  // Keep every season. For normal shows (<= 18 groups), fetch all quality groups
  // upfront; for huge shows (> 18 groups, e.g. 19-season anime), fetch 1 best
  // group per season now and lazily load extra qualities on episode playback.
  var fetchList = [];
  var extraBySeason = {};
  var fetchAll = total <= 18;
  for (var si = 0; si < seasonKeys.length; si++) {
    var sNum = seasonKeys[si];
    var list = bySeason[sNum];
    if (fetchAll) {
      for (var li = 0; li < list.length; li++) {
        fetchList.push({ season: sNum, group: list[li] });
      }
    } else {
      fetchList.push({ season: sNum, group: list[0] });
      var extras = [];
      for (var ei = 1; ei < list.length && extras.length < 3; ei++) {
        extras.push(_packGroupMeta(list[ei]));
      }
      if (extras.length) extraBySeason[sNum] = extras;
    }
  }

  var batchSize = fetchAll ? 6 : 8;
  return _runBatched(fetchList, batchSize, function (entry) {
    return _getJson('/hapi/g?k=' + encodeURIComponent(entry.group.k), pageUrl, 7000).then(function (gj) {
      return {
        season: entry.season,
        group: entry.group,
        items: (gj && !gj.zip && gj.items) || []
      };
    });
  }).then(function (results) {
    var map = {}, order = [], seasonHasNumbered = {};
    for (var r = 0; r < results.length; r++) {
      var res = results[r];
      if (!res || !res.items || !res.items.length) continue;
      for (var j = 0; j < res.items.length; j++) {
        var checkEp = parseInt(res.items[j] && res.items[j].ep, 10);
        if (checkEp > 0) {
          seasonHasNumbered[res.season] = 1;
          break;
        }
      }
    }
    for (var r2 = 0; r2 < results.length; r2++) {
      var res2 = results[r2];
      if (!res2 || !res2.items || !res2.items.length) continue;
      var season = res2.season;
      var qLabel = res2.group.quality || _quality(res2.group.head) || 'auto';
      var szLabel = res2.group.size || '';
      var auLabel = _audioTag(res2.group.head);
      for (var j2 = 0; j2 < res2.items.length; j2++) {
        var it = res2.items[j2];
        var picked = _pickHost(it && it.hosts);
        if (!picked) continue;
        var parsedEp = parseInt(it.ep, 10);
        if (!(parsedEp > 0) && seasonHasNumbered[season]) continue;
        var epNum = parsedEp > 0 ? parsedEp : (j2 + 1);
        var key = 'S' + season + 'E' + epNum;
        if (!map[key]) {
          map[key] = { season: season, ep: epNum, hosts: [] };
          order.push(key);
        }
        var hMeta = {
          k: String(picked.k),
          quality: qLabel,
          size: szLabel
        };
        if (auLabel) hMeta.audio = auLabel;
        map[key].hosts.push(hMeta);
      }
    }
    order.sort(function (a, b) {
      var x = map[a], y = map[b];
      return x.season !== y.season ? x.season - y.season : x.ep - y.ep;
    });
    var eps = [];
    for (var k = 0; k < order.length; k++) {
      var o = map[order[k]];
      var payload = { id: id, season: o.season, ep: o.ep, hosts: o.hosts };
      if (extraBySeason[o.season]) payload.extraGroups = extraBySeason[o.season];
      eps.push({
        id: 'S' + o.season + 'E' + o.ep,
        season: o.season,
        seasonNumber: o.season,
        seasonTitle: 'Season ' + o.season,
        number: o.ep,
        title: 'S' + o.season + ' E' + o.ep + ' - Episode ' + o.ep,
        url: _pack('hice://', payload)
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
    list.push(_packGroupMeta(g));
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

function _labelFor(opt, quality, size, audio) {
  var server = _trim(opt.name || opt.id || 'Server');
  var out = 'Hicine [' + server + ']';
  if (quality && quality !== 'auto') out += ' ' + quality;
  if (audio) out += ' [' + audio + ']';
  if (size) out += ' [' + size + ']';
  return out;
}

function _resolveHost(hostKey, quality, size, pageUrl, audio) {
  return _getJson('/hapi/dl?k=' + encodeURIComponent(hostKey), pageUrl, 8000).then(function (dj) {
    var options = (dj && dj.options) || [];
    if (!options.length) return [];
    var q = quality || _quality(dj && dj.file) || 'auto';
    var sz = size || (dj && dj.size) || '';
    var au = audio || _audioTag(dj && dj.file) || '';
    var jobs = [];
    for (var i = 0; i < options.length; i++) {
      (function (opt) {
        if (!opt || !opt.k || _isBadHost('', opt.id, opt.name)) return;
        var isPixel = /pixel/i.test(String(opt.id || '') + ' ' + String(opt.name || ''));
        if (opt.kind !== 'direct' && !isPixel) return;
        jobs.push(_getRedirect('/hapi/go?k=' + encodeURIComponent(opt.k) + '&' + GATE_QS, pageUrl).then(function (loc) {
          if (!loc || !/^https?:\/\//i.test(loc) || _isBadHost(loc, opt.id, opt.name)) return null;
          var finalUrl = isPixel ? _toPixelDirect(loc) : loc;
          return _src(finalUrl, q, _labelFor(opt, q, sz, au));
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
        out.push({
          s: s,
          i: out.length,
          a: _isSurroundAudio(s.label) ? 1 : 0,
          t: _seekTier(s)
        });
      }
    }
  }
  if (!out.length) throw new Error('Hicine: no playable streams resolved');
  out.sort(function (a, b) {
    if (a.a !== b.a) return a.a - b.a;
    return a.t !== b.t ? a.t - b.t : a.i - b.i;
  });
  return out.map(function (x) { return x.s; });
}

function getVideoSources(episodeUrl) {
  var raw = String(episodeUrl || '');
  if (raw.indexOf('hice://') === 0) {
    var ep = _unpack(raw, 'hice://');
    var hasHosts = ep && ep.hosts && ep.hosts.length;
    var hasExtras = ep && ep.extraGroups && ep.extraGroups.length;
    if (!hasHosts && !hasExtras) return Promise.reject(new Error('Hicine: missing episode links'));
    var epRef = _titleUrl(ep.id || '');
    var jobs = [];
    if (hasHosts) {
      for (var i = 0; i < ep.hosts.length; i++) {
        jobs.push(_resolveHost(ep.hosts[i].k, ep.hosts[i].quality, ep.hosts[i].size, epRef, ep.hosts[i].audio));
      }
    }
    if (hasExtras) {
      for (var e = 0; e < ep.extraGroups.length; e++) {
        (function (eg) {
          jobs.push(_getJson('/hapi/g?k=' + encodeURIComponent(eg.k), epRef, 7000).then(function (gj) {
            var items = (gj && !gj.zip && gj.items) || [];
            var match = null;
            for (var m = 0; m < items.length; m++) {
              if (parseInt(items[m] && items[m].ep, 10) === ep.ep) {
                match = items[m];
                break;
              }
            }
            if (!match && items.length === 1 && !(parseInt(items[0] && items[0].ep, 10) > 0)) {
              match = items[0];
            }
            var picked = _pickHost(match && match.hosts);
            if (!picked) return [];
            return _resolveHost(picked.k, eg.quality, eg.size, epRef, eg.audio);
          }));
        })(ep.extraGroups[e]);
      }
    }
    return Promise.all(jobs).then(_finalize);
  }
  if (raw.indexOf('hicm://') === 0) {
    var mv = _unpack(raw, 'hicm://');
    if (!mv || !mv.groups || !mv.groups.length) return Promise.reject(new Error('Hicine: missing movie links'));
    var mvRef = _titleUrl(mv.id || '');
    return Promise.all(mv.groups.map(function (g) {
      return _getJson('/hapi/g?k=' + encodeURIComponent(g.k), mvRef, 8000).then(function (gj) {
        var items = (gj && gj.items) || [];
        var picked = _pickHost(items[0] && items[0].hosts);
        if (!picked) return [];
        return _resolveHost(picked.k, g.quality, g.size, mvRef, g.audio);
      });
    })).then(_finalize);
  }
  return Promise.reject(new Error('Hicine: unsupported episode URL'));
}