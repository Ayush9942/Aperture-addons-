/**
 * Re:ANIME addon — reanime.cz
 * ES5 only. Site JSON API (/api/flix) with /api fallbacks. version 1.1
 */

var VERSION = '1.1';
var BASE = 'https://reanime.cz';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'reanime';

function hdr(extra) {
  var h = { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  return h;
}

function get(url, accept) {
  return fetch(url, { method: 'GET', headers: hdr({ 'Accept': accept || 'application/json,*/*;q=0.8' }), timeoutMs: 25000 })
    .then(function (r) {
      if (!r) throw new Error('Empty response');
      if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
      return r.body == null ? '' : String(r.body);
    });
}

function json(url) {
  return get(url, 'application/json,*/*;q=0.8').then(function (b) {
    try { return JSON.parse(b); } catch (e) { throw new Error('Bad JSON'); }
  });
}

function strip(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-·|:]+|[\s\-·|:]+$/g, '');
}
function abs(u) {
  if (!u) return '';
  var s = String(u).replace(/\\\//g, '/');
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE + s;
  return s;
}
function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function slugOf(u) { var p = String(u || '').replace(/[?#][\s\S]*$/, '').split('/'); return p[p.length - 1] || ''; }
function first(re, s) { var m = re.exec(s || ''); return m ? m[1] : ''; }

function listOf(j) {
  if (!j) return [];
  if (j.data && j.data.length !== undefined) return j.data;
  if (j.results) return j.results;
  if (j.items) return j.items;
  if (j.data && j.data.results) return j.data.results;
  return [];
}

function toItem(it, typeHint) {
  if (!it) return null;
  var id = it.slug || it.id;
  if (!id) return null;
  return {
    id: id,
    title: strip(it.title || it.name || id),
    cover: abs(it.image || it.poster || it.cover || ''),
    url: BASE + '/anime/' + id,
    type: (it.type === 'movie' || typeHint === 'movie') ? 'movie' : 'series',
    year: it.year ? parseInt(it.year, 10) || null : null,
    sourceId: SOURCE_ID
  };
}

function mapList(j, typeHint, limit) {
  var arr = listOf(j), out = [];
  for (var i = 0; i < arr.length; i++) {
    var it = toItem(arr[i], typeHint);
    if (it) out.push(it);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function getInfo() {
  return { name: 'Re:ANIME', lang: 'en', baseUrl: BASE, logo: BASE + '/favicon.ico', type: 'anime', version: VERSION };
}

function anyJson(paths) {
  var i = 0;
  function next() {
    if (i >= paths.length) throw new Error('All endpoints failed');
    return json(BASE + paths[i++]).catch(next);
  }
  return next();
}

function getHome(opts) {
  var defs = [
    { id: 'trending', title: 'Trending', paths: ['/api/flix/filter?sort=trending&page=1', '/api/filter?sort=trending&page=1'], type: 'series' },
    { id: 'latest', title: 'Latest Episodes', paths: ['/api/flix/latest?page=1', '/api/latest?page=1'], type: 'series' },
    { id: 'movies', title: 'Movies', paths: ['/api/flix/filter?format=MOVIE&page=1', '/api/filter?format=MOVIE&page=1'], type: 'movie' },
    { id: 'popular', title: 'Popular', paths: ['/api/flix/filter?sort=popular&page=1', '/api/filter?sort=popular&page=1'], type: 'series' }
  ];
  var jobs = [];
  for (var i = 0; i < defs.length; i++) {
    jobs.push((function (d) {
      return anyJson(d.paths).then(function (j) {
        var items = mapList(j, d.type, 30);
        return items.length ? { id: d.id, title: d.title, items: items } : null;
      }).catch(function () { return null; });
    })(defs[i]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var k = 0; k < rows.length; k++) if (rows[k]) out.push(rows[k]);
    if (!out.length) throw new Error('No rows from reanime.cz');
    return out;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var map = {
    trending: '/api/flix/filter?sort=trending&page=' + p,
    latest: '/api/flix/latest?page=' + p,
    movies: '/api/flix/filter?format=MOVIE&page=' + p,
    popular: '/api/flix/filter?sort=popular&page=' + p
  };
  var path = map[rowId] || map.trending;
  return json(BASE + path).then(function (j) {
    var items = mapList(j, rowId === 'movies' ? 'movie' : 'series', 60);
    if (!items.length) throw new Error('No results');
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('trending', p, opts);
  return anyJson(['/api/flix/search?q=' + enc(q) + '&page=' + p, '/api/search?q=' + enc(q) + '&page=' + p])
    .then(function (j) {
      var items = mapList(j, 'series', 40);
      if (!items.length) throw new Error('No results for "' + q + '"');
      return items;
    });
}

function episodesFrom(d, slug) {
  var out = [];
  var seasons = d.seasons || d.seasonList || [];
  if (seasons.length) {
    for (var s = 0; s < seasons.length; s++) {
      var sn = parseInt(seasons[s].number || seasons[s].season, 10) || (s + 1);
      var eps = seasons[s].episodes || [];
      for (var e = 0; e < eps.length; e++) {
        var n = parseInt(eps[e].number || eps[e].episode, 10) || (e + 1);
        var u = BASE + '/anime/' + slug + '?season=' + sn + '&episode=' + n + '&eid=' + enc(eps[e].id || '');
        out.push({
          id: u, number: n, title: strip(eps[e].title) || ('Episode ' + n), url: u,
          season: sn, seasonNumber: sn, seasonTitle: 'Season ' + sn, duration: '', audioLang: 'sub'
        });
      }
    }
    return out;
  }
  var flat = d.episodes || [];
  for (var i = 0; i < flat.length; i++) {
    var num = parseInt(flat[i].number || flat[i].episode, 10) || (i + 1);
    var eu = BASE + '/anime/' + slug + '?episode=' + num + '&eid=' + enc(flat[i].id || '');
    out.push({
      id: eu, number: num, title: strip(flat[i].title) || ('Episode ' + num), url: eu,
      season: 1, seasonNumber: 1, seasonTitle: 'Season 1', duration: '', audioLang: 'sub'
    });
  }
  return out;
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return anyJson(['/api/flix/anime/' + enc(slug), '/api/anime/' + enc(slug)]).then(function (j) {
    var d = j.data || j.anime || j;
    if (!d || !(d.title || d.name)) throw new Error('Not found');
    var eps = episodesFrom(d, slug);
    var isMovie = d.type === 'movie' || d.format === 'MOVIE' || eps.length <= 1;
    return {
      id: slug,
      title: strip(d.title || d.name),
      cover: abs(d.image || d.poster || d.cover || ''),
      url: BASE + '/anime/' + slug,
      description: strip(d.description || d.synopsis || ''),
      status: d.status || null,
      genres: d.genres || [],
      studios: d.studios || [],
      type: isMovie ? 'movie' : 'series',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: d.year ? parseInt(d.year, 10) || null : null,
      subCount: eps.length,
      dubCount: d.hasDub ? eps.length : 0
    };
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    if (!d.episodes.length) throw new Error('No episodes');
    return d.episodes;
  });
}

function getVideoSources(episodeUrl) {
  var page = /^https?:/i.test(episodeUrl) ? episodeUrl : BASE + episodeUrl;
  var slug = slugOf(page);
  var ep = first(/[?&]episode=(\d+)/i, page) || '1';
  var se = first(/[?&]season=(\d+)/i, page) || '1';
  var eid = first(/[?&]eid=([^&#]+)/i, page);
  if (eid) eid = decodeURIComponent(eid);

  var cands = [
    '/api/flix/stream?slug=' + enc(slug) + '&season=' + se + '&episode=' + ep,
    '/api/flix/servers?slug=' + enc(slug) + '&episode=' + ep,
    '/api/stream?slug=' + enc(slug) + '&episode=' + ep
  ];
  if (eid) cands.push('/api/flix/episode/' + enc(eid) + '/servers');

  return anyJson(cands).then(function (j) {
    var d = j.data || j;
    var list = d.sources || d.servers || d.streams || d.links || [];
    var out = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var s = list[i] || {};
      var u = s.url || s.file || s.link || s.src;
      if (!u || seen[u] || !/^https?:/i.test(u)) continue;
      seen[u] = 1;
      var container = /\.mp4(\?|$)/i.test(u) ? 'mp4' : 'hls';
      var subs = [];
      var caps = s.subtitles || s.captions || [];
      for (var c = 0; c < caps.length; c++) {
        if (!caps[c] || !(caps[c].url || caps[c].file)) continue;
        subs.push({ url: caps[c].url || caps[c].file, label: caps[c].label || 'Subtitles', lang: caps[c].lang || 'en' });
      }
      out.push({
        url: u, quality: s.quality || s.resolution || 'auto', container: container,
        headers: { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA },
        kind: container, audioLang: s.audio || 'sub', subtitles: subs,
        label: 'Re:ANIME ' + String(container).toUpperCase()
      });
    }
    if (!out.length) throw new Error('No playable stream');
    return out;
  });
}