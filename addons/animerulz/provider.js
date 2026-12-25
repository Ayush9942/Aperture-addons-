/**
 * Animerulz addon — animerulz.co.in
 * ES5 only. HTML scrape, direct HLS/MP4 only. version 1.1
 */

var VERSION = '1.1';
var BASE = 'https://animerulz.co.in';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'animerulz';

function hdr(extra) {
  var h = { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  return h;
}

function get(url) {
  return fetch(url, { method: 'GET', headers: hdr({ 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8' }), timeoutMs: 25000 })
    .then(function (r) {
      if (!r) throw new Error('Empty response');
      if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
      return r.body == null ? '' : String(r.body);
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

function cards(html, typeHint, limit) {
  var out = [], seen = {};
  if (!html) return out;
  var re = /<a\b[^>]*href="([^"]*\/(?:anime|watch|series)\/[^"]+)"[^>]*>([\s\S]{0,2500}?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = abs(m[1].replace(/[?#][\s\S]*$/, ''));
    var slug = slugOf(url);
    if (!slug || seen[slug] || slug === 'anime') continue;
    var title = strip(first(/class="[^"]*(?:title|name)[^"]*"[^>]*>([\s\S]*?)<\//i, m[2]));
    if (!title) title = strip(first(/title="([^"]+)"/i, m[0]));
    if (!title) title = strip(first(/alt="([^"]*)"/i, m[2]));
    if (!title) continue;
    seen[slug] = 1;
    out.push({
      id: slug, title: title, cover: abs(first(/<img[^>]+src="([^"]+)"/i, m[2])),
      url: url, type: typeHint === 'movie' ? 'movie' : 'series', year: null, sourceId: SOURCE_ID
    });
    if (limit && out.length >= limit) break;
  }
  return out;
}

function getInfo() {
  return { name: 'Animerulz', lang: 'en', baseUrl: BASE, logo: BASE + '/favicon.ico', type: 'anime', version: VERSION };
}

var ROWS = {
  latest: { path: '/latest', type: 'series' },
  popular: { path: '/popular', type: 'series' },
  home: { path: '/home', type: 'series' },
  movies: { path: '/movies', type: 'movie' }
};

function getHome(opts) {
  var defs = [
    { id: 'latest', title: 'Latest Episodes', path: ROWS.latest.path, type: 'series' },
    { id: 'popular', title: 'Popular', path: ROWS.popular.path, type: 'series' },
    { id: 'movies', title: 'Movies', path: ROWS.movies.path, type: 'movie' }
  ];
  var jobs = [];
  for (var i = 0; i < defs.length; i++) {
    jobs.push((function (d) {
      return get(BASE + d.path).then(function (h) {
        var items = cards(h, d.type, 30);
        return items.length ? { id: d.id, title: d.title, items: items } : null;
      }).catch(function () { return null; });
    })(defs[i]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) if (rows[j]) out.push(rows[j]);
    if (!out.length) throw new Error('No rows from animerulz');
    return out;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var def = ROWS[rowId] || ROWS.latest;
  return get(BASE + def.path + '?page=' + p).then(function (h) {
    var items = cards(h, def.type, 60);
    if (!items.length) throw new Error('No results');
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('latest', p, opts);
  return get(BASE + '/search?q=' + enc(q) + '&page=' + p).then(function (h) {
    var items = cards(h, 'series', 40);
    if (!items.length) throw new Error('No results for "' + q + '"');
    return items;
  });
}

function episodeList(url) {
  var slug = slugOf(url);
  var page = /^https?:/i.test(url) ? url.replace(/[?#][\s\S]*$/, '') : BASE + '/anime/' + slug;
  return get(page).then(function (html) {
    var out = [], seen = {};
    var re = /data-episode-number="(\d+)"/g;
    var m, order = 0;
    while ((m = re.exec(html)) !== null) {
      var n = parseInt(m[1], 10);
      if (!n || seen[n]) continue;
      seen[n] = 1;
      order++;
      var chunk = html.substring(m.index, m.index + 4000);
      var title = strip(first(/class="[^"]*(?:episode-title|ep-title|title)[^"]*"[^>]*>([\s\S]*?)<\//i, chunk)) || ('Episode ' + n);
      var u = page + '?ep=' + n;
      out.push({
        id: u, number: n, title: title, url: u,
        season: 1, seasonNumber: 1, seasonTitle: 'Season 1', duration: '', audioLang: 'sub'
      });
    }
    if (!out.length) {
      var re2 = /<a\b[^>]*href="([^"]*\?ep=\d+[^"]*)"[^>]*>([\s\S]{0,200}?)<\/a>/gi;
      while ((m = re2.exec(html)) !== null) {
        var num = parseInt(first(/ep=(\d+)/i, m[1]), 10);
        if (!num || seen[num]) continue;
        seen[num] = 1;
        var eu = abs(m[1]);
        out.push({
          id: eu, number: num, title: strip(m[2]) || ('Episode ' + num), url: eu,
          season: 1, seasonNumber: 1, seasonTitle: 'Season 1', duration: '', audioLang: 'sub'
        });
      }
    }
    if (!out.length) throw new Error('No episodes');
    return out;
  });
}

function getEpisodes(url, opts) { return episodeList(url); }

function getDetail(url, opts) {
  var slug = slugOf(url);
  var page = BASE + '/anime/' + slug;
  return get(page).then(function (html) {
    return episodeList(page).catch(function () { return []; }).then(function (eps) {
      var title = strip(first(/property="og:title"\s+content="([^"]*)"/i, html)) || strip(first(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html)) || slug;
      var isMovie = /\/movies\b/i.test(page) || /\/movie\b/i.test(html);
      return {
        id: slug, title: title.replace(/\s*[·|-]\s*(?:anime)?rulz.*$/i, ''),
        cover: abs(first(/property="og:image"\s+content="([^"]*)"/i, html)),
        url: page, description: strip(first(/property="og:description"\s+content="([^"]*)"/i, html)),
        status: null, genres: [], studios: [], type: (isMovie && eps.length <= 1) ? 'movie' : 'series',
        sourceId: SOURCE_ID, episodes: eps, year: null, subCount: eps.length, dubCount: 0
      };
    });
  });
}

function getVideoSources(episodeUrl) {
  var page = /^https?:/i.test(episodeUrl) ? episodeUrl : BASE + episodeUrl;

  return get(page).then(function (html) {
    var urls = [], seen = {};

    function add(u) {
      if (!u || seen[u] || !/^https?:/i.test(u)) return;
      if (!/\.(m3u8|mp4)(\?|$)/i.test(u) && !/\/hls\//i.test(u)) return;
      seen[u] = 1;
      urls.push(u);
    }

    var re = /"(https?:\\?\/\\?\/[^"']+\.(?:m3u8|mp4)[^"']*)"/gi, m;
    while ((m = re.exec(html)) !== null) add(m[1].replace(/\\\//g, '/'));

    if (!urls.length) {
      var ifr = /<iframe[^>]+src="([^"]+)"/gi;
      var jobs = [];
      while ((m = ifr.exec(html)) !== null) {
        var src = abs(m[1]);
        if (!/^https?:/i.test(src)) continue;
        jobs.push(get(src).then(function (inner) {
          var r2 = /"(https?:\\?\/\\?\/[^"']+\.(?:m3u8|mp4)[^"']*)"/gi, m2;
          while ((m2 = r2.exec(inner)) !== null) add(m2[1].replace(/\\\//g, '/'));
          var bare = first(/(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/i, inner);
          if (bare) add(bare);
        }).catch(function () { }));
      }
      return Promise.all(jobs).then(function () { return urls; });
    }
    return urls;
  }).then(function (urls) {
    if (!urls || !urls.length) throw new Error('No playable stream on ' + page);
    var out = [];
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      var container = /\.mp4(\?|$)/i.test(u) ? 'mp4' : 'hls';
      out.push({
        url: u, quality: 'auto', container: container,
        headers: { 'Referer': page, 'Origin': BASE, 'User-Agent': UA },
        kind: container, audioLang: 'sub', subtitles: [],
        label: 'Animerulz ' + String(container).toUpperCase()
      });
    }
    return out;
  });
}