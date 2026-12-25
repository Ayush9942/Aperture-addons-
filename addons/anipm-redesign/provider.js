/**
 * Anipm Redesign provider — anipm.pk
 * Classic ES5 only. Uses anipm.pk JSON catalog/detail APIs + settlar session
 * resolver for direct HLS/MP4 playback in Aperture's native player with
 * season-grouped episodes, subtitles, and AniSkip timings.
 * version: 1.4
 */

var VERSION = '1.4';
var BASE = 'https://anipm.pk';
var EMBED_BASE = 'https://embed.settlar.io';
var ANILIST_GQL = 'https://graphql.anilist.co';
var REFERER = 'https://anipm.pk/';
var LOGO_URL = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/anipm-redesign/logo.png';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var SEASON_SIZE = 12;
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'anipm-redesign';
var _coverCache = {};

var ROWS = {
  trending: { api: '/api/anime/browse?sort=trending', title: 'Trending Now', type: 'series', limit: 30 },
  latest: { api: '/api/anime/latest-episodes', title: 'Latest Episodes', type: 'series', limit: 30 },
  movies: { api: '/api/anime/browse?format=MOVIE&sort=trending', title: 'Trending Movies', type: 'movie', limit: 30 },
  new: { api: '/api/anime/browse?status=RELEASING&sort=newest', title: 'New Releases', type: 'series', limit: 30 },
  romance: { api: '/api/anime/browse?genre=Romance&sort=trending', title: 'Romance', type: 'series', limit: 30 }
};

/* ---------------------------------------------------------------- helpers */

function _trim(s) {
  return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
}

function buildHeaders(extra) {
  var h = {
    'Referer': REFERER,
    'Origin': BASE,
    'Accept-Language': 'en-US,en;q=0.9',
    'User-Agent': UA
  };
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
    }
  }
  return h;
}

function httpGet(url, accept, extraHeaders, timeoutMs) {
  var hdrs = buildHeaders({ 'Accept': accept || 'application/json,*/*;q=0.8' });
  if (extraHeaders) {
    for (var k in extraHeaders) {
      if (Object.prototype.hasOwnProperty.call(extraHeaders, k)) hdrs[k] = extraHeaders[k];
    }
  }
  return fetch(url, {
    method: 'GET',
    headers: hdrs,
    timeoutMs: timeoutMs || 20000
  }).then(function (res) {
    if (!res) throw new Error('Empty response from ' + url);
    if (res.status && (res.status < 200 || res.status >= 400)) {
      throw new Error('HTTP ' + res.status + ' for ' + url);
    }
    return res.body == null ? '' : String(res.body);
  });
}

function getJson(url, extraHeaders, timeoutMs) {
  return httpGet(url, 'application/json,*/*;q=0.8', extraHeaders, timeoutMs).then(function (body) {
    try {
      return JSON.parse(body);
    } catch (e) {
      throw new Error('Invalid JSON from ' + url);
    }
  });
}

