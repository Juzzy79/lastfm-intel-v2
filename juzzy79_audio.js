// juzzy79 Last.fm — Audio Intelligence Data Layer
// Spotify deprecated /audio-features (Nov 2024), so the Velocity section is
// re-sourced from endpoints that actually work from the browser:
//   • Genres + mood  → Last.fm artist.getTopTags (CORS-friendly, rich folksonomy)
//   • Tempo (BPM)    → Deezer track API via JSONP (bypasses CORS; ~50% coverage)
// Everything is cached in localStorage; tags/BPM are static so it only grows.

const LFM_TAGS_KEY = 'lfm_artist_tags_v1';
const DEEZER_BPM_KEY = 'deezer_bpm_v1';

function _loadJSON(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
function _saveJSON(key, obj) { try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {} }

// ---------- Last.fm artist tags ----------

async function getArtistTags(artist) {
  const cache = _loadJSON(LFM_TAGS_KEY);
  const k = artist.toLowerCase();
  if (cache[k]) return cache[k];
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=artist.gettoptags&artist=${encodeURIComponent(artist)}&api_key=${API_KEY}&format=json`;
    const data = await (await fetch(url)).json();
    const tags = (data?.toptags?.tag || [])
      .filter(t => parseInt(t.count) > 0)
      .slice(0, 8)
      .map(t => ({ name: t.name.toLowerCase(), count: parseInt(t.count) || 0 }));
    cache[k] = tags;
    _saveJSON(LFM_TAGS_KEY, cache);
    return tags;
  } catch (e) { return []; }
}

// ---------- Deezer BPM via JSONP ----------

function _deezerJsonp(url) {
  return new Promise(resolve => {
    const cb = '__dz' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    let done = false;
    const finish = (v) => { if (done) return; done = true; try { delete window[cb]; } catch (e) {} s.remove(); resolve(v); };
    window[cb] = (d) => finish(d);
    s.src = url + (url.includes('?') ? '&' : '?') + 'output=jsonp&callback=' + cb;
    s.onerror = () => finish(null);
    document.body.appendChild(s);
    setTimeout(() => finish(null), 5000);
  });
}

async function getTrackBPM(artist, track) {
  const cache = _loadJSON(DEEZER_BPM_KEY);
  const k = artist.toLowerCase() + '|||' + track.toLowerCase();
  if (cache[k] !== undefined) return cache[k];
  let bpm = 0;
  try {
    const sr = await _deezerJsonp(`https://api.deezer.com/search?limit=1&q=${encodeURIComponent(artist + ' ' + track)}`);
    const id = sr?.data?.[0]?.id;
    if (id) {
      const det = await _deezerJsonp(`https://api.deezer.com/track/${id}`);
      bpm = Math.round(det?.bpm || 0);
      // Deezer often reports double-time; fold very high values back down
      if (bpm > 180) bpm = Math.round(bpm / 2);
    }
  } catch (e) {}
  cache[k] = bpm;
  _saveJSON(DEEZER_BPM_KEY, cache);
  return bpm;
}

// ---------- Tag → mood lexicon ----------
// Coarse but reliable: map mood-bearing tags to a (valence, energy) vector in [0,1].
const MOOD_LEXICON = {
  happy: [0.9, 0.7], 'feel good': [0.9, 0.7], upbeat: [0.85, 0.8], fun: [0.85, 0.75], party: [0.8, 0.9],
  sad: [0.15, 0.3], melancholy: [0.2, 0.3], melancholic: [0.2, 0.3], depressing: [0.1, 0.25], heartbreak: [0.15, 0.35],
  chill: [0.55, 0.25], chillout: [0.55, 0.2], mellow: [0.5, 0.25], relaxing: [0.55, 0.2], calm: [0.55, 0.2], ambient: [0.5, 0.2],
  acoustic: [0.55, 0.3], soft: [0.55, 0.3],
  energetic: [0.7, 0.9], hard: [0.45, 0.9], heavy: [0.4, 0.92], aggressive: [0.3, 0.95], metal: [0.4, 0.9],
  punk: [0.55, 0.9], hardcore: [0.4, 0.95], 'hard rock': [0.5, 0.85],
  angry: [0.2, 0.9], dark: [0.25, 0.5], romantic: [0.7, 0.4], love: [0.7, 0.45],
  dance: [0.75, 0.85], electronic: [0.6, 0.75], anthem: [0.8, 0.85], uplifting: [0.85, 0.7]
};

// Returns { valence, energy } for an artist from its tags, or null if no mood tags match.
function moodFromTags(tags) {
  let vSum = 0, eSum = 0, wSum = 0;
  for (const t of tags) {
    const m = MOOD_LEXICON[t.name];
    if (m) { const w = t.count || 1; vSum += m[0] * w; eSum += m[1] * w; wSum += w; }
  }
  if (!wSum) return null;
  return { valence: vSum / wSum, energy: eSum / wSum };
}

// ---------- Prefetch helpers (called by loadVelocityMetrics) ----------

function _recentUniqueArtists(days, cap) {
  const startIdx = findScrobbleIndexForDays(days);
  const seen = new Set();
  for (let i = startIdx; i < SCROBBLES.length; i++) seen.add(ARTISTS[SCROBBLES[i][0]]);
  return Array.from(seen).filter(Boolean).slice(0, cap);
}

function _recentUniqueTracks(days, cap) {
  const startIdx = findScrobbleIndexForDays(days);
  const seen = new Map();
  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const a = ARTISTS[SCROBBLES[i][0]], t = TRACKS[SCROBBLES[i][1]]?.[1];
    if (a && t) { const k = a + '|||' + t; if (!seen.has(k)) seen.set(k, { artist: a, track: t }); }
  }
  return Array.from(seen.values()).slice(0, cap);
}

async function prefetchArtistTags(days = 30, cap = 45) {
  const cache = _loadJSON(LFM_TAGS_KEY);
  for (const a of _recentUniqueArtists(days, cap)) {
    if (cache[a.toLowerCase()]) continue;
    await getArtistTags(a);
    await new Promise(r => setTimeout(r, 80));
  }
}

async function prefetchTrackBPM(days = 30, cap = 35) {
  const cache = _loadJSON(DEEZER_BPM_KEY);
  for (const { artist, track } of _recentUniqueTracks(days, cap)) {
    if (cache[artist.toLowerCase() + '|||' + track.toLowerCase()] !== undefined) continue;
    await getTrackBPM(artist, track);
    await new Promise(r => setTimeout(r, 60));
  }
}
