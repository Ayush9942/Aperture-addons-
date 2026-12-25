/* Match Dekho provider - classic ES5, no modules, no modern syntax */
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'matchdekho';

var SITE = 'https://matchdekho.in';
var API_CRICKET = 'https://allrounderlive.live/api/cricket.json';
var API_FOOTBALL = 'https://allrounderlive.live/api/football.json';
var LOGO = 'https://imgh.in/host/bfpz0q';
var UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var PAGE_SIZE = 24;

/* ---------- helpers ---------- */

function trim(s) {
  return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]*>/g, '');
}

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (all, d) { return String.fromCharCode(parseInt(d, 10)); });
}

function clean(s) {
  return trim(decode(stripTags(s))).replace(/\s+/g, ' ');
}

function abs(u) {
  u = trim(u);
  if (!u) return '';
  if (/^\/\//.test(u)) return 'https:' + u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.charAt(0) === '/') return SITE + u;
  return SITE + '/' + u;
}

function origin(u) {
  var m = String(u).match(/^(https?:\/\/[^\/]+)/i);
  return m ? m[1] : SITE;
}

function pick(s, re) {
  var m = String(s).match(re);
  return m && m[1] ? decode(m[1]) : '';
}

function queryParam(u, name) {
  var m = String(u).match(new RegExp('[?&]' + name + '=([^&#]+)'));
  return m ? decodeURIComponent(m[1]) : '';
}

function httpGet(url, extraHeaders) {
  var headers = {
    'User-Agent': UA,
    'Accept': 'text/html,application/json,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  var k;
  if (extraHeaders) {
    for (k in extraHeaders) {
      if (extraHeaders.hasOwnProperty(k)) headers[k] = extraHeaders[k];
    }
  }
  return fetch(url, {
    method: 'GET',
    headers: headers,
    timeoutMs: 25000,
    followRedirects: true
  }).then(function (res) {
    if (!res) throw new Error('Empty response for ' + url);
    if (res.status >= 400) throw new Error('HTTP ' + res.status + ' for ' + url);
    return res.body ? String(res.body) : '';
  });
}

function httpJson(url) {
  return httpGet(url).then(function (body) {
    try {
      return JSON.parse(body);
    } catch (e) {
      throw new Error('Invalid JSON from ' + url);
    }
  });
}

function paginate(list, page) {
  var p = parseInt(page, 10);
  if (!p || p < 1) p = 1;
  var start = (p - 1) * PAGE_SIZE;
  return list.slice(start, start + PAGE_SIZE);
}

function makeItem(title, url, cover) {
  return {
    id: url,
    title: title,
    cover: cover || '',
    url: url,
    type: 'sports',
    year: '',
    sourceId: SOURCE_ID
  };
}

function statusText(s) {
  var v = trim(String(s || '')).toLowerCase();
  if (v === 'live') return 'Live';
  if (v === 'upcoming') return 'Upcoming';
  if (v === 'completed' || v === 'ended') return 'Finished';
  return v ? v.charAt(0).toUpperCase() + v.slice(1) : 'Unknown';
}

function streamLabel(s) {
  var kind = s.type === 'hls' ? 'HLS' : 'DASH ClearKey';
  var label = s.title + ' - ' + kind;
  if (s.key) label += ' [' + s.key + ']';
  return label;
}

function parseKeyMap(raw) {
  var map = {};
  var count = 0;
  var list = [];
  var i, pair, kid, key;
  if (!raw) return null;
  if (raw instanceof Array) {
    list = raw;
  } else if (typeof raw === 'string') {
    list = raw.split(',');
  } else if (typeof raw === 'object') {
    for (kid in raw) {
      if (raw.hasOwnProperty(kid) && raw[kid]) {
        map[trim(kid).toLowerCase()] = trim(raw[kid]).toLowerCase();
        count++;
      }
    }
    return count ? map : null;
  }
  for (i = 0; i < list.length; i++) {
    pair = trim(String(list[i] || '')).split(':');
    if (pair.length >= 2) {
      kid = trim(pair[0]).toLowerCase();
      key = trim(pair[1]).toLowerCase();
      if (/^[a-f0-9]{32}$/.test(kid) && /^[a-f0-9]{32}$/.test(key)) {
        map[kid] = key;
        count++;
      }
    }
  }
  return count ? map : null;
}

function sourceObj(url, container, label, headers, keys) {
  var isDash = container === 'dash';
  var obj = {
    url: url,
    quality: 'auto',
    container: container,
    mimeType: isDash ? 'application/dash+xml' : 'application/x-mpegURL',
    headers: headers || {},
    kind: 'live',
    audioLang: 'en',
    subtitles: [],
    label: label
  };
  var keyMap = parseKeyMap(keys);
  if (keyMap) {
    obj.clearKeys = keyMap;
    obj.drm = { scheme: 'clearkey', clearKeys: keyMap };
  }
  return obj;
}

/* ---------- home page parsing ---------- */

function parseHero(html) {
  var out = [];
  var seen = {};
  var parts = String(html).split('<article class="slide');
  var i, block, href, teams, series, poster, status, title;
  for (i = 1; i < parts.length; i++) {
    block = parts[i].slice(0, 4000);
    href = abs(pick(block, /class="watch"\s+href="([^"]+)"/));
    if (!href || !/\/live\//.test(href)) continue;
    if (seen[href]) continue;
    seen[href] = 1;
    teams = clean(pick(block.slice(0, 400), /aria-label="([^"]+)"/)).replace(/\s+versus\s+/i, ' vs ');
    if (!teams) continue;
    series = clean(pick(block, /class="series"[^>]*>([\s\S]*?)<\/p>/));
    status = clean(pick(block, /class="status"[^>]*>([\s\S]*?)<\/p>/));
    poster = pick(block, /class="poster"[^>]*src="([^"]+)"/);
    if (!poster) poster = pick(block, /srcset="([^"\s]+)/);
    title = teams;
    if (series) title += ' - ' + series;
    if (status) title += ' (' + status + ')';
    out.push(makeItem(title, href, abs(poster)));
  }
  return out;
}

