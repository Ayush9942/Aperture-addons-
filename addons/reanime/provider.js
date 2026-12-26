/**
 * Re:ANIME addon — reanime.cz
 * ES5 only. Uses live /api/v1/* REST JSON + /api/flix/{anilist}/{ep}.
 * Note: FlixCloud embeds encrypt both the stream URL (WASM + AES) and HLS playlist body,
 * so getVideoSources returns the FlixCloud embed server links.
 * version 1.2
 */

var VERSION = '1.2';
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
      if (typeof r.text === 'function') return r.text();
      return r.body == null ? '' : String(r.body);
    });
}

function json(url) {
  return get(url, 'application/json,*/*;q=0.8').then(function (b) {
    try { return JSON.parse(b); } catch (e) { throw new Error('Bad JSON'); }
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

function abs(u) {
  if (!u) return '';
  var s = String(u).replace(/\\\//g, '/').trim();
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE + s;
  return s;
}

function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function first(re, s) { var m = re.exec(s || ''); return m ? m[1] : ''; }

function slugOf(u) {
  var s = String(u || '').replace(/[?#][\s\S]*$/, '').replace(/\/+$/, '');
  var p = s.split('/');
  return p[p.length - 1] || '';
}

function titleOf(t, fallback) {
  if (!t) return strip(fallback || '');
  if (typeof t === 'string') return strip(t);
  return strip(t.english || t.user_preferred || t.romaji || t.native || fallback || '');
}

function coverOf(c) {
  if (!c) return '';
  if (typeof c === 'string') return abs(c);
  return abs(c.extra_large || c.large || c.medium || '');
}

function studioNames(list) {
  if (!list || !list.length) return [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var st = list[i];
    var name = typeof st === 'string' ? st : (st && st.name ? st.name : '');
    if (name && out.indexOf(name) === -1) out.push(name);
  }
  return out;
}

function fmtDuration(d) {
  if (d == null || d === '') return '';
  if (typeof d === 'string') return d;
  var n = parseInt(d, 10);
  if (!n || n <= 0) return '';
  if (n > 180) return Math.round(n / 60) + 'm';
  return n + 'm';
}

function toItem(it, typeHint) {
  if (!it) return null;
  var id = it.anime_id || it.slug || it.id;
  if (!id) return null;
  var fmt = String(it.format || it.type || '').toUpperCase();
  var isMovie = fmt === 'MOVIE' || typeHint === 'movie';
  var yr = it.season_year || it.year;
  return {
    id: String(id),
    title: titleOf(it.title || it.name, id),
    cover: coverOf(it.cover_image || it.image || it.poster || it.cover),
    url: BASE + '/anime/' + id,
    type: isMovie ? 'movie' : 'series',
    year: yr ? parseInt(yr, 10) || null : null,
    sourceId: SOURCE_ID
  };
}

function mapList(arr, typeHint, limit) {
  if (!arr || !arr.length) return [];
  var out = [], seen = {};
  for (var i = 0; i < arr.length; i++) {
    var it = toItem(arr[i], typeHint);
    if (!it || seen[it.id]) continue;
    seen[it.id] = 1;
    out.push(it);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function getInfo() {
  return { name: 'Re:ANIME', lang: 'en', baseUrl: BASE, logo: BASE + '/favicon.ico', type: 'anime', version: VERSION };
}

function getHome(opts) {
  var homeJob = json(BASE + '/api/v1/home').catch(function () { return null; });
  var moviesJob = json(BASE + '/api/v1/search?format=MOVIE&sort=popular&limit=30&offset=0').catch(function () { return null; });
  var popularJob = json(BASE + '/api/v1/search?sort=popular&limit=30&offset=0').catch(function () { return null; });

  return Promise.all([homeJob, moviesJob, popularJob]).then(function (res) {
    var home = res[0] || {};
    var movies = res[1] || {};
    var popular = res[2] || {};
    var rows = [];

    var trendingItems = mapList(home.trending, 'series', 30);
    if (trendingItems.length) rows.push({ id: 'trending', title: 'Trending', items: trendingItems });

    var latestItems = mapList(home.latest_aired, 'series', 30);
    if (latestItems.length) rows.push({ id: 'latest', title: 'Latest Episodes', items: latestItems });

    var newItems = mapList(home.new_on_site, 'series', 30);
    if (newItems.length) rows.push({ id: 'new_on_site', title: 'Recently Added', items: newItems });

    var movieItems = mapList(movies.results || movies.data, 'movie', 30);
    if (movieItems.length) rows.push({ id: 'movies', title: 'Movies', items: movieItems });

    var popItems = mapList(popular.results || popular.data, 'series', 30);
    if (popItems.length) rows.push({ id: 'popular', title: 'Popular', items: popItems });

    var upcomingItems = mapList(home.upcoming, 'series', 30);
    if (upcomingItems.length) rows.push({ id: 'upcoming', title: 'Upcoming', items: upcomingItems });

    if (!rows.length) throw new Error('No rows from reanime.cz');
    return rows;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var limit = 30;
  var offset = (p - 1) * limit;

  if (p === 1 && (rowId === 'latest' || rowId === 'new_on_site' || rowId === 'upcoming')) {
    return json(BASE + '/api/v1/home').then(function (home) {
      var key = rowId === 'latest' ? 'latest_aired' : (rowId === 'new_on_site' ? 'new_on_site' : 'upcoming');
      var items = mapList(home[key], 'series', 60);
      if (!items.length) throw new Error('No results');
      return items;
    });
  }

  var url = BASE + '/api/v1/search?limit=' + limit + '&offset=' + offset;
  if (rowId === 'movies') url += '&format=MOVIE&sort=popular';
  else if (rowId === 'popular') url += '&sort=popular';
  else url += '&sort=trending';

  return json(url).then(function (j) {
    var items = mapList(j.results || j.data, rowId === 'movies' ? 'movie' : 'series', 60);
    if (!items.length) throw new Error('No results');
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('popular', p, opts);
  var limit = 30;
  var offset = (p - 1) * limit;
  return json(BASE + '/api/v1/search?q=' + enc(q) + '&limit=' + limit + '&offset=' + offset)
    .then(function (j) {
      var items = mapList(j.results || j.data, 'series', 40);
      if (!items.length) throw new Error('No results for "' + q + '"');
      return items;
    });
}

function buildEpQuery(d, num) {
  var q = 'ep=' + encodeURIComponent(String(num));
  if (d && d.anilist_id) q += '&al=' + encodeURIComponent(String(d.anilist_id));
  if (d && d.mal_id) q += '&mal=' + encodeURIComponent(String(d.mal_id));
  if (d && d.themoviedb_id) q += '&tmdb=' + encodeURIComponent(String(d.themoviedb_id));
  var ts = d && d.external_seasons && d.external_seasons.tmdb;
  if (ts !== undefined && ts !== null && ts !== '') q += '&ts=' + encodeURIComponent(String(ts));
  return q;
}

function fetchAllEpisodes(slug, d) {
  var pageSize = 250;
  var maxPages = 6;
  var all = [];

  function loadPage(pageIdx) {
    var offset = pageIdx * pageSize;
    return json(BASE + '/api/v1/anime/' + enc(slug) + '/episodes?limit=' + pageSize + '&offset=' + offset)
      .then(function (j) {
        var list = (j && j.data) ? j.data : [];
        for (var i = 0; i < list.length; i++) all.push(list[i]);
        var total = (j && j.total) ? parseInt(j.total, 10) : all.length;
        if (list.length === pageSize && all.length < total && pageIdx + 1 < maxPages) {
          return loadPage(pageIdx + 1);
        }
        return all;
      })
      .catch(function () { return all; });
  }

  return loadPage(0).then(function (raw) {
    var out = [], seen = {};
    for (var i = 0; i < raw.length; i++) {
      var ep = raw[i] || {};
      var num = parseFloat(ep.episode_number != null ? ep.episode_number : ep.number);
      if (isNaN(num)) num = i + 1;
      if (seen[num]) continue;
      seen[num] = 1;
      var u = BASE + '/watch/' + slug + '?' + buildEpQuery(d, num);
      var lang = ep.dubbed && ep.subbed ? 'sub/dub' : (ep.dubbed ? 'dub' : 'sub');
      out.push({
        id: u,
        number: num,
        title: strip(ep.title || ep.title_romanji) || ('Episode ' + num),
        url: u,
        season: 1,
        seasonNumber: 1,
        seasonTitle: 'Season 1',
        duration: fmtDuration(ep.duration),
        audioLang: lang,
        thumbnail: ep.thumbnail ? abs(ep.thumbnail) : undefined
      });
    }
    out.sort(function (a, b) { return a.number - b.number; });

    // Fallback if episodes endpoint returned empty but anime metadata has count
    if (!out.length && d) {
      var count = parseInt(d.subbed || d.dubbed || d.episodes_total || 0, 10) || 0;
      if (String(d.format || '').toUpperCase() === 'MOVIE' && !count) count = 1;
      if (count > 500) count = 500;
      for (var k = 1; k <= count; k++) {
        var fu = BASE + '/watch/' + slug + '?' + buildEpQuery(d, k);
        out.push({
          id: fu,
          number: k,
          title: 'Episode ' + k,
          url: fu,
          season: 1,
          seasonNumber: 1,
          seasonTitle: 'Season 1',
          duration: fmtDuration(d.duration),
          audioLang: 'sub'
        });
      }
    }
    return out;
  });
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return json(BASE + '/api/v1/anime/' + enc(slug)).then(function (j) {
    var d = (j && (j.anime || j.data)) || j;
    if (!d || !(d.title || d.name || d.anime_id)) throw new Error('Not found');
    return fetchAllEpisodes(slug, d).then(function (eps) {
      var fmt = String(d.format || d.type || '').toUpperCase();
      var isMovie = fmt === 'MOVIE' || (eps.length === 1 && !d.episodes_total);
      var yr = d.season_year || d.year;
      return {
        id: String(d.anime_id || slug),
        title: titleOf(d.title || d.name, slug),
        cover: coverOf(d.cover_image || d.image || d.poster || d.cover),
        url: BASE + '/anime/' + slug,
        description: strip(d.description || d.synopsis || ''),
        status: d.status || null,
        genres: d.genres || [],
        studios: studioNames(d.studios),
        type: isMovie ? 'movie' : 'series',
        sourceId: SOURCE_ID,
        episodes: eps,
        year: yr ? parseInt(yr, 10) || null : null,
        subCount: parseInt(d.subbed, 10) || eps.length,
        dubCount: parseInt(d.dubbed, 10) || 0
      };
    });
  });
}

function getEpisodes(url, opts) {
  var slug = slugOf(url);
  return json(BASE + '/api/v1/anime/' + enc(slug)).then(function (j) {
    var d = (j && (j.anime || j.data)) || j;
    return fetchAllEpisodes(slug, d);
  }).then(function (eps) {
    if (!eps.length) throw new Error('No episodes');
    return eps;
  });
}

function fetchFlixServers(al, mal, tmdb, ts, ep) {
  if (!al && !mal && !tmdb) return Promise.reject(new Error('Missing anime IDs'));
  var qs = [];
  if (mal) qs.push('mal=' + enc(mal));
  if (!al && tmdb) {
    qs.push('tmdb=' + enc(tmdb));
    qs.push('season=' + enc(ts || '1'));
  }
  var path = '/api/flix/' + enc(al || '0') + '/' + enc(ep) + (qs.length ? '?' + qs.join('&') : '');
  return json(BASE + path).then(function (j) {
    var servers = (j && j.servers) ? j.servers : [];
    var out = [], seen = {};
    for (var i = 0; i < servers.length; i++) {
      var s = servers[i] || {};
      var u = s.dataLink || s.url || s.link || '';
      if (!u || seen[u + '|' + (s.dataType || '')] || !/^https?:/i.test(u)) continue;
      seen[u + '|' + (s.dataType || '')] = 1;
      var audio = String(s.dataType || 'sub').toLowerCase();
      var name = s.serverName || ('Server ' + (i + 1));
      out.push({
        url: u,
        quality: 'auto',
        container: 'embed',
        headers: { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA },
        kind: 'embed',
        audioLang: audio,
        subtitles: [],
        label: 'Re:ANIME ' + name + ' (' + audio.toUpperCase() + ')'
      });
    }
    if (!out.length) throw new Error('No streaming servers available');
    return out;
  });
}

function getVideoSources(episodeUrl) {
  var page = /^https?:/i.test(episodeUrl) ? episodeUrl : BASE + episodeUrl;
  var slug = slugOf(page);
  var ep = first(/[?&](?:ep|episode)=(\d+)/i, page) || '1';
  var al = first(/[?&]al=(\d+)/i, page);
  var mal = first(/[?&]mal=(\d+)/i, page);
  var tmdb = first(/[?&]tmdb=(\d+)/i, page);
  var ts = first(/[?&]ts=(\d+)/i, page);

  if (al || mal || tmdb) {
    return fetchFlixServers(al, mal, tmdb, ts, ep);
  }

  return json(BASE + '/api/v1/anime/' + enc(slug)).then(function (j) {
    var d = (j && (j.anime || j.data)) || j;
    if (!d) throw new Error('Anime not found');
    var tmdbSeason = (d.external_seasons && d.external_seasons.tmdb) != null ? d.external_seasons.tmdb : 1;
    return fetchFlixServers(d.anilist_id || '', d.mal_id || '', d.themoviedb_id || '', tmdbSeason, ep);
  });
}