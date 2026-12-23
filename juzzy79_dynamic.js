// Manual Override — Dynamic Intelligence Engine
// Behavioral and Velocity metric calculations
// OPTIMIZED: Uses windowed scanning to avoid freezing on large datasets

// --- Utility: Find scrobble index for a timestamp cutoff ---

function findScrobbleIndexForDays(daysBack) {
  const cutoff = Date.now() / 1000 - (daysBack * 86400);
  
  // Check if array is sorted by timestamp (check first, middle, last)
  const len = SCROBBLES.length;
  const isSorted = SCROBBLES[0][2] <= SCROBBLES[len >> 1][2] && SCROBBLES[len >> 1][2] <= SCROBBLES[len - 1][2];
  
  if (!isSorted) {
    // Fallback: scan from end backwards (scrobbles are typically newest-last or newest-first)
    // Scan at most 5000 entries for performance
    const scanLimit = Math.min(SCROBBLES.length, 5000);
    for (let i = SCROBBLES.length - 1; i >= SCROBBLES.length - scanLimit; i--) {
      if (SCROBBLES[i][2] < cutoff) return i + 1;
    }
    return Math.max(0, SCROBBLES.length - scanLimit);
  }
  
  // Binary search for sorted arrays
  let lo = 0, hi = SCROBBLES.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (SCROBBLES[mid][2] < cutoff) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function getWindowedScrobbles(daysBack) {
  const startIdx = findScrobbleIndexForDays(daysBack);
  return SCROBBLES.slice(startIdx);
}

// --- 1. Recency-Weighted Stats ---

const RECENCY_STATS_KEY = 'dynamic_recency_stats';
const RECENCY_CACHE_TTL = 5 * 60 * 1000;

function getRecencyCached() {
  try {
    const data = JSON.parse(localStorage.getItem(RECENCY_STATS_KEY));
    if (data && Date.now() - data.calculatedAt < RECENCY_CACHE_TTL) return data;
  } catch(e) {}
  return null;
}

function cacheRecencyStats(data) {
  try {
    // Limit stored data to prevent localStorage overflow
    const limited = {
      halfLifeDays: data.halfLifeDays,
      calculatedAt: Date.now(),
      artists: data.artists.slice(0, 100),
      tracks: data.tracks.slice(0, 100)
    };
    const str = JSON.stringify(limited);
    if (str.length < 4 * 1024 * 1024) { // 4MB limit
      localStorage.setItem(RECENCY_STATS_KEY, str);
    }
  } catch(e) {
    // Silently ignore cache failures
    localStorage.removeItem(RECENCY_STATS_KEY);
  }
}

function getRecencyWeightedStats(halfLifeDays = 14) {
  const cached = getRecencyCached();
  if (cached && cached.halfLifeDays === halfLifeDays) return cached;

  const now = Date.now() / 1000;
  const halfLifeSeconds = halfLifeDays * 86400;
  const decayConstant = Math.LN2 / halfLifeSeconds;

  // Only scan last 90 days for performance
  const startIdx = findScrobbleIndexForDays(90);
  const artistWeights = {};
  const trackWeights = {};

  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const age = now - s[2];
    const weight = Math.exp(-decayConstant * age);
    const artist = ARTISTS[s[0]];
    const track = TRACKS[s[1]]?.[1];

    artistWeights[artist] = (artistWeights[artist] || 0) + weight;
    if (track) {
      const trackKey = `${artist}|||${track}`;
      trackWeights[trackKey] = (trackWeights[trackKey] || 0) + weight;
    }
  }

  const sortedArtists = Object.entries(artistWeights)
    .map(([artist, weight]) => ({ artist, weight }))
    .sort((a, b) => b.weight - a.weight);

  const sortedTracks = Object.entries(trackWeights)
    .map(([key, weight]) => {
      const [artist, track] = key.split('|||');
      return { artist, track, weight };
    })
    .sort((a, b) => b.weight - a.weight);

  const result = { halfLifeDays, artists: sortedArtists, tracks: sortedTracks };
  cacheRecencyStats(result);
  return result;
}

// --- 2. Discovery-to-Retention Ratio (Stickiness Index) ---

const STICKINESS_KEY = 'dynamic_stickiness_history';

function getStickinessHistory() {
  try { return JSON.parse(localStorage.getItem(STICKINESS_KEY)) || { history: [] }; } catch(e) { return { history: [] }; }
}

function saveStickinessHistory(data) {
  localStorage.setItem(STICKINESS_KEY, JSON.stringify(data));
}

