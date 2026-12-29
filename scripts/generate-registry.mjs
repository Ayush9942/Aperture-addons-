import fs from 'node:fs';
import path from 'node:path';

const RAW_BASE = 'https://raw.githubusercontent.com/Ayush9942/Aperture-addons-/main';
const ADDONS_DIR = path.resolve('addons');
const OUTPUT_FILE = path.join(ADDONS_DIR, 'index.json');

if (!fs.existsSync(ADDONS_DIR)) {
  console.error('addons/ directory not found');
  process.exit(1);
}

const PREFERRED_ORDER = ['hicine', 'moviebox', 'moviebox-redesign', 'anipm-redesign', 'atsu', 'mangadex-api', 'asurascans', 'weebcentral', 'vortexscans', 'novelbuddy', 'toonplay', 'animerulz', 'reanime', 'aniyan', 'matchdekho', 'hdhub4u', 'multimovies', 'fourkhdhub', 'vegamovies'];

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
  const topTypes = Array.isArray(data.types) ? data.types : [];
  const types = [...new Set([...topTypes, ...providers.flatMap((p) => (Array.isArray(p.types) ? p.types : []))])];
  const catalogs = Array.isArray(data.catalogs) ? data.catalogs : null;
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
    ...(data.contentType ? { contentType: data.contentType } : {}),
    ...(catalogs ? { catalogs } : {}),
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
const REPO_MOVIES_FILE = path.resolve('repo-movies.json');
const REPO_ANIME_FILE = path.resolve('repo-anime.json');
const REPO_RAW_URL = `${RAW_BASE}/repo.json`;
const REPO_MOVIES_RAW_URL = `${RAW_BASE}/repo-movies.json`;
const REPO_ANIME_RAW_URL = `${RAW_BASE}/repo-anime.json`;

const registry = {
  generatedAt: new Date().toISOString().slice(0, 10),
  count: addons.length,
  addons,
};

const REPO_EXCLUDED = new Set(['moviebox']);
const repoAddons = addons.filter((addon) => !REPO_EXCLUDED.has(addon.slug));
const movieRepoAddons = repoAddons.filter(
  (addon) =>
    !addon.types.includes('anime') &&
    !addon.types.includes('sports') &&
    !addon.types.includes('manga') &&
    !addon.types.includes('novel')
);
const animeRepoAddons = repoAddons.filter((addon) => addon.types.includes('anime'));

function mapRepoEntry(addon) {
  const manifestFullPath = path.resolve(addon.manifestPath);
  const data = JSON.parse(fs.readFileSync(manifestFullPath, 'utf8'));
  const firstProvider = Array.isArray(data.providers) && data.providers.length === 1 ? data.providers[0] : null;
  const providerScriptUrl = firstProvider && firstProvider.url ? firstProvider.url : null;
  const entry = {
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
  if (addon.contentType) entry.contentType = addon.contentType;
  if (addon.catalogs) entry.catalogs = addon.catalogs;
  if (firstProvider && firstProvider.format) entry.format = firstProvider.format;
  if (firstProvider && firstProvider.scriptFormat) entry.scriptFormat = firstProvider.scriptFormat;
  return entry;
}

function buildRepoFeed({ id, name, description, url, list }) {
  return {
    id,
    name,
    description,
    version: '1.0',
    manifestVersion: 1,
    url,
    website: 'https://github.com/Ayush9942/Aperture-addons-',
    generatedAt: registry.generatedAt,
    count: list.length,
    addons: list.map(mapRepoEntry),
  };
}

const repo = buildRepoFeed({
  id: 'com.aperture.addons.official',
  name: 'Aperture Official Addons Repo',
  description: 'All-in-one repository feed for Aperture on Android. Add this single URL to browse and download any addon.',
  url: REPO_RAW_URL,
  list: repoAddons,
});

const repoMovies = buildRepoFeed({
  id: 'com.aperture.addons.movies',
  name: 'Aperture Movies & Series Repo',
  description: 'Movies and web series repository feed for Aperture on Android (no anime-only providers).',
  url: REPO_MOVIES_RAW_URL,
  list: movieRepoAddons,
});

const repoAnime = buildRepoFeed({
  id: 'com.aperture.addons.anime',
  name: 'Aperture Anime Repo',
  description: 'Anime repository feed for Aperture on Android.',
  url: REPO_ANIME_RAW_URL,
  list: animeRepoAddons,
});

const mangaRepoAddons = repoAddons.filter((addon) => addon.types.includes('manga'));
const REPO_MANGA_FILE = path.resolve('repo-manga.json');
const REPO_MANGA_RAW_URL = `${RAW_BASE}/repo-manga.json`;

const repoManga = buildRepoFeed({
  id: 'com.aperture.addons.manga',
  name: 'Aperture Manga Repo',
  description: 'Manga and comics repository feed for Aperture on Android.',
  url: REPO_MANGA_RAW_URL,
  list: mangaRepoAddons,
});

const novelRepoAddons = repoAddons.filter((addon) => addon.types.includes('novel'));
const REPO_NOVELS_FILE = path.resolve('repo-novels.json');
const REPO_NOVELS_RAW_URL = `${RAW_BASE}/repo-novels.json`;

const repoNovels = buildRepoFeed({
  id: 'com.aperture.addons.novels',
  name: 'Aperture Novels Repo',
  description: 'Web novels and light novels repository feed for Aperture on Android.',
  url: REPO_NOVELS_RAW_URL,
  list: novelRepoAddons,
});

fs.writeFileSync(OUTPUT_FILE, JSON.stringify(registry, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_FILE, JSON.stringify(repo, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_MOVIES_FILE, JSON.stringify(repoMovies, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_ANIME_FILE, JSON.stringify(repoAnime, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_MANGA_FILE, JSON.stringify(repoManga, null, 2) + '\n', 'utf8');
fs.writeFileSync(REPO_NOVELS_FILE, JSON.stringify(repoNovels, null, 2) + '\n', 'utf8');
console.log(`Generated addons/index.json, repo.json (${repoAddons.length}), repo-movies.json (${movieRepoAddons.length}), repo-anime.json (${animeRepoAddons.length}), repo-manga.json (${mangaRepoAddons.length}), repo-novels.json (${novelRepoAddons.length})`);

