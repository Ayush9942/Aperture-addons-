/**
 * Atsumaru addon — atsu.moe (manga & novels)
 * ES5 only. Supports /read/... numeric chapter URLs, cdn.atsu.moe imgUrl rewriting, /static/pages/, and apiPages fallback.
 * version 1.4
 */

var VERSION = '1.4';
var CFG = {
  SOURCE_ID: 'atsu',
  name: 'Atsumaru',
  origin: 'https://atsu.moe',
  referer: 'https://atsu.moe/',
  imageHeaders: { 'Referer': 'https://atsu.moe/' },
  requiresReferer: true,
  itemBase: 'https://atsu.moe',
  cdn: 'https://cdn.atsu.moe',
  rows: [
    { id: 'latest', name: 'Latest', path: '/' },
    { id: 'trending', name: 'Trending', path: '/explore?sortBy=hotUpdates&page={p}' },
    { id: 'binge', name: 'Binge Worthy', path: '/explore?sortBy=bingeWorthy&page={p}' },
    { id: 'onesit', name: 'One Sitting', path: '/explore?sortBy=oneSitting&page={p}' },
    { id: 'polar', name: 'Most Polarizing', path: '/explore?sortBy=mostPolarizing&page={p}' }
  ],
  searchPath: '/search?q={q}&page={p}',
  seriesRe: /\/manga\/([^"\/?#]+)/,
  chapterRe: /href="(?:https?:\/\/atsu\.moe)?(\/read\/[^"\/]+\/([^"\/]+)\/(n?[\d.]+)\/\d+)"/g,
  genreRe: /\/explore\?genre=([^"&]+)[^>]*>([\s\S]*?)<\/a>/g,
  statusRe: /\b(ongoing|completed|hiatus|cancelled)\b/i
};

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : CFG.SOURCE_ID;
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function hdrs(ref) {
  var h = {
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8'
  };
  if (CFG.imageHeaders) {
    for (var k in CFG.imageHeaders) {
      if (Object.prototype.hasOwnProperty.call(CFG.imageHeaders, k)) h[k] = CFG.imageHeaders[k];
    }
  }
  h['Referer'] = ref || CFG.referer;
  return h;
}

function get(url) {
  return fetch(url, { method: 'GET', headers: hdrs(), timeoutMs: 25000 }).then(function (r) {
    if (!r) throw new Error('Empty response');
    if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
    if (typeof r.text === 'function') return r.text();
    return r.body != null ? String(r.body) : '';
  });
}

function dec(s) {
  if (!s) return '';
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, '\u2019')
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '\u2014');
}

function strip(s) {
  return dec(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/^ | $/g, '');
}

function abs(u) {
  if (!u) return '';
  var s = String(u).replace(/\\\//g, '/').trim();
  if (/^https?:/i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return CFG.origin + (s.charAt(0) === '/' ? s : '/' + s);
}

function imgUrl(u) {
  if (!u) return '';
  var s = String(u).replace(/\\\//g, '/').trim();
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (/^https?:/i.test(s)) return s.replace(/^https?:\/\/atsu\.moe/i, CFG.cdn);
  return CFG.cdn + (s.charAt(0) === '/' ? s : '/' + s);
}

function between(s, a, b) {
  var i = s.indexOf(a);
  if (i < 0) return '';
  i += a.length;
  var j = s.indexOf(b, i);
  return j < 0 ? '' : s.substring(i, j);
}

function buildUrl(path, page) {
  if (path.indexOf('{p}') >= 0) return CFG.origin + path.replace('{p}', String(page || 1));
  if (page && page > 1) return CFG.origin + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'page=' + page;
  return CFG.origin + path;
}

function meta(html, prop) {
  var m = new RegExp('<meta[^>]+(?:property|name)="' + prop + '"[^>]+content="([^"]*)"').exec(html);
  if (!m) {
    m = new RegExp('<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="' + prop + '"').exec(html);
  }
  return m ? dec(m[1]) : '';
}

function nearestImg(html, idx) {
  var after = html.substr(idx, 700).match(/<img[^>]+(?:src|data-src)="([^"]+)"/);
  if (after) return after[1];
  var start = Math.max(0, idx - 700);
  var back = html.substr(start, idx - start);
  var re = /<img[^>]+(?:src|data-src)="([^"]+)"/g;
  var m, last = '';
  while ((m = re.exec(back)) !== null) last = m[1];
  return last;
}

function parseItems(html) {
  var out = [], seen = {};
  var re = /href="(?:https?:\/\/atsu\.moe)?\/(?:manga|novel)\/([^"\/]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    if (seen[id]) continue;
    seen[id] = 1;
    var chunk = html.substr(m.index, 700);
    var title = (chunk.match(/alt="([^"]+)"/) || [])[1]
      || (chunk.match(/title="([^"]+)"/) || [])[1]
      || (chunk.match(/aria-label="([^"]+)"/) || [])[1] || '';
    var itemUrl = CFG.itemBase + '/manga/' + id;
    out.push({
      id: itemUrl,
      url: itemUrl,
      title: strip(title) || id,
      cover: abs(nearestImg(html, m.index)),
      type: 'manga',
      sourceId: SOURCE_ID
    });
    if (out.length >= 40) break;
  }
  return out;
}

function parseChapters(html) {
  var out = [], c, seen = {};
  var re = new RegExp(CFG.chapterRe.source, 'g');
  while ((c = re.exec(html)) !== null) {
    var chapter = c[3];
    if (seen[chapter]) continue;
    seen[chapter] = 1;
    var cleanNum = chapter.replace(/^n/, '');
    var label = 'Chapter ' + cleanNum;
    var chUrl = CFG.origin + c[1];
    out.push({
      id: chUrl,
      url: chUrl,
      name: label,
      title: label,
      number: parseFloat(cleanNum) || 0
    });
  }
  out.reverse();
  return out;
}

function arrayAfter(html, key) {
  var i = html.indexOf(key);
  if (i < 0) return '';
  var s = html.indexOf('[', i);
  if (s < 0) return '';
  var depth = 0;
  for (var j = s; j < html.length; j++) {
    var c = html.charAt(j);
    if (c === '[') { depth++; }
    else if (c === ']') {
      depth--;
      if (depth === 0) return html.substring(s + 1, j);
    }
  }
  return '';
}

function apiPages(readUrl) {
  var m = /\/read\/([^"\/]+)\/([^"\/]+)\/(n?[\d.]+)/.exec(readUrl);
  if (!m) return Promise.resolve([]);
  var api = CFG.origin + '/api/manga/' + m[2] + '/chapters/' + m[1] + '/' + m[2] + '/' + m[3];
  return get(api).then(function (txt) {
    var out = [], r = /"(https?:\\?\/\\?\/[^"]+?\.(?:avif|webp|jpg|jpeg|png))"|"(\/static\/pages\/[^"]+?)"/g, k;
    while ((k = r.exec(txt)) !== null) out.push(k[1] || k[2]);
    return out;
  }).catch(function () { return []; });
}

function getInfo() {
  return Promise.resolve({
    id: SOURCE_ID,
    name: CFG.name,
    contentType: 'manga',
    version: VERSION,
    defaultOrigin: CFG.origin,
    defaultReferer: CFG.referer,
    requiresReferer: !!CFG.requiresReferer,
    imageHeaders: CFG.imageHeaders || {},
    supportsSearch: true,
    homeRows: CFG.rows.map(function (r) { return { id: r.id, name: r.name, title: r.name }; })
  });
}

function getHome() {
  return Promise.all(CFG.rows.map(function (r) {
    return get(buildUrl(r.path, 1))
      .then(function (html) {
        return { id: r.id, name: r.name, title: r.name, items: parseItems(html) };
      })
      .catch(function () {
        return { id: r.id, name: r.name, title: r.name, items: [] };
      });
  }));
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < CFG.rows.length; i++) {
    if (CFG.rows[i].id === rowId) row = CFG.rows[i];
  }
  if (!row) return Promise.resolve({ items: [], hasNextPage: false });
  return get(buildUrl(row.path, page)).then(function (html) {
    var items = parseItems(html);
    return { items: items, hasNextPage: items.length >= 20 };
  });
}

