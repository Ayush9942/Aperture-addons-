/**
 * Atsumaru addon — atsu.moe (manga & novels)
 * ES5 only. Uses live JSON APIs for search, detail, chapters, and pages, with HTML fallback for home/explore.
 * version 1.6
 */

var VERSION = '1.6';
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
    { id: 'novels', name: 'Novels', path: '/explore?type=novel&page={p}', kind: 'novel' },
    { id: 'binge', name: 'Binge Worthy', path: '/explore?sortBy=bingeWorthy&page={p}' },
    { id: 'onesit', name: 'One Sitting', path: '/explore?sortBy=oneSitting&page={p}' },
    { id: 'polar', name: 'Most Polarizing', path: '/explore?sortBy=mostPolarizing&page={p}' }
  ],
  searchApi: '/api/search/manga?q={q}&query_by=title&per_page=20&page={p}',
  detailApi: '/api/manga/page?id={id}',
  chaptersApi: '/api/manga/allChapters?mangaId={id}',
  pagesApi: '/api/read/chapter?mangaId={id}&chapterId={ch}',
  seriesRe: /\/(?:manga|novel)\/([^"\/?#]+)/,
  statusRe: /\b(ongoing|completed|hiatus|cancelled)\b/i
};

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : CFG.SOURCE_ID;
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function hdrs(ref) {
  var h = {
    'User-Agent': UA,
    'Accept': 'application/json, text/html;q=0.9'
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
  return fetch(url, { method: 'GET', headers: hdrs(), timeoutMs: 10000 }).then(function (r) {
    if (!r) throw new Error('Empty response');
    if (r.status && (r.status < 200 || r.status >= 400)) throw new Error('HTTP ' + r.status);
    if (typeof r.text === 'function') return r.text();
    return r.body != null ? String(r.body) : '';
  });
}

function getJson(url) {
  return get(url).then(function (t) {
    try { return JSON.parse(t); } catch (e) { return null; }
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
  if (!u || typeof u !== 'string') return '';
  var s = u.replace(/\\\//g, '/').trim();
  if (!s) return '';
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (/^https?:/i.test(s)) return s.replace(/^https?:\/\/atsu\.moe/i, CFG.cdn);
  return CFG.cdn + (s.charAt(0) === '/' ? s : '/' + s);
}

function isImg(u) {
  return typeof u === 'string' && /\.(avif|webp|jpe?g|png|gif)(\?|$)/i.test(u);
}

function buildUrl(path, page) {
  if (path.indexOf('{p}') >= 0) return CFG.origin + path.replace('{p}', String(page || 1));
  if (page && page > 1) return CFG.origin + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'page=' + page;
  return CFG.origin + path;
}

function walk(node, fn) {
  if (!node) return;
  if (Object.prototype.toString.call(node) === '[object Array]') {
    for (var i = 0; i < node.length; i++) walk(node[i], fn);
    return;
  }
  if (typeof node === 'object') {
    fn(node);
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) walk(node[k], fn);
    }
  }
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

function detectKind(o, fallback) {
  var vals = [];
  if (o && typeof o === 'object') {
    vals.push(o.contentType, o.type, o.format, o.kind, o.mediaType, o.url, o.path);
  } else if (typeof o === 'string') {
    vals.push(o);
  }
  for (var i = 0; i < vals.length; i++) {
    var v = String(vals[i] || '').toLowerCase();
    if (!v) continue;
    if (v.indexOf('novel') >= 0 || v.indexOf('/novel/') >= 0 || v.indexOf('type=novel') >= 0) return 'novel';
  }
  return fallback === 'novel' ? 'novel' : 'manga';
}

function parseItems(html, defaultKind) {
  var out = [], seen = {};
  var re = /href="(?:https?:\/\/atsu\.moe)?\/(manga|novel)\/([^"\/?#]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var kind = m[1] === 'novel' ? 'novel' : (defaultKind === 'novel' ? 'novel' : 'manga');
    var id = m[2];
    if (seen[id]) continue;
    seen[id] = 1;
    var chunk = html.substr(m.index, 700);
    var title = (chunk.match(/alt="([^"]+)"/) || [])[1]
      || (chunk.match(/title="([^"]+)"/) || [])[1]
      || (chunk.match(/aria-label="([^"]+)"/) || [])[1] || '';
    var itemUrl = CFG.itemBase + '/' + kind + '/' + id;
    out.push({
      id: itemUrl,
      url: itemUrl,
      title: strip(title) || id,
      cover: abs(nearestImg(html, m.index)),
      type: kind,
      contentType: kind,
      sourceId: SOURCE_ID
    });
    if (out.length >= 40) break;
  }
  return out;
}

function meta(html, prop) {
  var m = new RegExp('<meta[^>]+(?:property|name)="' + prop + '"[^>]+content="([^"]*)"').exec(html);
  if (!m) {
    m = new RegExp('<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="' + prop + '"').exec(html);
  }
  return m ? dec(m[1]) : '';
}

function getInfo() {
  return Promise.resolve({
    id: SOURCE_ID,
    name: CFG.name,
    contentType: 'novel',
    types: ['manga', 'novel'],
    version: VERSION,
    defaultOrigin: CFG.origin,
    defaultReferer: CFG.referer,
    requiresReferer: !!CFG.requiresReferer,
    imageHeaders: CFG.imageHeaders || {},
    supportsSearch: true,
    homeRows: CFG.rows.map(function (r) {
      return { id: r.id, name: r.name, title: r.name, type: r.kind || 'manga' };
    })
  });
}

function getHome() {
  return Promise.all(CFG.rows.map(function (r) {
    return get(buildUrl(r.path, 1))
      .then(function (html) {
        return { id: r.id, name: r.name, title: r.name, type: r.kind || 'manga', items: parseItems(html, r.kind) };
      })
      .catch(function () {
        return { id: r.id, name: r.name, title: r.name, type: r.kind || 'manga', items: [] };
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
    var items = parseItems(html, row.kind);
    return { items: items, hasNextPage: items.length >= 20 };
  });
}

function search(q, page) {
  var p = page || 1;
  var url = CFG.origin + CFG.searchApi.replace('{q}', encodeURIComponent(q)).replace('{p}', String(p));
  return getJson(url).then(function (j) {
    var out = [], seen = {};
    walk(j, function (o) {
      var id = o.id || o._id || o.mangaId;
      var t = o.title || o.name;
      if (!id || !t || seen[id]) return;
      seen[id] = 1;
      var kind = detectKind(o, 'manga');
      var itemUrl = CFG.origin + '/' + kind + '/' + id;
      out.push({
        id: itemUrl,
        url: itemUrl,
        title: strip(t),
        cover: imgUrl(o.poster || o.image || o.cover || o.posterUrl),
        type: kind,
        contentType: kind,
        sourceId: SOURCE_ID
      });
    });
    return { items: out.slice(0, 40), hasNextPage: out.length >= 20 };
  }).catch(function () {
    return { items: [], hasNextPage: false };
  });
}

function getChapters(url) {
  var full = abs(url);
  var kind = detectKind(full, 'manga');
  var mid = (CFG.seriesRe.exec(full) || [])[1] || '';
  if (!mid) return Promise.resolve([]);
  return getJson(CFG.origin + CFG.chaptersApi.replace('{id}', mid)).then(function (j) {
    var out = [], seen = {};
    walk(j, function (o) {
      var cid = o.id || o._id || o.chapterId;
      var num = o.number != null ? o.number : (o.chapterNumber != null ? o.chapterNumber : null);
      if (!cid || num == null || seen[cid]) return;
      seen[cid] = 1;
      var chUrl = CFG.origin + CFG.pagesApi.replace('{id}', mid).replace('{ch}', cid)
        + (kind === 'novel' ? '&type=novel' : '');
      var label = 'Chapter ' + num;
      out.push({
        id: chUrl,
        url: chUrl,
        name: label,
        title: label,
        number: parseFloat(num) || 0,
        type: kind
      });
    });
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  }).catch(function () {
    return [];
  });
}

function getDetail(url) {
  var full = abs(url);
  var urlKind = detectKind(full, 'manga');
  var id = (CFG.seriesRe.exec(full) || [])[1] || '';
  if (!id) {
    return Promise.resolve({
      id: full,
      url: full,
      title: '',
      cover: '',
      description: '',
      genres: [],
      status: '',
      author: '',
      chapters: [],
      episodes: [],
      type: urlKind,
      contentType: urlKind,
      sourceId: SOURCE_ID
    });
  }
  var detailJob = getJson(CFG.origin + CFG.detailApi.replace('{id}', id)).then(function (j) {
    var d = null;
    walk(j, function (o) { if (!d && (o.title || o.name) && (o.description || o.poster || o.synopsis)) d = o; });
    if (!d) { walk(j, function (o) { if (!d && (o.title || o.name)) d = o; }); }
    if (!d) throw new Error('no detail');
    var kind = detectKind(d, urlKind);
    var g = [];
    walk(d.tags || d.genres || j, function (o) {
      var n = o.name || o.title;
      if (typeof n === 'string' && n.length < 40 && g.length < 12 && g.indexOf(n) < 0) g.push(n);
    });
    var st = CFG.statusRe.exec(String(d.status || ''));
    return {
      id: full,
      url: full,
      title: strip(d.title || d.name),
      cover: imgUrl(d.poster || d.image || d.cover || d.posterUrl),
      description: dec(d.description || d.synopsis || ''),
      genres: g,
      status: st ? st[1] : strip(d.status || ''),
      author: strip(d.author || d.artist || ''),
      chapters: [],
      episodes: [],
      type: kind,
      contentType: kind,
      sourceId: SOURCE_ID
    };
  }).catch(function () {
    return get(full).then(function (html) {
      return {
        id: full,
        url: full,
        title: meta(html, 'og:title'),
        cover: imgUrl(meta(html, 'og:image')),
        description: meta(html, 'og:description'),
        genres: [],
        status: '',
        author: '',
        chapters: [],
        episodes: [],
        type: urlKind,
        contentType: urlKind,
        sourceId: SOURCE_ID
      };
    });
  });

  return Promise.all([detailJob, getChapters(full)]).then(function (res) {
    var det = res[0];
    det.chapters = res[1] || [];
    det.episodes = det.chapters;
    return det;
  });
}

function stripNovelHtml(s) {
  return dec(
    String(s || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6])>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '');
}

function extractNovelText(j) {
  var best = '';
  var bestTitle = '';
  walk(j, function (o) {
    if (!bestTitle && typeof o.title === 'string' && o.title.length > 0 && o.title.length < 180) {
      bestTitle = strip(o.title);
    }
    var keys = ['content', 'text', 'body', 'html', 'chapterContent'];
    for (var i = 0; i < keys.length; i++) {
      var val = o[keys[i]];
      if (typeof val === 'string' && val.length > best.length) best = val;
    }
    if (Object.prototype.toString.call(o.paragraphs) === '[object Array]' && o.paragraphs.length) {
      var joined = o.paragraphs.join('\n\n');
      if (joined.length > best.length) best = joined;
    }
    if (Object.prototype.toString.call(o.lines) === '[object Array]' && o.lines.length) {
      var joinedL = o.lines.join('\n');
      if (joinedL.length > best.length) best = joinedL;
    }
  });
  return { content: best ? stripNovelHtml(best) : '', title: bestTitle };
}

function fetchChapterPayload(chapterUrl) {
  var full = abs(chapterUrl);
  var m = /mangaId=([^&]+)/.exec(full);
  var cm = /chapterId=([^&]+)/.exec(full);
  var isNovel = detectKind(full, 'manga') === 'novel';
  var api = (m && cm)
    ? CFG.origin + CFG.pagesApi.replace('{id}', m[1]).replace('{ch}', cm[1])
    : full;
  return getJson(api).then(function (j) {
    var out = [], seen = {};
    function push(u) {
      var f = imgUrl(u);
      if (f && !seen[f]) { seen[f] = 1; out.push(f); }
    }
    if (!isNovel) {
      walk(j, function (o) {
        var u = o.url || o.path || o.image || o.src || o.page || o.file;
        if (isImg(u)) push(u);
      });
      if (!out.length) {
        (function deep(n) {
          if (!n) return;
          if (typeof n === 'string') { if (isImg(n)) push(n); return; }
          if (typeof n === 'object') {
            for (var k in n) {
              if (Object.prototype.hasOwnProperty.call(n, k)) deep(n[k]);
            }
          }
        })(j);
      }
      if (!out.length && j && typeof j === 'object') {
        var keys = ['images', 'pages', 'data', 'chapter'];
        for (var i = 0; i < keys.length && !out.length; i++) {
          var arr = j[keys[i]];
          if (Object.prototype.toString.call(arr) === '[object Array]') {
            for (var k = 0; k < arr.length; k++) {
              if (isImg(arr[k])) push(arr[k]);
            }
          }
        }
      }
    }
    if (isNovel || !out.length) {
      var nov = extractNovelText(j);
      if (nov.content) return { images: [], content: nov.content, title: nov.title };
    }
    return { images: out, content: '', title: '' };
  }).catch(function () {
    return { images: [], content: '', title: '' };
  });
}

function getPages(chapterUrl) {
  return fetchChapterPayload(chapterUrl).then(function (res) {
    if (res.content && !res.images.length) return { content: res.content };
    return { images: res.images };
  });
}

function getStreams(chapterUrl) {
  return fetchChapterPayload(chapterUrl).then(function (res) {
    var out = [];
    for (var i = 0; i < res.images.length; i++) {
      out.push({ name: 'Page ' + (i + 1), url: res.images[i], type: 'image', headers: CFG.imageHeaders });
    }
    return out;
  });
}

function getChapterContent(chapterUrl) {
  return fetchChapterPayload(chapterUrl).then(function (res) {
    if (res.content && !res.images.length) return { content: res.content, title: res.title };
    return { images: res.images };
  });
}
