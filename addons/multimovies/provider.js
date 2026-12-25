// MultiMovies — movie/series source extended addon support.
//
// Catalog is a DooPlay WordPress theme (regex-scraped). Video chain:
//   detail / episode page  ->  player option (GDMIRROR)  ->  doo_player_ajax
//   ->  iqsmartgames embed  ->  mymovieapi / myseriesapi (fileslug)
//   ->  embedhelper.php  (mresult = {server: fileId} + siteUrls host map)
//   ->  StreamWish-family embed  ->  packed-JS unpack  ->  master.m3u8.
// No JS execution / no decryption needed — the file ids arrive in plaintext
// via the base64 `mresult` blob. Domain rotates, fetched from the upstream list.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'multimovies';

// Fallback for when the domain list above can't be reached — .homes went dark,
// so this has to track whatever the list is currently pointing at.
var DEFAULT_MAIN = 'https://multimovies.beer';
var URLS = 'https://raw.githubusercontent.com/SaurabhKaperwan/Utils/refs/heads/main/urls.json';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/120.0 Safari/537.36';

var _urls = null;
function _loadUrls() {
  if (_urls) return Promise.resolve(_urls);
  return fetch(URLS, { headers: { 'User-Agent': UA } }).then(function (r) {
    try { _urls = JSON.parse(r.body || '{}'); } catch (e) { _urls = {}; }
    return _urls;
  }).catch(function () { _urls = {}; return _urls; });
}
function _main() {
  return _loadUrls().then(function (j) {
    return String(j['multimovies'] || DEFAULT_MAIN).replace(/\/$/, '');
  });
}

