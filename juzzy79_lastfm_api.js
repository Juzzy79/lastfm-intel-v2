// juzzy79 Last.fm — API & Sync
// All external communication and live-state logic

// --- 1. Auto-Refresh Timer ---

let _countdownTimer = null;
let _countdownSecs = 120;
let _spotifyAccessToken = null;

// Spotify Client ID - users should replace with their own or configure via UI
let _spotifyClientId = null;
let _spotifyClientSecret = null;

async function getSpotifyToken() {
  // v2 Fix: Route through PKCE user token first if logged in (no clientSecret needed!)
  if (typeof getUserToken === 'function') {
    try {
      const pkceToken = await getUserToken();
      if (pkceToken) return pkceToken;
    } catch (e) {}
  }
  // Load from config if not already loaded
  if (!_spotifyClientId) {
    const config = loadSpotifyConfig();
    if (config) {
      _spotifyClientId = config.clientId;
      _spotifyClientSecret = config.clientSecret;
    }
  }
  
  if (_spotifyAccessToken) return _spotifyAccessToken;
  if (!_spotifyClientId || !_spotifyClientSecret) return null;
  
  try {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + btoa(_spotifyClientId + ':' + _spotifyClientSecret)
      },
      body: 'grant_type=client_credentials'
    });
    const data = await response.json();
    _spotifyAccessToken = data.access_token;
    return _spotifyAccessToken;
  } catch(e) {
    console.warn('Spotify auth error:', e);
    return null;
  }
}

