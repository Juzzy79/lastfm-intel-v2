// juzzy79 Last.fm — Live Sync Engine (v2 Overhaul)
// Backfills scrobbles since snapshot into IndexedDB, tracks album delta,
// and dynamically recomputes PC leaderboards + Pattern Intel on sync.

const INTEL_DB_NAME = 'juzzy79_intel';
const INTEL_DB_VERSION = 1;
const STORE_DELTA = 'scrobble_delta';
const STORE_META = 'meta';

let _intelDB = null;
let _knownTs = null;
let _artistIdxMap = null;
let _trackIdxMap = null;
let _albumDeltaCounts = {}; // "album|||artist" -> count

function openIntelDB() {
  if (_intelDB) return Promise.resolve(_intelDB);
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(INTEL_DB_NAME, INTEL_DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_DELTA)) db.createObjectStore(STORE_DELTA, { keyPath: 'uts' });
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
      };
      req.onsuccess = (e) => { _intelDB = e.target.result; resolve(_intelDB); };
      req.onerror = (e) => reject(e.target.error);
    } catch (err) {
      reject(err);
    }
  });
}

function idbGetAllDelta() {
  return openIntelDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DELTA, 'readonly');
    const req = tx.objectStore(STORE_DELTA).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  })).catch(() => []);
}

function idbPutDelta(records) {
  if (!records.length) return Promise.resolve();
  return openIntelDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DELTA, 'readwrite');
    const store = tx.objectStore(STORE_DELTA);
    records.forEach(r => store.put(r));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  })).catch(() => {});
}

function idbSetMeta(key, value) {
  return openIntelDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  })).catch(() => {});
}

function buildLookupMaps() {
  if (_knownTs && _artistIdxMap && _trackIdxMap) return;
  _knownTs = new Set();
  for (let i = 0; i < SCROBBLES.length; i++) _knownTs.add(SCROBBLES[i][2]);
  _artistIdxMap = {};
  for (let i = 0; i < ARTISTS.length; i++) _artistIdxMap[ARTISTS[i]] = i;
  _trackIdxMap = {};
  for (let i = 0; i < TRACKS.length; i++) _trackIdxMap[TRACKS[i][0] + '|||' + TRACKS[i][1]] = i;
}

function resolveArtist(name) {
  if (_artistIdxMap[name] !== undefined) return _artistIdxMap[name];
  const idx = ARTISTS.length;
  ARTISTS.push(name);
  _artistIdxMap[name] = idx;
  return idx;
}

function resolveTrack(artist, track) {
  const key = artist + '|||' + track;
  if (_trackIdxMap[key] !== undefined) return _trackIdxMap[key];
  const idx = TRACKS.length;
  TRACKS.push([artist, track]);
  _trackIdxMap[key] = idx;
  return idx;
}

function insertScrobbleSorted(aIdx, tIdx, uts) {
  const row = [aIdx, tIdx, uts];
  const n = SCROBBLES.length;
  if (n === 0 || uts >= SCROBBLES[n - 1][2]) { SCROBBLES.push(row); return; }
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (SCROBBLES[mid][2] < uts) lo = mid + 1; else hi = mid; }
  SCROBBLES.splice(lo, 0, row);
}

function ingestRawTracks(raw) {
  buildLookupMaps();
  const added = [];
  for (const r of raw) {
    if (!r.uts || _knownTs.has(r.uts)) continue;
    const aIdx = resolveArtist(r.artist);
    const tIdx = resolveTrack(r.artist, r.track);
    insertScrobbleSorted(aIdx, tIdx, r.uts);
    _knownTs.add(r.uts);
    if (r.album && r.artist) {
      const albKey = r.album + '|||' + r.artist;
      _albumDeltaCounts[albKey] = (_albumDeltaCounts[albKey] || 0) + 1;
    }
    added.push({ uts: r.uts, artist: r.artist, track: r.track, album: r.album || '' });
  }
  if (added.length > 0) {
    recomputeAllTimeLeaderboards();
  }
  return added;
}

