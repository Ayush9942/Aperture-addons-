/**
 * Atsumaru addon — atsu.moe (manga & novels)
 * ES5 only. Scrapes atsu.moe for explore, search, chapters, and ts_reader pages.
 * version 1.1
 */

var CFG = {
  SOURCE_ID: 'atsu',
  name: 'Atsumaru',
  origin: 'https://atsu.moe',
  referer: 'https://atsu.moe/',
  imageHeaders: { 'Referer': 'https://atsu.moe/' },
  requiresReferer: true,
  itemBase: 'https://atsu.moe',
  rows: [
    { id: 'trending', name: 'Trending', path: '/explore?sortBy=hotUpdates&page={p}' },
    { id: 'binge', name: 'Binge Worthy', path: '/explore?sortBy=bingeWorthy&page={p}' },
    { id: 'onesit', name: 'One Sitting', path: '/explore?sortBy=oneSitting&page={p}' },
    { id: 'polar', name: 'Most Polarizing', path: '/explore?sortBy=mostPolarizing&page={p}' }
  ],
  searchPath: '/search?q={q}&page={p}',
  itemRe: /href="https:\/\/atsu\.moe\/(?:manga|novel)\/([^"\/]+)"[\s\S]{0,400}?<img[^>]+src="([^"]+)"[^>]*alt="([^"]*)"/g,
  seriesRe: /href="https:\/\/atsu\.moe\/(?:manga|novel)\/([^"\/]+)"/,
  chapterHref: '/manga/{id}/',
  chapterRe: /href="(?:https:\/\/atsu\.moe)?\/manga\/{id}\/([^"\/]+)"[^>]*>([\s\S]*?)<\/a>/g,
  genreRe: /\/explore\?genre=([^"&]+)[^>]*>([\s\S]*?)<\/a>/g,
  statusRe: /\b(ongoing|completed|hiatus|cancelled)\b/i
};

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : CFG.SOURCE_ID;
var __SOURCE_ID = SOURCE_ID;

function hdrs(ref) {
  var h = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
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
  return fetch(url, { method: 'GET', headers: hdrs(), timeoutMs: 25000 })
    .then(function (r) {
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
  return CFG.origin + (s.charAt(0) === '/' ? s : '/' + s);
}

function between(s, a, b) {
  var i = s.indexOf(a);
  if (i < 0) return '';
  i += a.length;
  var j = s.indexOf(b, i);
  return j < 0 ? '' : s.substring(i, j);
}

function meta(html, prop) {
  var m = new RegExp('<meta[^>]+(?:property|name)="' + prop + '"[^>]+content="([^"]*)"').exec(html);
  if (!m) {
    m = new RegExp('<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="' + prop + '"').exec(html);
  }
  return m ? dec(m[1]) : '';
}

function parseItems(html, re) {
  var out = [], m, seen = {};
  re.lastIndex = 0;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    var itemUrl = CFG.itemBase + '/manga/' + m[1];
    var title = strip(m[3]) || m[1];
    out.push({
      id: itemUrl,
      url: itemUrl,
      title: title,
      cover: abs(m[2]),
      type: 'manga',
      sourceId: SOURCE_ID
    });
    if (out.length >= 40) break;
  }
  return out;
}

function pageUrl(p) { return String(p || 1); }

function getInfo() {
  return Promise.resolve({
    id: SOURCE_ID,
    name: CFG.name,
    contentType: 'manga',
    version: '1.1',
    defaultOrigin: CFG.origin,
    defaultReferer: CFG.referer,
    requiresReferer: !!CFG.requiresReferer,
    imageHeaders: CFG.imageHeaders || {},
    homeRows: CFG.rows.map(function (r) { return { id: r.id, name: r.name, title: r.name }; })
  });
}

function getHome() {
  return getHomePage(CFG.rows[0].id, 1).then(function (first) {
    var out = [];
    for (var i = 0; i < CFG.rows.length; i++) {
      var r = CFG.rows[i];
      out.push({
        id: r.id,
        name: r.name,
        title: r.name,
        items: i === 0 && first && first.items ? first.items : []
      });
    }
    return out;
  }).catch(function () {
    return CFG.rows.map(function (r) {
      return { id: r.id, name: r.name, title: r.name, items: [] };
    });
  });
}

function getHomePage(rowId, page) {
  var row = null;
  for (var i = 0; i < CFG.rows.length; i++) {
    if (CFG.rows[i].id === rowId) row = CFG.rows[i];
  }
  if (!row) return Promise.resolve({ items: [], hasNextPage: false });
  var url = CFG.origin + row.path.replace('{p}', pageUrl(page));
  return get(url).then(function (html) {
    var items = parseItems(html, CFG.itemRe);
    return { items: items, hasNextPage: items.length >= 20 };
  });
}

function search(q, page) {
  var url = CFG.origin + CFG.searchPath.replace('{q}', encodeURIComponent(q)).replace('{p}', pageUrl(page));
  return get(url).then(function (html) {
    var items = parseItems(html, CFG.itemRe);
    return { items: items, hasNextPage: items.length >= 20 };
  });
}

function getChapters(url) {
  var full = abs(url);
  var m = CFG.seriesRe.exec(full);
  var id = m ? m[1] : full.replace(/\/$/, '').split('/').pop();
  var re = new RegExp(CFG.chapterRe.source.replace('{id}', id), 'g');
  return get(full).then(function (html) {
    var out = [], c;
    while ((c = re.exec(html)) !== null) {
      var label = strip(c[2]) || ('Chapter ' + c[1]);
      out.push({
        id: CFG.origin + CFG.chapterHref.replace('{id}', id) + c[1],
        url: CFG.origin + CFG.chapterHref.replace('{id}', id) + c[1],
        name: label,
        title: label,
        number: parseFloat((label.match(/[\d.]+/) || [0])[0]) || 0
      });
    }
    out.reverse();
    return out;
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

    var chaps = [];
    var sm = CFG.seriesRe.exec(full);
    var id = sm ? sm[1] : full.replace(/\/$/, '').split('/').pop();
    var cre = new RegExp(CFG.chapterRe.source.replace('{id}', id), 'g');
    var c;
    while ((c = cre.exec(html)) !== null) {
      var label = strip(c[2]) || ('Chapter ' + c[1]);
      chaps.push({
        id: CFG.origin + CFG.chapterHref.replace('{id}', id) + c[1],
        url: CFG.origin + CFG.chapterHref.replace('{id}', id) + c[1],
        name: label,
        title: label,
        number: parseFloat((label.match(/[\d.]+/) || [0])[0]) || 0
      });
    }
    chaps.reverse();

    var title = meta(html, 'og:title') || strip(between(html, '<h1', '</h1>')) || id;
    return {
      id: full,
      url: full,
      title: title,
      cover: meta(html, 'og:image'),
      description: meta(html, 'og:description'),
      genres: genres,
      status: st ? st[1] : '',
      author: strip(between(html, 'Author', '</')) || '',
      chapters: chaps,
      episodes: [],
      type: 'manga',
      contentType: 'manga',
      sourceId: SOURCE_ID
    };
  });
}

function getPages(chapterUrl) {
  return get(abs(chapterUrl)).then(function (html) {
    var out = [], m;
    var run = between(html, 'ts_reader.run(', '});');
    if (run) {
      var ir = /"images"\s*:\s*\[([\s\S]*?)\]/.exec(run);
      if (ir) {
        var ur = /"(https?:\\?\/\\?\/[^"]+?)"/g;
        while ((m = ur.exec(ir[1])) !== null) {
          out.push(m[1].replace(/\\\//g, '/'));
        }
      }
    }
    if (!out.length) {
      var ir2 = /<img[^>]+src="(https:\/\/cdn\.atsu\.moe[^"]+)"/g;
      while ((m = ir2.exec(html)) !== null) {
        out.push(m[1]);
      }
    }
    return { images: out };
  });
}

function getChapterContent(chapterUrl) {
  return getPages(chapterUrl);
}