// True all-time first-seen timestamp per artist id.
// SCROBBLES is sorted oldest-first, so the first occurrence is the first listen.
// Cached and only extended when new scrobbles are appended (live ingest).
let _artistFirstSeen = null;
let _artistFirstSeenLen = 0;
function getArtistFirstSeen() {
  if (_artistFirstSeen && _artistFirstSeenLen === SCROBBLES.length) return _artistFirstSeen;
  if (!_artistFirstSeen) _artistFirstSeen = {};
  for (let i = _artistFirstSeenLen; i < SCROBBLES.length; i++) {
    const aId = SCROBBLES[i][0];
    if (_artistFirstSeen[aId] === undefined) _artistFirstSeen[aId] = SCROBBLES[i][2];
  }
  _artistFirstSeenLen = SCROBBLES.length;
  return _artistFirstSeen;
}

function calculateStickinessIndex(days = 30) {
  const history = getStickinessHistory();
  const today = new Date().toISOString().split('T')[0];

  const latestTs = SCROBBLES.length ? SCROBBLES[SCROBBLES.length - 1][2] : (Date.now() / 1000);
  const now = Math.max(Date.now() / 1000, latestTs);
  const cutoff = now - (days * 86400);

  const firstSeen = getArtistFirstSeen();
  const startIdx = findScrobbleIndexForDays(days);

  const firstListens = new Set();
  const artistCounts = {};
  const artistActiveDays = {};

  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    if (s[2] < cutoff) continue;
    const artist = ARTISTS[s[0]];
    if (!artist) continue;
    artistCounts[artist] = (artistCounts[artist] || 0) + 1;
    const dKey = new Date(s[2] * 1000).toISOString().slice(0, 10);
    if (!artistActiveDays[artist]) artistActiveDays[artist] = new Set();
    artistActiveDays[artist].add(dKey);
    if (firstSeen[s[0]] >= cutoff) {
      firstListens.add(artist);
    }
  }

  const top50 = new Set(
    Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50)
      .map(([artist]) => artist)
  );

  // FIXED: True multi-day / repeat retention — newly discovered artist must either
  // be played on >=2 separate calendar days OR accumulate >=3 plays and enter top 50.
  const retained = Array.from(firstListens).filter(a => {
    const daysPlayed = artistActiveDays[a] ? artistActiveDays[a].size : 0;
    return daysPlayed >= 2 || (artistCounts[a] >= 3 && top50.has(a));
  });
  const ratio = firstListens.size > 0 ? retained.length / firstListens.size : 0;

  if (!history.history.find(h => h.date === today && h.days === days)) {
    history.history.push({
      date: today,
      ratio: Math.round(ratio * 100),
      firstListens: firstListens.size,
      retained: retained.length,
      days
    });
    if (history.history.length > 90) history.history = history.history.slice(-90);
    try { saveStickinessHistory(history); } catch (e) {}
  }

  return { ratio, firstListens: firstListens.size, retained: retained.length, history: history.history };
}

// --- 3. Artist Decay Tracker (FIXED: walks forward in time from peakDay -> 0) ---

const DECAY_KEY = 'dynamic_decay_data_v2';
const DECAY_CACHE_TTL = 5 * 60 * 1000;

function getDecayData() {
  try {
    const data = JSON.parse(localStorage.getItem(DECAY_KEY));
    if (data && Date.now() - data.calculatedAt < DECAY_CACHE_TTL) return data;
  } catch(e) {}
  return null;
}