function parseCards(html) {
  var re = /<a class="card[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m, out = [], seen = {}, block, url, teams, tre, t, v, cover, title;
  while ((m = re.exec(html))) {
    url = abs(m[1]);
    if (!url || seen[url]) continue;
    if (!/\/cricket\?/.test(url) && !/\/football\?/.test(url)) continue;
    block = m[2];
    teams = [];
    tre = /class="(?:cl|as)-team-name"[^>]*>([\s\S]*?)<\/span>/g;
    while ((t = tre.exec(block))) {
      v = clean(t[1]);
      if (v) teams.push(v);
    }
    if (!teams.length) continue;
    seen[url] = 1;
    cover = abs(pick(block, /<img[^>]*src="([^"]+)"/));
    title = teams.length > 1 ? teams[0] + ' vs ' + teams[1] : teams[0];
    out.push(makeItem(title, url, cover));
  }
  return out;
}

function hasAnyStream(m) {
  if (!m) return false;
  if (m.hlsStreams && m.hlsStreams.length) return true;
  if (m.dashStreams && m.dashStreams.length) return true;
  if (m.streams && m.streams.length) return true;
  if (m.event && ((m.event.hlsStreams && m.event.hlsStreams.length) || (m.event.dashStreams && m.event.dashStreams.length))) return true;
  return false;
}

function apiList(api, prefix) {
  return httpJson(api).then(function (data) {
    var list = dataList(data);
    var withStreams = [];
    var withoutStreams = [];
    var i, m, ev, slug, title, cover, item;
    for (i = 0; i < list.length; i++) {
      m = list[i];
      if (!m || !m.slug) continue;
      ev = m.event || {};
      slug = String(m.slug);
      title = clean(m.title || (ev.teamA && ev.teamB ? ev.teamA + ' vs ' + ev.teamB : slug));
      cover = ev.logo || ev.teamAFlag || '';
      item = makeItem(title, SITE + prefix + encodeURIComponent(slug), cover);
      if (hasAnyStream(m)) withStreams.push(item);
      else withoutStreams.push(item);
    }
    return withStreams.concat(withoutStreams);
  });
}

function dataList(data) {
  if (!data) return [];
  if (data instanceof Array) return data;
  if (data.channels instanceof Array) return data.channels;
  if (data.matches instanceof Array) return data.matches;
  if (data.data instanceof Array) return data.data;
  if (data.events instanceof Array) return data.events;
  return [];
}

function findMatch(data, slug) {
  var list = dataList(data);
  var want = trim(slug).toLowerCase();
  var i;
  for (i = 0; i < list.length; i++) {
    if (list[i] && String(list[i].slug || '').toLowerCase() === want) return list[i];
  }
  return null;
}

/* ---------- info ---------- */

function getInfo() {
  return {
    name: 'Match Dekho',
    lang: 'en',
    baseUrl: SITE,
    logo: LOGO,
    type: 'sports',
    version: '1.3'
  };
}

/* ---------- catalog ---------- */