function abs(u) {
  if (!u) return '';
  var s = String(u).replace(/\\\//g, '/');
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE + s;
  return s;
}

function withParam(u, key, value) {
  return u + (u.indexOf('?') === -1 ? '?' : '&') + key + '=' + encodeURIComponent(String(value));
}

function isMediaUrl(u) {
  return /^https?:\/\//i.test(String(u || '')) && !/^blob:/i.test(String(u || ''));
}

function _epPack(obj) {
  return 'anipmr://' + encodeURIComponent(JSON.stringify(obj));
}

function _epUnpack(raw) {
  var s = String(raw || '');
  if (s.indexOf('anipmr://') === 0) {
    try { return JSON.parse(decodeURIComponent(s.slice(9))); } catch (e) {}
  }
  return null;
}

function _detailPathForApi(it) {
  var source = it && it.source ? String(it.source) : '';
  if (it && it.routeId) return BASE + '/anime/' + it.routeId;
  if (source === 'anilist') {
    var aid = it.anilistId || it.id;
    return BASE + '/ani/' + aid;
  }
  return BASE + '/anime/' + (it.id || '');
}

function _parseRouteRef(url) {
  var s = _trim(url).replace(/[?#][\s\S]*$/, '');
  var aniM = s.match(/\/ani\/([^/]+)$/i);
  if (aniM) return { kind: 'ani', key: aniM[1], pageUrl: BASE + '/ani/' + aniM[1] };
  var serM = s.match(/\/anime\/([^/]+)$/i);
  if (serM) return { kind: 'series', key: serM[1], pageUrl: BASE + '/anime/' + serM[1] };
  return { kind: 'series', key: s.replace(/^\/+/, ''), pageUrl: BASE + '/anime/' + s.replace(/^\/+/, '') };
}

function _fetchAniListCovers(ids) {
  var missing = [];
  var seen = {};
  for (var i = 0; i < (ids || []).length; i++) {
    var id = parseInt(ids[i], 10);
    if (!(id > 0) || seen[id] || _coverCache[id]) continue;
    seen[id] = 1;
    missing.push(id);
  }
  if (!missing.length) return Promise.resolve(_coverCache);

  var jobs = [];
  var q = 'query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id coverImage{large extraLarge}}}}';
  for (var off = 0; off < missing.length; off += 50) {
    var chunk = missing.slice(off, off + 50);
    jobs.push(
      fetch(ANILIST_GQL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ query: q, variables: { ids: chunk } }),
        timeoutMs: 6000
      }).then(function (res) {
        if (!res || res.status < 200 || res.status >= 400) return null;
        return JSON.parse(res.body || '{}');
      }).then(function (json) {
        var list = (json && json.data && json.data.Page && json.data.Page.media) || [];
        for (var k = 0; k < list.length; k++) {
          var m = list[k];
          var img = m && m.coverImage && (m.coverImage.large || m.coverImage.extraLarge);
          if (m && m.id && img) _coverCache[m.id] = img;
        }
      }).catch(function () { return null; })
    );
  }
  return Promise.all(jobs).then(function () { return _coverCache; });
}

function _enrichRowsCovers(rows) {
  var ids = [];
  for (var r = 0; r < rows.length; r++) {
    var items = (rows[r] && rows[r].items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i]._ali) ids.push(items[i]._ali);
    }
  }
  return _fetchAniListCovers(ids).then(function () {
    for (var r2 = 0; r2 < rows.length; r2++) {
      var list = (rows[r2] && rows[r2].items) || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        if (!it) continue;
        if (it._ali && _coverCache[it._ali]) it.cover = _coverCache[it._ali];
        delete it._ali;
      }
    }
    return rows;
  });
}

function _enrichItemsCovers(items) {
  var ids = [];
  for (var i = 0; i < items.length; i++) {
    if (items[i] && items[i]._ali) ids.push(items[i]._ali);
  }
  return _fetchAniListCovers(ids).then(function () {
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (!it) continue;
      if (it._ali && _coverCache[it._ali]) it.cover = _coverCache[it._ali];
      delete it._ali;
    }
    return items;
  });
}

function _mapApiItems(list, typeHint, limit) {
  var out = [];
  var seen = {};
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!it) continue;
    var url = _detailPathForApi(it);
    if (!url || seen[url]) continue;
    var title = _trim(it.title || it.romaji || '');
    if (!title) continue;
    seen[url] = 1;
    var isMovie = typeHint === 'movie' || /^movie$/i.test(String(it.type || ''));
    var ali = it.anilistId ? parseInt(it.anilistId, 10) : 0;
    var cached = (ali > 0 && _coverCache[ali]) ? _coverCache[ali] : abs(it.poster || '');
    out.push({
      id: it.routeId || String(it.anilistId || it.id),
      title: title,
      cover: cached,
      url: url,
      type: isMovie ? 'movie' : 'series',
      year: it.year ? parseInt(it.year, 10) : null,
      sourceId: SOURCE_ID,
      _ali: ali > 0 ? ali : 0
    });
    if (limit && out.length >= limit) break;
  }
  return out;
}

/* ------------------------------------------------------------------ info */

function getInfo() {
  return {
    name: 'Anipm Redesign',
    lang: 'en',
    baseUrl: BASE,
    logo: LOGO_URL,
    type: 'anime',
    version: VERSION,
    skipTimings: {
      provider: 'aniskip',
      baseUrl: 'https://api.aniskip.com/v2',
      pathTemplate: '/skip-times/{malId}/{episode}?types[]=op&types[]=ed&episodeLength=0',
      idSource: 'malId'
    }
  };
}

/* ------------------------------------------------------------------ home */

function _fetchRow(id, def) {
  var url = withParam(BASE + def.api, 'page', 1);
  return getJson(url).then(function (data) {
    var items = _mapApiItems((data && data.items) || [], def.type, def.limit);
    return { id: id, title: def.title, items: items };
  }).catch(function () {
    return null;
  });
}