function calculateArtistDecay() {
  const cached = getDecayData();
  if (cached && Date.now() - cached.calculatedAt < DECAY_CACHE_TTL) return cached;

  const latestTs = SCROBBLES.length ? SCROBBLES[SCROBBLES.length - 1][2] : (Date.now() / 1000);
  const now = Math.max(Date.now() / 1000, latestTs);
  const daySecs = 86400;
  const daysBack = 90;
  const startIdx = findScrobbleIndexForDays(daysBack + 7);

  // dayOffset = 0 is most recent day, dayOffset = 89 is 89 days ago
  const artistDailyCounts = {};

  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    if (s[2] < now - (daysBack * daySecs)) continue;
    const dayOffset = Math.max(0, Math.floor((now - s[2]) / daySecs));
    const artist = ARTISTS[s[0]];
    if (!artist) continue;
    if (!artistDailyCounts[artist]) artistDailyCounts[artist] = {};
    artistDailyCounts[artist][dayOffset] = (artistDailyCounts[artist][dayOffset] || 0) + 1;
  }

  const decayCurves = [];
  const threshold = 5;

  Object.entries(artistDailyCounts).forEach(([artist, daily]) => {
    const days = Object.keys(daily).map(Number);
    if (!days.length) return;

    // Find peak day (must be at least 3 days ago so post-peak decay can be observed)
    const peakDay = days.reduce((a, b) => daily[a] > daily[b] ? a : b);
    const peakCount = daily[peakDay];
    if (peakCount < threshold || peakDay < 2) return;

    const halfTarget = peakCount / 2;
    let halfLife = null;

    // FIXED: Walk FORWARD in time from peakDay (d = peakDay - 1 down to 0)
    const postPeakSeries = [peakCount];
    for (let d = peakDay - 1; d >= 0; d--) {
      const cnt = daily[d] || 0;
      postPeakSeries.push(cnt);
      if (halfLife === null && cnt <= halfTarget) {
        halfLife = peakDay - d;
      }
    }

    decayCurves.push({
      artist,
      peakDaysAgo: peakDay,
      peakCount,
      halfLife: halfLife !== null ? halfLife : peakDay,
      postPeakSeries: postPeakSeries.slice(0, 21),
      daily
    });
  });

  decayCurves.sort((a, b) => b.peakCount - a.peakCount);

  const result = { curves: decayCurves.slice(0, 15), calculatedAt: Date.now() };
  try { localStorage.setItem(DECAY_KEY, JSON.stringify(result)); } catch (e) {}
  return result;
}

// --- 4. Tempo-Circadian Alignment ---

async function calculateTempoCircadian() {
  const bpmCache = _loadJSON(DEEZER_BPM_KEY); // populated by prefetchTrackBPM
  const hourBPM = {};

  // Scan last 30 days only
  const startIdx = findScrobbleIndexForDays(30);

  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const artist = ARTISTS[s[0]];
    const track = TRACKS[s[1]]?.[1];
    if (!track) continue;

    const bpm = bpmCache[artist.toLowerCase() + '|||' + track.toLowerCase()];
    if (!bpm) continue;

    const hour = new Date(s[2] * 1000).getHours();
    if (!hourBPM[hour]) hourBPM[hour] = [];
    hourBPM[hour].push(bpm);
  }

  // Calculate averages
  const bpmByHour = {};
  const hourAverages = [];

  for (let h = 0; h < 24; h++) {
    if (hourBPM[h] && hourBPM[h].length > 0) {
      const avg = hourBPM[h].reduce((a, b) => a + b, 0) / hourBPM[h].length;
      bpmByHour[h] = { avg: Math.round(avg), count: hourBPM[h].length };
      hourAverages.push(avg);
    }
  }

  const globalAvg = hourAverages.length ? hourAverages.reduce((a, b) => a + b, 0) / hourAverages.length : 0;
  const globalStd = hourAverages.length ? Math.sqrt(hourAverages.reduce((sum, v) => sum + Math.pow(v - globalAvg, 2), 0) / hourAverages.length) : 0;

  // Find outliers
  const hourOutliers = [];
  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const artist = ARTISTS[s[0]];
    const track = TRACKS[s[1]]?.[1];
    if (!track) continue;

    const bpm = bpmCache[artist.toLowerCase() + '|||' + track.toLowerCase()];
    if (!bpm) continue;

    const hour = new Date(s[2] * 1000).getHours();
    const hourAvg = bpmByHour[hour]?.avg || globalAvg;

    if (bpm > hourAvg + (globalStd * 1.5) && hour >= 22) {
      hourOutliers.push({ artist, track, hour, bpm, hourAvg: Math.round(hourAvg) });
    }
    if (hourOutliers.length >= 10) break;
  }

  hourOutliers.sort((a, b) => b.bpm - a.bpm);
  return { bpmByHour, outliers: hourOutliers.slice(0, 10), globalAvg: Math.round(globalAvg) };
}

// --- 5. Genre Fluidity Score (Shannon Entropy) ---

// Tags that are organisational rather than genre/scene descriptors.
const _GENRE_STOP_TAGS = new Set([
  'seen live', 'favorites', 'favourites', 'my favourites', 'favorite', 'albums i own',
  'spotify', 'under 2000 listeners', 'my music', 'love at first listen', 'beautiful',
  'check out', 'good', 'awesome', 'amazing', 'best', 'love', 'fip'
]);

