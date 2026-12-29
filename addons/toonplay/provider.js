/**
 * ToonPlay addon — toonplay.in (via moviebox.streamindia.co.in)
 * ES5 only. Uses live /api/home operatingList rows (old /latest-releases and
 * /hindi|/english|/tamil routes were removed and now return HTTP 404).
 * Fixes search item mapping (detailPath + nested cover.url), DASH (.mpd)
 * container detection, and audioOptions fallback when primary streams are empty.
 * version: 1.2
 */

var VERSION = '1.2';
var BASE = 'https://toonplay.in';
var API = 'https://moviebox.streamindia.co.in';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'toonplay';

function hdr(extra) {
  var h = { 'Referer': BASE + '/', 'Origin': BASE, 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': UA };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  return h;
}

function get(url, accept) {
  return fetch(url, { method: 'GET', headers: hdr({ 'Accept': accept || 'application/json,*/*;q=0.8' }), timeoutMs: 10000 })
    .then(function (r) {
      if (!r) throw new Error('Empty response');
      if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
      return typeof r.text === 'function' ? r.text() : Promise.resolve(r.body == null ? '' : String(r.body));
    });
}

function getJson(url) {
  return get(url, 'application/json,*/*;q=0.8').then(function (b) {
    try { return JSON.parse(b); } catch (e) { throw new Error('Bad JSON: ' + url); }
  });
}

function stripTags(s) {
  return String(s == null ? '' : s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-·|:]+|[\s\-·|:]+$/g, '');
}

function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function slugOf(u) { var p = String(u || '').replace(/[?#][\s\S]*$/, '').split('/'); return p[p.length - 1] || ''; }
function qs(u, k) {
  var m = new RegExp('[?&]' + k + '=([^&#]*)').exec(String(u || ''));
  return m ? decodeURIComponent(m[1]) : '';
}
function rowIdOf(title, idx) {
  var s = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return s || ('row_' + idx);
}
function coverOf(it) {
  if (!it) return '';
  if (it.cover && typeof it.cover === 'object' && it.cover.url) return String(it.cover.url);
  if (typeof it.cover === 'string') return it.cover;
  return String(it.image || it.poster || it.backdrop || '');
}
function yearOf(it) {
  if (!it) return null;
  if (it.year) return parseInt(it.year, 10) || null;
  if (it.releaseDate) {
    var m = /^(\d{4})/.exec(String(it.releaseDate));
    if (m) return parseInt(m[1], 10) || null;
  }
  return null;
}

function listOf(j) {
  if (!j) return [];
  if (j.data && Object.prototype.toString.call(j.data) === '[object Array]') return j.data;
  if (j.items) return j.items;
  if (j.results) return j.results;
  if (j.data && j.data.data && Object.prototype.toString.call(j.data.data) === '[object Array]') return j.data.data;
  return [];
}

function toItem(it, typeHint) {
  if (!it) return null;
  var id = it.detailPath || it.slug || (it.id && String(it.id) !== '0' ? String(it.id) : '');
  if (!id) return null;
  var isMovie = it.type === 'movie' || typeHint === 'movie' || it.subjectType === 1 || it.subjectType === '1';
  var sid = it.subjectId ? String(it.subjectId) : '';
  var itemUrl = BASE + '/info/' + id + (sid ? ('?sid=' + enc(sid)) : '');
  return {
    id: id,
    title: stripTags(it.title || it.name || id),
    cover: coverOf(it),
    url: itemUrl,
    type: isMovie ? 'movie' : 'series',
    year: yearOf(it),
    sourceId: SOURCE_ID
  };
}

function mapList(j, typeHint) {
  var arr = listOf(j), out = [], seen = {};
  for (var i = 0; i < arr.length; i++) {
    var item = toItem(arr[i], typeHint);
    if (!item || seen[item.id]) continue;
    seen[item.id] = 1;
    out.push(item);
  }
  return out;
}

var _homeCache = null;
var _homeCacheAt = 0;

function fetchHomeRows() {
  if (_homeCache && Date.now() - _homeCacheAt < 180000) return Promise.resolve(_homeCache);
  return getJson(API + '/api/home').then(function (j) {
    var ops = (j && j.data && j.data.operatingList) ? j.data.operatingList : [];
    var rows = [];
    var animeRows = [];
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (!op || op.type !== 'SUBJECTS_MOVIE') continue;
      var rawTitle = String(op.title || '').replace(/^\s+|\s+$/g, '');
      var cleanTitle = rawTitle.replace(/^[\s\W]+/, '');
      if (!cleanTitle) cleanTitle = rawTitle || ('Row ' + i);
      var list = op.subjects || (op.banner && op.banner.items) || [];
      var items = [];
      var seen = {};
      for (var k = 0; k < list.length && items.length < 30; k++) {
        var it = toItem(list[k], 'series');
        if (!it || seen[it.id]) continue;
        seen[it.id] = 1;
        items.push(it);
      }
      if (!items.length) continue;
      var row = { id: rowIdOf(cleanTitle, i), title: cleanTitle, items: items };
      if (/anime/i.test(cleanTitle)) animeRows.push(row);
      else rows.push(row);
    }
    var finalRows = animeRows.concat(rows);
    if (!finalRows.length) throw new Error('No rows from ToonPlay');
    _homeCache = finalRows;
    _homeCacheAt = Date.now();
    return finalRows;
  });
}

function getInfo() {
  return { name: 'ToonPlay', lang: 'en', baseUrl: BASE, logo: BASE + '/images/logo.webp', type: 'anime', version: VERSION };
}

function getHome() {
  return fetchHomeRows();
}

function getHomePage(rowId, page) {
  var p = parseInt(page, 10) || 1;
  if (p > 1) return Promise.resolve([]);
  return fetchHomeRows().then(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === rowId) return rows[i].items;
    }
    return rows.length ? rows[0].items : [];
  });
}

