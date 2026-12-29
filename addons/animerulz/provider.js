/**
 * Animerulz addon — animerulz.co.in (via animesalt.streamindia.co.in JSON API)
 * ES5 only. animerulz.co.in is now a client-side SPA whose HTML pages return an
 * empty shell, so this addon uses the live JSON APIs that power it directly.
 * version 1.2
 */

var VERSION = '1.2';
var SITE = 'https://animerulz.co.in';
var API = 'https://animesalt.streamindia.co.in';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'animerulz';

function hdr(extra) {
  var h = {
    'Referer': SITE + '/',
    'Origin': SITE,
    'User-Agent': UA,
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  return h;
}

function getJson(url) {
  return fetch(url, { method: 'GET', headers: hdr(), timeoutMs: 10000 }).then(function (r) {
    if (!r) throw new Error('Empty response');
    if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
    return typeof r.text === 'function' ? r.text() : Promise.resolve(r.body == null ? '' : String(r.body));
  }).then(function (txt) {
    try { return JSON.parse(txt); } catch (e) { throw new Error('Bad JSON: ' + url); }
  });
}

function strip(s) {
  return String(s == null ? '' : s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-·|:]+|[\s\-·|:]+$/g, '');
}

function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function slugOf(u) {
  var clean = String(u || '').replace(/[?#][\s\S]*$/, '');
  var parts = clean.split('/');
  return parts[parts.length - 1] || '';
}
function qs(u, k) {
  var m = new RegExp('[?&]' + k + '=([^&#]*)').exec(String(u || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

function mapCard(it, typeHint) {
  if (!it) return null;
  var id = it.id || it.slug;
  if (!id) return null;
  var isMovie = it.type === 'movie' || it.type === 'movies' || typeHint === 'movie' || /^movies-/i.test(String(id));
  var yr = it.year ? (parseInt(it.year, 10) || null) : null;
  return {
    id: String(id),
    title: strip(it.title || it.name || id),
    cover: String(it.image || it.poster || it.cover || it.backdrop || ''),
    url: SITE + '/anime/' + id,
    type: isMovie ? 'movie' : 'series',
    year: yr,
    sourceId: SOURCE_ID
  };
}

function mapList(list, typeHint, limit) {
  var out = [], seen = {};
  if (Object.prototype.toString.call(list) !== '[object Array]') return out;
  for (var i = 0; i < list.length; i++) {
    var c = mapCard(list[i], typeHint);
    if (!c || seen[c.id]) continue;
    seen[c.id] = 1;
    out.push(c);
    if (limit && out.length >= limit) break;
  }
  return out;
}

var _homeCache = null;
var _homeCacheAt = 0;

function loadHomeRows() {
  if (_homeCache && Date.now() - _homeCacheAt < 180000) return Promise.resolve(_homeCache);
  return Promise.all([
    getJson(API + '/api/home').catch(function () { return null; }),
    getJson(API + '/api/cartoon/home').catch(function () { return null; })
  ]).then(function (res) {
    var d = (res[0] && res[0].data) || {};
    var c = (res[1] && res[1].data) || {};
    var defs = [
      { id: 'trending', title: 'Trending Anime', items: mapList(d.trending, 'series', 30) },
      { id: 'latest', title: 'Latest Releases', items: mapList(d.latest_releases, 'series', 30) },
      { id: 'popular', title: 'Popular Series', items: mapList(d.popular_series, 'series', 30) },
      { id: 'movies', title: 'Anime Movies', items: mapList(d.popular_movies, 'movie', 30) },
      { id: 'global_latest', title: 'Global Latest', items: mapList(d.global_latest_releases, 'series', 30) },
      { id: 'cartoons', title: 'Cartoon Series', items: mapList(c.cartoon_series, 'series', 30) },
      { id: 'cartoon_movies', title: 'Cartoon Movies', items: mapList(c.cartoon_movies, 'movie', 30) }
    ];
    var out = [];
    for (var i = 0; i < defs.length; i++) {
      if (defs[i].items.length) out.push(defs[i]);
    }
    if (!out.length) throw new Error('No rows from animerulz');
    _homeCache = out;
    _homeCacheAt = Date.now();
    return out;
  });
}

function getInfo() {
  return {
    name: 'Animerulz',
    lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/animerulz-logo.webp',
    type: 'anime',
    version: VERSION
  };
}

function getHome() {
  return loadHomeRows();
}

function getHomePage(rowId, page) {
  var p = parseInt(page, 10) || 1;
  if (p > 1) return Promise.resolve([]);
  return loadHomeRows().then(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === rowId) return rows[i].items;
    }
    return rows.length ? rows[0].items : [];
  });
}

function search(query, page) {
  var q = String(query == null ? '' : query).replace(/^\s+|\s+$/g, '');
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('trending', p);
  return getJson(API + '/api/search?q=' + enc(q) + '&page=' + p).then(function (j) {
    var items = mapList((j && j.data) || [], 'series', 40);
    if (!items.length) throw new Error('No results for "' + q + '"');
    return items;
  });
}

function buildEpisodes(anime, slug) {
  var out = [];
  var anilistId = anime && anime.anilist_id ? String(anime.anilist_id) : '';
  var seasons = (anime && anime.seasonsList) || [];
  var seq = 0;
  for (var s = 0; s < seasons.length; s++) {
    var seasonNum = parseInt(seasons[s].season, 10) || (s + 1);
    var eps = seasons[s].episodes || [];
    for (var e = 0; e < eps.length; e++) {
      seq++;
      var ep = eps[e];
      var epNum = parseInt(ep.number, 10) || (e + 1);
      var streamEp = seq;
      var u = SITE + '/anime/' + slug + '?se=' + seasonNum + '&ep=' + epNum + '&streamEp=' + streamEp
        + (anilistId ? ('&ani=' + enc(anilistId)) : '');
      out.push({
        id: u,
        number: epNum,
        title: strip(ep.title || ('Episode ' + epNum)),
        url: u,
        season: seasonNum,
        seasonNumber: seasonNum,
        seasonTitle: 'Season ' + seasonNum,
        image: String(ep.image || ''),
        duration: '',
        audioLang: 'sub'
      });
    }
  }
  return out;
}

function getDetail(url) {
  var slug = slugOf(url);
  if (!slug) throw new Error('Bad url');
  return getJson(API + '/api/info?id=' + enc(slug)).then(function (j) {
    var a = j && (j.anime || j.data);
    if (!a || !a.title) throw new Error('Not found');
    var eps = buildEpisodes(a, slug);
    var isMovie = a.type === 'movie' || /^movie/i.test(String(a.media || '')) || /^movies-/i.test(slug);
    var anilistId = a.anilist_id ? String(a.anilist_id) : '';
    if (!eps.length && isMovie) {
      var mu = SITE + '/anime/' + slug + '?se=1&ep=1&streamEp=1' + (anilistId ? ('&ani=' + enc(anilistId)) : '');
      eps.push({
        id: mu, number: 1, title: strip(a.title), url: mu,
        season: 1, seasonNumber: 1, seasonTitle: 'Movie',
        image: String(a.image || a.backdrop || ''), duration: '', audioLang: 'sub'
      });
    }
    return {
      id: slug,
      title: strip(a.title),
      cover: String(a.image || a.backdrop || ''),
      url: SITE + '/anime/' + slug,
      description: strip(a.overview || ''),
      status: null,
      genres: Object.prototype.toString.call(a.genres) === '[object Array]' ? a.genres : [],
      studios: Object.prototype.toString.call(a.networks) === '[object Array]' ? a.networks : [],
      type: (isMovie && eps.length <= 1) ? 'movie' : 'series',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: a.year ? (parseInt(a.year, 10) || null) : null,
      subCount: eps.length,
      dubCount: (a.languages && a.languages.length > 1) ? eps.length : 0
    };
  });
}

function getEpisodes(url) {
  return getDetail(url).then(function (d) {
    if (!d.episodes.length) throw new Error('No episodes');
    return d.episodes;
  });
}

function getVideoSources(episodeUrl) {
  var slug = slugOf(episodeUrl);
  var epNum = parseInt(qs(episodeUrl, 'ep'), 10) || 1;
  var streamEp = parseInt(qs(episodeUrl, 'streamEp'), 10) || epNum;
  var aniHint = qs(episodeUrl, 'ani');

  var aniPromise = aniHint
    ? Promise.resolve(aniHint)
    : getJson(API + '/api/info?id=' + enc(slug)).then(function (j) {
        var a = j && (j.anime || j.data);
        return (a && a.anilist_id) ? String(a.anilist_id) : '';
      });

  return aniPromise.then(function (ani) {
    if (!ani) throw new Error('No stream source id for ' + slug);
    return getJson(API + '/api/stream?anilist_id=' + enc(ani) + '&episode=' + streamEp).then(function (j) {
      var servers = (j && Object.prototype.toString.call(j.servers) === '[object Array]') ? j.servers : [];
      var out = [], seen = {};
      for (var i = 0; i < servers.length; i++) {
        var s = servers[i];
        var link = s && (s.dataLink || s.url);
        if (!link || seen[link] || !/^https?:/i.test(link)) continue;
        seen[link] = 1;
        var isDub = /eng|dub/i.test(String(s.dataType || s.$id || ''));
        var lang = isDub ? 'dub' : 'sub';
        var name = strip(s.serverName || ('Server ' + (i + 1)));
        out.push({
          url: link,
          quality: 'auto',
          container: 'embed',
          kind: 'embed',
          type: 'embed',
          headers: { 'Referer': SITE + '/', 'Origin': SITE, 'User-Agent': UA },
          audioLang: lang,
          subtitles: [],
          label: name + ' (' + lang.toUpperCase() + ')'
        });
      }
      if (!out.length) throw new Error('No playable stream for ' + slug);
      return out;
    });
  });
}