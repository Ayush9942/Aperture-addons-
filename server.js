import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ADDONS_DIR = path.resolve(ROOT_DIR, 'addons');
const SCHEMAS_DIR = path.resolve(ROOT_DIR, 'schemas');

const RAW_BASE = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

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

function loadAddons() {
  const addons = [];
  if (!fs.existsSync(ADDONS_DIR)) return addons;

  for (const entry of fs.readdirSync(ADDONS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.resolve(ADDONS_DIR, entry.name, 'manifest.json');
    if (!isInsideDir(manifestPath, ADDONS_DIR) || !fs.existsSync(manifestPath)) continue;
    try {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      const data = JSON.parse(raw);
      addons.push({
        slug: entry.name,
        relativePath: `addons/${entry.name}/manifest.json`,
        rawUrl: `${RAW_BASE}/addons/${entry.name}/manifest.json`,
        bytes: Buffer.byteLength(raw, 'utf8'),
        manifest: data,
      });
    } catch {
      // Skip malformed manifest from index rendering
    }
  }
  return addons;
}

function renderIndexHtml() {
  const addons = loadAddons();
  const cards = addons
    .map(({ relativePath, rawUrl, bytes, manifest }) => {
      const capabilities = Array.isArray(manifest.capabilities)
        ? manifest.capabilities
            .map((cap) => `<span class="chip">${escapeHtml(cap)}</span>`)
            .join('')
        : '';
      const safety =
        manifest.safetyParam?.query && manifest.safetyParam?.safeValue
          ? `${escapeHtml(manifest.safetyParam.query)}=${escapeHtml(manifest.safetyParam.safeValue)}`
          : 'Not set';
      const downloadText = manifest.supportsDirectDownload ? 'Supported' : 'Embed only (disabled)';

      return `
        <article class="card">
          <div class="card-header">
            <div>
              <h2>${escapeHtml(manifest.name || manifest.id)}</h2>
              <p class="id">${escapeHtml(manifest.id)} · v${escapeHtml(manifest.version)} · ${escapeHtml(manifest.type)}</p>
            </div>
            <span class="badge">${escapeHtml(bytes)} B</span>
          </div>
          <p class="desc">${escapeHtml(manifest.description || '')}</p>
          <dl class="meta">
            <div><dt>Base URL</dt><dd><code>${escapeHtml(manifest.baseUrl || '')}</code></dd></div>
            <div><dt>Safety param</dt><dd><code>${safety}</code></dd></div>
            <div><dt>Downloads</dt><dd>${downloadText}</dd></div>
          </dl>
          <div class="chips">${capabilities}</div>
          <div class="actions">
            <a class="btn primary" href="/${escapeHtml(relativePath)}" target="_blank" rel="noopener noreferrer">Open manifest.json</a>
            <a class="btn" href="${escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer">GitHub Raw URL</a>
          </div>
        </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aperture Addons</title>
  <meta name="description" content="Standalone declarative JSON addon manifests and schema for Aperture." />
  <style>
    :root {
      color-scheme: dark;
      --bg: #000000;
      --surface: rgba(255, 255, 255, 0.05);
      --border: rgba(255, 255, 255, 0.12);
      --text: #f5f5f7;
      --muted: #a1a1aa;
      --accent: #ffffff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 40px 20px;
    }
    main {
      max-width: 820px;
      margin: 0 auto;
    }
    header {
      margin-bottom: 28px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 2rem;
      letter-spacing: -0.02em;
    }
    header p {
      margin: 0;
      color: var(--muted);
      line-height: 1.5;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 22px;
      backdrop-filter: blur(18px);
      margin-bottom: 16px;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    h2 {
      margin: 0 0 4px;
      font-size: 1.2rem;
    }
    .id {
      margin: 0;
      color: var(--muted);
      font-size: 0.85rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .badge {
      font-size: 0.78rem;
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 4px 10px;
      white-space: nowrap;
    }
    .desc {
      color: #d4d4d8;
      line-height: 1.5;
      margin: 14px 0;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px 16px;
      margin: 14px 0;
    }
    .meta dt {
      font-size: 0.75rem;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .meta dd {
      margin: 0;
      font-size: 0.88rem;
      word-break: break-all;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #e4e4e7;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 14px 0 18px;
    }
    .chip {
      font-size: 0.75rem;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      color: #e4e4e7;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      min-height: 48px;
      padding: 0 16px;
      border-radius: 10px;
      border: 1px solid var(--border);
      color: var(--text);
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 500;
    }
    .btn.primary {
      background: var(--accent);
      color: #000;
      border-color: var(--accent);
    }
    .links {
      margin-top: 20px;
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-size: 0.9rem;
    }
    .links a {
      color: var(--muted);
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Aperture Addons</h1>
      <p>Declarative JSON addon manifests and validation schema for <code>com.aperture.app</code>.</p>
    </header>
    ${cards || '<div class="card"><p class="desc">No addon manifests found under <code>addons/</code>.</p></div>'}
    <div class="links">
      <a href="/schemas/addon-manifest.schema.json" target="_blank" rel="noopener noreferrer">Manifest JSON Schema (v1.0)</a>
      <a href="/health" target="_blank" rel="noopener noreferrer">Health Check</a>
    </div>
  </main>
</body>
</html>`;
}

function serveJsonFile(res, baseDir, relativeFile) {
  const resolved = path.resolve(baseDir, relativeFile);
  if (!isInsideDir(resolved, baseDir) || !resolved.endsWith('.json')) {
    send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
    return;
  }
  const content = fs.readFileSync(resolved, 'utf8');
  send(res, 200, 'application/json; charset=utf-8', content, {
    'Access-Control-Allow-Origin': '*',
  });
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
    send(res, 200, 'text/html; charset=utf-8', renderIndexHtml());
    return;
  }

  if (pathname === '/health') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true }));
    return;
  }

  if (pathname.startsWith('/addons/')) {
    const rel = pathname.slice('/addons/'.length);
    serveJsonFile(res, ADDONS_DIR, rel);
    return;
  }

  if (pathname.startsWith('/schemas/')) {
    const rel = pathname.slice('/schemas/'.length);
    serveJsonFile(res, SCHEMAS_DIR, rel);
    return;
  }

  send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(`Aperture Addons server running at http://${HOST}:${PORT}`);
});
