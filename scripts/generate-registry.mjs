import fs from 'node:fs';
import path from 'node:path';

const RAW_BASE = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main';
const ADDONS_DIR = path.resolve('addons');
const OUTPUT_FILE = path.join(ADDONS_DIR, 'index.json');

if (!fs.existsSync(ADDONS_DIR)) {
  console.error('addons/ directory not found');
  process.exit(1);
}

const PREFERRED_ORDER = ['hicine', 'moviebox', 'moviebox-redesign', 'anipm-redesign', 'anipm', 'hdhub4u', 'multimovies', 'fourkhdhub', 'vegamovies'];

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

  const providerUrl =
    providers.length === 1 && providers[0].url ? providers[0].url : null;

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
    manifestUrl: `${RAW_BASE}/${relativePath}`,
    providerUrl,
    rawUrl: `${RAW_BASE}/${relativePath}`,
    bytes: Buffer.byteLength(raw, 'utf8'),
  });
}

const REPO_FILE = path.resolve('repo.json');
const REPO_RAW_URL = `${RAW_BASE}/repo.json`;

const registry = {
  generatedAt: new Date().toISOString().slice(0, 10),
  count: addons.length,
  addons,
};

const REPO_EXCLUDED = new Set(['moviebox']);
const repoAddons = addons.filter((addon) => !REPO_EXCLUDED.has(addon.slug));

const repo = {
  id: 'com.aperture.addons.official',
  name: 'Aperture Official Addons Repo',
  description: 'All-in-one repository feed for Aperture on Android. Add this single URL to browse and download any addon.',
  version: '1.0',
  manifestVersion: 1,
  url: REPO_RAW_URL,
  website: 'https://github.com/Ayush9942/Aperture-addons-',
  generatedAt: registry.generatedAt,
  count: repoAddons.length,
  addons: repoAddons.map((addon) => {
    const manifestFullPath = path.resolve(addon.manifestPath);
    const data = JSON.parse(fs.readFileSync(manifestFullPath, 'utf8'));
    const providerScriptUrl =
      Array.isArray(data.providers) && data.providers.length === 1 && data.providers[0].url
        ? data.providers[0].url
        : null;
    return {
      slug: addon.slug,
      id: addon.id,
      name: addon.name,
      version: addon.version,
      description: addon.description,
      type: addon.type,
      ecosystem: addon.ecosystem,
      logoUrl: addon.logoUrl,
      manifestUrl: addon.rawUrl,
      providerUrl: providerScriptUrl,
      types: addon.types,
      languages: addon.languages,
      capabilities: addon.capabilities,
      supportsDirectDownload: addon.supportsDirectDownload,
      safetyParam: addon.safetyParam,
      skipTimings: addon.skipTimings,
      bytes: addon.bytes,
    };
  }),
};

fs.writeFileSync(OUTPUT_FILE, JSON.stringify(registry, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_FILE, JSON.stringify(repo, null, 2) + '\n', 'utf8');
console.log(`Generated addons/index.json and repo.json (${addons.length} addon${addons.length === 1 ? '' : 's'})`);
