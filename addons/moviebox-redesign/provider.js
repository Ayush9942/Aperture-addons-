/*
 * MovieBox Redesign provider (h5-api.aoneroom.com BFF)
 * Classic ES5 only: var / function / Promises (no ES module export/import).
 */

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'moviebox-redesign';

var VERSION = '1.5';
var SITE = 'https://moviebox.ph';
var LOGO_URL = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main/addons/moviebox-redesign/logo.png';
var API_BASE = 'https://h5-api.aoneroom.com/wefeed-h5api-bff';
var PLAY_ORIGIN_BASE = 'https://h5-api.aoneroom.com';
var API_HOSTS = [
  { base: 'https://h5-api.aoneroom.com/wefeed-h5api-bff', host: 'h5.aoneroom.com', supportsSearch: true },
  { base: 'https://moviebox.ph/wefeed-h5api-bff', host: 'moviebox.ph', supportsSearch: false }
];
var DEFAULT_REFERER = 'https://h5.aoneroom.com/';
var DEFAULT_ORIGIN = 'https://h5.aoneroom.com';
var PLAY_ORIGIN = 'https://moviebox.ph';
var PLAY_REFERER_PREFIX = 'https://moviebox.ph/spa/videoPlayPage/movies/';
var PLAY_FALLBACK_ORIGINS = ['https://moviebox.ph', 'https://h5-api.aoneroom.com'];
var CDN_REFERER = 'https://netfilm.world/';
var CLIENT_VERSION = '3.0.6';
var CLIENT_TYPE = 'web';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var FETC_HEADER = 'h5sec\u00a0';

function getInfo() {
  return {
    name: 'MovieBox Redesign',
    lang: 'en',
    baseUrl: API_BASE,
    logo: LOGO_URL,
    type: 'movie',
    version: VERSION,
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

/* ---------- helpers ---------- */

function _isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
function _str(v) { return v === null || typeof v === 'undefined' ? '' : String(v); }
function _trim(v) { return _str(v).replace(/^\s+|\s+$/g, ''); }
function _num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
function _has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function _slug(s) {
  return _str(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'row';
}

function _timezone() {
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) return String(tz);
    }
  } catch (e) {}
  return 'Asia/Kolkata';
}

function _isLegacyNotice(body) {
  return /discontinued soon|SUPPORT ENDING|OLD APP PACKAGE|Service Update/i.test(_str(body));
}

function _headers(extra, requireFetc) {
  var h = {
    'User-Agent': UA,
    'Accept': 'application/json',
    'Referer': DEFAULT_REFERER,
    'Origin': DEFAULT_ORIGIN,
    'x-request-lang': 'en',
    'x-client-version': CLIENT_VERSION,
    'x-app-version': CLIENT_VERSION,
    'x-client': CLIENT_TYPE,
    'x-tr-channel': CLIENT_TYPE,
    'x-client-info': JSON.stringify({
      timezone: _timezone(),
      epoch: 1,
      version: CLIENT_VERSION,
      clientType: CLIENT_TYPE
    })
  };
  if (requireFetc !== false) {
    h['x-fetc-url'] = FETC_HEADER;
  }
  if (extra) {
    for (var k in extra) {
      if (_has(extra, k)) h[k] = extra[k];
    }
  }
  return h;
}

function _api(path, opts) {
  opts = opts || {};
  var hosts = [];
  for (var i = 0; i < API_HOSTS.length; i++) {
    if (opts.searchOnly && !API_HOSTS[i].supportsSearch) continue;
    hosts.push(API_HOSTS[i]);
  }
  if (!hosts.length) hosts.push(API_HOSTS[0]);

  var sep = path.indexOf('?') === -1 ? '?' : '&';
  var noticeSeen = false;

  return new Promise(function (resolve, reject) {
    function attempt(idx) {
      if (idx >= hosts.length) {
        reject(new Error(noticeSeen
          ? 'MovieBox retired this client version - update CLIENT_VERSION'
          : 'MovieBox API unreachable'));
        return;
      }
      var target = hosts[idx];
      var url = target.base + path;
      if (opts.appendHost !== false && path.indexOf('host=') === -1) {
        url += sep + 'host=' + encodeURIComponent(target.host);
      }
      var reqOpts = {
        method: opts.method || 'GET',
        headers: _headers(opts.headers, opts.requireFetc),
        timeoutMs: opts.timeoutMs || 12000
      };
      if (opts.body) reqOpts.body = opts.body;

      fetch(url, reqOpts).then(function (r) {
        if (r && r.body && _isLegacyNotice(r.body)) {
          noticeSeen = true;
          attempt(idx + 1);
          return;
        }
        if (!r || !r.body || r.status < 200 || r.status >= 300) {
          attempt(idx + 1);
          return;
        }
        var json;
        try { json = JSON.parse(r.body); } catch (e) { attempt(idx + 1); return; }
        if (json && typeof json.code === 'number' && json.code !== 0) {
          attempt(idx + 1);
          return;
        }
        resolve(json);
      }, function () {
        attempt(idx + 1);
      });
    }
    attempt(0);
  });
}

function _pack(prefix, obj) {
  return prefix + encodeURIComponent(JSON.stringify(obj));
}

function _unpack(raw, prefix) {
  try { return JSON.parse(decodeURIComponent(_str(raw).slice(prefix.length))); }
  catch (e) { return null; }
}

function _detailUrl(id, detailPath) {
  var u = SITE + '/detail/-/' + encodeURIComponent(id);
  if (detailPath) u += '?detailPath=' + encodeURIComponent(detailPath);
  return u;
}

