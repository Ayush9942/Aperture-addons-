/**
 * ToonPlay addon — toonplay.in
 * ES5 only. Uses the site's own JSON API. Streams are direct MP4/HLS, no WebView.
 * version: 1.1
 */

var VERSION = '1.1';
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
  return fetch(url, { method: 'GET', headers: hdr({ 'Accept': accept || 'application/json,*/*;q=0.8' }), timeoutMs: 25000 })
    .then(function (r) {
      if (!r) throw new Error('Empty response');
      if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
      return r.body == null ? '' : String(r.body);
    });
}

function getJson(url) {
  return get(url, 'application/json,*/*;q=0.8').then(function (b) {
    try { return JSON.parse(b); } catch (e) { throw new Error('Bad JSON: ' + url); }
  });
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/\s+/g, ' ').replace(/^[\s\-·|:]+|[\s\-·|:]+$/g, '');
}

function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function slugOf(u) { var p = String(u || '').replace(/[?#][\s\S]*$/, '').split('/'); return p[p.length - 1] || ''; }
function qs(u, k) {
  var m = new RegExp('[?&]' + k + '=([^&#]*)').exec(String(u || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

function listOf(j) {
  if (!j) return [];
  if (j.data && j.data.length !== undefined) return j.data;
  if (j.items) return j.items;
  if (j.results) return j.results;
  if (j.data && j.data.data) return j.data.data;
  return [];
}

function toItem(it, typeHint) {
  if (!it) return null;
  var id = it.id || it.slug;
  if (!id) return null;
  return {
    id: id,
    title: stripTags(it.title || it.name || id),
    cover: it.image || it.poster || '',
    url: BASE + '/info/' + id,
    type: (it.type === 'movie' || typeHint === 'movie') ? 'movie' : 'series',
    year: it.year ? parseInt(it.year, 10) || null : null,
    sourceId: SOURCE_ID
  };
}

function mapList(j, typeHint) {
  var arr = listOf(j), out = [];
  for (var i = 0; i < arr.length; i++) {
    var item = toItem(arr[i], typeHint);
    if (item) out.push(item);
  }
  return out;
}

var ROWS = {
  latest: { url: '/latest-releases?page=', type: 'series' },
  hindi: { url: '/hindi/series?page=', type: 'series' },
  tamil: { url: '/tamil/series?page=', type: 'series' },
  english: { url: '/english/series?page=', type: 'series' },
  movies: { url: '/hindi/movies?page=', type: 'movie' }
};

function getInfo() {
  return { name: 'ToonPlay', lang: 'en', baseUrl: BASE, logo: BASE + '/images/favicon.webp', type: 'anime', version: VERSION };
}

function row(def, limit) {
  return getJson(API + def.url + '1').then(function (j) {
    var items = mapList(j, def.type);
    if (limit && items.length > limit) items = items.slice(0, limit);
    return items.length ? { id: def.id, title: def.title, items: items } : null;
  }).catch(function () { return null; });
}

function getHome(opts) {
  var defs = [
    { id: 'latest', title: 'Latest Releases', url: ROWS.latest.url, type: 'series' },
    { id: 'hindi', title: 'Hindi Series', url: ROWS.hindi.url, type: 'series' },
    { id: 'english', title: 'English Series', url: ROWS.english.url, type: 'series' },
    { id: 'movies', title: 'Movies', url: ROWS.movies.url, type: 'movie' },
    { id: 'tamil', title: 'Tamil Series', url: ROWS.tamil.url, type: 'series' }
  ];
  var jobs = [];
  for (var i = 0; i < defs.length; i++) jobs.push(row(defs[i], 30));
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) if (rows[j]) out.push(rows[j]);
    if (!out.length) throw new Error('No rows from ToonPlay');
    return out;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var def = ROWS[rowId] || ROWS.latest;
  return getJson(API + def.url + p).then(function (j) {
    var items = mapList(j, def.type);
    if (!items.length) throw new Error('No results for ' + rowId);
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).replace(/^\s+|\s+$/g, '');
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('latest', p, opts);
  return getJson(API + '/api/search?q=' + enc(q) + '&page=' + p).then(function (j) {
    var items = mapList(j, 'series');
    if (!items.length) throw new Error('No results for "' + q + '"');
    return items;
  });
}

function episodesFrom(anime, slug) {
  var out = [];
  var list = anime.seasonsList || [];
  for (var s = 0; s < list.length; s++) {
    var season = parseInt(list[s].season, 10) || (s + 1);
    var eps = list[s].episodes || [];
    for (var e = 0; e < eps.length; e++) {
      var n = parseInt(eps[e].number, 10) || (e + 1);
      var url = BASE + '/info/' + slug + '?se=' + season + '&ep=' + n;
      out.push({
        id: url, number: n, title: stripTags(eps[e].title) || ('Episode ' + n), url: url,
        season: season, seasonNumber: season, seasonTitle: 'Season ' + season,
        image: eps[e].image || '', duration: '', audioLang: 'sub'
      });
    }
  }
  return out;
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  if (!slug) throw new Error('Bad url');
  return getJson(API + '/api/info?detailPath=' + enc(slug)).then(function (j) {
    var a = j.anime || j.data || j;
    if (!a || !a.title) throw new Error('Not found');
    var eps = episodesFrom(a, slug);
    var isMovie = a.type === 'movie' || /^movie$/i.test(a.media || '') || eps.length <= 1;
    return {
      id: slug,
      title: stripTags(a.title),
      cover: a.image || a.backdrop || '',
      url: BASE + '/info/' + slug,
      description: stripTags(a.overview || ''),
      status: null,
      genres: a.genres || [],
      studios: a.networks || [],
      type: isMovie ? 'movie' : 'series',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: a.year ? parseInt(a.year, 10) || null : null,
      subCount: eps.length,
      dubCount: (a.languages && a.languages.length) ? eps.length : 0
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
  var slug = slugOf(episodeUrl);
  var se = parseInt(qs(episodeUrl, 'se'), 10) || 1;
  var ep = parseInt(qs(episodeUrl, 'ep'), 10) || 1;
  if (!slug) throw new Error('Bad episode url');

  return getJson(API + '/api/info?detailPath=' + enc(slug)).then(function (j) {
    var a = j.anime || j.data || j;
    var link = (a && a.seasonsList && a.seasonsList.length) ? String(a.seasonsList[0].link || '') : '';
    var sid = (/subjectId=(\d+)/.exec(link) || [])[1];
    if (!sid) throw new Error('No subject id for ' + slug);

    var u = API + '/api/stream?subjectId=' + sid + '&detailPath=' + enc(slug) + '&se=' + se + '&ep=' + ep;
    return getJson(u).then(function (s) {
      var d = s.data || s;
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
          var container = /\.mp4(\?|$)/i.test(raw) ? 'mp4' : 'hls';
          out.push({
            url: raw,
            quality: st.resolutions || (st.size ? (Math.round(parseInt(st.size, 10) / 1024) + ' KB') : 'auto'),
            container: container,
            headers: { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA },
            kind: container,
            audioLang: 'sub',
            subtitles: subs,
            label: 'ToonPlay ' + String(container).toUpperCase()
          });
        }
      }
      if (!out.length) throw new Error('No playable stream');
      return out;
    });
  });
}