function search(query, page) {
  var q = String(query == null ? '' : query).replace(/^\s+|\s+$/g, '');
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('top_anime', p);
  return getJson(API + '/api/search?q=' + enc(q) + '&page=' + p).then(function (j) {
    var items = mapList(j, 'series');
    if (!items.length) throw new Error('No results for "' + q + '"');
    return items;
  });
}

function episodesFrom(anime, slug, sidHint) {
  var out = [];
  var list = anime.seasonsList || [];
  var sidQuery = sidHint ? ('&sid=' + enc(sidHint)) : '';
  for (var s = 0; s < list.length; s++) {
    var season = parseInt(list[s].season, 10) || (s + 1);
    var eps = list[s].episodes || [];
    for (var e = 0; e < eps.length; e++) {
      var n = parseInt(eps[e].number, 10) || (e + 1);
      var url = BASE + '/info/' + slug + '?se=' + season + '&ep=' + n + sidQuery;
      out.push({
        id: url,
        number: n,
        title: stripTags(eps[e].title) || ('Episode ' + n),
        url: url,
        season: season,
        seasonNumber: season,
        seasonTitle: 'Season ' + season,
        image: eps[e].image || '',
        duration: '',
        audioLang: 'sub'
      });
    }
  }
  return out;
}

function getDetail(url) {
  var slug = slugOf(url);
  var sidHint = qs(url, 'sid');
  if (!slug) throw new Error('Bad url');
  return getJson(API + '/api/info?detailPath=' + enc(slug)).then(function (j) {
    var a = j.anime || j.data || j;
    if (!a || !a.title) throw new Error('Not found');
    var link = (a.seasonsList && a.seasonsList.length) ? String(a.seasonsList[0].link || '') : '';
    var sid = sidHint || (/subjectId=(\d+)/.exec(link) || [])[1] || '';
    var eps = episodesFrom(a, slug, sid);
    var isMovie = a.type === 'movie' || /^movie$/i.test(a.media || '') || eps.length <= 1;
    if (!eps.length && isMovie) {
      var movieEpUrl = BASE + '/info/' + slug + '?se=1&ep=1' + (sid ? ('&sid=' + enc(sid)) : '');
      eps.push({
        id: movieEpUrl, number: 1, title: stripTags(a.title), url: movieEpUrl,
        season: 1, seasonNumber: 1, seasonTitle: 'Movie', image: coverOf(a), duration: '', audioLang: 'sub'
      });
    }
    return {
      id: slug,
      title: stripTags(a.title),
      cover: coverOf(a),
      url: BASE + '/info/' + slug + (sid ? ('?sid=' + enc(sid)) : ''),
      description: stripTags(a.overview || ''),
      status: null,
      genres: a.genres || [],
      studios: a.networks || [],
      type: isMovie ? 'movie' : 'series',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: yearOf(a),
      subCount: eps.length,
      dubCount: (a.languages && a.languages.length) ? eps.length : 0
    };
  });
}

