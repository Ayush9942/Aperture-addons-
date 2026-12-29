import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const INDEX_FILE = path.resolve(ROOT_DIR, 'index.html');
const REPO_FILE = path.resolve(ROOT_DIR, 'repo.json');
const ADDONS_DIR = path.resolve(ROOT_DIR, 'addons');
const SCHEMAS_DIR = path.resolve(ROOT_DIR, 'schemas');

const RAW_BASE = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main';

function send(res, status, contentType, body, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  });
  res.end(body);
}

function isInsideDir(resolvedPath, baseDir) {
  return resolvedPath === baseDir || resolvedPath.startsWith(baseDir + path.sep);
}

const PREFERRED_ORDER = ['hicine', 'moviebox', 'moviebox-redesign', 'anipm-redesign', 'atsu', 'mangadex-api', 'asurascans', 'weebcentral', 'vortexscans', 'novelbuddy', 'toonplay', 'animerulz', 'reanime', 'aniyan', 'matchdekho', 'hdhub4u', 'multimovies', 'fourkhdhub', 'vegamovies'];

function loadAddons() {
  const addons = [];
  if (!fs.existsSync(ADDONS_DIR)) return addons;

  const dirs = fs
    .readdirSync(ADDONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => {
      const ia = PREFERRED_ORDER.indexOf(a.name);
      const ib = PREFERRED_ORDER.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });

  for (const entry of dirs) {
    const manifestPath = path.resolve(ADDONS_DIR, entry.name, 'manifest.json');
    if (!isInsideDir(manifestPath, ADDONS_DIR) || !fs.existsSync(manifestPath)) continue;
    try {
      const rawJson = fs.readFileSync(manifestPath, 'utf8');
      const manifest = JSON.parse(rawJson);
      addons.push({
        slug: entry.name,
        relativePath: `addons/${entry.name}/manifest.json`,
        rawUrl: `${RAW_BASE}/addons/${entry.name}/manifest.json`,
        bytes: Buffer.byteLength(rawJson, 'utf8'),
        rawJson,
        manifest,
      });
    } catch {
      // Skip malformed manifests
    }
  }
  return addons;
}

const ASSET_TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

function serveAddonFile(res, baseDir, relativeFile, download = false) {
  const resolved = path.resolve(baseDir, relativeFile);
  const ext = path.extname(resolved).toLowerCase();
  const contentType = ASSET_TYPES[ext];
  if (!isInsideDir(resolved, baseDir) || !contentType) {
    send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
    return;
  }
  const content = fs.readFileSync(resolved);
  const headers = { 'Access-Control-Allow-Origin': '*' };
  if (download) {
    headers['Content-Disposition'] = `attachment; filename="${path.basename(resolved)}"`;
  }
  send(res, 200, contentType, content, headers);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'application/json; charset=utf-8', JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch {
    send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ error: 'Invalid request URL' }));
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    if (!fs.existsSync(INDEX_FILE)) {
      send(res, 404, 'text/plain; charset=utf-8', 'Not found');
      return;
    }
    send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(INDEX_FILE, 'utf8'));
    return;
  }

  const repoRoutes = {
    '/repo.json': { file: REPO_FILE, name: 'aperture-addons-repo.json' },
    '/download/repo.json': { file: REPO_FILE, name: 'aperture-addons-repo.json', dl: true },
    '/repo-movies.json': { file: path.resolve('repo-movies.json'), name: 'aperture-movies-repo.json' },
    '/download/repo-movies.json': { file: path.resolve('repo-movies.json'), name: 'aperture-movies-repo.json', dl: true },
    '/repo-anime.json': { file: path.resolve('repo-anime.json'), name: 'aperture-anime-repo.json' },
    '/download/repo-anime.json': { file: path.resolve('repo-anime.json'), name: 'aperture-anime-repo.json', dl: true },
    '/repo-manga.json': { file: path.resolve('repo-manga.json'), name: 'aperture-manga-repo.json' },
    '/download/repo-manga.json': { file: path.resolve('repo-manga.json'), name: 'aperture-manga-repo.json', dl: true },
    '/repo-novels.json': { file: path.resolve('repo-novels.json'), name: 'aperture-novels-repo.json' },
    '/download/repo-novels.json': { file: path.resolve('repo-novels.json'), name: 'aperture-novels-repo.json', dl: true },
  };
  if (repoRoutes[pathname]) {
    const target = repoRoutes[pathname];
    if (!fs.existsSync(target.file)) {
      send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
      return;
    }
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (target.dl) {
      headers['Content-Disposition'] = `attachment; filename="${target.name}"`;
    }
    send(res, 200, 'application/json; charset=utf-8', fs.readFileSync(target.file), headers);
    return;
  }

  if (pathname === '/api/addons') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(loadAddons()), {
      'Access-Control-Allow-Origin': '*',
    });
    return;
  }

  if (pathname === '/health') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true }));
    return;
  }

  if (pathname.startsWith('/download/addons/')) {
    const rel = pathname.slice('/download/addons/'.length);
    serveAddonFile(res, ADDONS_DIR, rel, true);
    return;
  }

  if (pathname.startsWith('/addons/')) {
    const rel = pathname.slice('/addons/'.length);
    serveAddonFile(res, ADDONS_DIR, rel, false);
    return;
  }

  if (pathname.startsWith('/schemas/')) {
    const rel = pathname.slice('/schemas/'.length);
    serveAddonFile(res, SCHEMAS_DIR, rel, false);
    return;
  }

  send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(`Aperture Addons server running at http://${HOST}:${PORT}`);
});
// commit test marker
