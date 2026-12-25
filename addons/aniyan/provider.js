/**
 * Aniyan addon — aniyan.to (anikoto stack)
 * ES5 only. AJAX endpoints, direct HLS only. version 1.1
 */

var VERSION = '1.1';
var BASE = 'https://aniyan.to';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'aniyan';

function hdr(xhr) {
  var h = {
    'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA,
    'Accept-Language': 'en-US,en;q=0.9',
    'X-Requested-With': 'XMLHttpRequest'
  };
  if (xhr) h['Accept'] = 'application/json, text/javascript, */*; q=0.01';
  return h;
}

function get(url, xhr) {
  return fetch(url, { method: 'GET', headers: hdr(xhr), timeoutMs: 25000 }).then(function (r) {
    if (!r) throw new Error('Empty response');
    if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
    return r.body == null ? '' : String(r.body);
  });
}

function json(url) {
  return get(url, true).then(function (b) { try { return JSON.parse(b); } catch (e) { throw new Error('Bad JSON'); } });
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
  var re = /<a\b[^>]*href="([^"]*\/anime\/[^"]+)"[^>]*>([\s\S]{0,3000}?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = abs(m[1].replace(/[?#][\s\S]*$/, ''));
    var slug = slugOf(url);
    if (!slug || seen[slug]) continue;
    var title = strip(first(/class="[^"]*(?:d-title|film-name|title)[^"]*"[^>]*>([\s\S]*?)<\//i, m[2]));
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
  return { name: 'Aniyan', lang: 'en', baseUrl: BASE, logo: BASE + '/favicon.ico', type: 'anime', version: VERSION };
}

function getHome(opts) {
  var defs = [
    { id: 'trending', title: 'Trending', path: '/home' },
    { id: 'recent', title: 'Recently Added', path: '/recently-added' },
    { id: 'movies', title: 'Movies', path: '/movies' }
  ];
  var jobs = [];
  for (var i = 0; i < defs.length; i++) {
    jobs.push((function (d) {
      return get(BASE + d.path).then(function (h) {
        var items = cards(h, d.id === 'movies' ? 'movie' : 'series', 30);
        return items.length ? { id: d.id, title: d.title, items: items } : null;
      }).catch(function () { return null; });
    })(defs[i]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) if (rows[j]) out.push(rows[j]);
    if (!out.length) throw new Error('No rows from aniyan.to');
    return out;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var path = rowId === 'movies' ? '/movies' : (rowId === 'recent' ? '/recently-added' : '/home');
  return get(BASE + path + '?page=' + p).then(function (h) {
    var items = cards(h, rowId === 'movies' ? 'movie' : 'series', 60);
    if (!items.length) throw new Error('No results');
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('trending', p, opts);
  return json(BASE + '/ajax/search?keyword=' + enc(q) + '&page=' + p).then(function (j) {
    var html = j && j.html ? j.html : '';
    var items = html ? cards(html, 'series', 40) : [];
    if (!items.length && j && j.result) {
      for (var i = 0; i < j.result.length; i++) {
        var r = j.result[i];
        if (!r.slug) continue;
        items.push({
          id: r.slug, title: strip(r.title || r.name), cover: abs(r.image || r.poster || ''),
          url: BASE + '/anime/' + r.slug, type: 'series', year: null, sourceId: SOURCE_ID
        });
      }
    }
    if (!items.length) throw new Error('No results for "' + q + '"');
    return items;
  });
}

function animeIdOf(html) {
  return first(/data-id="(\d+)"/i, html) || first(/anime_id\s*[:=]\s*"?'?(\d+)/i, html) || first(/\/anime\/([a-z0-9\-]+)-(\d+)/i, html);
}

function episodeList(url) {
  var slug = slugOf(url);
  var page = BASE + '/anime/' + slug;
  return get(page).then(function (html) {
    var id = animeIdOf(html);
    if (!id) throw new Error('No anime id on ' + slug);
    return json(BASE + '/ajax/episode/list/' + id).then(function (j) {
      var html2 = (j && j.html) || '';
      var out = [], re = /data-id="([^"]+)"[^>]*data-number="(\d+)"[^>]*>([\s\S]{0,200}?)<\/a>/gi;
      var m, seen = {};
      while ((m = re.exec(html2)) !== null) {
        var num = parseInt(m[2], 10);
        if (!num || seen[num]) continue;
        seen[num] = 1;
        var eurl = page + '?ep=' + num + '&sid=' + enc(m[1]);
        out.push({
          id: eurl, number: num, title: strip(m[3]) || ('Episode ' + num), url: eurl,
          season: 1, seasonNumber: 1, seasonTitle: 'Season 1', duration: '', audioLang: 'sub'
        });
      }
      if (!out.length) throw new Error('No episodes');
      return out;
    });
  });
}

function getEpisodes(url, opts) { return episodeList(url); }

function getDetail(url, opts) {
  var slug = slugOf(url);
  var page = BASE + '/anime/' + slug;
  return get(page).then(function (html) {
    return episodeList(page).catch(function () { return []; }).then(function (eps) {
      var title = strip(first(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html)) || strip(first(/property="og:title"\s+content="([^"]*)"/i, html)) || slug;
      title = title.replace(/\s*[·|-]\s*ani.*$/i, '');
      var isMovie = /\/movies\b/i.test(html) && eps.length <= 1;
      return {
        id: slug, title: title, cover: abs(first(/property="og:image"\s+content="([^"]*)"/i, html)),
        url: page, description: strip(first(/property="og:description"\s+content="([^"]*)"/i, html)),
        status: null, genres: [], studios: [], type: isMovie ? 'movie' : 'series',
        sourceId: SOURCE_ID, episodes: eps, year: null, subCount: eps.length, dubCount: 0
      };
    });
  });
}

function serverUrl(linkId) {
  return json(BASE + '/ajax/server?get=' + enc(linkId)).catch(function () {
    return json(BASE + '/ajax/server/' + enc(linkId));
  }).then(function (j) {
    var u = (j && (j.url || (j.data && j.data.url))) || '';
    if (!u && j && typeof j === 'string') u = j;
    if (!u) throw new Error('No url');
    return String(u).replace(/\\\//g, '/');
  });
}

function getVideoSources(episodeUrl) {
  var page = /^https?:/i.test(episodeUrl) ? episodeUrl : BASE + episodeUrl;
  var sid = first(/[?&]sid=([^&#]+)/i, page);
  if (!sid) throw new Error('Episode id missing');

  return json(BASE + '/ajax/server/list?servers=' + enc(decodeURIComponent(sid))).then(function (j) {
    var html = (j && j.html) || '';
    var ids = [];
    var re = /data-link-id="([^"]+)"/gi, m;
    while ((m = re.exec(html)) !== null) ids.push(m[1]);
    if (!ids.length) throw new Error('No servers');
    var jobs = [];
    for (var i = 0; i < ids.length; i++) {
      jobs.push(serverUrl(ids[i]).catch(function () { return null; }));
    }
    return Promise.all(jobs);
  }).then(function (urls) {
    var out = [], seen = {};
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      if (!u || seen[u] || !/^https?:/i.test(u)) continue;
      seen[u] = 1;
      var container = /\.mp4(\?|$)/i.test(u) ? 'mp4' : 'hls';
      out.push({
        url: u, quality: 'auto', container: container,
        headers: { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA },
        kind: container, audioLang: 'sub', subtitles: [],
        label: 'Aniyan ' + String(container).toUpperCase()
      });
    }
    if (!out.length) throw new Error('No playable stream');
    return out;
  });
}