async function calculateGenreEntropy() {
  const tagsCache = _loadJSON(LFM_TAGS_KEY); // populated by prefetchArtistTags
  const now = Date.now();
  const weekAgo = now - (7 * 86400 * 1000);

  // Weight each artist's genres by how many times they were played this week,
  // so heavy rotation shapes the distribution more than a single play.
  const startIdx = findScrobbleIndexForDays(7);
  const artistPlays = {};
  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    if (s[2] * 1000 < weekAgo) continue;
    const a = ARTISTS[s[0]];
    if (a) artistPlays[a] = (artistPlays[a] || 0) + 1;
  }

  const genreCounts = {};
  Object.entries(artistPlays).forEach(([artist, plays]) => {
    const tags = (tagsCache[artist.toLowerCase()] || [])
      .filter(t => !_GENRE_STOP_TAGS.has(t.name))
      .slice(0, 3);
    tags.forEach(t => { genreCounts[t.name] = (genreCounts[t.name] || 0) + plays; });
  });

  // Shannon Entropy over the genre distribution
  const total = Object.values(genreCounts).reduce((a, b) => a + b, 0);
  let entropy = 0;
  if (total > 0) {
    Object.values(genreCounts).forEach(count => {
      const p = count / total;
      if (p > 0) entropy -= p * Math.log2(p);
    });
  }

  const maxEntropy = Math.log2(Math.max(Object.keys(genreCounts).length, 1));
  const normalizedEntropy = maxEntropy > 0 ? (entropy / maxEntropy) * 100 : 0;

  const topGenres = Object.entries(genreCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, count]) => ({ genre, count }));

  return {
    entropy: Math.round(normalizedEntropy * 100) / 100,
    topGenres,
    genreCount: Object.keys(genreCounts).length,
    totalListens: total
  };
}

// --- 6. Passive Mode Detection ---

function calculatePassiveMode() {
  const passiveThreshold = 120;
  
  // Only scan last 30 days for performance
  const startIdx = findScrobbleIndexForDays(30);
  
  let passiveCount = 0;
  let activeCount = 0;
  const gapDistribution = {};

  for (let i = startIdx + 1; i < SCROBBLES.length; i++) {
    const gap = SCROBBLES[i][2] - SCROBBLES[i - 1][2];

    if (gap < passiveThreshold) passiveCount++;
    else activeCount++;

    const bucket = gap < 60 ? '0-1min' : (gap < 180 ? '1-3min' : (gap < 600 ? '3-10min' : (gap < 1800 ? '10-30min' : '30min+')));
    gapDistribution[bucket] = (gapDistribution[bucket] || 0) + 1;
  }

  const total = passiveCount + activeCount;
  const passivePct = total > 0 ? Math.round((passiveCount / total) * 100) : 0;
  const activePct = 100 - passivePct;

  const insights = [];
  if (passivePct > 70) insights.push('High passive listening detected — playlist mode active');
  else if (passivePct < 30) insights.push('Mostly active listening — deliberate track selection');
  else insights.push('Mixed listening mode — both active and passive sessions');

  const shortGapCount = (gapDistribution['0-1min'] || 0) + (gapDistribution['1-3min'] || 0);
  if (shortGapCount > total * 0.5) insights.push('Frequent short gaps suggest background music sessions');

  return { passivePct, activePct, passiveCount, activeCount, gapDistribution, insights };
}

// --- 7. Mood Profile ---