function getHome(opts) {
  return httpGet(SITE + '/').catch(function () { return ''; }).then(function (html) {
    var live = html ? parseHero(html) : [];
    var cards = html ? parseCards(html) : [];
    var cricket = [];
    var football = [];
    var i;
    for (i = 0; i < cards.length; i++) {
      if (cards[i].url.indexOf('/football?') > -1) football.push(cards[i]);
      else cricket.push(cards[i]);
    }
    var tasks = [
      cricket.length ? Promise.resolve(cricket) : apiList(API_CRICKET, '/cricket?slug=').catch(function () { return []; }),
      football.length ? Promise.resolve(football) : apiList(API_FOOTBALL, '/football?slug=').catch(function () { return []; })
    ];
    return Promise.all(tasks).then(function (res) {
      var rows = [];
      if (live.length) rows.push({ title: 'Live Now', id: 'live', items: live });
      if (res[0] && res[0].length) rows.push({ title: 'Cricket', id: 'cricket', items: res[0] });
      if (res[1] && res[1].length) rows.push({ title: 'Football', id: 'football', items: res[1] });
      return rows;
    });
  });
}

function getHomePage(rowId, page, opts) {
  return getHome(opts).then(function (rows) {
    var i, j, target = rowId === 'live_matches' ? 'live' : rowId;
    for (i = 0; i < rows.length; i++) {
      if (rows[i].id !== target) continue;
      return paginate(rows[i].items, page);
    }
    for (j = 0; j < rows.length; j++) {
      if (rows[j].items.length) return paginate(rows[j].items, page);
    }
    return [];
  });
}

function search(query, page, opts) {
  var q = trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return Promise.all([
    getHome(opts).catch(function () { return []; }),
    apiList(API_CRICKET, '/cricket?slug=').catch(function () { return []; }),
    apiList(API_FOOTBALL, '/football?slug=').catch(function () { return []; })
  ]).then(function (res) {
    var all = [];
    var rows = res[0] || [];
    var i, j;
    for (i = 0; i < rows.length; i++) {
      for (j = 0; j < rows[i].items.length; j++) all.push(rows[i].items[j]);
    }
    if (res[1]) all = all.concat(res[1]);
    if (res[2]) all = all.concat(res[2]);
    var seen = {};
    var out = [];
    for (i = 0; i < all.length; i++) {
      if (seen[all[i].url]) continue;
      seen[all[i].url] = 1;
      if (all[i].title.toLowerCase().indexOf(q) > -1) out.push(all[i]);
    }
    return paginate(out, page);
  });
}

/* ---------- streams collection ---------- */