function _parseDetailUrl(u) {
  var s = _trim(u);
  if (s.indexOf('mbd://') === 0) {
    var d = _unpack(s, 'mbd://');
    if (d && d.id) return { id: _str(d.id), detailPath: _str(d.detailPath) };
  }
  var dpMatch = s.match(/[?&]detail(?:Path|_path)=([^&]+)/i);
  var detailPath = dpMatch ? decodeURIComponent(dpMatch[1]) : '';
  var m = s.match(/\/(?:detail|play)\/-\/([^\/?#]+)/i) || s.match(/[?&]subjectId=([^&]+)/i);
  var id = m ? decodeURIComponent(m[1]) : '';
  if (!id && /^\d{6,}$/.test(s)) id = s;
  return { id: id, detailPath: detailPath };
}

function _coverOf(o) {
  var c = o && (o.cover || o.coverUrl || o.poster || o.posterUrl || o.image || o.thumbnail);
  if (c && typeof c === 'object') c = c.url || c.src || c.image;
  return _trim(c) || null;
}

function _isCatalogType(o) {
  var t = o && o.subjectType;
  if (t === undefined || t === null || t === '') return true;
  return t === 1 || t === '1' || t === 2 || t === '2' || t === 7 || t === '7' ||
    t === 'movie' || t === 'series' || t === 'tv' || t === 'TV_SERIES';
}

function _typeOf(o) {
  var t = o && o.subjectType;
  if (t === 2 || t === '2' || t === 7 || t === '7' || t === 'series' || t === 'tv' || t === 'TV_SERIES') return 'series';
  return 'movie';
}

function _yearOf(o) {
  var m = _str(o && (o.releaseDate || o.release_date || o.year || '')).match(/(\d{4})/);
  return m ? m[1] : null;
}

function _mapSubject(s) {
  if (!s || (!s.subjectId && !s.id)) return null;
  if (!_isCatalogType(s)) return null;
  var id = _str(s.subjectId || s.id);
  var detailPath = _str(s.detailPath || s.detail_path || '');
  var title = _trim(s.title || s.name || '');
  if (!title) return null;
  return {
    id: _detailUrl(id, detailPath),
    title: title,
    cover: _coverOf(s),
    url: _detailUrl(id, detailPath),
    type: _typeOf(s),
    year: _yearOf(s),
    sourceId: SOURCE_ID
  };
}

function _mapSubjects(list) {
  var out = [], seen = {};
  if (!_isArr(list)) return out;
  for (var i = 0; i < list.length; i++) {
    var item = _mapSubject(list[i]);
    if (item && !seen[item.id]) {
      seen[item.id] = 1;
      out.push(item);
    }
  }
  return out;
}

/* ---------- pure ES5 crypto (ECDH P-256 + SHA-256/HMAC/HKDF + AES-256-GCM) ---------- */

function _utf8Encode(str) {
  var s = String(str), out = [], i, c, c2;
  for (i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    if (c < 128) {
      out.push(c);
    } else if (c < 2048) {
      out.push(192 | (c >> 6), 128 | (c & 63));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      c2 = s.charCodeAt(i + 1);
      if (c2 >= 0xdc00 && c2 <= 0xdfff) {
        c = 65536 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(240 | (c >> 18), 128 | ((c >> 12) & 63), 128 | ((c >> 6) & 63), 128 | (c & 63));
        i++;
        continue;
      }
      out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    } else {
      out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    }
  }
  return out;
}

function _utf8Decode(bytes) {
  var out = '', i = 0, len = bytes.length, c, c2, c3, c4, cp;
  while (i < len) {
    c = bytes[i++];
    if (c < 128) {
      out += String.fromCharCode(c);
    } else if ((c & 224) === 192 && i < len) {
      c2 = bytes[i++];
      out += String.fromCharCode(((c & 31) << 6) | (c2 & 63));
    } else if ((c & 240) === 224 && i + 1 < len) {
      c2 = bytes[i++]; c3 = bytes[i++];
      out += String.fromCharCode(((c & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63));
    } else if ((c & 248) === 240 && i + 2 < len) {
      c2 = bytes[i++]; c3 = bytes[i++]; c4 = bytes[i++];
      cp = (((c & 7) << 18) | ((c2 & 63) << 12) | ((c3 & 63) << 6) | (c4 & 63)) - 65536;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return out;
}

var _B64U_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
var _B64U_REV = (function () {
  var m = {}, i;
  for (i = 0; i < _B64U_ABC.length; i++) m[_B64U_ABC.charCodeAt(i)] = i;
  m[43] = 62;
  m[47] = 63;
  return m;
})();

function _b64uEncode(bytes) {
  var out = '', i, n = bytes.length, a, b, c;
  for (i = 0; i < n; i += 3) {
    a = bytes[i] & 255;
    b = i + 1 < n ? (bytes[i + 1] & 255) : 0;
    c = i + 2 < n ? (bytes[i + 2] & 255) : 0;
    out += _B64U_ABC.charAt(a >> 2);
    out += _B64U_ABC.charAt(((a & 3) << 4) | (b >> 4));
    if (i + 1 < n) out += _B64U_ABC.charAt(((b & 15) << 2) | (c >> 6));
    if (i + 2 < n) out += _B64U_ABC.charAt(c & 63);
  }
  return out;
}

function _b64uDecode(str) {
  var s = _str(str).replace(/=+$/, ''), out = [], i, v0, v1, v2, v3, n = s.length;
  for (i = 0; i < n; i += 4) {
    v0 = _B64U_REV[s.charCodeAt(i)] || 0;
    v1 = i + 1 < n ? (_B64U_REV[s.charCodeAt(i + 1)] || 0) : 0;
    v2 = i + 2 < n ? (_B64U_REV[s.charCodeAt(i + 2)] || 0) : 0;
    v3 = i + 3 < n ? (_B64U_REV[s.charCodeAt(i + 3)] || 0) : 0;
    out.push((v0 << 2) | (v1 >> 4));
    if (i + 2 < n) out.push(((v1 & 15) << 4) | (v2 >> 2));
    if (i + 3 < n) out.push(((v2 & 3) << 6) | v3);
  }
  return out;
}

function _randBytes(len) {
  var out = new Array(len), i;
  try {
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var cr = g && g.crypto;
    if (cr && cr.getRandomValues && typeof Uint8Array !== 'undefined') {
      var u = new Uint8Array(len);
      cr.getRandomValues(u);
      for (i = 0; i < len; i++) out[i] = u[i];
      return out;
    }
  } catch (e) {}
  var seed = (Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff);
  for (i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) & 0xffffffff;
    out[i] = ((seed >>> 16) ^ Math.floor(Math.random() * 256)) & 255;
  }
  return out;
}

var _SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];

function _rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

function _sha256(msg) {
  var len = msg.length, bitLen = len * 8;
  var paddedLen = ((len + 9 + 63) >> 6) << 6;
  var buf = new Array(paddedLen), i, j, w = new Array(64);
  for (i = 0; i < paddedLen; i++) buf[i] = i < len ? (msg[i] & 255) : 0;
  buf[len] = 0x80;
  buf[paddedLen - 4] = (bitLen >>> 24) & 255;
  buf[paddedLen - 3] = (bitLen >>> 16) & 255;
  buf[paddedLen - 2] = (bitLen >>> 8) & 255;
  buf[paddedLen - 1] = bitLen & 255;
  var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  for (i = 0; i < paddedLen; i += 64) {
    for (j = 0; j < 16; j++) {
      w[j] = (buf[i + j * 4] << 24) | (buf[i + j * 4 + 1] << 16) | (buf[i + j * 4 + 2] << 8) | buf[i + j * 4 + 3];
    }
    for (j = 16; j < 64; j++) {
      var s0 = _rotr(w[j - 15], 7) ^ _rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      var s1 = _rotr(w[j - 2], 17) ^ _rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (j = 0; j < 64; j++) {
      var S1 = _rotr(e, 6) ^ _rotr(e, 11) ^ _rotr(e, 25);
      var ch = (e & f) ^ ((~e) & g);
      var temp1 = (h + S1 + ch + _SHA256_K[j] + w[j]) | 0;
      var S0 = _rotr(a, 2) ^ _rotr(a, 13) ^ _rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  var hs = [h0, h1, h2, h3, h4, h5, h6, h7], out = [];
  for (i = 0; i < 8; i++) {
    out.push((hs[i] >>> 24) & 255, (hs[i] >>> 16) & 255, (hs[i] >>> 8) & 255, hs[i] & 255);
  }
  return out;
}

function _hmacSha256(key, data) {
  var k = key.length > 64 ? _sha256(key) : key.slice(0);
  while (k.length < 64) k.push(0);
  var ipad = new Array(64), opad = new Array(64), i;
  for (i = 0; i < 64; i++) {
    ipad[i] = k[i] ^ 0x36;
    opad[i] = k[i] ^ 0x5c;
  }
  return _sha256(opad.concat(_sha256(ipad.concat(data))));
}

function _hkdfSha256(ikm, salt, info, len) {
  var s = salt && salt.length ? salt : [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  var prk = _hmacSha256(s, ikm);
  var t = [], okm = [], c = 1;
  while (okm.length < len) {
    t = _hmacSha256(prk, t.concat(info, [c++]));
    okm = okm.concat(t);
  }
  return okm.slice(0, len);
}

/* --- Pure ES5 P-256 ECDH (16-bit limbs) --- */

function _hexBytes(h) {
  var out = [], i;
  for (i = 0; i < h.length; i += 2) out.push(parseInt(h.substr(i, 2), 16));
  return out;
}
function _bnFromBytes(bytes) {
  var a = new Array(16), i;
  for (i = 0; i < 16; i++) {
    var idx = 30 - i * 2;
    a[i] = ((bytes[idx] || 0) << 8) | (bytes[idx + 1] || 0);
  }
  return a;
}
function _bnToBytes(a) {
  var out = new Array(32), i;
  for (i = 0; i < 16; i++) {
    var idx = 30 - i * 2;
    out[idx] = (a[i] >>> 8) & 255;
    out[idx + 1] = a[i] & 255;
  }
  return out;
}

var _P256_P   = _bnFromBytes(_hexBytes('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'));
var _P256_PM2 = _bnFromBytes(_hexBytes('ffffffff00000001000000000000000000000000fffffffffffffffffffffffd'));
var _P256_GX  = _bnFromBytes(_hexBytes('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'));
var _P256_GY  = _bnFromBytes(_hexBytes('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'));
var _FP_ONE   = [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];

function _bnCmp(a, b) {
  for (var i = 15; i >= 0; i--) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}
function _bnIsZero(a) {
  for (var i = 0; i < 16; i++) if (a[i] !== 0) return false;
  return true;
}
function _bnAdd(a, b) {
  var r = new Array(16), c = 0, i;
  for (i = 0; i < 16; i++) { var s = a[i] + b[i] + c; r[i] = s & 0xffff; c = s >>> 16; }
  return { r: r, c: c };
}
function _bnSub(a, b) {
  var r = new Array(16), br = 0, i;
  for (i = 0; i < 16; i++) { var d = a[i] - b[i] - br; if (d < 0) { d += 65536; br = 1; } else br = 0; r[i] = d; }
  return { r: r, br: br };
}
function _fpAdd(a, b) {
  var res = _bnAdd(a, b);
  return (res.c || _bnCmp(res.r, _P256_P) >= 0) ? _bnSub(res.r, _P256_P).r : res.r;
}
function _fpSub(a, b) {
  var res = _bnSub(a, b);
  return res.br ? _bnAdd(res.r, _P256_P).r : res.r;
}
function _fpMul(a, b) {
  var t = new Array(32), i, j;
  for (i = 0; i < 32; i++) t[i] = 0;
  for (i = 0; i < 16; i++) {
    var carry = 0, ai = a[i];
    for (j = 0; j < 16; j++) {
      var prod = t[i + j] + ai * b[j] + carry;
      t[i + j] = prod & 0xffff;
      carry = Math.floor(prod / 65536);
    }
    t[i + 16] += carry;
  }
  var c = new Array(16);
  for (i = 0; i < 16; i++) c[i] = t[i * 2] + t[i * 2 + 1] * 65536;
  var w = [
    c[0] + c[8] + c[9] - c[11] - c[12] - c[13] - c[14],
    c[1] + c[9] + c[10] - c[12] - c[13] - c[14] - c[15],
    c[2] + c[10] + c[11] - c[13] - c[14] - c[15],
    c[3] + 2 * c[11] + 2 * c[12] + c[13] - c[8] - c[9] - c[15],
    c[4] + 2 * c[12] + 2 * c[13] + c[14] - c[9] - c[10],
    c[5] + 2 * c[13] + 2 * c[14] + c[15] - c[10] - c[11],
    c[6] + c[13] + 3 * c[14] + 2 * c[15] - c[8] - c[9],
    c[7] + c[8] + 3 * c[15] - c[10] - c[11] - c[12] - c[13]
  ];
  var TWO32 = 4294967296, carry32 = 0, v;
  for (i = 0; i < 8; i++) {
    v = w[i] + carry32;
    carry32 = Math.floor(v / TWO32);
    w[i] = v - carry32 * TWO32;
  }
  while (carry32 !== 0) {
    var k = carry32;
    w[0] += k; w[3] -= k; w[6] -= k; w[7] += k;
    carry32 = 0;
    for (i = 0; i < 8; i++) {
      v = w[i] + carry32;
      carry32 = Math.floor(v / TWO32);
      w[i] = v - carry32 * TWO32;
    }
  }
  var r = new Array(16);
  for (i = 0; i < 8; i++) {
    r[i * 2] = w[i] & 0xffff;
    r[i * 2 + 1] = Math.floor(w[i] / 65536) & 0xffff;
  }
  while (_bnCmp(r, _P256_P) >= 0) r = _bnSub(r, _P256_P).r;
  return r;
}
function _fpSqr(a) { return _fpMul(a, a); }
function _fpInv(a) {
  var res = _FP_ONE.slice(0), base = a.slice(0), i, b;
  for (i = 0; i < 16; i++) {
    var w = _P256_PM2[i];
    for (b = 0; b < 16; b++) {
      if ((w >>> b) & 1) res = _fpMul(res, base);
      base = _fpSqr(base);
    }
  }
  return res;
}
function _ecDouble(p) {
  if (!p || _bnIsZero(p.z) || _bnIsZero(p.y)) return null;
  var X1 = p.x, Y1 = p.y, Z1 = p.z;
  var Z1Z1 = _fpSqr(Z1), T1 = _fpSub(X1, Z1Z1), T2 = _fpAdd(X1, Z1Z1), M = _fpMul(T1, T2);
  M = _fpAdd(_fpAdd(M, M), M);
  var Y1Y1 = _fpSqr(Y1), S = _fpMul(X1, Y1Y1);
  S = _fpAdd(S, S); S = _fpAdd(S, S);
  var X3 = _fpSub(_fpSqr(M), _fpAdd(S, S)), Y1_4 = _fpSqr(Y1Y1);
  var Y8 = _fpAdd(Y1_4, Y1_4); Y8 = _fpAdd(Y8, Y8); Y8 = _fpAdd(Y8, Y8);
  var Y3 = _fpSub(_fpMul(M, _fpSub(S, X3)), Y8);
  var Z3 = _fpMul(Y1, Z1); Z3 = _fpAdd(Z3, Z3);
  return { x: X3, y: Y3, z: Z3 };
}
function _ecAdd(p, q) {
  if (!p) return q;
  if (!q) return p;
  var Z1Z1 = _fpSqr(p.z), Z2Z2 = _fpSqr(q.z);
  var U1 = _fpMul(p.x, Z2Z2), U2 = _fpMul(q.x, Z1Z1);
  var S1 = _fpMul(p.y, _fpMul(q.z, Z2Z2)), S2 = _fpMul(q.y, _fpMul(p.z, Z1Z1));
  if (_bnCmp(U1, U2) === 0) {
    if (_bnCmp(S1, S2) !== 0) return null;
    return _ecDouble(p);
  }
  var H = _fpSub(U2, U1), R = _fpSub(S2, S1), HH = _fpSqr(H), HHH = _fpMul(H, HH), V = _fpMul(U1, HH);
  var X3 = _fpSub(_fpSub(_fpSqr(R), HHH), _fpAdd(V, V));
  var Y3 = _fpSub(_fpMul(R, _fpSub(V, X3)), _fpMul(S1, HHH));
  var Z3 = _fpMul(_fpMul(p.z, q.z), H);
  return { x: X3, y: Y3, z: Z3 };
}
function _ecMul(scalarBytes, pt) {
  var R = null, Q = { x: pt.x, y: pt.y, z: _FP_ONE.slice(0) };
  for (var i = 31; i >= 0; i--) {
    var b = scalarBytes[i];
    for (var bit = 0; bit < 8; bit++) {
      if ((b >>> bit) & 1) R = _ecAdd(R, Q);
      Q = _ecDouble(Q);
    }
  }
  if (!R || _bnIsZero(R.z)) return null;
  var zi = _fpInv(R.z), zi2 = _fpSqr(zi), zi3 = _fpMul(zi2, zi);
  return { x: _fpMul(R.x, zi2), y: _fpMul(R.y, zi3) };
}

/* --- Pure ES5 AES-256-GCM Decrypt --- */

var _AES_SBOX = [
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
];
var _AES_RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36];

function _aes256ExpandKey(key) {
  var rk = new Array(240), i, rconIdx = 0;
  for (i = 0; i < 32; i++) rk[i] = key[i] & 255;
  for (i = 32; i < 240; i += 4) {
    var t0 = rk[i - 4], t1 = rk[i - 3], t2 = rk[i - 2], t3 = rk[i - 1];
    if ((i & 31) === 0) {
      var tmp = t0;
      t0 = _AES_SBOX[t1] ^ _AES_RCON[rconIdx++];
      t1 = _AES_SBOX[t2];
      t2 = _AES_SBOX[t3];
      t3 = _AES_SBOX[tmp];
    } else if ((i & 31) === 16) {
      t0 = _AES_SBOX[t0]; t1 = _AES_SBOX[t1]; t2 = _AES_SBOX[t2]; t3 = _AES_SBOX[t3];
    }
    rk[i]     = rk[i - 32] ^ t0;
    rk[i + 1] = rk[i - 31] ^ t1;
    rk[i + 2] = rk[i - 30] ^ t2;
    rk[i + 3] = rk[i - 29] ^ t3;
  }
  return rk;
}

function _xtime(x) { return ((x << 1) ^ ((x & 0x80) ? 0x1b : 0)) & 0xff; }

function _aes256EncryptBlock(rk, input) {
  var s = new Array(16), i, r;
  for (i = 0; i < 16; i++) s[i] = (input[i] ^ rk[i]) & 255;
  for (r = 1; r <= 14; r++) {
    var t = [
      _AES_SBOX[s[0]],  _AES_SBOX[s[5]],  _AES_SBOX[s[10]], _AES_SBOX[s[15]],
      _AES_SBOX[s[4]],  _AES_SBOX[s[9]],  _AES_SBOX[s[14]], _AES_SBOX[s[3]],
      _AES_SBOX[s[8]],  _AES_SBOX[s[13]], _AES_SBOX[s[2]],  _AES_SBOX[s[7]],
      _AES_SBOX[s[12]], _AES_SBOX[s[1]],  _AES_SBOX[s[6]],  _AES_SBOX[s[11]]
    ];
    var roff = r * 16;
    if (r < 14) {
      for (i = 0; i < 16; i += 4) {
        var a0 = t[i], a1 = t[i + 1], a2 = t[i + 2], a3 = t[i + 3];
        var x = a0 ^ a1 ^ a2 ^ a3;
        s[i]     = a0 ^ x ^ _xtime(a0 ^ a1) ^ rk[roff + i];
        s[i + 1] = a1 ^ x ^ _xtime(a1 ^ a2) ^ rk[roff + i + 1];
        s[i + 2] = a2 ^ x ^ _xtime(a2 ^ a3) ^ rk[roff + i + 2];
        s[i + 3] = a3 ^ x ^ _xtime(a3 ^ a0) ^ rk[roff + i + 3];
      }
    } else {
      for (i = 0; i < 16; i++) s[i] = (t[i] ^ rk[roff + i]) & 255;
    }
  }
  return s;
}

function _gfMul128(X, Y) {
  var Z = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  var V = Y.slice(0), i, bit, k, k2, b, lsb;
  for (i = 0; i < 16; i++) {
    b = X[i];
    for (bit = 7; bit >= 0; bit--) {
      if ((b >>> bit) & 1) {
        for (k = 0; k < 16; k++) Z[k] ^= V[k];
      }
      lsb = V[15] & 1;
      for (k2 = 15; k2 > 0; k2--) {
        V[k2] = ((V[k2] >>> 1) | ((V[k2 - 1] & 1) << 7)) & 255;
      }
      V[0] = (V[0] >>> 1) & 255;
      if (lsb) V[0] ^= 0xe1;
    }
  }
  return Z;
}

function _ghash(H, aad, ct) {
  var Y = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  function feed(data) {
    for (var off = 0; off < data.length; off += 16) {
      for (var j = 0; j < 16; j++) {
        if (off + j < data.length) Y[j] ^= data[off + j];
      }
      Y = _gfMul128(Y, H);
    }
  }
  if (aad && aad.length) feed(aad);
  if (ct && ct.length) feed(ct);
  var lenBlk = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  var aadBits = (aad ? aad.length : 0) * 8;
  var ctBits = (ct ? ct.length : 0) * 8;
  lenBlk[4] = Math.floor(aadBits / 16777216) & 255;
  lenBlk[5] = (aadBits >>> 16) & 255;
  lenBlk[6] = (aadBits >>> 8) & 255;
  lenBlk[7] = aadBits & 255;
  lenBlk[12] = Math.floor(ctBits / 16777216) & 255;
  lenBlk[13] = (ctBits >>> 16) & 255;
  lenBlk[14] = (ctBits >>> 8) & 255;
  lenBlk[15] = ctBits & 255;
  for (var j = 0; j < 16; j++) Y[j] ^= lenBlk[j];
  return _gfMul128(Y, H);
}

function _aes256GcmDecrypt(key, iv, aad, ctWithTag) {
  if (iv.length !== 12 || ctWithTag.length < 16) return null;
  var rk = _aes256ExpandKey(key);
  var H = _aes256EncryptBlock(rk, [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]);
  var ctLen = ctWithTag.length - 16;
  var ct = ctWithTag.slice(0, ctLen);
  var tag = ctWithTag.slice(ctLen);
  var j0 = iv.slice(0).concat([0, 0, 0, 1]);
  var tagMask = _aes256EncryptBlock(rk, j0);
  var gh = _ghash(H, aad, ct);
  var diff = 0, i;
  for (i = 0; i < 16; i++) diff |= (gh[i] ^ tagMask[i] ^ tag[i]);
  if (diff !== 0) return null;
  var pt = new Array(ctLen), ctr = j0.slice(0), off, ks, j;
  for (off = 0; off < ctLen; off += 16) {
    for (j = 15; j >= 12; j--) {
      ctr[j] = (ctr[j] + 1) & 255;
      if (ctr[j] !== 0) break;
    }
    ks = _aes256EncryptBlock(rk, ctr);
    for (j = 0; j < 16 && off + j < ctLen; j++) {
      pt[off + j] = ct[off + j] ^ ks[j];
    }
  }
  return pt;
}

/* ---------- MovieBox Play Crypto Session & V2 Client ---------- */

var _playSessionCache = null;

function _u32beBytes(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

function _packStrBytes(s) {
  var b = _utf8Encode(s);
  return _u32beBytes(b.length).concat(b);
}

function _buildCanonicalSignBytes(paramsList, keyId, reqId, version, timestamp) {
  var sorted = paramsList.slice(0).sort(function (a, b) {
    return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
  });
  var out = _utf8Encode('wefeed-play-sign-v1').concat(_u32beBytes(sorted.length));
  for (var i = 0; i < sorted.length; i++) {
    out = out.concat(_packStrBytes(sorted[i][0]), _packStrBytes(sorted[i][1]));
  }
  return out.concat(
    _packStrBytes(keyId),
    _packStrBytes(reqId),
    _packStrBytes(version),
    _packStrBytes(timestamp)
  );
}

function _buildFingerprintHeader(playRef) {
  var fpObj = {
    v: 1,
    d: {
      h: 8,
      m: 8,
      s: [1920, 1080],
      t: _timezone(),
      l: ['en-US'],
      p: 'Linux armv8l',
      w: false
    },
    url: playRef,
    pId: '1'
  };
  return _b64uEncode(_utf8Encode(JSON.stringify(fpObj)));
}

function _playRequestHeaders(origin, playRef) {
  return {
    'User-Agent': UA,
    'Accept': 'application/json',
    'Origin': origin,
    'Referer': playRef,
    'X-Request-Lang': 'en',
    'X-Client-Info': JSON.stringify({ timezone: _timezone() }),
    'X-Play-Fingerprint': _buildFingerprintHeader(playRef),
    'X-Vip-Restrict': '0'
  };
}

function _sessionUsable(sess, origin) {
  if (!sess || sess.origin !== origin) return false;
  if (sess.mode === 'plaintext') return true;
  var nowMs = Date.now() + (sess.serverTimeOffsetMs || 0);
  return sess.expiresAt * 1000 > nowMs + 20000;
}

function _negotiatePlaySession(origin, playRef) {
  if (_sessionUsable(_playSessionCache, origin)) {
    return Promise.resolve(_playSessionCache);
  }
  var priv = _randBytes(32);
  priv[0] &= 0x7f;
  priv[31] |= 1;
  var pubPt = _ecMul(priv, { x: _P256_GX, y: _P256_GY });
  if (!pubPt) return Promise.reject(new Error('MovieBox Redesign: ECDH keygen failed'));
  var clientPubB64 = _b64uEncode([4].concat(_bnToBytes(pubPt.x), _bnToBytes(pubPt.y)));

  var hdrs = _playRequestHeaders(origin, playRef);
  hdrs['Content-Type'] = 'application/json';

  return fetch(PLAY_ORIGIN_BASE + '/wefeed-h5api-bff/play/crypto/session', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ v: 1, client_public_key: clientPubB64 }),
    timeoutMs: 8000
  }).then(function (r) {
    if (!r || !r.body) throw new Error('MovieBox Redesign: empty session response');
    var json;
    try { json = JSON.parse(r.body); } catch (e) { throw new Error('MovieBox Redesign: invalid session json'); }
    if (!json || json.code !== 0) {
      throw new Error('MovieBox Redesign: session ' + (json && (json.reason || json.message) || ('HTTP ' + r.status)));
    }
    if (json.mode === 'plaintext') {
      var stPlain = parseInt(json.server_time, 10) || Math.floor(Date.now() / 1000);
      _playSessionCache = {
        mode: 'plaintext',
        origin: origin,
        kid: '',
        site: '',
        expiresAt: 9999999999,
        serverTimeOffsetMs: stPlain * 1000 - Date.now()
      };
      return _playSessionCache;
    }
    var f = json.crypto;
    if (!f || f.status !== 'ok' || !f.server_public_key || !f.salt || !f.kid) {
      throw new Error('MovieBox Redesign: invalid crypto session');
    }
    var serverPub = _b64uDecode(f.server_public_key);
    if (serverPub.length !== 65 || serverPub[0] !== 4) {
      throw new Error('MovieBox Redesign: invalid server public key');
    }
    var sharedPt = _ecMul(priv, {
      x: _bnFromBytes(serverPub.slice(1, 33)),
      y: _bnFromBytes(serverPub.slice(33, 65))
    });
    if (!sharedPt) throw new Error('MovieBox Redesign: ECDH derive failed');
    var sharedBytes = _bnToBytes(sharedPt.x);
    var saltBytes = _b64uDecode(f.salt);
    var site = _str(f.site);
    var aesKey = _hkdfSha256(sharedBytes, saltBytes, _utf8Encode(JSON.stringify(['wefeed-play', 1, f.kid, site])), 32);
    var signKey = _hkdfSha256(sharedBytes, saltBytes, _utf8Encode(JSON.stringify(['wefeed-play-sign', 1, f.kid, site])), 32);
    var serverTime = parseInt(f.server_time || json.server_time, 10) || Math.floor(Date.now() / 1000);
    var expiresAt = parseInt(f.expires_at, 10) || (serverTime + 1200);
    _playSessionCache = {
      mode: 'encrypted',
      origin: origin,
      kid: _str(f.kid),
      site: site,
      expiresAt: expiresAt,
      serverTimeOffsetMs: serverTime * 1000 - Date.now(),
      aesKey: aesKey,
      signKey: signKey
    };
    return _playSessionCache;
  });
}

function _fetchPlayV2WithOrigin(p, origin, playRef, retryOnExpired) {
  return _negotiatePlaySession(origin, playRef).then(function (sess) {
    var paramsList = [
      ['subjectId', _str(p.id)],
      ['se', _str(p.se)],
      ['ep', _str(p.ep)],
      ['streamSignType', '1']
    ];
    if (p.detailPath) paramsList.push(['detailPath', _str(p.detailPath)]);

    var qsParts = [];
    for (var i = 0; i < paramsList.length; i++) {
      qsParts.push(encodeURIComponent(paramsList[i][0]) + '=' + encodeURIComponent(paramsList[i][1]));
    }
    var url = PLAY_ORIGIN_BASE + '/wefeed-h5api-bff/subject/play/v2?' + qsParts.join('&');
    var hdrs = _playRequestHeaders(origin, playRef);
    var reqId = '';

    if (sess.mode === 'encrypted') {
      reqId = _b64uEncode(_randBytes(16));
      var ts = String(Math.floor((Date.now() + sess.serverTimeOffsetMs) / 1000));
      var signBytes = _buildCanonicalSignBytes(paramsList, sess.kid, reqId, '1', ts);
      var sig = _b64uEncode(_hmacSha256(sess.signKey, signBytes));
      hdrs['X-Play-Key-Id'] = sess.kid;
      hdrs['X-Play-Request-Id'] = reqId;
      hdrs['X-Play-Sign-Version'] = '1';
      hdrs['X-Play-Timestamp'] = ts;
      hdrs['X-Play-Signature'] = sig;
    }

    return fetch(url, {
      method: 'GET',
      headers: hdrs,
      timeoutMs: 8000
    }).then(function (r) {
      if (!r || !r.body) throw new Error('MovieBox Redesign: empty play/v2 response');
      var json;
      try { json = JSON.parse(r.body); } catch (e) { throw new Error('MovieBox Redesign: invalid play/v2 json'); }
      if (!json || json.code !== 0) {
        var reason = _str(json && (json.reason || json.message));
        if (retryOnExpired && (reason === 'KEY_MISSING' || reason === 'KEY_EXPIRED_OR_NOT_FOUND' || reason === 'IP_MISMATCH')) {
          _playSessionCache = null;
          return _fetchPlayV2WithOrigin(p, origin, playRef, false);
        }
        throw new Error('MovieBox Redesign: ' + (reason || ('HTTP ' + r.status)));
      }
      if (sess.mode === 'plaintext') {
        return json.data || {};
      }
      var c = json.data;
      if (!c || !c.iv || !c.ciphertext) {
        throw new Error('MovieBox Redesign: missing encrypted payload');
      }
      var aad = _utf8Encode(JSON.stringify([1, sess.kid, sess.site, reqId]));
      var pt = _aes256GcmDecrypt(sess.aesKey, _b64uDecode(c.iv), aad, _b64uDecode(c.ciphertext));
      if (!pt) throw new Error('MovieBox Redesign: AES-GCM decrypt failed');
      return JSON.parse(_utf8Decode(pt));
    });
  });
}

function _fetchPlayV2(p) {
  var playRef = p.detailPath
    ? (PLAY_REFERER_PREFIX + p.detailPath)
    : (PLAY_ORIGIN + '/');

  return new Promise(function (resolve, reject) {
    function attemptOrigin(idx, lastErr) {
      if (idx >= PLAY_FALLBACK_ORIGINS.length) {
        reject(lastErr || new Error('MovieBox Redesign: no playable streams available'));
        return;
      }
      var origin = PLAY_FALLBACK_ORIGINS[idx];
      var ref = p.detailPath
        ? (origin + '/spa/videoPlayPage/movies/' + p.detailPath)
        : (origin + '/');
      _fetchPlayV2WithOrigin(p, origin, ref, true).then(resolve, function (err) {
        _playSessionCache = null;
        attemptOrigin(idx + 1, err);
      });
    }
    attemptOrigin(0, null);
  });
}

/* ---------- catalog ---------- */

function _homeRows() {
  return _api('/home', { requireFetc: false }).then(function (json) {
    var ops = (json && json.data && json.data.operatingList) || [];
    var rows = [], usedIds = {};
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (!op || !_isArr(op.subjects) || !op.subjects.length) continue;
      var items = _mapSubjects(op.subjects);
      if (!items.length) continue;
      var title = _trim(op.title || 'Featured');
      var baseId = _slug(title);
      var rid = baseId;
      var suffix = 2;
      while (usedIds[rid]) {
        rid = baseId + '-' + suffix;
        suffix++;
      }
      usedIds[rid] = 1;
      rows.push({ title: title, id: rid, items: items });
    }
    return rows;
  });
}

function _reqSubjectType(opts) {
  var raw = _trim(opts && (opts.type || opts.mediaType || opts.contentType || '')).toLowerCase();
  if (raw === 'series' || raw === 'tv' || raw === 'show' || raw === 'tv_series' || raw === 'anime') {
    return { code: 2, want: 'series' };
  }
  if (raw === 'movie' || raw === 'film') {
    return { code: 1, want: 'movie' };
  }
  return { code: 0, want: '' };
}

function _collapseAcronyms(s) {
  return _str(s).replace(/([a-z0-9])\.(?=[a-z0-9](?:\.|\b))/gi, '$1');
}

function _stripTitleTags(s) {
  var out = _str(s)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(/\(\s*(?:hindi|tamil|telugu|malayalam|kannada|english|dubbed|subbed|cam|hd|hq|netflix|dual audio)[^)]*\)/gi, ' ')
    .replace(/\bS\d{1,2}\s*[-–]\s*S?\d{1,2}\b/gi, ' ')
    .replace(/\bSeason\s*\d{1,2}\b/gi, ' ')
    .replace(/\s+\bS\d{1,2}\s*$/i, ' ');
  return _trim(out);
}

function _normMatchText(s) {
  return _trim(
    _collapseAcronyms(_str(s))
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
  );
}

function _stripLeadingArticle(s) {
  return _str(s).replace(/^(?:the|a|an)\s+/, '');
}

function _tokens(s) {
  var n = _normMatchText(s);
  return n ? n.split(' ') : [];
}

function _isStopWord(w) {
  return w === 'the' || w === 'a' || w === 'an' || w === 'of' || w === 'and' || w === 'to' || w === 'in' || w === 'on' || w === 'at' || w === 'for';
}

function _allTokensInOrder(qTokens, tTokens) {
  var ti = 0;
  for (var qi = 0; qi < qTokens.length; qi++) {
    var found = -1;
    for (var j = ti; j < tTokens.length; j++) {
      if (tTokens[j] === qTokens[qi]) {
        found = j;
        break;
      }
    }
    if (found === -1) return false;
    ti = found + 1;
  }
  return true;
}

function _containsPhrase(haystack, needle) {
  return (' ' + haystack + ' ').indexOf(' ' + needle + ' ') !== -1;
}

function _scoreSearchSubject(s, query, wantType, wantYear) {
  if (!s || !_isCatalogType(s)) return -1;
  var rawTitle = _trim(s.title || s.name || '');
  if (!rawTitle) return -1;

  var mappedType = _typeOf(s);
  if (wantType && mappedType !== wantType) return -1;

  var normQ = _normMatchText(query);
  if (!normQ) return 0;

  var hasBracketInQuery = /\[|\(/.test(query);
  var baseTitle = hasBracketInQuery ? rawTitle : _stripTitleTags(rawTitle);
  var normBase = _normMatchText(baseTitle);
  var normFull = _normMatchText(rawTitle);
  if (!normBase && !normFull) return -1;

  var compactQ = normQ.replace(/\s+/g, '');
  var compactBase = normBase.replace(/\s+/g, '');
  var qTokens = _tokens(query);
  var tTokens = _tokens(baseTitle || rawTitle);

  var score = -1;
  var normQNoArt = _stripLeadingArticle(normQ);
  var normBaseNoArt = _stripLeadingArticle(normBase);
  if (normBase === normQ || normFull === normQ) {
    score = 1000;
  } else if (normQNoArt && normBaseNoArt && normBaseNoArt === normQNoArt) {
    score = 980;
  } else if (compactBase && compactBase === compactQ) {
    score = 950;
  } else if (normBase.indexOf(normQ + ' ') === 0 || (normQNoArt && normBaseNoArt.indexOf(normQNoArt + ' ') === 0)) {
    score = 720 - Math.min(120, Math.max(0, tTokens.length - qTokens.length) * 15);
  } else if (_containsPhrase(normBase, normQ) || _containsPhrase(normFull, normQ)) {
    score = 580 - Math.min(120, Math.max(0, tTokens.length - qTokens.length) * 15);
  } else {
    var reqTokens = [];
    for (var i = 0; i < qTokens.length; i++) {
      if (!_isStopWord(qTokens[i]) || qTokens.length <= 2) {
        reqTokens.push(qTokens[i]);
      }
    }
    if (!reqTokens.length) reqTokens = qTokens;

    var tokenMap = {};
    for (var k = 0; k < tTokens.length; k++) tokenMap[tTokens[k]] = 1;

    var matched = 0;
    for (var m = 0; m < reqTokens.length; m++) {
      if (tokenMap[reqTokens[m]]) {
        matched++;
      } else if (reqTokens.length === 1 && reqTokens[0].length >= 4 && compactBase.indexOf(reqTokens[0]) !== -1) {
        matched++;
      }
    }

    if (matched < reqTokens.length) return -1;

    var inOrder = _allTokensInOrder(reqTokens, tTokens);
    if (!inOrder && reqTokens.length >= 2) {
      return -1;
    }
    score = 460 - Math.min(120, Math.max(0, tTokens.length - reqTokens.length) * 12);
  }

  var voteCount = _num(s.imdbRatingCount, 0);
  var dur = _num(s.duration, 0);
  var unverifiedMovie = mappedType === 'movie' && voteCount <= 0 && dur <= 0;

  // Year alignment when caller specifies one
  var itemYear = _num(_yearOf(s), 0);
  if (wantYear > 0 && itemYear > 0) {
    if (itemYear === wantYear) score += 200;
    else if (Math.abs(itemYear - wantYear) === 1) score += 80;
    else if (unverifiedMovie) return -1;
    else score -= 120;
  }

  // Prefer playable listings over empty ones
  if (s.hasResource === false) score -= 200;
  else if (s.hasResource === true) score += 40;

  // Penalize unverified zero-vote/zero-duration movie clones/placeholders
  if (unverifiedMovie) score -= 350;

  // Slightly deprioritize CAM rips relative to clean releases
  if (/\[cam\]|\bcamrip\b|\bhdcam\b/i.test(rawTitle)) score -= 25;

  // Gentle popularity tie-breaker so genuine high-vote entries beat obscure/duplicate clones
  if (voteCount > 0) {
    score += Math.min(80, Math.log(1 + voteCount) * 6);
  }

  return score;
}

function _postSearchRaw(keyword, safePage, perPage, subjectType) {
  var body = JSON.stringify({
    keyword: keyword,
    page: safePage,
    perPage: perPage,
    subjectType: subjectType
  });
  return _api('/subject/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body,
    requireFetc: false,
    searchOnly: true
  }).then(function (json) {
    return (json && json.data && json.data.items) || [];
  });
}

function _rawSearch(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var safePage = Math.max(1, _num(page, 1));
  var reqType = _reqSubjectType(opts);
  return _postSearchRaw(q, safePage, 24, reqType.code).then(function (items) {
    return _mapSubjects(items);
  }).catch(function () { return []; });
}

function getHome(opts) {
  return _homeRows().then(function (rows) {
    if (rows.length) return rows.slice(0, 12);
    return Promise.all([
      _rawSearch('popular', 1, opts),
      _rawSearch('action', 1, opts)
    ]).then(function (res) {
      return [
        { title: 'Popular', id: 'kw:popular', items: res[0] },
        { title: 'Action', id: 'kw:action', items: res[1] }
      ];
    });
  }).catch(function () { return []; });
}

function getHomePage(rowId, page, opts) {
  var safePage = Math.max(1, _num(page, 1));
  var rid = _str(rowId);
  if (rid.indexOf('kw:') === 0) return _rawSearch(rid.slice(3), safePage, opts);
  if (safePage > 1) return _rawSearch(rid.replace(/-/g, ' '), safePage, opts);
  return _homeRows().then(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === rid) return rows[i].items;
    }
    return [];
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var safePage = Math.max(1, _num(page, 1));
  var reqType = _reqSubjectType(opts);
  var wantYear = _num(opts && opts.year, 0);

  // On MovieBox, many Indian/regional blockbusters (e.g. Rajinikanth's Jailer)
  // are only indexed under "<Title> [Hindi]" / "<Title> [Tamil]" and omitted
  // from plain "<Title>" search. Query "<Title> Hindi" in parallel on page 1
  // and pass all candidates through the same strict relevance scorer.
  var qWords = _tokens(q);
  var shouldProbeDub = safePage === 1 &&
    reqType.want !== 'series' &&
    qWords.length > 0 && qWords.length <= 4 &&
    !/\[|\(|\bhindi\b|\btamil\b|\btelugu\b|\benglish\b|\bmalayalam\b|\bkannada\b/i.test(q);

  var jobs = [_postSearchRaw(q, safePage, 40, reqType.code)];
  if (shouldProbeDub) {
    jobs.push(_postSearchRaw(q + ' Hindi', 1, 20, reqType.code).catch(function () { return []; }));
  }

  return Promise.all(jobs).then(function (batches) {
    var combined = [], seenRaw = {};
    for (var b = 0; b < batches.length; b++) {
      var arr = batches[b];
      if (!_isArr(arr)) continue;
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i];
        var sid = _str(s && (s.subjectId || s.id));
        if (!sid || seenRaw[sid]) continue;
        seenRaw[sid] = 1;
        combined.push(s);
      }
    }

    var scored = [];
    var hasPlayable = false;
    var hasVerified = false;
    for (var j = 0; j < combined.length; j++) {
      var subj = combined[j];
      var sc = _scoreSearchSubject(subj, q, reqType.want, wantYear);
      if (sc < 0) continue;
      var item = _mapSubject(subj);
      if (!item) continue;
      var isPlayable = subj.hasResource !== false;
      var isUnverifiedMovie = item.type === 'movie' && _num(subj.imdbRatingCount, 0) <= 0 && _num(subj.duration, 0) <= 0;
      if (isPlayable) hasPlayable = true;
      if (!isUnverifiedMovie) hasVerified = true;
      scored.push({
        item: item,
        score: sc,
        playable: isPlayable,
        unverified: isUnverifiedMovie,
        idx: j
      });
    }

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });

    var out = [], seenIds = {};
    for (var r = 0; r < scored.length; r++) {
      if (hasPlayable && !scored[r].playable) continue;
      if (hasVerified && scored[r].unverified) continue;
      var it = scored[r].item;
      if (!seenIds[it.id]) {
        seenIds[it.id] = 1;
        out.push(it);
      }
    }
    return out;
  }).catch(function () { return []; });
}

/* ---------- detail & seasons ---------- */

function _parseAllEp(allEp, maxEp) {
  var nums = [], seen = {};
  var raw = _trim(allEp);
  if (raw) {
    var parts = raw.split(',');
    for (var i = 0; i < parts.length; i++) {
      var n = _num(_trim(parts[i]), 0);
      if (n > 0 && !seen[n]) {
        seen[n] = 1;
        nums.push(n);
      }
    }
    if (nums.length) {
      nums.sort(function (a, b) { return a - b; });
      return nums;
    }
  }
  var count = _num(maxEp, 0);
  for (var e = 1; e <= count; e++) nums.push(e);
  return nums;
}

function _buildEpisodes(id, detailPath, title, type, resource) {
  var seasons = (resource && _isArr(resource.seasons) && resource.seasons) || [];
  var out = [];
  if (type === 'series' && seasons.length) {
    var sorted = seasons.slice().sort(function (a, b) {
      return _num(a && a.se, 0) - _num(b && b.se, 0);
    });
    for (var i = 0; i < sorted.length; i++) {
      var sn = sorted[i];
      var se = _num(sn && sn.se, 0);
      if (se <= 0) continue;
      var epNums = _parseAllEp(sn.allEp, sn.maxEp);
      for (var j = 0; j < epNums.length; j++) {
        var ep = epNums[j];
        out.push({
          id: 'S' + se + 'E' + ep,
          season: se,
          number: ep,
          title: 'S' + se + ' E' + ep + ' - Episode ' + ep,
          url: _pack('mbr://', { id: id, detailPath: detailPath, se: se, ep: ep })
        });
      }
    }
  }
  if (!out.length) {
    out.push({
      id: 'movie',
      number: 1,
      title: title || 'Movie',
      url: _pack('mbr://', { id: id, detailPath: detailPath, se: 0, ep: 0 })
    });
  }
  return out;
}

function getDetail(url, opts) {
  var parsed = _parseDetailUrl(url);
  if (!parsed.id) return Promise.reject(new Error('MovieBox Redesign: missing subject id'));

  var q = '/detail?subjectId=' + encodeURIComponent(parsed.id);
  if (parsed.detailPath) q += '&detailPath=' + encodeURIComponent(parsed.detailPath);

  return _api(q).then(function (json) {
    var d = (json && json.data) || {};
    var s = d.subject || d;
    if (!s || (!s.title && !s.name)) {
      throw new Error('MovieBox Redesign: title not found');
    }
    var id = _str(s.subjectId || parsed.id);
    var detailPath = _str(s.detailPath || parsed.detailPath || '');
    var title = _trim(s.title || s.name || 'Untitled');
    var type = _typeOf(s);
    var episodes = _buildEpisodes(id, detailPath, title, type, d.resource);
    var genres = [];
    if (_isArr(s.genre)) {
      genres = s.genre;
    } else if (typeof s.genre === 'string' && _trim(s.genre)) {
      var gp = s.genre.split(',');
      for (var i = 0; i < gp.length; i++) {
        var g = _trim(gp[i]);
        if (g) genres.push(g);
      }
    }
    var studios = [];
    if (_trim(s.countryName)) studios.push(_trim(s.countryName));
    var canonicalUrl = _detailUrl(id, detailPath);

    var detail = {
      id: canonicalUrl,
      title: title,
      cover: _coverOf(s),
      url: canonicalUrl,
      description: _trim(s.description || (d.metadata && d.metadata.description) || ''),
      status: type === 'series' ? 'ongoing' : 'released',
      genres: genres,
      studios: studios,
      type: type,
      sourceId: SOURCE_ID,
      episodes: episodes,
      year: _yearOf(s),
      subCount: episodes.length,
      dubCount: 0
    };
    if (s.imdbId && /^tt\d+$/i.test(_str(s.imdbId))) {
      detail.imdbId = _str(s.imdbId);
    }
    return detail;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return (d && d.episodes) || [];
  });
}

/* ---------- streams & subtitles ---------- */

function _formatBytes(b) {
  var n = parseFloat(b);
  if (!n || isNaN(n) || n <= 0) return '';
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return Math.round(n / 1048576) + ' MB';
  return '';
}

function _containerOf(url, fmt) {
  var f = _trim(fmt).toUpperCase();
  if (f === 'HLS' || /\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (f === 'DASH' || /\.mpd(\?|$)/i.test(url)) return 'dash';
  return 'mp4';
}

function _qualityOf(val) {
  var s = _trim(val);
  var m = s.match(/(\d{3,4})\s*p?/i);
  if (m) return m[1] + 'p';
  return s || 'auto';
}

function _fetchCaptions(id, streamId, fmt, detailPath) {
  if (!streamId) return Promise.resolve([]);
  var path = '/subject/caption?format=' + encodeURIComponent(fmt || 'MP4') +
             '&id=' + encodeURIComponent(streamId) +
             '&subjectId=' + encodeURIComponent(id);
  if (detailPath) path += '&detailPath=' + encodeURIComponent(detailPath);
  return _api(path, {
    appendHost: false,
    timeoutMs: 6000,
    headers: {
      'Referer': PLAY_ORIGIN + '/',
      'Origin': PLAY_ORIGIN
    }
  }).then(function (json) {
    var list = (json && json.data && json.data.captions) || [];
    var subs = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !c.url || !/^https?:\/\//i.test(_str(c.url))) continue;
      subs.push({
        url: _str(c.url),
        lang: _trim(c.lan || c.lang || 'und'),
        label: _trim(c.lanName || c.lan || 'Subtitle')
      });
    }
    return subs;
  }).catch(function () { return []; });
}

function _isPlaceholderStream(s) {
  var u = _str(s && s.url).toLowerCase();
  if (/macdn\.aoneroom\.com\/other\//.test(u)) return true;
  var dur = _num(s && s.duration, 0);
  var sz = parseFloat(s && s.size) || 0;
  if (dur > 0 && dur <= 30 && sz > 0 && sz < 2000000) return true;
  return false;
}

function _collectEntries(d) {
  var out = [];
  var lists = [
    { arr: (d && d.streams) || [], defFmt: 'MP4' },
    { arr: (d && d.hls) || [], defFmt: 'HLS' },
    { arr: (d && d.dash) || [], defFmt: 'DASH' }
  ];
  for (var i = 0; i < lists.length; i++) {
    var arr = lists[i].arr;
    if (!_isArr(arr)) continue;
    for (var j = 0; j < arr.length; j++) {
      var s = arr[j];
      if (!s || !s.url || !/^https?:\/\//i.test(_str(s.url))) continue;
      if (_isPlaceholderStream(s)) continue;
      out.push({
        id: _str(s.id || ''),
        url: _str(s.url),
        format: _str(s.format || lists[i].defFmt),
        res: _str(s.resolutions || s.resolution || s.quality || ''),
        size: s.size || 0,
        signCookie: _str(s.signCookie || ''),
        signHeaderKey: _str(s.signHeaderKey || '')
      });
    }
  }
  return out;
}

function _parsePlayRef(episodeUrl) {
  var raw = _trim(episodeUrl);
  if (raw.indexOf('mbr://') === 0) {
    var obj = _unpack(raw, 'mbr://');
    if (obj && obj.id) {
      return {
        id: _str(obj.id),
        detailPath: _str(obj.detailPath || ''),
        se: _num(obj.se, 0),
        ep: _num(obj.ep, 0)
      };
    }
  }
  var parsed = _parseDetailUrl(raw);
  var seM = raw.match(/[?&]se=(\d+)/i);
  var epM = raw.match(/[?&]ep=(\d+)/i);
  return {
    id: parsed.id,
    detailPath: parsed.detailPath,
    se: seM ? _num(seM[1], 0) : 0,
    ep: epM ? _num(epM[1], 0) : 0
  };
}

function _fetchPlayV1Fallback(p) {
  var playRef = p.detailPath
    ? ('https://netfilm.world/spa/videoPlayPage/movies/' + p.detailPath)
    : 'https://netfilm.world/';
  var path = '/subject/play?subjectId=' + encodeURIComponent(p.id) +
             '&se=' + p.se +
             '&ep=' + p.ep;
  if (p.detailPath) path += '&detail_path=' + encodeURIComponent(p.detailPath);
  return _api(path, {
    appendHost: false,
    headers: {
      'Referer': playRef,
      'Origin': 'https://netfilm.world'
    }
  }).then(function (json) {
    return (json && json.data) || {};
  });
}

function _containerRank(c) {
  if (c === 'mp4') return 0;
  if (c === 'hls') return 1;
  return 2;
}

function getVideoSources(episodeUrl) {
  var p = _parsePlayRef(episodeUrl);
  if (!p.id) return Promise.reject(new Error('MovieBox Redesign: missing subject id'));

  return _fetchPlayV2(p).then(function (d) {
    var entries = _collectEntries(d);
    if (entries.length) return entries;
    return _fetchPlayV1Fallback(p).then(_collectEntries);
  }, function (err) {
    return _fetchPlayV1Fallback(p).then(function (d) {
      var entries = _collectEntries(d);
      if (entries.length) return entries;
      throw err;
    });
  }).then(function (entries) {
    if (!entries || !entries.length) {
      throw new Error('MovieBox Redesign: no playable streams available');
    }
    var first = entries[0];
    return _fetchCaptions(p.id, first.id, first.format, p.detailPath).then(function (subs) {
      var seen = {}, out = [];
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (seen[e.url]) continue;
        seen[e.url] = 1;
        var container = _containerOf(e.url, e.format);
        var quality = _qualityOf(e.res);
        var sz = _formatBytes(e.size);
        var label = 'MovieBox Redesign ' + quality + ' (' + container.toUpperCase() + ')';
        if (sz) label += ' [' + sz + ']';
        var streamHeaders = {
          'User-Agent': UA,
          'Referer': CDN_REFERER
        };
        if (e.signHeaderKey && e.signCookie) {
          streamHeaders[e.signHeaderKey] = e.signCookie;
        }
        out.push({
          url: e.url,
          quality: quality,
          container: container,
          headers: streamHeaders,
          kind: 'sub',
          audioLang: 'en',
          subtitles: subs,
          label: label
        });
      }
      out.sort(function (a, b) {
        var qa = parseInt(a.quality, 10) || 0;
        var qb = parseInt(b.quality, 10) || 0;
        if (qb !== qa) return qb - qa;
        return _containerRank(a.container) - _containerRank(b.container);
      });
      return out;
    });
  });
}