async function calculateMoodProfile() {
  const tagsCache = _loadJSON(LFM_TAGS_KEY); // populated by prefetchArtistTags
  const valenceByHour = {};
  const energyByHour = {};
  const artistMood = {}; // memoise per artist

  const startIdx = findScrobbleIndexForDays(30);

  for (let i = startIdx; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const artist = ARTISTS[s[0]];
    if (!artist) continue;

    let mood = artistMood[artist];
    if (mood === undefined) { mood = moodFromTags(tagsCache[artist.toLowerCase()] || []); artistMood[artist] = mood; }
    if (!mood) continue;

    const hour = new Date(s[2] * 1000).getHours();
    if (!valenceByHour[hour]) { valenceByHour[hour] = []; energyByHour[hour] = []; }
    valenceByHour[hour].push(mood.valence);
    energyByHour[hour].push(mood.energy);
  }

  const hourlyMood = {};
  for (let h = 0; h < 24; h++) {
    if (valenceByHour[h] && valenceByHour[h].length > 0) {
      const avgValence = valenceByHour[h].reduce((a, b) => a + b, 0) / valenceByHour[h].length;
      const avgEnergy = energyByHour[h].reduce((a, b) => a + b, 0) / energyByHour[h].length;
      hourlyMood[h] = { valence: avgValence, energy: avgEnergy, count: valenceByHour[h].length };
    }
  }

  const insights = [];
  
  let maxValenceHour = 0, maxValence = 0;
  Object.entries(hourlyMood).forEach(([h, m]) => {
    if (m.valence > maxValence) { maxValence = m.valence; maxValenceHour = parseInt(h); }
  });

  let maxEnergyHour = 0, maxEnergy = 0;
  Object.entries(hourlyMood).forEach(([h, m]) => {
    if (m.energy > maxEnergy) { maxEnergy = m.energy; maxEnergyHour = parseInt(h); }
  });

  if (maxValenceHour >= 6 && maxValenceHour < 12) insights.push(`Morning hours (${maxValenceHour}:00) are your most positive`);
  else if (maxValenceHour >= 18) insights.push(`Evening listening tends toward more positive tracks`);

  if (maxEnergy > 0.7) insights.push(`High energy peak at ${maxEnergyHour}:00 — workout or focus mode`);

  let correlation = 0;
  const hours = Object.keys(hourlyMood);
  if (hours.length > 2) {
    const vals = hours.map(h => hourlyMood[h].valence);
    const energies = hours.map(h => hourlyMood[h].energy);
    const meanV = vals.reduce((a, b) => a + b, 0) / vals.length;
    const meanE = energies.reduce((a, b) => a + b, 0) / energies.length;
    let cov = 0, varV = 0, varE = 0;
    for (let i = 0; i < vals.length; i++) {
      cov += (vals[i] - meanV) * (energies[i] - meanE);
      varV += Math.pow(vals[i] - meanV, 2);
      varE += Math.pow(energies[i] - meanE, 2);
    }
    correlation = cov / (Math.sqrt(varV) * Math.sqrt(varE));
    if (correlation > 0.5) insights.push('Energy and positivity are correlated — upbeat tracks dominate');
    else if (correlation < -0.5) insights.push('High energy often pairs with melancholic tracks');
  }

  return { hourlyMood, insights, correlation: Math.round(correlation * 100) / 100 };
}

// --- Main Orchestrator ---

let _dynamicDataLoaded = { behavioral: false, velocity: false };

// Called after a sync appends new scrobbles so windowed metrics recompute.
function invalidateDynamicCache() {
  _dynamicDataLoaded.behavioral = false;
  _dynamicDataLoaded.velocity = false;
  _artistFirstSeen = null;
  _artistFirstSeenLen = 0;
  ['dynamic_recency_stats', 'dynamic_decay_data', 'dynamic_stickiness_history'].forEach(k => {
    try { localStorage.removeItem(k); } catch (e) {}
  });
}

async function loadBehavioralMetrics() {
  if (_dynamicDataLoaded.behavioral) return true;

  // Behavioral metrics are derived purely from scrobble timing — no audio data needed.
  await new Promise(r => setTimeout(r, 50));
  const stickiness = calculateStickinessIndex(30);
  
  await new Promise(r => setTimeout(r, 50));
  const decay = calculateArtistDecay();
  
  await new Promise(r => setTimeout(r, 50));
  const recency = getRecencyWeightedStats(14);
  
  await new Promise(r => setTimeout(r, 50));
  const passive = calculatePassiveMode();

  window.DYNAMIC_BEHAVIORAL = { stickiness, decay, recency, passive };
  _dynamicDataLoaded.behavioral = true;
  return true;
}

async function loadVelocityMetrics() {
  if (_dynamicDataLoaded.velocity) return true;

  // Pull genre tags (Last.fm) and BPM (Deezer) for recent listening; both cache
  // persistently so this is only slow the first time.
  await prefetchArtistTags(30, 45);
  await prefetchTrackBPM(30, 35);

  await new Promise(r => setTimeout(r, 50));
  const tempoCircadian = await calculateTempoCircadian();

  await new Promise(r => setTimeout(r, 50));
  const genreEntropy = await calculateGenreEntropy();

  await new Promise(r => setTimeout(r, 50));
  const moodProfile = await calculateMoodProfile();

  window.DYNAMIC_VELOCITY = { tempoCircadian, genreEntropy, moodProfile };
  _dynamicDataLoaded.velocity = true;
  return true;
}