function collectStreams(match) {
  var sets = [];
  if (!match) return [];
  sets.push(match.hlsStreams);
  sets.push(match.dashStreams);
  sets.push(match.streams);
  if (match.event) {
    sets.push(match.event.hlsStreams);
    sets.push(match.event.dashStreams);
  }
  var out = [];
  var seen = {};
  var i, j, list, s, url, type;
  for (i = 0; i < sets.length; i++) {
    list = sets[i];
    if (!list || !list.length) continue;
    for (j = 0; j < list.length; j++) {
      s = list[j];
      if (!s) continue;
      url = trim(s.url || s.streamUrl || s.src || '');
      if (!/^https?:\/\//i.test(url) || seen[url]) continue;
      type = trim(String(s.type || '')).toLowerCase();
      if (!type) type = /\.m3u8(\?|#|$)/i.test(url) ? 'hls' : 'dash';
      if (type === 'mpd' || type === 'dash') type = 'dash';
      if (type === 'm3u8') type = 'hls';
      if (type !== 'hls' && type !== 'dash') continue;
      seen[url] = 1;
      out.push({
        title: clean(s.title || s.name || ('Server ' + (out.length + 1))) || ('Server ' + (out.length + 1)),
        type: type,
        url: url,
        key: s.key || s.clearKey || s.keys || ''
      });
    }
  }
  out.sort(function (a, b) {
    if (a.type === b.type) return 0;
    return a.type === 'hls' ? -1 : 1;
  });
  return out;
}

function buildDescription(match) {
  var ev = (match && match.event) || {};
  var bits = [];
  if (ev.teamA && ev.teamB) bits.push('**' + ev.teamA + ' vs ' + ev.teamB + '**');
  bits.push('Competition: ' + (ev.name || match.cat || 'Sports'));
  if (ev.startTimeIST) bits.push('Starts: ' + ev.startTimeIST);
  if (ev.endTimeIST) bits.push('Ends: ' + ev.endTimeIST);
  bits.push('Status: ' + statusText(match.status));
  bits.push('Multiple channels are listed below - pick one if a server stalls.');
  return bits.join('\n\n');
}

/* ---------- detail ---------- */

function detailFromApi(u) {
  var isFootball = /\/football\?/i.test(u);
  var slug = queryParam(u, 'slug');
  if (!slug) return Promise.reject(new Error('Missing slug in ' + u));
  var api = isFootball ? API_FOOTBALL : API_CRICKET;
  var prefix = isFootball ? '/football?slug=' : '/cricket?slug=';
  return httpJson(api).then(function (data) {
    var match = findMatch(data, slug);
    if (!match) throw new Error('Match not found: ' + slug);
    var pageUrl = SITE + prefix + encodeURIComponent(slug);
    var streams = collectStreams(match);
    var eps = [];
    var i, url;
    for (i = 0; i < streams.length; i++) {
      url = pageUrl + '&s=' + i;
      eps.push({ id: url, number: i + 1, title: streamLabel(streams[i]), url: url });
    }
    var ev = match.event || {};
    return {
      id: pageUrl,
      title: clean(match.title || slug),
      cover: ev.logo || ev.teamAFlag || ev.teamBFlag || '',
      url: pageUrl,
      description: buildDescription(match),
      status: statusText(match.status),
      genres: ['Sports', clean(match.cat || (isFootball ? 'Football' : 'Cricket'))],
      studios: ['Match Dekho'],
      type: 'sports',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: '',
      subCount: 0,
      dubCount: 0
    };
  });
}

function parseChannels(html) {
  var out = [];
  var re = /\{name:'([^']+)'\s*,\s*url:'([^']+)'/g;
  var m;
  while ((m = re.exec(html))) out.push({ name: clean(m[1]) || 'Channel', url: trim(m[2]) });
  return out;
}

function detailFromLive(u) {
  return httpGet(u).then(function (html) {
    var label = clean(pick(html, /<section class="player-wrapper" aria-label="([^"]+)"/));
    if (!label) label = clean(pick(html, /<title>([^<]*)<\/title>/));
    var title = label.replace(/\s+live player$/i, '');
    if (!title) title = 'Match Dekho Live';
    var chans = parseChannels(html);
    var eps = [];
    var i, url;
    for (i = 0; i < chans.length; i++) {
      url = abs(chans[i].url);
      if (!url) continue;
      eps.push({ id: url, number: eps.length + 1, title: chans[i].name, url: url });
    }
    if (!eps.length) {
      var iframe = abs(pick(html, /id="matchPlayer"[^>]*src="([^"]+)"/));
      if (iframe) eps.push({ id: iframe, number: 1, title: 'Main stream', url: iframe });
    }
    return {
      id: u,
      title: title,
      cover: LOGO,
      url: u,
      description: 'Live stream from Match Dekho.' + (eps.length ? ' ' + eps.length + ' channel(s) available.' : ''),
      status: 'Live',
      genres: ['Sports', 'Live TV'],
      studios: ['Match Dekho'],
      type: 'sports',
      sourceId: SOURCE_ID,
      episodes: eps,
      year: '',
      subCount: 0,
      dubCount: 0
    };
  });
}

function getDetail(url, opts) {
  var u = abs(url);
  if (!u) return Promise.reject(new Error('Missing detail URL'));
  if (/\/cricket\?/i.test(u) || /\/football\?/i.test(u)) return detailFromApi(u);
  return detailFromLive(u);
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return d.episodes || [];
  });
}

/* ---------- video sources ---------- */

function sourcesFromApi(u) {
  var isFootball = /\/football\?/i.test(u);
  var slug = queryParam(u, 'slug');
  var api = isFootball ? API_FOOTBALL : API_CRICKET;
  if (!slug) return Promise.reject(new Error('Missing slug in ' + u));
  var idx = queryParam(u, 's');
  return httpJson(api).then(function (data) {
    var match = findMatch(data, slug);
    if (!match) throw new Error('Match not found: ' + slug);
    var streams = collectStreams(match);
    if (!streams.length) throw new Error('No playable streams for ' + slug);
    var headers = { 'User-Agent': UA };
    var picked = [];
    var i;
    if (idx !== '') {
      var n = parseInt(idx, 10);
      if (n >= 0 && n < streams.length) picked.push(streams[n]);
    }
    if (!picked.length) picked = streams;
    var out = [];
    for (i = 0; i < picked.length; i++) {
      out.push(sourceObj(picked[i].url, picked[i].type === 'hls' ? 'hls' : 'dash', streamLabel(picked[i]), headers, picked[i].key));
    }
    return out;
  });
}

function extractKeys(html) {
  var m = html.match(/clearKeys\s*:\s*\{([\s\S]*?)\}/);
  if (!m) return '';
  var re = /"([a-f0-9]{32})"\s*:\s*"([a-f0-9]{32})"/gi;
  var out = [];
  var k;
  while ((k = re.exec(m[1]))) out.push(k[1] + ':' + k[2]);
  return out.join(', ');
}

function parseChannelSlugs(html) {
  var map = {};
  var m = html.match(/CHANNEL_SLUGS\s*=\s*\{([\s\S]*?)\}/);
  if (!m) return map;
  var re = /([A-Za-z0-9_]+)\s*:\s*["']([^"']+)["']/g;
  var k;
  while ((k = re.exec(m[1]))) map[k[1].toUpperCase()] = trim(k[2]).toLowerCase();
  return map;
}

function hasNoReferrer(html) {
  return /<meta[^>]+name=["']referrer["'][^>]+content=["']no-referrer["']/i.test(String(html || ''));
}

function sourcesFromPlayer(u) {
  return httpGet(u).then(function (html) {
    var pageOrigin = origin(u);
    var headers = { 'User-Agent': UA };
    if (!hasNoReferrer(html)) {
      headers['Referer'] = u;
      headers['Origin'] = pageOrigin;
    }
    var api = pick(html, /apiUrl\s*:\s*["']([^"']+)["']/) || pick(html, /API_URL\s*=\s*["']([^"']+)["']/);
    var chan = pick(html, /channelId\s*:\s*["']([^"']+)["']/) || queryParam(u, 'id');
    var slugMap = parseChannelSlugs(html);

    function finish(streams, keys, cookie) {
      var h = {};
      var k;
      for (k in headers) {
        if (headers.hasOwnProperty(k)) h[k] = headers[k];
      }
      if (cookie) h['Cookie'] = cookie;
      var out = [];
      var i, label, container;
      for (i = 0; i < streams.length; i++) {
        container = streams[i].hls ? 'hls' : 'dash';
        label = streams[i].name + ' (' + (streams[i].hls ? 'HLS' : 'DASH ClearKey') + ')';
        if (keys) label += ' [' + keys + ']';
        out.push(sourceObj(streams[i].url, container, label, h, keys));
      }
      if (!out.length) throw new Error('No playable stream found on ' + u);
      return out;
    }

    if (api && chan) {
      var want = trim(chan).toLowerCase();
      return httpGet(abs(api)).then(function (body) {
        var data;
        try {
          data = JSON.parse(body);
        } catch (e) {
          throw new Error('Invalid channel API from ' + api);
        }
        var list = dataList(data);
        var i, c, cid, alias, found = null;
        for (i = 0; i < list.length; i++) {
          c = list[i];
          if (!c) continue;
          cid = String(c.id || '');
          alias = slugMap[cid.toUpperCase()] || cid.toLowerCase();
          if (cid === chan || c.name === chan || cid.toLowerCase() === want || alias === want) {
            found = c;
            break;
          }
        }
        if (!found || !found.stream_url) throw new Error('Channel ' + chan + ' not found');
        var keys = '';
        if (found.key_id && typeof found.key === 'string' && found.key.indexOf(':') === -1) {
          keys = found.key_id + ':' + found.key;
        } else if (found.key) {
          keys = (found.key instanceof Array) ? found.key.join(', ') : String(found.key);
        }
        return finish([{ url: found.stream_url, name: found.name || chan, hls: /\.m3u8(\?|#|$)/i.test(found.stream_url) }], keys, found.cookie || '');
      });
    }

    var streamUrl = pick(html, /streamUrl\s*=\s*["']([^"']+)["']/);
    if (!streamUrl) streamUrl = pick(html, /HARDCODED_STREAM\s*=\s*['"]([^'"]+)['"]/);
    if (!streamUrl) throw new Error('Could not locate a stream on ' + u);
    var label = clean(pick(html, /<title>([^<]*)<\/title>/)) || 'Stream';
    return finish([{ url: streamUrl, name: label, hls: /\.m3u8(\?|#|$)/i.test(streamUrl) }], extractKeys(html), '');
  });
}

function getVideoSources(episodeUrl) {
  var u = trim(episodeUrl);
  if (!u) return Promise.reject(new Error('Empty episode URL'));
  if (/\.m3u8(\?|#|$)/i.test(u)) return Promise.resolve([sourceObj(u, 'hls', 'HLS', {})]);
  if (/\.mpd(\?|#|$)/i.test(u)) return Promise.resolve([sourceObj(u, 'dash', 'DASH ClearKey', {})]);
  if (/\/cricket\?/i.test(u) || /\/football\?/i.test(u)) return sourcesFromApi(abs(u));
  return sourcesFromPlayer(abs(u));
}