// Recompute PC.top_artists, PC.top_tracks, PC.top_albums, and hero counters from live SCROBBLES
function recomputeAllTimeLeaderboards() {
  if (typeof PC === 'undefined') return;
  // Only recompute full top_artists / top_tracks when full history (>50k) is present in memory,
  // otherwise apply delta increments onto precomputed PC arrays.
  if (SCROBBLES.length >= 50000) {
    const artCounts = {};
    const trkCounts = {};
    const hrCounts = Array(24).fill(0);
    for (let i = 0; i < SCROBBLES.length; i++) {
      const s = SCROBBLES[i];
      artCounts[s[0]] = (artCounts[s[0]] || 0) + 1;
      trkCounts[s[1]] = (trkCounts[s[1]] || 0) + 1;
      hrCounts[new Date(s[2] * 1000).getHours()]++;
    }
    PC.hourly = hrCounts;
    PC.top_artists = Object.entries(artCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50)
      .map(([aid, count]) => ({ artist: ARTISTS[parseInt(aid)], count }));
    PC.top_tracks = Object.entries(trkCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50)
      .map(([tid, count]) => {
        const t = TRACKS[parseInt(tid)] || ['', ''];
        return { artist: t[0], track: t[1], count };
      });
  }
  // Merge album delta into PC.top_albums
  if (PC.top_albums && Object.keys(_albumDeltaCounts).length > 0) {
    if (!PC._baseTopAlbums) {
      PC._baseTopAlbums = PC.top_albums.map(a => ({ ...a }));
    }
    const albMap = {};
    PC._baseTopAlbums.forEach(a => { albMap[a.album + '|||' + a.artist] = a.count; });
    Object.entries(_albumDeltaCounts).forEach(([k, c]) => {
      albMap[k] = (albMap[k] || 0) + c;
    });
    PC.top_albums = Object.entries(albMap)
      .map(([k, count]) => {
        const [album, artist] = k.split('|||');
        return { album, artist, count };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 50);
  }
}

function lfmRecentPage(fromTs, page, limit) {
  const url = `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${USERNAME}` +
    `&api_key=${API_KEY}&format=json&limit=${limit}&page=${page}&from=${fromTs}`;
  return fetch(url).then(r => r.json());
}

function parseLfmTracks(data) {
  let tracks = data?.recenttracks?.track || [];
  if (!Array.isArray(tracks)) tracks = [tracks];
  const out = [];
  for (const t of tracks) {
    if (t['@attr']?.nowplaying) continue;
    const uts = parseInt(t.date?.uts || '0');
    if (!uts) continue;
    out.push({ uts, artist: t.artist?.['#text'] || '', track: t.name || '', album: t.album?.['#text'] || '' });
  }
  return out;
}

async function loadPersistedDelta() {
  try {
    const delta = await idbGetAllDelta();
    if (delta.length) {
      const added = ingestRawTracks(delta);
      console.log(`[Sync] Replayed ${added.length} persisted scrobbles from IndexedDB.`);
    }
    return delta.length;
  } catch (e) {
    console.warn('[Sync] IndexedDB replay failed:', e);
    return 0;
  }
}

function latestKnownTs() {
  let max = 0;
  for (let i = SCROBBLES.length - 1; i >= 0 && i > SCROBBLES.length - 50; i--) {
    if (SCROBBLES[i][2] > max) max = SCROBBLES[i][2];
  }
  if (SCROBBLES.length) max = Math.max(max, SCROBBLES[SCROBBLES.length - 1][2]);
  return max;
}

async function syncScrobbles(progress) {
  const log = (stage, info) => { try { progress && progress(stage, info); } catch (e) {} };
  buildLookupMaps();
  await loadPersistedDelta();

  const from = latestKnownTs() + 1;
  const limit = 200;
  log('checking', { from });

  let firstPage;
  try {
    firstPage = await lfmRecentPage(from, 1, limit);
  } catch (e) {
    log('error', { message: 'network' });
    return { added: 0, error: 'network' };
  }

  const total = parseInt(firstPage?.recenttracks?.['@attr']?.total || '0');
  const totalPages = parseInt(firstPage?.recenttracks?.['@attr']?.totalPages || '1');
  if (total === 0) { log('uptodate', {}); return { added: 0, total: 0 }; }

  const MAX_PAGES = 60;
  const pages = Math.min(totalPages, MAX_PAGES);
  log('found', { total, pages });

  const collected = parseLfmTracks(firstPage);
  for (let p = 2; p <= pages; p++) {
    log('fetching', { page: p, pages });
    try {
      const data = await lfmRecentPage(from, p, limit);
      collected.push(...parseLfmTracks(data));
    } catch (e) { console.warn('[Sync] page', p, 'failed', e); }
    await new Promise(r => setTimeout(r, 120));
  }

  collected.sort((a, b) => a.uts - b.uts);
  const added = ingestRawTracks(collected);

  if (added.length) {
    try { await idbPutDelta(added); await idbSetMeta('lastSyncTs', Date.now()); } catch (e) {}
  }

  log('done', { added: added.length, total });
  return { added: added.length, total };
}

function persistLiveIngest(rawTracks) {
  const added = ingestRawTracks(rawTracks);
  if (added.length) idbPutDelta(added).catch(() => {});
  return added.length;
}
