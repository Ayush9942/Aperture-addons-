import fs from 'node:fs';
import path from 'node:path';

const RAW_BASE = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main';
const ADDONS_DIR = path.resolve('addons');
const OUTPUT_FILE = path.join(ADDONS_DIR, 'index.json');

if (!fs.existsSync(ADDONS_DIR)) {
  console.error('addons/ directory not found');
  process.exit(1);
}

const PREFERRED_ORDER = ['moviebox', 'anipm', 'hdhub4u', 'multimovies', 'fourkhdhub', 'vegamovies'];

const entries = fs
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

const addons = [];
for (const entry of entries) {
  const manifestPath = path.join(ADDONS_DIR, entry.name, 'manifest.json');
  if (!fs.existsSync(manifestPath)) continue;

  const raw = fs.readFileSync(manifestPath, 'utf8');
  const data = JSON.parse(raw);
  const relativePath = `addons/${entry.name}/manifest.json`;

  const providers = Array.isArray(data.providers) ? data.providers : [];
  const types = [...new Set(providers.flatMap((p) => (Array.isArray(p.types) ? p.types : [])))];
  const languages = [...new Set(providers.flatMap((p) => (Array.isArray(p.languages) ? p.languages : [])))];

  addons.push({
    slug: entry.name,
    id: data.id,
    name: data.name,
    version: data.version || '1.0.0',
    description: data.description || '',
    type: data.type,
    ecosystem: data.ecosystem || 'aperture',
    baseUrl: data.baseUrl,
    logoUrl: data.logoUrl || '',
    providersCount: providers.length,
    types,
    languages,
    capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
    safetyParam: data.safetyParam || null,
    skipTimings: data.skipTimings || null,
    supportsDirectDownload: Boolean(data.supportsDirectDownload),
    manifestPath: relativePath,
    rawUrl: `${RAW_BASE}/${relativePath}`,
    bytes: Buffer.byteLength(raw, 'utf8'),
  });
}

const registry = {
  generatedAt: new Date().toISOString().slice(0, 10),
  count: addons.length,
  addons,
};

fs.writeFileSync(OUTPUT_FILE, JSON.stringify(registry, null, 2) + '\n', 'utf8');
console.log(`Generated addons/index.json (${addons.length} addon${addons.length === 1 ? '' : 's'})`);