function getEpisodes(url) {
  return getDetail(url).then(function (d) {
    if (!d.episodes.length) throw new Error('No episodes');
    return d.episodes;
  });
}

function mapStreamResponse(s, defaultLang) {
  var d = (s && s.data) ? s.data : (s || {});
  var streams = d.streams || [];
  var out = [];
  var seen = {};
  for (var i = 0; i < streams.length; i++) {
    var st = streams[i];
    var caps = (st.captions && st.captions.extCaptions) || [];
    var subs = [];
    for (var c = 0; c < caps.length; c++) {
      if (!caps[c].url) continue;
      subs.push({ url: caps[c].url, label: caps[c].label || caps[c].lang || 'Subtitles', lang: caps[c].lang || 'en' });
    }
    var cands = [st.rawUrl, st.url];
    for (var x = 0; x < cands.length; x++) {
      var raw = cands[x];
      if (!raw || seen[raw] || !/^https?:/i.test(raw)) continue;
      seen[raw] = 1;
      var container = /\.mp4(\?|$)/i.test(raw) ? 'mp4' : (/\.mpd(\?|$)/i.test(raw) ? 'dash' : 'hls');
      out.push({
        url: raw,
        quality: st.resolutions || (st.size ? (Math.round(parseInt(st.size, 10) / 1024) + ' KB') : 'auto'),
        container: container,
        headers: { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA },
        kind: container,
        audioLang: defaultLang || 'sub',
        subtitles: subs,
        label: 'ToonPlay ' + String(container).toUpperCase()
      });
    }
  }
  return out;
}

function getVideoSources(episodeUrl) {
  var slug = slugOf(episodeUrl);
  var se = parseInt(qs(episodeUrl, 'se'), 10) || 1;
  var ep = parseInt(qs(episodeUrl, 'ep'), 10) || 1;
  var sidHint = qs(episodeUrl, 'sid');
  if (!slug) throw new Error('Bad episode url');

  function fetchWithSid(sid, dp, lang) {
    var u = API + '/api/stream?subjectId=' + enc(sid) + '&detailPath=' + enc(dp) + '&se=' + se + '&ep=' + ep;
    return getJson(u).then(function (s) {
      var out = mapStreamResponse(s, lang);
      var d = (s && s.data) ? s.data : (s || {});
      return { out: out, audioOptions: d.audioOptions || [] };
    });
  }

  var sidPromise = sidHint
    ? Promise.resolve(sidHint)
    : getJson(API + '/api/info?detailPath=' + enc(slug)).then(function (j) {
        var a = j.anime || j.data || j;
        var link = (a && a.seasonsList && a.seasonsList.length) ? String(a.seasonsList[0].link || '') : '';
        return (/subjectId=(\d+)/.exec(link) || [])[1] || '';
      });

  return sidPromise.then(function (sid) {
    if (!sid) throw new Error('No subject id for ' + slug);
    return fetchWithSid(sid, slug, 'sub').then(function (res) {
      if (res.out.length) return res.out;
      var opts = res.audioOptions || [];
      for (var i = 0; i < opts.length; i++) {
        var o = opts[i];
        if (o && o.subjectId && o.detailPath && (String(o.subjectId) !== String(sid) || o.detailPath !== slug)) {
          return fetchWithSid(o.subjectId, o.detailPath, o.lanCode || 'sub').then(function (alt) {
            if (!alt.out.length) throw new Error('No playable stream');
            return alt.out;
          });
        }
      }
      throw new Error('No playable stream');
    });
  });
}