function search(q, page) {
  var url = CFG.origin + CFG.searchPath.replace('{q}', encodeURIComponent(q)).replace('{p}', String(page || 1));
  return get(url).then(function (html) {
    var items = parseItems(html);
    return { items: items, hasNextPage: items.length >= 20 };
  });
}

function getDetail(url) {
  var full = abs(url);
  return get(full).then(function (html) {
    var genres = [], m, gre = new RegExp(CFG.genreRe.source, 'g');
    while ((m = gre.exec(html)) !== null) {
      var g = strip(m[2]);
      if (g && genres.length < 12 && genres.indexOf(g) < 0) genres.push(g);
    }
    var st = CFG.statusRe.exec(html);
    var chaps = parseChapters(html);
    return {
      id: full,
      url: full,
      title: meta(html, 'og:title') || strip(between(html, '<h1', '</h1>')),
      cover: imgUrl(meta(html, 'og:image')),
      description: meta(html, 'og:description'),
      genres: genres,
      status: st ? st[1] : '',
      author: '',
      chapters: chaps,
      episodes: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID
    };
  });
}

function getChapters(url) {
  return get(abs(url)).then(function (html) {
    return parseChapters(html);
  });
}

function getPages(chapterUrl) {
  var full = abs(chapterUrl);
  return get(full).then(function (html) {
    var out = [], m, seen = {};
    function push(u) {
      var f = imgUrl(u.replace(/\\\//g, '/'));
      if (f && !seen[f]) { seen[f] = 1; out.push(f); }
    }
    var arr = arrayAfter(html, '"images"');
    var src = arr || html;
    var re = /"(https?:\\?\/\\?\/[^"]+?\.(?:avif|webp|jpg|jpeg|png|gif))"|"(\/static\/pages\/[^"]+?)"/g;
    while ((m = re.exec(src)) !== null) { push(m[1] || m[2]); }
    if (!out.length) {
      var re2 = /\/static\/pages\/[^"'\s\\]+/g;
      while ((m = re2.exec(html)) !== null) push(m[0]);
    }
    if (out.length) return { images: out };
    return apiPages(full).then(function (list) {
      for (var i = 0; i < list.length; i++) push(list[i]);
      if (out.length) return { images: out };
      var re3 = /<img[^>]+(?:src|data-src)="(https:\/\/cdn\.atsu\.moe[^"]+)"/g;
      while ((m = re3.exec(html)) !== null) push(m[1]);
      return { images: out };
    });
  });
}

function getChapterContent(chapterUrl) {
  return getPages(chapterUrl);
}