function getInfo() {
  return {
    name: 'MultiMovies', lang: 'hi', baseUrl: DEFAULT_MAIN,
    logo: 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/multimovies/logo.png',
    type: 'movie', version: '1.3',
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
function _trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
function _quality(s) { var m = String(s || '').match(/(\d{3,4})[pP]/); return m ? (m[1] + 'p') : null; }
function _uniq(a) { var s = {}, o = []; for (var i = 0; i < a.length; i++) { if (a[i] && !s[a[i]]) { s[a[i]] = 1; o.push(a[i]); } } return o; }
// Use the host absUrl — QuickJS has no URL constructor, so `new URL()` throws
// there and would silently leave relative hrefs unresolved.
function _abs(href, base) { return absUrl(href, base); }
function _baseOf(url) { return (String(url).match(/^(https?:\/\/[^/]+)/) || [])[1] || ''; }
function _get(url, ref) {
  return fetch(url, { headers: { 'User-Agent': UA, 'Referer': ref || url } })
    .then(function (r) { return r.body || ''; }).catch(function () { return ''; });
}
// base64 -> JSON (mresult). The sandbox has base64ToBytes but no atob.
function _b64json(s) {
  try {
    var b = base64ToBytes(String(s || ''));
    var str = '';
    for (var i = 0; i < b.length; i++) str += String.fromCharCode(b[i]);
    return JSON.parse(str);
  } catch (e) { return null; }
}
function _cleanTitle(raw) {
  var t = htmlText(raw || '').replace(/^\s*(?:download|watch)\s+/i, '');
  t = t.replace(/^\s*multimovies\s*[|\-–:]\s*/i, '');
  return _trim(t);
}

// ── catalog cards ─────────────────────────────────────────────────────────────
function _cardFromBlock(inner, main) {
  var href = (inner.match(/<a[^>]+href=['"]([^'"]+)['"]/i) || [])[1];
  if (!href) return null;
  var url = _abs(href, main);
  if (!/\/(movies?|tvshows?|tv|series)\//i.test(url)) return null;
  var title = _cleanTitle(
    (inner.match(/<img[^>]+alt=['"]([^'"]*)['"]/i) || [])[1] ||
    (inner.match(/aria-label=['"]([^'"]*)['"]/i) || [])[1] ||
    (inner.match(/<h3[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i) || [])[1] ||
    (inner.match(/class=['"]title['"][^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i) || [])[1] || '');
  if (!title) return null;
  var img = (inner.match(/<img[^>]+(?:data-src|data-lazy-src|src)=['"]([^'"]+\.(?:jpg|jpeg|png|webp)[^'"]*)['"]/i) || [])[1] || null;
  return {
    id: url, title: title, cover: (img && img.indexOf('http') === 0) ? img : null,
    url: url, type: /\/(tvshows?|tv|series)\//i.test(url) ? 'series' : 'movie', sourceId: SOURCE_ID
  };
}
// Archive / home grids use <article class="poster-card"> (or legacy <article class="item">).
function _cards(html, main) {
  var out = [], seen = {}, m;
  var re = /<article[^>]*\b(?:poster-card|item)\b[^>]*>([\s\S]*?)<\/article>/gi;
  while ((m = re.exec(html)) !== null) {
    var c = _cardFromBlock(m[1], main);
    if (c && !seen[c.url]) { seen[c.url] = 1; out.push(c); }
  }
  return out;
}
// Search results use <div class="result-item"> blocks (article.item is sidebar).
function _searchCards(html, main) {
  var out = [], seen = {};
  var parts = html.split(/<div class=['"]result-item['"]/i);
  for (var i = 1; i < parts.length; i++) {
    var c = _cardFromBlock(parts[i], main);
    if (c && !seen[c.url]) { seen[c.url] = 1; out.push(c); }
  }
  return out.length ? out : _cards(html, main);
}

var _HOME_ROWS = [
  { title: 'Latest Movies', id: 'latest-movies', path: '/movies/' },
  { title: 'Latest TV Shows', id: 'latest-tv-shows', path: '/tv/' },
  { title: 'Bollywood', id: 'bollywood', path: '/genre/bollywood-movies/' },
  { title: 'Anime (Hindi)', id: 'anime-hindi', path: '/genre/anime-hindi/' },
  { title: 'Action', id: 'action', path: '/genre/action/' },
  { title: 'Animation', id: 'animation', path: '/genre/animation/' }
];

function getHome(opts) {
  return _main().then(function (main) {
    return Promise.all(_HOME_ROWS.map(function (row) {
      return _get(main + row.path, main + '/').then(function (html) {
        return { title: row.title, id: row.id, items: _cards(html, main) };
      }).catch(function () { return { title: row.title, id: row.id, items: [] }; });
    }));
  }).catch(function () { return []; });
}

function getHomePage(rowId, page, opts) {
  var row = _HOME_ROWS.filter(function (r) { return r.id === rowId; })[0];
  if (!row || page < 2) return Promise.resolve([]);
  return _main().then(function (main) {
    return _get(main + row.path + 'page/' + page + '/', main + '/')
      .then(function (html) { return _cards(html, main); })
      .catch(function () { return []; });
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  return _main().then(function (main) {
    var p = (page && page > 1) ? ('&page=' + page) : '';
    var u = main + '/search?q=' + encodeURIComponent(query || '') + p;
    return _get(u, main + '/').then(function (html) {
      var res = _searchCards(html, main);
      if (res.length) return res;
      var lp = (page && page > 1) ? ('/page/' + page) : '';
      return _get(main + lp + '/?s=' + encodeURIComponent(query || ''), main + '/')
        .then(function (h2) { return _searchCards(h2, main); });
    });
  }).catch(function () { return []; });
}

// ── detail / episodes ─────────────────────────────────────────────────────────
function _legacyEpisodes(html, main) {
  var out = [], m;
  var re = /<div class=['"]numerando['"]>\s*(\d+)\s*-\s*(\d+)\s*<\/div>\s*<div class=['"]episodiotitle['"]>\s*<a href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = re.exec(html)) !== null) {
    var s = parseInt(m[1], 10) || 1, e = parseInt(m[2], 10) || 0;
    var url = _abs(m[3], main);
    var name = _trim(htmlText(m[4] || ''));
    var label = 'S' + s + ' E' + e + (name && !/^episode\s*\d+$/i.test(name) ? ' · ' + name : '');
    out.push({ id: 'S' + s + 'E' + e, season: s, number: e, title: label, url: url });
  }
  out.sort(function (a, b) {
    return a.season !== b.season ? a.season - b.season : a.number - b.number;
  });
  return out;
}

function _cinejoyEpisodes(html, main) {
  var out = [], seen = {};
  var parts = String(html || '').split(/<div[^>]*class="[^"]*cinejoy-ep-card[^"]*"/i);
  for (var i = 1; i < parts.length; i++) {
    var c = parts[i];
    var idM = c.match(/id="ep-item-(\d+)-(\d+)"/i);
    var href = (c.match(/<a[^>]+href="([^"]*\/season\/\d+\/episode\/\d+[^"]*)"/i) ||
                c.match(/<a[^>]+href="([^"]+)"/i) || [])[1];
    if (!href) continue;
    var url = _abs(href, main);
    var uM = href.match(/\/season\/(\d+)\/episode\/(\d+)/i);
    var s = (idM && parseInt(idM[1], 10)) || (uM && parseInt(uM[1], 10)) || 1;
    var e = (idM && parseInt(idM[2], 10)) || (uM && parseInt(uM[2], 10)) || 0;
    if (!e) continue;
    var key = s + '|' + e;
    if (seen[key]) continue; seen[key] = 1;
    var rawName = (c.match(/class="cinejoy-ep-name"[^>]*>([\s\S]*?)<\/a>/i) ||
                   c.match(/<img[^>]+alt="([^"]*)"/i) || [])[1] || '';
    var name = _trim(htmlText(rawName));
    var thumb = (c.match(/<img[^>]+class="cinejoy-ep-img"[^>]*\bsrc="([^"]+)"/i) ||
                 c.match(/data-episode-backdrop="([^"]+)"/i) || [])[1] || null;
    var label = 'S' + s + ' E' + e + (name && !/^episode\s*\d+$/i.test(name) ? ' · ' + name : '');
    out.push({
      id: 'S' + s + 'E' + e, season: s, number: e, title: label,
      thumbnail: (thumb && thumb.indexOf('http') === 0) ? thumb : null, url: url
    });
  }
  return out;
}

function _selectSeasons(html) {
  var sel = (String(html || '').match(/<select[^>]*cinejoy-season-select[\s\S]*?<\/select>/i) || [])[0] || '';
  if (!sel) return [];
  var out = [], seen = {}, m, re = /<option[^>]+value="(\d+)"/gi;
  while ((m = re.exec(sel)) !== null) {
    var s = parseInt(m[1], 10);
    if (s > 0 && !seen[s]) { seen[s] = 1; out.push(s); }
  }
  out.sort(function (a, b) { return a - b; });
  return out;
}

function _runBatched(items, limit, fn) {
  var out = new Array(items.length), idx = 0;
  function next() {
    if (idx >= items.length) return Promise.resolve(out);
    var start = idx, end = Math.min(items.length, start + limit);
    idx = end;
    var jobs = [];
    for (var i = start; i < end; i++) {
      (function (pos) {
        jobs.push(fn(items[pos]).then(function (v) { out[pos] = v; }, function () { out[pos] = null; }));
      })(i);
    }
    return Promise.all(jobs).then(next);
  }
  return next();
}

function _allSeriesEpisodes(u, html, main) {
  var first = _cinejoyEpisodes(html, main);
  if (!first.length) return Promise.resolve(_legacyEpisodes(html, main));
  var seasons = _selectSeasons(html);
  var present = {};
  for (var i = 0; i < first.length; i++) present[first[i].season] = 1;
  var missing = [];
  for (var k = 0; k < seasons.length; k++) {
    if (!present[seasons[k]]) missing.push(seasons[k]);
  }
  if (!missing.length) {
    first.sort(function (a, b) { return a.season !== b.season ? a.season - b.season : a.number - b.number; });
    return Promise.resolve(first);
  }
  var sep = u.indexOf('?') === -1 ? '?season=' : '&season=';
  return _runBatched(missing, 4, function (s) {
    return _get(u + sep + s, u).then(function (sh) { return _cinejoyEpisodes(sh, main); });
  }).then(function (lists) {
    var map = {}, order = [];
    function addList(arr) {
      for (var i = 0; i < arr.length; i++) {
        var ep = arr[i], key = ep.season + '|' + ep.number;
        if (!map[key]) { map[key] = ep; order.push(ep); }
      }
    }
    addList(first);
    for (var j = 0; j < lists.length; j++) if (lists[j]) addList(lists[j]);
    order.sort(function (a, b) { return a.season !== b.season ? a.season - b.season : a.number - b.number; });
    return order;
  });
}

function getDetail(url, opts) {
  return _main().then(function (main) {
    var u = _abs(url, main);
    return _get(u, main + '/').then(function (html) {
      var isSeries = /\/(?:tvshows?|series)\//i.test(u) ||
        /cinejoy-ep-card|cinejoy-season-select|class=['"]episodios['"]/i.test(html);
      var title = _cleanTitle(
        (html.match(/<h1[^>]*class="[^"]*cinejoy-detail-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] ||
        (html.match(/<div class="data[^"]*">\s*<h1>([\s\S]*?)<\/h1>/i) || [])[1] ||
        (html.match(/og:title" content="([^"]+)"/) || [])[1] || 'Untitled');
      var poster = (html.match(/<div class="poster">[\s\S]{0,200}?<img[^>]+(?:data-src|src)="([^"]+)"/i) || [])[1] ||
        (html.match(/og:image" content="([^"]+)"/) || [])[1] || null;
      var description = _trim(htmlText(
        (html.match(/class="[^"]*cinejoy-overview[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] ||
        (html.match(/<div[^>]*class="[^"]*wp-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] ||
        (html.match(/itemprop="description"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] ||
        (html.match(/og:description" content="([^"]+)"/) || [])[1] || ''))
        .replace(/^\s*synopsis\s*[:.]?\s*/i, '');
      var metaYear = (html.match(/class="[^"]*cinejoy-meta-pill[^"]*"[^>]*>\s*((?:19|20)\d{2})/i) || [])[1] || '';
      var date = (html.match(/<span[^>]*class=['"]date['"][^>]*>([^<]+)/i) || [])[1] || '';
      var year = metaYear || ((date.match(/(19|20)\d{2}/) || [])[0]) ||
        ((title.match(/(19|20)\d{2}/) || [])[0]) || null;

      var genres = [], gm, gSeen = {};
      var gblock = (html.match(/<div class="sgeneros">([\s\S]*?)<\/div>/i) ||
                    html.match(/cinejoy-detail-genres[\s\S]{0,800}?<\/div>/i) || [])[0] || '';
      var gre = /<a[^>]+href="[^"]*\/genre\/[^"]+"[^>]*>([^<]+)<\/a>|<a[^>]*>([^<]+)<\/a>/gi;
      while ((gm = gre.exec(gblock)) !== null) {
        var gn = _trim(htmlText(gm[1] || gm[2] || ''));
        if (gn && !gSeen[gn]) { gSeen[gn] = 1; genres.push(gn); }
      }

      var base = {
        id: u, title: title, cover: (poster && poster.indexOf('http') === 0) ? _abs(poster, main) : null,
        url: u, description: description, status: 'unknown', genres: genres, studios: [],
        type: 'movie', sourceId: SOURCE_ID, year: year, subCount: 0, dubCount: 0, episodes: []
      };

      var epP = isSeries
        ? _allSeriesEpisodes(u, html, main)
        : Promise.resolve([{ id: 'movie', number: 1, title: title, url: u }]);

      return epP.then(function (eps) {
        base.episodes = eps;
        base.subCount = eps.length;
        // Tracker-sync ids (best-effort). A movie detail page IS the player page;
        // for series, peek episode 1.
        var phP = isSeries
          ? (base.episodes.length ? _get(base.episodes[0].url, main + '/') : Promise.resolve(''))
          : Promise.resolve(html);
        return phP.then(function (ph) {
          return _syncIds(ph, isSeries, main);
        }).then(function (ids) {
          base.tmdbId = ids.tmdbId || null;
          base.imdbId = ids.imdbId || null;
          base.tmdbIsTv = !!ids.tmdbIsTv;
          return base;
        }).catch(function () { return base; });
      });
    });
  });
}

function _decodeServerUrl(raw) {
  return String(raw || '')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/gi, '&')
    .replace(/\\\//g, '/');
}

function _cinejoyServers(html) {
  var out = [], seen = {}, m;
  var re = /<button[^>]*class="[^"]*server-chip[^"]*"[^>]*>/gi;
  while ((m = re.exec(html)) !== null) {
    var tag = m[0];
    var u = _decodeServerUrl((tag.match(/data-url="([^"]+)"/i) || [])[1] || '');
    if (u && !seen[u]) { seen[u] = 1; out.push(u); }
  }
  var wc = (html.match(/watchConfig\s*=\s*(\{[\s\S]*?\});/) || [])[1] || '';
  var ure = /"url"\s*:\s*"([^"]+)"/g;
  while ((m = ure.exec(wc)) !== null) {
    var u2 = _decodeServerUrl(m[1]);
    if (u2 && !seen[u2]) { seen[u2] = 1; out.push(u2); }
  }
  return out;
}

function _extractIdsFromEmbeds(embeds, isSeries) {
  for (var i = 0; i < embeds.length; i++) {
    var embed = embeds[i] || '';
    var imdb = (embed.match(/(tt\d{6,})/) || [])[1] || null;
    var tmdb = (embed.match(/\/(?:tv|movie)\/(\d+)/) ||
      embed.match(/[?&](?:id|tmdb|tmdbid)=(\d+)/i) || [])[1] || null;
    if (!imdb && !tmdb) continue;
    var res = {};
    if (isSeries) {
      res.tmdbIsTv = true;
      if (tmdb) res.tmdbId = parseInt(tmdb, 10);
      else res.imdbId = imdb;
    } else {
      if (imdb) res.imdbId = imdb;
      else res.tmdbId = parseInt(tmdb, 10);
    }
    return res;
  }
  return null;
}

// Pull the imdb/tmdb id out of a player option's embed URL.
function _syncIds(playerHtml, isSeries, main) {
  var cUrls = _cinejoyServers(playerHtml || '');
  if (cUrls.length) {
    var direct = _extractIdsFromEmbeds(cUrls, isSeries);
    if (direct) return Promise.resolve(direct);
  }
  // Legacy DooPlay fallback:
  var list = _playerOptions(playerHtml || '').slice(0, 6), i = 0;
  function next() {
    if (i >= list.length) return Promise.resolve({});
    return _dooAjax(main, list[i++]).then(function (embed) {
      var found = _extractIdsFromEmbeds([embed], isSeries);
      return found || next();
    });
  }
  return next().catch(function () { return {}; });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes; });
}

// ── video resolution (GDMIRROR / theneozen / iqsmartgames chain) ──────────────
function _playerOptions(html) {
  var out = [], m;
  var re = /<li[^>]*class=['"][^'"]*dooplay_player_option[^'"]*['"][^>]*>/gi;
  while ((m = re.exec(html)) !== null) {
    var tag = m[0];
    var post = (tag.match(/data-post=['"](\d+)/) || [])[1];
    var nume = (tag.match(/data-nume=['"]([^'"]+)/) || [])[1];
    var type = (tag.match(/data-type=['"]([^'"]+)/) || [])[1];
    if (post && nume && type && nume !== 'trailer') {
      out.push({ post: post, nume: nume, type: type });
    }
  }
  return out;
}

function _dooAjax(main, o) {
  return fetch(main + '/wp-admin/admin-ajax.php', {
    method: 'POST',
    headers: {
      'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded', 'Referer': main + '/'
    },
    body: 'action=doo_player_ajax&post=' + encodeURIComponent(o.post) +
      '&nume=' + encodeURIComponent(o.nume) + '&type=' + encodeURIComponent(o.type)
  }).then(function (r) {
    var t = r.body || '', j = null; try { j = JSON.parse(t); } catch (e) {}
    var embed = String((j && j.embed_url) || t).replace(/\\\//g, '/');
    return (embed.match(/SRC=["']([^"']+)/i) || embed.match(/src=["']([^"']+)/i) ||
      embed.match(/(https?:\/\/[^"'<> ]+)/) || [])[1] || '';
  }).catch(function () { return ''; });
}

// Find the GDMIRROR (theneozen / iqsmartgames) embed among the player options.
function _findIq(main, opts) {
  var list = opts.slice(0, 6), i = 0;
  function next() {
    if (i >= list.length) return Promise.resolve('');
    return _dooAjax(main, list[i++]).then(function (src) {
      return (src && /iqsmartgames|theneozen/i.test(src)) ? src : next();
    });
  }
  return next();
}

function _embedHelperPost(endpoint, refBase, slug) {
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'User-Agent': UA, 'Referer': refBase + '/', 'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'sid=' + encodeURIComponent(slug)
  }).then(function (r) {
    var j = null; try { j = JSON.parse(r.body || 'null'); } catch (e) {}
    return (j && (j.mresult || j.sources)) ? j : null;
  }).catch(function () { return null; });
}

function _embedHelper(playerBase, slug) {
  var endpoints = _uniq([
    playerBase.replace('://stm.', '://pro.') + '/embedhelper2.php',
    playerBase + '/embedhelper2.php',
    playerBase + '/embedhelper.php'
  ]);
  var idx = 0;
  function tryNext() {
    if (idx >= endpoints.length) return Promise.resolve(null);
    return _embedHelperPost(endpoints[idx++], playerBase, slug).then(function (res) {
      return res || tryNext();
    });
  }
  return tryNext();
}

function _src(url, quality, label, referer) {
  return {
    url: url, quality: quality || 'auto',
    container: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4',
    headers: { 'User-Agent': UA, 'Referer': referer || '' },
    kind: 'sub', audioLang: '', subtitles: [], label: _trim(label || '')
  };
}

// A single-quoted JS string reader honoring \' and \\ escapes. Returns the
// decoded string plus the index just past the closing quote.
function _readStr(s, i) {
  var out = ''; i++;
  while (i < s.length) {
    var c = s[i];
    if (c === '\\') { out += s[i + 1]; i += 2; continue; }
    if (c === "'") return { str: out, next: i + 1 };
    out += c; i++;
  }
  return { str: out, next: i };
}

// Robust Dean-Edwards p,a,c,k,e,d unpacker. The host's built-in unpackJs is
// rigid (it slices on a literal `.split('|'),0,{}))` tail and hardcodes base
// 62), which silently mis-decodes StreamHG/EarnVids — so we unpack here.
function _unpack(s) {
  s = String(s);
  var h = s.indexOf("}('");
  if (h < 0 || s.indexOf(".split('|')") < 0) return s;
  var p = _readStr(s, h + 2);             // payload (template)
  var rest = s.slice(p.next);             // ,BASE,COUNT,'DICT'.split('|')…
  var m = rest.match(/^,(\d+),(\d+),/);
  if (!m) return s;
  var base = parseInt(m[1], 10), count = parseInt(m[2], 10);
  var d = _readStr(s, p.next + m[0].length); // dictionary
  var dict = d.str.split('|');
  function enc(n) {
    return (n < base ? '' : enc(Math.floor(n / base))) +
      ((n = n % base) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
  }
  var out = p.str;
  while (count--) {
    if (dict[count]) out = out.replace(new RegExp('\\b' + enc(count) + '\\b', 'g'), dict[count]);
  }
  return out;
}

// StreamWish-family embed (StreamHG / EarnVids / etc.): packed JS -> master.m3u8.
function _resolveEmbed(embed, name, quality) {
  var ref = _baseOf(embed) + '/';
  return _get(embed, ref).then(function (html) {
    var unp = ''; try { unp = _unpack(html); } catch (e) {}
    var hay = html + ' ' + unp;
    var m3 = (hay.match(/https?:\/\/[^"'\\ ]+\.m3u8[^"'\\ ]*/) || [])[0] ||
      (hay.match(/["']file["']\s*:\s*["']([^"']+\.m3u8[^"']*)/i) || [])[1] ||
      (hay.match(/["']hls\d?["']\s*:\s*["']([^"']+\.m3u8[^"']*)/i) || [])[1];
    if (!m3) return [];
    return [_src(m3, quality, 'MultiMovies [' + (name || 'Server') + ']', ref)];
  }).catch(function () { return []; });
}

// embed page (iqsmartgames) inline var, e.g.  api_url  = "https://...".
function _embedVar(html, name) {
  var m = html.match(new RegExp(name + '\\s*=\\s*[\'"]([^\'"]*)[\'"]'));
  return m ? m[1] : '';
}

function _iqChain(embedUrl, main) {
  return _get(embedUrl, main + '/').then(function (html) {
    var apiUrl = _embedVar(html, 'api_url') || _baseOf(embedUrl);
    var playerBase = _embedVar(html, 'player_base') ||
      _baseOf(embedUrl).replace('://streams.', '://pro.');
    var myKey = _embedVar(html, 'myKey');
    var finalId = _embedVar(html, 'FinalID');
    var idType = _embedVar(html, 'idType') || 'imdbid';
    var season = _embedVar(html, 'season');
    var isTv = /\/embed\/tv\//i.test(embedUrl);
    var epname = '';

    var pm = embedUrl.match(/\/embed\/(?:movie|tv)\/([^\/?]+)(?:\/(\d+)\/(\d+))?/);
    if (!finalId && pm) finalId = pm[1];
    if (isTv && pm) { season = season || pm[2] || '1'; epname = pm[3] || '1'; }
    if (!finalId || !myKey) return [];

    var apiPath = isTv
      ? '/myseriesapi?' + idType + '=' + encodeURIComponent(finalId) +
        '&season=' + encodeURIComponent(season || '1') +
        '&epname=' + encodeURIComponent(epname || '1') + '&key=' + encodeURIComponent(myKey)
      : '/mymovieapi?' + idType + '=' + encodeURIComponent(finalId) +
        '&key=' + encodeURIComponent(myKey);

    return _get(apiUrl + apiPath, apiUrl + '/').then(function (body) {
      var j = null; try { j = JSON.parse(body || 'null'); } catch (e) {}
      var data = (j && j.data) || [];
      if (!data.length) return [];
      var jobs = data.slice(0, 3).map(function (d) {
        var quality = _quality(d && d.filename) || 'auto';
        return _embedHelper(playerBase, d && d.fileslug).then(function (eh) {
          if (!eh || !eh.mresult) return [];
          var mr = _b64json(eh.mresult) || {};
          var su = eh.siteUrls || {}, sourcesMap = eh.sources || {}, names = eh.siteFriendlyNames || {};
          var embeds = [];
          Object.keys(mr).forEach(function (k) {
            if (!mr[k]) return;
            var meta = sourcesMap[k] || {};
            var base = meta.siteUrl || su[k] || '';
            if (!base) return;
            var suffix = meta.embed_suffix || '';
            embeds.push({ url: base + mr[k] + suffix, name: meta.friendlyName || names[k] || k });
          });
          return Promise.all(embeds.slice(0, 8).map(function (e) {
            return _resolveEmbed(e.url, e.name, quality);
          })).then(function (lists) {
            return lists.reduce(function (a, b) { return a.concat(b || []); }, []);
          });
        }).catch(function () { return []; });
      });
      return Promise.all(jobs).then(function (lists) {
        return lists.reduce(function (a, b) { return a.concat(b || []); }, []);
      });
    });
  }).catch(function () { return []; });
}

function getVideoSources(pageUrl) {
  return _main().then(function (main) {
    var u = _abs(pageUrl, main);
    return _get(u, main + '/').then(function (html) {
      var cUrls = _cinejoyServers(html);
      var iqEmbed = '';
      for (var i = 0; i < cUrls.length; i++) {
        if (/theneozen|iqsmartgames/i.test(cUrls[i])) { iqEmbed = cUrls[i]; break; }
      }
      if (iqEmbed) return _iqChain(iqEmbed, main);

      var opts = _playerOptions(html);
      if (!opts.length) throw new Error('MultiMovies: no players');
      return _findIq(main, opts).then(function (embed) {
        if (!embed) throw new Error('MultiMovies: GDMIRROR unavailable');
        return _iqChain(embed, main);
      });
    });
  }).then(function (sources) {
    var out = [], seen = {};
    (sources || []).forEach(function (s) {
      if (s && s.url && !seen[s.url]) { seen[s.url] = 1; out.push(s); }
    });
    if (!out.length) throw new Error('MultiMovies: no playable sources');
    return out;
  });
}