function getHome(opts) {
  var keys = ['trending', 'latest', 'movies', 'new', 'romance'];
  var jobs = [];
  for (var i = 0; i < keys.length; i++) {
    jobs.push(_fetchRow(keys[i], ROWS[keys[i]]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) {
      if (rows[j] && rows[j].items && rows[j].items.length) out.push(rows[j]);
    }
    if (!out.length) throw new Error('No rows could be loaded from anipm.pk');
    return _enrichRowsCovers(out);
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var def = ROWS[rowId] || ROWS.trending;
  var url = withParam(BASE + def.api, 'page', p);
  return getJson(url).then(function (data) {
    var items = _mapApiItems((data && data.items) || [], def.type, 60);
    if (!items.length && p > 1) return [];
    return _enrichItemsCovers(items);
  }).catch(function () { return []; });
}

/* ---------------------------------------------------------------- search */

function search(query, page, opts) {
  var q = _trim(query || '');
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('trending', p, opts);

  var url = BASE + '/api/anime/search?q=' + encodeURIComponent(q) + '&page=' + p;
  return getJson(url).then(function (data) {
    return _enrichItemsCovers(_mapApiItems((data && data.items) || [], null, 60));
  });
}

/* ---------------------------------------------------------------- detail */

function _fetchDetailJson(ref) {
  var primary = ref.kind === 'ani'
    ? (BASE + '/api/anime/ani/' + encodeURIComponent(ref.key))
    : (BASE + '/api/anime/series/' + encodeURIComponent(ref.key));
  var fallback = ref.kind === 'ani'
    ? (BASE + '/api/anime/series/' + encodeURIComponent(ref.key))
    : (BASE + '/api/anime/ani/' + encodeURIComponent(ref.key));

  return getJson(primary).catch(function () {
    return getJson(fallback);
  });
}

function _formatDur(ep) {
  if (ep && ep.runtimeSeconds) {
    var mins = Math.round(Number(ep.runtimeSeconds) / 60);
    if (mins > 0) return mins + ' min';
  }
  if (ep && ep.runtime) return String(ep.runtime) + ' min';
  return '';
}

function _mapDetailEpisodes(data, ref) {
  var rawEps = (data && data.episodes) || [];
  var source = (data && data.source) === 'anilist' ? 'anilist' : 'settlar';
  var mediaId = (source === 'anilist' ? (data.anilistId || data.id) : (data.id || ref.key));
  var out = [];
  var seen = {};

  for (var i = 0; i < rawEps.length; i++) {
    var ep = rawEps[i];
    if (!ep) continue;
    var num = parseInt(ep.number || ep.sourceNumber, 10);
    if (!(num > 0) || seen[num]) continue;
    seen[num] = 1;

    var season = Math.floor(out.length / SEASON_SIZE) + 1;
    var epName = _trim(ep.title || '');
    if (!epName || /^episode\s*\d+$/i.test(epName)) epName = 'Episode ' + num;
    var fullTitle = 'S' + season + ' E' + num + ' - ' + epName;

    var watchUrl = withParam(ref.pageUrl, 'ep', num);
    var payloadUrl = _epPack({
      source: source,
      id: String(mediaId),
      ep: num,
      sub: ep.sub !== false,
      dub: !!ep.dub,
      url: watchUrl
    });

    out.push({
      id: 'S' + season + 'E' + num,
      number: num,
      season: season,
      seasonNumber: season,
      seasonTitle: 'Season ' + season,
      title: fullTitle,
      thumbnail: (ep.thumbnail && !/^\/?api\/anime\//i.test(String(ep.thumbnail))) ? abs(ep.thumbnail) : null,
      date: ep.aired || null,
      duration: _formatDur(ep),
      audioLang: ep.sub === false && ep.dub ? 'dub' : 'sub',
      url: payloadUrl
    });
  }

  out.sort(function (a, b) {
    return a.season !== b.season ? a.season - b.season : a.number - b.number;
  });

  if (!out.length) {
    var isMovie = /^movie$/i.test(String((data && data.type) || ''));
    out.push({
      id: isMovie ? 'movie' : 'S1E1',
      number: 1,
      season: 1,
      seasonNumber: 1,
      seasonTitle: 'Season 1',
      title: isMovie ? (_trim(data && data.title) || 'Full Movie') : 'S1 E1 - Episode 1',
      duration: '',
      audioLang: 'sub',
      url: _epPack({
        source: source,
        id: String(mediaId),
        ep: 1,
        sub: true,
        dub: Number(data && data.dubCount) > 0,
        url: withParam(ref.pageUrl, 'ep', 1)
      })
    });
  }

  return out;
}

function getDetail(url, opts) {
  var ref = _parseRouteRef(url);
  return _fetchDetailJson(ref).then(function (data) {
    var eps = _mapDetailEpisodes(data, ref);
    var rawType = String((data && data.type) || '');
    var isMovie = /^movie$/i.test(rawType) || (!rawType && eps.length <= 1);
    var genres = Array.isArray(data && data.genres) ? data.genres : [];
    var studios = Array.isArray(data && data.studios) ? data.studios : [];
    var malId = data && data.malId ? parseInt(data.malId, 10) : null;
    var anilistId = data && data.anilistId ? parseInt(data.anilistId, 10) : null;
    var rawCover = abs((data && data.poster) || '');

    return _fetchAniListCovers(anilistId ? [anilistId] : []).then(function () {
      var resolvedCover = (anilistId && _coverCache[anilistId]) ? _coverCache[anilistId] : rawCover;
      return {
        id: ref.key,
        title: _trim((data && data.title) || ref.key),
        cover: resolvedCover,
        url: ref.pageUrl,
        description: _trim((data && data.synopsis) || ''),
        status: _trim((data && data.status) || '') || 'unknown',
        genres: genres,
        studios: studios,
        type: isMovie ? 'movie' : 'series',
        sourceId: SOURCE_ID,
        episodes: eps,
        year: data && data.year ? parseInt(data.year, 10) : null,
        subCount: (data && typeof data.subCount === 'number') ? data.subCount : eps.length,
        dubCount: (data && typeof data.dubCount === 'number') ? data.dubCount : 0,
        malId: malId,
        anilistId: anilistId
      };
    });
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes; });
}

/* --------------------------------------------------------------- streams */

function _mapSubtitles(list) {
  var out = [];
  var seen = {};
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var s = list[i];
    if (!s || !isMediaUrl(s.url) || seen[s.url]) continue;
    seen[s.url] = 1;
    out.push({
      url: s.url,
      label: _trim(s.label || 'English') || 'English',
      lang: _trim(s.srclang || 'en') || 'en',
      format: /\.ass(\?|$)/i.test(s.url) ? 'ass' : 'vtt'
    });
  }
  return out;
}

function _queryTokenFromEmbedUrl(embedUrl) {
  var m = String(embedUrl || '').match(/[?&]t=([^&#]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function _directPackageSources(pbJson, epNum) {
  var out = [];
  var pkgs = pbJson && pbJson.anipmPackages && pbJson.anipmPackages.episodes;
  var epPkg = pkgs && pkgs[String(epNum)];
  if (!epPkg || typeof epPkg !== 'object') return out;

  var candidates = [
    { path: epPkg.subMaster || epPkg.master, tag: 'sub', label: 'SUB' },
    { path: epPkg.dubMaster, tag: 'dub', label: 'DUB' }
  ];
  var seen = {};
  for (var i = 0; i < candidates.length; i++) {
    var c = candidates[i];
    if (!c.path || !/^\/api\/anime\/anipm-server\/[^\s?#]+\.m3u8$/i.test(String(c.path))) continue;
    var u = abs(c.path);
    if (!u || seen[u]) continue;
    seen[u] = 1;
    out.push({
      url: u,
      quality: 'auto',
      container: 'hls',
      mimeType: 'application/x-mpegURL',
      headers: {
        'Referer': REFERER,
        'Origin': BASE,
        'User-Agent': UA
      },
      kind: c.tag,
      audioLang: c.tag,
      subtitles: [],
      label: 'Anipm Redesign Direct [' + c.label + ']'
    });
  }
  return out;
}

function _resolveChannel(pbJson, epNum, channel, audioTag, errs) {
  var sel = pbJson && pbJson.settlarSelection;
  if (!sel || typeof sel !== 'string') return Promise.resolve([]);

  var sessUrl = BASE + '/api/anime/settlar/session'
    + '?selection=' + encodeURIComponent(sel)
    + '&provider=anipm'
    + '&ep=' + encodeURIComponent(String(epNum))
    + '&channel=' + encodeURIComponent(channel)
    + '&telemetry=0';

  return getJson(sessUrl, { 'Referer': REFERER, 'Origin': BASE }).then(function (sj) {
    var embedUrl = sj && sj.embedUrl;
    var tok = _queryTokenFromEmbedUrl(embedUrl);
    if (!tok) return [];

    var esUrl = EMBED_BASE + '/api/embed/session?t=' + encodeURIComponent(tok);
    var embedRef = embedUrl || (EMBED_BASE + '/');
    return getJson(esUrl, {
      'Referer': embedRef,
      'Origin': EMBED_BASE
    }).catch(function () {
      return getJson(esUrl, { 'Referer': embedRef });
    }).then(function (ej) {
      if (!ej || !isMediaUrl(ej.source)) return [];
      var kind = String(ej.kind || '').toLowerCase();
      var container = (kind === 'mp4' || /\.mp4(\?|$)/i.test(ej.source)) ? 'mp4' : 'hls';
      var subs = _mapSubtitles(ej.subtitles);
      var tagLabel = channel === 'subhard' ? 'SUB Hard' : (audioTag === 'dub' ? 'DUB' : 'SUB');
      return [{
        url: ej.source,
        quality: 'auto',
        container: container,
        mimeType: container === 'mp4' ? 'video/mp4' : 'application/x-mpegURL',
        headers: {
          'Referer': EMBED_BASE + '/',
          'Origin': EMBED_BASE,
          'User-Agent': UA
        },
        kind: audioTag,
        audioLang: audioTag,
        subtitles: subs,
        label: 'Anipm Redesign [' + tagLabel + ']'
      }];
    });
  }).catch(function (err) {
    if (errs && err && err.message) errs.push(err.message);
    return [];
  });
}

function _resolveBootstrap(source, id, epNum, errs) {
  var pbUrl = BASE + '/api/anime/playback-bootstrap/' + encodeURIComponent(source)
    + '/' + encodeURIComponent(String(id)) + '?ep=' + encodeURIComponent(String(epNum)) + '&lang=sub';

  return getJson(pbUrl, { 'Referer': REFERER, 'Origin': BASE }).then(function (pb) {
    var direct = _directPackageSources(pb, epNum);
    if (!pb || !pb.settlarSelection) return direct;
    var avail = pb.availability || {};
    var jobs = [];
    if (avail.sub !== false) {
      jobs.push(_resolveChannel(pb, epNum, 'sub', 'sub', errs));
    }
    if (avail.dub) {
      jobs.push(_resolveChannel(pb, epNum, 'dub', 'dub', errs));
    }
    return Promise.all(jobs).then(function (lists) {
      var out = direct.slice();
      for (var i = 0; i < lists.length; i++) {
        var arr = lists[i] || [];
        for (var j = 0; j < arr.length; j++) out.push(arr[j]);
      }
      if (out.length) return out;
      return _resolveChannel(pb, epNum, 'subhard', 'sub', errs);
    });
  });
}

function getVideoSources(episodeUrl) {
  var packed = _epUnpack(episodeUrl);
  var errs = [];
  var job;
  if (packed && packed.source && packed.id) {
    job = _resolveBootstrap(packed.source, packed.id, packed.ep || 1, errs).catch(function (err) {
      if (err && err.message) errs.push(err.message);
      var refFb = packed.url ? _parseRouteRef(packed.url) : null;
      if (refFb && refFb.key && refFb.key !== packed.id) {
        return _resolveBootstrap(packed.source, refFb.key, packed.ep || 1, errs);
      }
      return [];
    });
  } else {
    var ref = _parseRouteRef(episodeUrl);
    var epM = String(episodeUrl || '').match(/[?&]ep=(\d+)/);
    var epNum = epM ? parseInt(epM[1], 10) : 1;
    var src = ref.kind === 'ani' ? 'anilist' : 'settlar';
    job = _resolveBootstrap(src, ref.key, epNum, errs).then(function (res) {
      if (res && res.length) return res;
      return _resolveBootstrap(src === 'settlar' ? 'anilist' : 'settlar', ref.key, epNum, errs);
    });
  }

  return job.then(function (sources) {
    var out = [];
    var seen = {};
    for (var i = 0; i < (sources || []).length; i++) {
      var s = sources[i];
      if (s && s.url && !seen[s.url]) {
        seen[s.url] = 1;
        out.push(s);
      }
    }
    if (!out.length) {
      var detail = errs.length ? (' (' + errs[0] + ')') : '';
      throw new Error('Anipm Redesign: no playable stream found' + detail);
    }
    return out;
  });
}