async function searchSpotify(artist, track) {
  const token = await getSpotifyToken();
  if (!token) return null;
  
  try {
    const query = encodeURIComponent(`track:"${track}" artist:"${artist}"`);
    const response = await fetch(`https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    const data = await response.json();
    if (data.tracks?.items?.length) {
      const t = data.tracks.items[0];
      return {
        name: t.name,
        artist: t.artists[0].name,
        album: t.album.name,
        albumArt: t.album.images[0]?.url,
        albumId: t.album.id,
        spotifyUrl: t.external_urls?.spotify,
        uri: t.uri
      };
    }
  } catch(e) {
    console.warn('Spotify search error:', e);
  }
  return null;
}

async function searchSpotifyAlbum(artist, album) {
  const token = await getSpotifyToken();
  if (!token) return null;
  
  try {
    const query = encodeURIComponent(`album:"${album}" artist:"${artist}"`);
    const response = await fetch(`https://api.spotify.com/v1/search?q=${query}&type=album&limit=1`, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    const data = await response.json();
    if (data.albums?.items?.length) {
      const a = data.albums.items[0];
      return {
        name: a.name,
        artist: a.artists[0].name,
        albumArt: a.images[0]?.url,
        albumId: a.id,
        spotifyUrl: a.external_urls?.spotify,
        releaseDate: a.release_date
      };
    }
  } catch(e) {
    console.warn('Spotify album search error:', e);
  }
  return null;
}

// --- Spotify Audio Features Cache ---

const SPOTIFY_FEATURES_KEY = 'spotify_features_cache_v2';
const FEATURES_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

function getFeaturesCache() {
  try { return JSON.parse(localStorage.getItem(SPOTIFY_FEATURES_KEY)) || {}; } catch(e) { return {}; }
}

function saveFeaturesCache(cache) {
  try { localStorage.setItem(SPOTIFY_FEATURES_KEY, JSON.stringify(cache)); } catch(e) { console.warn('localStorage full, clearing old cache'); clearOldFeatures(); }
}

function clearOldFeatures() {
  const cache = getFeaturesCache();
  const now = Date.now();
  Object.keys(cache).forEach(key => {
    if (now - cache[key].fetchedAt > FEATURES_CACHE_TTL / 2) delete cache[key];
  });
  saveFeaturesCache(cache);
}

function getFeatureKey(artist, track) { return `${artist.toLowerCase()}:${track.toLowerCase()}`; }

function getCachedFeatures(artist, track) {
  const cache = getFeaturesCache();
  const key = getFeatureKey(artist, track);
  const entry = cache[key];
  if (entry && (Date.now() - entry.fetchedAt < FEATURES_CACHE_TTL)) {
    return entry;
  }
  return null;
}

async function fetchBatchSpotifyFeatures(tracks) {
  const token = await getSpotifyToken();
  if (!token) return {};

  const results = {};
  const batchSize = 50;
  
  for (let i = 0; i < tracks.length; i += batchSize) {
    const batch = tracks.slice(i, i + batchSize);
    const uris = batch.map(t => t.uri).filter(Boolean);
    if (!uris.length) continue;

    try {
      const response = await fetch(`https://api.spotify.com/v1/audio-features?ids=${uris.join(',')}`, {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      const data = await response.json();
      if (data.audio_features) {
        data.audio_features.forEach((feature, idx) => {
          if (feature && batch[idx]) {
            const key = getFeatureKey(batch[idx].artist, batch[idx].track);
            results[key] = {
              bpm: Math.round(feature.tempo),
              valence: feature.valence,
              energy: feature.energy,
              acousticness: feature.acousticness,
              danceability: feature.danceability,
              fetchedAt: Date.now()
            };
          }
        });
      }
    } catch(e) {
      console.warn('Spotify batch features error:', e);
    }
  }

  if (Object.keys(results).length) {
    const cache = getFeaturesCache();
    Object.assign(cache, results);
    saveFeaturesCache(cache);
  }

  return results;
}

async function getOrFetchFeatures(artist, track) {
  const cached = getCachedFeatures(artist, track);
  if (cached) return cached;

  const searchResult = await searchSpotify(artist, track);
  if (!searchResult || !searchResult.uri) return null;

  const batchResults = await fetchBatchSpotifyFeatures([{ ...searchResult, artist, track }]);
  return batchResults[getFeatureKey(artist, track)] || null;
}

async function fetchFeaturesForRecentTracks(count = 500) {
  const cache = getFeaturesCache();
  const recentTracks = new Set();

  // Scan only last `count` scrobbles
  const startIdx = Math.max(0, SCROBBLES.length - count);
  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const artist = ARTISTS[s[0]];
    const track = TRACKS[s[1]]?.[1];
    if (artist && track) {
      const key = getFeatureKey(artist, track);
      if (!cache[key]) {
        recentTracks.add(JSON.stringify({ artist, track }));
      }
    }
  }

  if (recentTracks.size === 0) return cache;

  const tracksToFetch = Array.from(recentTracks).slice(0, 50).map(s => JSON.parse(s));
  
  // Sequential search to avoid overwhelming the API
  for (const t of tracksToFetch) {
    const cached = getCachedFeatures(t.artist, t.track);
    if (cached) continue;
    const result = await searchSpotify(t.artist, t.track);
    if (result && result.uri) {
      await fetchBatchSpotifyFeatures([{ ...result, artist: t.artist, track: t.track }]);
    }
    // Small delay to avoid rate limiting
    await new Promise(r => setTimeout(r, 100));
  }

  return getFeaturesCache();
}

function startCountdown() {
  if (_countdownTimer) clearInterval(_countdownTimer);
  _countdownSecs = 120;
  _countdownTimer = setInterval(() => {
    _countdownSecs--;
    const el = document.getElementById('refresh-countdown');
    if (el) el.textContent = `auto in ${Math.floor(_countdownSecs/60)}:${String(_countdownSecs%60).padStart(2,'0')}`;
    if (_countdownSecs <= 0) { _countdownSecs = 120; loadRecent(); }
  }, 1000);
}

function resetCountdown() {
  _countdownSecs = 120;
  const el = document.getElementById('refresh-countdown');
  if (el) el.textContent = `auto in 2:00`;
}

// --- 2. Live API Calls ---

async function refreshLiveHeroStats() {
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=user.getinfo&user=${USERNAME}&api_key=${API_KEY}&format=json`;
    const res = await fetch(url);
    const data = await res.json();
    if (data?.user) {
      const u = data.user;
      const fmt = n => parseInt(n).toLocaleString();
      if (document.getElementById('hero-total-scrobbles')) document.getElementById('hero-total-scrobbles').textContent = fmt(u.playcount);
      if (document.getElementById('hero-total-artists')) document.getElementById('hero-total-artists').textContent = fmt(u.artist_count);
      if (document.getElementById('hero-total-tracks')) document.getElementById('hero-total-tracks').textContent = fmt(u.track_count);
      if (document.getElementById('hero-total-albums')) document.getElementById('hero-total-albums').textContent = fmt(u.album_count);
    }
  } catch(e) { console.warn('refreshLiveHeroStats error:', e); }
}

async function fetchLiveStats(artistName, trackName) {
  const enc = s => encodeURIComponent(s);
  const base = `https://ws.audioscrobbler.com/2.0/?api_key=${API_KEY}&username=${USERNAME}&format=json`;
  try {
    const [tR, aR] = await Promise.all([
      fetch(`https://ws.audioscrobbler.com/2.0/?api_key=${API_KEY}&username=${USERNAME}&format=json&method=track.getInfo&artist=${enc(artistName)}&track=${enc(trackName)}`),
      fetch(`https://ws.audioscrobbler.com/2.0/?api_key=${API_KEY}&username=${USERNAME}&format=json&method=artist.getInfo&artist=${enc(artistName)}`)
    ]);
    const [tD, aD] = await Promise.all([tR.json(), aR.json()]);
    const fmt = n => parseInt(n || 0).toLocaleString('en-AU');

    const liveT = parseInt(tD?.track?.userplaycount || 0);
    if (liveT > 0) {
      const el1 = document.getElementById('lp-plays-val');
      const el2 = document.getElementById('lp-ghost-count');
      if (el1) el1.textContent = fmt(liveT);
      if (el2) el2.textContent = fmt(liveT);
    }

    const liveA = parseInt(aD?.artist?.stats?.userplaycount || 0);
    if (liveA > 0) {
      document.getElementById('lp-artist-plays-val').textContent = fmt(liveA);
      const aKey = artistName.toLowerCase();
      if (!window.LIVE_STATS_OVERLAY) window.LIVE_STATS_OVERLAY = { artists: {} };
      window.LIVE_STATS_OVERLAY.artists[aKey] = liveA;
    }
  } catch(e) { console.warn('fetchLiveStats fail:', e); }
}

async function refreshLiveMomentum() {
  console.log('[Momentum] Starting refresh. PC.momentum exists:', !!PC.momentum, 'length:', PC.momentum?.length);
  try {
    const base = `https://ws.audioscrobbler.com/2.0/?user=${USERNAME}&api_key=${API_KEY}&format=json&method=user.gettopartists&limit=20`;
    const [r1, r6] = await Promise.all([fetch(base + '&period=1month'), fetch(base + '&period=6month')]);
    const [d1, d6] = await Promise.all([r1.json(), r6.json()]);
    const recent = d1?.topartists?.artist || [];
    console.log('[Momentum] API response - recent count:', recent.length);
    if (!recent.length) {
      throw new Error('Empty API response');
    }

    const sixmo = d6?.topartists?.artist || [];
    const sixMap = {};
    sixmo.forEach(a => sixMap[a.name.toLowerCase()] = parseInt(a.playcount || 0));

    const mItems = recent.map(a => {
      const name = a.name, r = parseInt(a.playcount || 0), p = sixMap[name.toLowerCase()] || 0;
      let ch = p === 0 ? 999 : Math.round(((r - (p/6)) / (p/6)) * 100);
      return { artist: name, recent: r, prior: Math.round(p/6), change: Math.max(-999, Math.min(999, ch)) };
    });

    // Update LIVE_STATS_OVERLAY for milestone tracking
    if (!window.LIVE_STATS_OVERLAY) window.LIVE_STATS_OVERLAY = { artists: {} };
    mItems.forEach(m => {
      window.LIVE_STATS_OVERLAY.artists[m.artist.toLowerCase()] = m.recent;
    });

    const prev = getMomentumHistory()[0];
    saveMomentumSnapshot(mItems);
    console.log('[Momentum] Rendering', mItems.length, 'items from API');
    renderMomentumUI(mItems, prev);
  } catch(e) {
    console.warn('[Momentum] Error:', e.message);
    // Fallback to precomputed momentum data
    if (PC.momentum && PC.momentum.length) {
      const mItems = PC.momentum.map(m => ({ artist: m.artist, recent: m.recent, prior: m.prior, change: m.change }));
      const prev = getMomentumHistory()[0];
      saveMomentumSnapshot(mItems);
      console.log('[Momentum] Rendering', mItems.length, 'items from fallback');
      renderMomentumUI(mItems, prev);
    } else {
      console.warn('[Momentum] No fallback data available');
      renderMomentumUI([], null);
    }
  }
}

// --- 3. Recent Tracks ---

function renderRecentTracks(tracks) {
  const listEl = document.getElementById('recent-list');
  if (!listEl) return;
  const trackList = Array.isArray(tracks) ? tracks : [tracks];
  if (!trackList.length) {
    listEl.innerHTML = '<div class="loading">No recent tracks.</div>';
    return;
  }
  let html = `<div class="recent-header">
    <div>#</div><div>Track</div><div>Artist</div><div style="text-align:right">Time</div>
  </div>`;
  html += trackList.map((t, i) => {
    const isNP = !!t['@attr']?.nowplaying;
    const time = isNP ? 'Now Playing' : (t.date?.['#text'] || 'Just now');
    const artist = t.artist['#text'];
    const name = t.name;
    const color = isNP ? 'color:var(--red)' : '';
    return `<div class="recent-item">
      <div class="recent-num">${i + 1}</div>
      <div class="recent-track-col"><div class="recent-track-name" style="${color}">${name}</div></div>
      <div class="recent-artist-col"><div class="recent-artist-name">${artist}</div></div>
      <div class="recent-time-col" style="${color}">${time}</div>
    </div>`;
  }).join('');
  listEl.innerHTML = html;
}

async function loadRecent() {
  const statusEl = document.getElementById('live-status');
  if (statusEl) statusEl.textContent = 'loading...';

  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${USERNAME}&api_key=${API_KEY}&format=json&limit=20`;
    const res = await fetch(url);
    const data = await res.json();
    const tracks = data?.recenttracks?.track;
    if (!tracks || !tracks.length) return;

    // 1. Update Hero Card
    const first = Array.isArray(tracks) ? tracks[0] : tracks;
    const artistName = first.artist['#text'];
    const trackName  = first.name;
    const albumName  = first.album['#text'];
    const imgUrl     = first.image?.[first.image.length-1]?.['#text'] || '';
    const isNowPlaying = !!first['@attr']?.nowplaying;

    if (document.getElementById('lp-title'))  document.getElementById('lp-title').textContent = trackName;
    if (document.getElementById('lp-artist')) document.getElementById('lp-artist').textContent = artistName;
    if (document.getElementById('lp-album'))  document.getElementById('lp-album').textContent = albumName || 'No Album';
    
    // Status & time
    if (document.getElementById('lp-status')) document.getElementById('lp-status').textContent = isNowPlaying ? 'Now Playing' : 'Last Played';
    if (document.getElementById('lp-time')) {
      const dateStr = first.date?.['#text'];
      document.getElementById('lp-time').textContent = isNowPlaying ? 'Live' : (dateStr || 'Just now');
    }

    // Album artwork
    const imgEl = document.getElementById('lp-image');
    const phEl = document.getElementById('lp-image-placeholder');
    if (imgEl && imgUrl) {
      imgEl.src = imgUrl;
      imgEl.style.display = 'block';
      if (phEl) phEl.style.display = 'none';
    } else if (imgEl) {
      imgEl.style.display = 'none';
      if (phEl) phEl.style.display = 'block';
    }
    
    const lpCard = document.getElementById('lp-title')?.parentElement?.parentElement;
    if (lpCard) {
      lpCard.style.borderColor = isNowPlaying ? 'var(--red)' : 'var(--border)';
      lpCard.style.boxShadow = isNowPlaying ? '0 0 20px var(--red-dim)' : 'none';
    }

    // 2. Update Recent List
    renderRecentTracks(tracks);

    // 3. Ingest new scrobbles (dedup + sorted insert + persist to IndexedDB)
    try {
      const raw = [];
      for (const t of tracks) {
        if (t['@attr']?.nowplaying) continue;
        const uts = parseInt(t.date?.uts || '0');
        if (!uts) continue;
        raw.push({ uts, artist: t.artist['#text'], track: t.name, album: t.album?.['#text'] || '' });
      }
      const added = typeof persistLiveIngest === 'function' ? persistLiveIngest(raw) : 0;
      if (added > 0) {
        setTimeout(() => { if (typeof onScrobblesUpdated === 'function') onScrobblesUpdated(); }, 200);
      }
    } catch(e) { console.warn('Scrobble ingest error:', e); }

    // 4. Trigger Downstream Refreshes (defer to not block UI)
    requestAnimationFrame(() => {
      try { updateLastPlayedStats(artistName, trackName); } catch(e) { console.warn('updateLastPlayedStats error:', e); }
      try { fetchLiveStats(artistName, trackName); } catch(e) { console.warn('fetchLiveStats error:', e); }
      try { refreshLiveHeroStats(); } catch(e) { console.warn('refreshLiveHeroStats error:', e); }
    });

    // 5. Heavy computations — defer further so UI paints first
    setTimeout(() => {
      try { refreshLiveMomentum(); } catch(e) { console.warn('refreshLiveMomentum error:', e); }
    }, 500);
    setTimeout(() => {
      try {
        // Find the track index for the current track using multiple matching strategies
        let currentTrackIdx = -1;
        const aLower = artistName.toLowerCase();
        const tLower = trackName.toLowerCase();
        // Strategy 1: exact match
        currentTrackIdx = TRACKS.findIndex(t => t[0].toLowerCase() === aLower && t[1].toLowerCase() === tLower);
        // Strategy 2: partial match (track name contains or is contained)
        if (currentTrackIdx < 0) {
          currentTrackIdx = TRACKS.findIndex(t => 
            t[0].toLowerCase() === aLower && 
            (t[1].toLowerCase().includes(tLower) || tLower.includes(t[1].toLowerCase()))
          );
        }
        // Strategy 3: artist match + track starts with same words
        if (currentTrackIdx < 0) {
          const tWords = tLower.split(/\s+/).slice(0, 3).join(' ');
          currentTrackIdx = TRACKS.findIndex(t => 
            t[0].toLowerCase() === aLower && 
            t[1].toLowerCase().startsWith(tWords)
          );
        }
        
        // Compute frequency stats and pass them through
        const freqStats = currentTrackIdx >= 0 ? computeTrackFrequency(currentTrackIdx) : null;
        calculateDeepInsights(freqStats, currentTrackIdx);
      } catch(e) { console.warn('calculateDeepInsights error:', e); }
    }, 800);

    if (statusEl) {
      statusEl.textContent = 'LIVE';
      statusEl.style.color = 'var(--green)';
    }
  } catch(e) {
    console.error('loadRecent error:', e);
    if (statusEl) statusEl.textContent = 'offline';
  }
}

// --- 4. Sync & Download Modal ---

function getLastTimestamp() {
  if (!SCROBBLES.length) return 0;
  const last = SCROBBLES[SCROBBLES.length - 1][2];
  const first = SCROBBLES[0][2];
  return Math.max(first, last);
}
function formatDate(uts) { return new Date(uts*1000).toLocaleString('en-AU',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}); }

function openSyncModal() {
  const ts = getLastTimestamp();
  document.getElementById('sync-last-date').textContent = ts ? formatDate(ts) : 'Unknown';
  document.getElementById('sync-progress').style.display = 'none';
  document.getElementById('sync-modal').classList.add('open');
}

function closeSyncModal() { document.getElementById('sync-modal').classList.remove('open'); }

function copyExportUrl() {
  const u = `https://mainstream.ghan.nl/export.html?s=juzzy79&from=${getLastTimestamp()+1}`;
  navigator.clipboard.writeText(u);
}

async function runSync() {
  const goBtn = document.getElementById('sync-go-btn');
  const goLabel = document.getElementById('sync-go-label');
  document.getElementById('sync-progress').style.display = 'block';
  if (goBtn) goBtn.disabled = true;
  if (goLabel) goLabel.textContent = 'Syncing…';
  try {
    const res = await syncScrobbles(typeof updateSyncStatus === 'function' ? updateSyncStatus : null);
    if (res && res.added > 0 && typeof onScrobblesUpdated === 'function') onScrobblesUpdated();
    const ts = getLastTimestamp();
    if (ts) document.getElementById('sync-last-date').textContent = formatDate(ts);
  } catch(e) {
    const log = document.getElementById('sync-log');
    if (log) log.textContent = 'Sync error — check your connection.';
  } finally {
    if (goBtn) goBtn.disabled = false;
    if (goLabel) goLabel.textContent = 'Sync Now';
  }
}

// --- Spotify Config ---

const SPOTIFY_CONFIG_KEY = 'manual_override_spotify_config';

function showSpotifyConfig(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (typeof manageSpotify === 'function') {
    manageSpotify();
  }
}

function loadSpotifyConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(SPOTIFY_CONFIG_KEY) || '{}');
    if (saved.clientId && saved.clientSecret) {
      return { clientId: saved.clientId, clientSecret: saved.clientSecret };
    }
  } catch(e) {}
  return null;
}
