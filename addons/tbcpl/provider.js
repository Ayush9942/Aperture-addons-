/**
 * TBCPL addon — tbcpl.lol (manga)
 * ES5 only. Layered: Next.js JSON -> Madara HTML -> generic image pass.
 * version 1.1
 */

var VERSION = '1.1';
var BASE = 'https://tbcpl.lol';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'tbcpl';

function hdr(extra) {
  var h = { 'Referer': BASE + '/', 'Origin': BASE, 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  return h;
}

function get(url, accept) {
  return fetch(url, { method: 'GET', headers: hdr({ 'Accept': accept || 'text/html,application/xhtml+xml,*/*;q=0.8' }), timeoutMs: 25000 })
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
  var s = String(u).replace(/\\\//g, '/').trim();
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (s.charAt(0) === '/') return BASE + s;
  return s;
}
function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function slugOf(u) { var p = String(u || '').replace(/[?#][\s\S]*$/, '').split('/').filter(Boolean); return p[p.length - 1] || ''; }
function first(re, s) { var m = re.exec(s || ''); return m ? m[1] : ''; }

function nextData(html) {
  var raw = first(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i, html);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function cards(html, limit) {
  var out = [], seen = {};
  var re = /<a\b[^>]*href="([^"]*\/(?:manga|series|comic|manhwa|title)\/[^"]+)"[^>]*>([\s\S]{0,2500}?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = abs(m[1].replace(/[?#][\s\S]*$/, ''));
    var slug = slugOf(url);
    if (!slug || seen[slug]) continue;
    var title = strip(first(/class="[^"]*(?:title|name|post-title)[^"]*"[^>]*>([\s\S]*?)<\//i, m[2]));
    if (!title) title = strip(first(/title="([^"]+)"/i, m[0]));
    if (!title) title = strip(first(/alt="([^"]*)"/i, m[2]));
    if (!title) continue;
    seen[slug] = 1;
    out.push({
      id: slug, title: title, cover: abs(first(/<img[^>]+(?:src|data-src)="([^"]+)"/i, m[2])),
      url: url, type: 'manga', year: null, sourceId: SOURCE_ID
    });
    if (limit && out.length >= limit) break;
  }
  if (!out.length && html) {
    var catManga = html.match(/id="cat-manga"[\s\S]*?(?:id="cat-|<footer|<\/main)/i);
    if (catManga) {
      var re2 = /<a\b[^>]*href="([^"]+)"[^>]*title="([^"]+)"/gi;
      while ((m = re2.exec(catManga[0])) !== null) {
        var u = m[1].replace(/[?#][\s\S]*$/, '');
        var s = slugOf(u) || m[2].toLowerCase().replace(/[^a-z0-9]+/g, '-');
        if (!s || seen[s]) continue;
        seen[s] = 1;
        out.push({
          id: s, title: strip(m[2]), cover: '',
          url: u, type: 'manga', year: null, sourceId: SOURCE_ID
        });
        if (limit && out.length >= limit) break;
      }
    }
  }
  return out;
}

function getInfo() {
  return { name: 'TBCPL', lang: 'en', baseUrl: BASE, logo: BASE + '/logo.png', type: 'manga', version: VERSION };
}

var ROWS = {
  popular: { path: '/manga?sort=popular' },
  latest: { path: '/manga?sort=latest' },
  updated: { path: '/' }
};

function getHome(opts) {
  var defs = [
    { id: 'popular', title: 'Popular', path: ROWS.popular.path },
    { id: 'latest', title: 'Latest Updates', path: ROWS.latest.path },
    { id: 'updated', title: 'Recently Updated', path: ROWS.updated.path }
  ];
  var jobs = [];
  for (var i = 0; i < defs.length; i++) {
    jobs.push((function (d) {
      return get(BASE + d.path).then(function (h) {
        var items = cards(h, 30);
        return items.length ? { id: d.id, title: d.title, items: items } : null;
      }).catch(function () { return null; });
    })(defs[i]));
  }
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) if (rows[j]) out.push(rows[j]);
    if (!out.length) throw new Error('No rows from tbcpl.lol');
    return out;
  });
}

function getHomePage(rowId, page, opts) {
  var p = parseInt(page, 10) || 1;
  var def = ROWS[rowId] || ROWS.popular;
  var sep = def.path.indexOf('?') === -1 ? '?' : '&';
  return get(BASE + def.path + sep + 'page=' + p).then(function (h) {
    var items = cards(h, 60);
    if (!items.length) throw new Error('No results');
    return items;
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  var p = parseInt(page, 10) || 1;
  if (!q) return getHomePage('popular', p, opts);
  var cands = [
    BASE + '/api/search?q=' + enc(q) + '&page=' + p,
    BASE + '/search?q=' + enc(q) + '&page=' + p,
    BASE + '/manga?q=' + enc(q) + '&page=' + p
  ];
  function tryAt(i) {
    if (i >= cands.length) throw new Error('No results for "' + q + '"');
    return get(cands[i]).then(function (h) {
      var items = cards(h, 40);
      if (items.length) return items;
      throw new Error('empty');
    }).catch(function () { return tryAt(i + 1); });
  }
  return tryAt(0);
}

function chapters(html, pageUrl) {
  var out = [], seen = {};
  var re = /<a\b[^>]*href="([^"]*chapter[^"]*)"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
  var m, i = 0;
  while ((m = re.exec(html)) !== null) {
    var url = abs(m[1].replace(/[?#][\s\S]*$/, ''));
    if (!url || seen[url]) continue;
    var num = parseFloat(first(/chapter[-_/ ]?(\d+(?:\.\d+)?)/i, url)) || (i + 1);
    i++;
    seen[url] = 1;
    out.push({
      id: url,
      number: num,
      title: strip(m[2]) || ('Chapter ' + num),
      url: url,
      volume: null,
      date: strip(first(/(\d{4}-\d{2}-\d{2})/i, m[0])) || null
    });
  }
  if (!out.length) {
    var re2 = /href="([^"]*\/(?:chapter|read)\/[^"]+)"/gi;
    while ((m = re2.exec(html)) !== null) {
      var u2 = abs(m[1].replace(/[?#][\s\S]*$/, ''));
      if (!u2 || seen[u2]) continue;
      var n2 = parseFloat(first(/(\d+(?:\.\d+)?)/, slugOf(u2))) || (i + 1);
      i++;
      seen[u2] = 1;
      out.push({ id: u2, number: n2, title: 'Chapter ' + n2, url: u2, volume: null, date: null });
    }
  }
  return out;
}

function getChapters(url, opts) {
  var page = /^https?:/i.test(url) ? url : BASE + url;
  return get(page).then(function (html) {
    var list = chapters(html, page);
    if (!list.length) throw new Error('No chapters');
    return list;
  });
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  var page = /^https?:/i.test(url) ? url : BASE + '/manga/' + slug;
  return get(page).then(function (html) {
    var ld = nextData(html);
    var chap = chapters(html, page);
    var title = strip(first(/property="og:title"\s+content="([^"]*)"/i, html)) ||
      strip(first(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html)) || slug;
    var cover = abs(first(/property="og:image"\s+content="([^"]*)"/i, html)) ||
      abs(first(/class="[^"]*(?:summary_image|cover)[^"]*"[\s\S]{0,300}?<img[^>]+(?:src|data-src)="([^"]+)"/i, html));
    var desc = strip(first(/property="og:description"\s+content="([^"]*)"/i, html)) ||
      strip(first(/class="[^"]*(?:description|summary|synopsis)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p)>/i, html));
    var genres = [];
    var gre = /href="[^"]*genre[^"]*"[^>]*>([^<]+)</gi, gm;
    while ((gm = gre.exec(html)) !== null) {
      var g = strip(gm[1]);
      if (g && genres.indexOf(g) === -1) genres.push(g);
    }
    return {
      id: slug,
      title: title.replace(/\s*[·|-]\s*[^·|-]*$/i, '').replace(/^Read\s+/i, ''),
      cover: cover,
      url: page,
      description: desc,
      status: strip(first(/class="[^"]*(?:status)[^"]*"[^>]*>([^<]+)</i, html)) || null,
      genres: genres,
      studios: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID,
      chapters: chap,
      episodes: [],
      year: (function () { var y = /\b(19|20)\d{2}\b/.exec(html); return y ? parseInt(y[0], 10) : null; })(),
      subCount: chap.length,
      dubCount: 0
    };
  });
}

function getPages(chapterUrl) {
  var page = /^https?:/i.test(chapterUrl) ? chapterUrl : BASE + chapterUrl;

  return get(page).then(function (html) {
    var urls = [], seen = {};

    function add(u) {
      var a = abs(u);
      if (!a || seen[a] || !/^https?:/i.test(a)) return;
      if (/\.(gif|svg)(\?|$)/i.test(a)) return;
      if (/\/(logo|avatar|banner|icon|favicon)/i.test(a)) return;
      seen[a] = 1;
      urls.push(a);
    }

    var m;
    var ts = /ts_reader\.run\(([\s\S]*?)\)\s*;?\s*<\/script>/i.exec(html);
    if (ts) {
      var imgs = /"images"\s*:\s*\[([\s\S]*?)\]/i.exec(ts[1]);
      if (imgs) {
        var ir = /"([^"]+)"/g;
        while ((m = ir.exec(imgs[1])) !== null) add(m[1]);
      }
    }

    if (!urls.length) {
      var block = first(/class="[^"]*(?:reading-content|chapter-content|reader-area|page-break)[^"]*"[^>]*>([\s\S]*?)(?:<\/div>\s*<div[^>]*class="[^"]*(?:nav|comment)|<footer)/i, html) ||
        first(/id="[^"]*(?:reader|content)[^"]*"[^>]*>([\s\S]{0,400000}?)(?:<\/div>\s*<\/div>|<footer)/i, html) || html;
      var re = /<img\b[^>]*?(?:data-src|data-lazy-src|data-original|src)="([^"]+)"/gi;
      while ((m = re.exec(block)) !== null) add(m[1]);
    }

    if (!urls.length) throw new Error('No pages found');
    var out = [];
    for (var i = 0; i < urls.length; i++) out.push({ url: urls[i], index: i + 1 });
    return out;
  });
}

function getChapterContent(chapterUrl) { return getPages(chapterUrl); }
