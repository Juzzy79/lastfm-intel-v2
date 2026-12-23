// juzzy79 Last.fm — Deep Intelligence Engine
// All data-processing, local stats, and momentum history persistence logic

// --- 1. Momentum History Persistence ---

const MOMENTUM_HISTORY_KEY = 'juzzy79_momentum_history';
const MAX_SNAPSHOTS = 224;

function getMomentumHistory() { try { return JSON.parse(localStorage.getItem(MOMENTUM_HISTORY_KEY)) || []; } catch(e) { return []; } }

function saveMomentumSnapshot(items) {
  let hist = getMomentumHistory();
  hist.unshift({ ts: Date.now(), items: items.map(m => ({ a: m.artist, r: m.recent, c: m.change })) });
  localStorage.setItem(MOMENTUM_HISTORY_KEY, JSON.stringify(hist.slice(0, MAX_SNAPSHOTS)));
}

// --- 2. Local Stats Engine ---

function updateLastPlayedStats(artistName, trackName) {
  const tNameLow = trackName.toLowerCase();
  const aNameLow = artistName.toLowerCase();
  const trackIdx = TRACKS.findIndex(t => t[0].toLowerCase() === aNameLow && t[1].toLowerCase() === tNameLow);
  const fmt = n => n.toLocaleString('en-AU');

  function yearsAgo(uts) {
    const ms = Date.now() - uts * 1000;
    const yrs = ms / (1000*60*60*24*365.25);
    if (yrs >= 1) return Math.floor(yrs) + ' yr' + (Math.floor(yrs) !== 1 ? 's' : '') + ' ago';
    return Math.floor(ms / (1000*60*60*24*30.5)) + ' mo ago';
  }

  function hourLabel(h) { return h === 0 ? '12 AM' : (h < 12 ? h + ' AM' : (h === 12 ? '12 PM' : (h-12) + ' PM')); }
  function hourDesc(h) {
    if (h >= 5  && h < 9)  return 'Early morning listener';
    if (h >= 9  && h < 12) return 'Morning session';
    if (h >= 12 && h < 14) return 'Lunch break favourite';
    if (h >= 14 && h < 18) return 'Afternoon go-to';
    if (h >= 18 && h < 21) return 'Evening listening';
    if (h >= 21 || h < 1)  return 'Late night pick';
    return 'Midnight mode';
  }

  if (trackIdx === -1) {
    ['lp-plays-val','lp-first-val','lp-artist-plays-val','lp-hour-val'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = '—'; });
    const subEl = document.getElementById('lp-plays-sub');
    if (subEl) subEl.textContent = 'Not in local data';
    const ghostEl = document.getElementById('lp-ghost-count');
    if (ghostEl) ghostEl.textContent = '?';
    return;
  }

  const trackPlayCounts = {}; 
  const trackFirstPlay = {}; 
  const hourCounts = {};
  SCROBBLES.forEach(s => {
    trackPlayCounts[s[1]] = (trackPlayCounts[s[1]] || 0) + 1;
    if (!trackFirstPlay[s[1]] || s[2] < trackFirstPlay[s[1]]) trackFirstPlay[s[1]] = s[2];
    if (s[1] === trackIdx) hourCounts[new Date(s[2]*1000).getHours()] = (hourCounts[new Date(s[2]*1000).getHours()] || 0) + 1;
  });

  const totalPlays = trackPlayCounts[trackIdx] || 0;
  const firstTs = trackFirstPlay[trackIdx];
  const sortedTracks = Object.values(trackPlayCounts).sort((a,b) => b - a);
  const trackRank = sortedTracks.findIndex(c => c <= totalPlays) + 1;

  const artistPlayCounts = {}; 
  SCROBBLES.forEach(s => {
    const artist = ARTISTS[s[0]];
    if (artist) {
      const key = artist.toLowerCase();
      artistPlayCounts[key] = (artistPlayCounts[key] || 0) + 1;
    }
  });
  const artistTotal = artistPlayCounts[aNameLow] || 0;
  const sortedArtists = Object.values(artistPlayCounts).sort((a,b) => b-a);
  const artistRank = sortedArtists.findIndex(c => c <= artistTotal) + 1;

  const peakHour = Object.entries(hourCounts).sort((a,b) => b[1]-a[1])[0]?.[0] ?? 12;

  document.getElementById('lp-plays-val').textContent = fmt(totalPlays);
  document.getElementById('lp-plays-sub').textContent = `#${trackRank} of ${fmt(TRACKS.length)} tracks`;
  document.getElementById('lp-first-val').textContent = yearsAgo(firstTs);
  document.getElementById('lp-first-sub').textContent = new Date(firstTs*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});
  document.getElementById('lp-artist-plays-val').textContent = fmt(artistTotal);
  document.getElementById('lp-artist-plays-sub').textContent = artistName + ' · #' + artistRank + ' artist';
  document.getElementById('lp-hour-val').textContent = hourLabel(parseInt(peakHour));
  document.getElementById('lp-hour-sub').textContent = hourDesc(parseInt(peakHour));
  const ghostEl = document.getElementById('lp-ghost-count');
  if (ghostEl) ghostEl.textContent = fmt(totalPlays);
}

// --- 3. Deep Insights Engine ---

function calculateDeepInsights(freqStats, currentTrackIdx) {
  const now = Date.now() / 1000, day = 86400, year = 31536000;
  
  // Use precomputed momentum data for quick rendering
  const momentumData = PC.momentum || [];
  
  // Resurrections — scan only last ~5000 scrobbles for performance
  const scanLimit = Math.min(SCROBBLES.length, 5000);
  const recentIds = new Set();
  for (let i = SCROBBLES.length - scanLimit; i < SCROBBLES.length; i++) {
    if (SCROBBLES[i][2] > now - day) recentIds.add(SCROBBLES[i][0]);
  }
  const resurrections = [];
  recentIds.forEach(aId => {
    // Find last two plays for this artist in the full dataset
    let lastTs = 0, prevTs = 0;
    for (let i = SCROBBLES.length - 1; i >= 0 && prevTs === 0; i--) {
      if (SCROBBLES[i][0] === aId) {
        if (lastTs === 0) lastTs = SCROBBLES[i][2];
        else prevTs = SCROBBLES[i][2];
      }
    }
    if (prevTs > 0 && (lastTs - prevTs) > year) {
      resurrections.push({ name: ARTISTS[aId], gap: Math.floor((lastTs - prevTs) / year), lastSeen: new Date(prevTs * 1000).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' }) });
    }
  });

  // Milestones — use precomputed artist totals + live overlay
  const artistTotals = {};
  SCROBBLES.forEach(s => { artistTotals[s[0]] = (artistTotals[s[0]] || 0) + 1; });
  const thresholds = [500, 1000, 2500, 5000, 10000];
  const milestones = [];
  Object.keys(artistTotals).forEach(id => {
    let c = artistTotals[id];
    const artistName = ARTISTS[id];
    if (artistName && window.LIVE_STATS_OVERLAY?.artists[artistName.toLowerCase()]) c = window.LIVE_STATS_OVERLAY.artists[artistName.toLowerCase()];
    const next = thresholds.find(t => t > c);
    if (next && (next - c) <= 25 && artistName) milestones.push({ name: artistName, current: c, target: next, diff: next - c });
  });

  // Discovery Heatmap — from precomputed hourly data
  const discHrs = PC.hourly || new Array(24).fill(0);

  // Velocity — approximate from precomputed data
  const totalArtists = ARTISTS.length;
  const totalScrobbles = SCROBBLES.length;
  const velocity = totalScrobbles > 0 ? Math.round((totalArtists / totalScrobbles) * 100) : 0;

  // Time Machine
  const otd = [];
  [5, 10, 15].forEach(yb => {
    const ty = new Date().getFullYear() - yb, tm = new Date().getMonth() + 1, td = new Date().getDate();
    const hits = SCROBBLES.filter(s => {
      const d = new Date(s[2] * 1000);
      return d.getFullYear() === ty && d.getMonth() + 1 === tm && d.getDate() === td;
    });
    if (hits.length) {
      const cs = {}; hits.forEach(h => cs[h[0]] = (cs[h[0]] || 0) + 1);
      const topId = Object.keys(cs).sort((a, b) => cs[b] - cs[a])[0];
      otd.push({ years: yb, artist: ARTISTS[topId], plays: cs[topId] });
    }
  });

  renderIntelligenceDeck(resurrections, milestones, velocity, otd, discHrs, freqStats, currentTrackIdx);
}

function computeTrackFrequency(trackIdx) {
  const plays = [];
  for (let i = 0; i < SCROBBLES.length; i++) {
    if (SCROBBLES[i][1] === trackIdx) plays.push(i);
  }
  if (plays.length < 2) {
    return { count: plays.length, avgGap: null, medianGap: null, minGap: null, maxGap: null, avgBetween: null, firstTs: plays.length ? SCROBBLES[plays[0]][2] : null, lastTs: plays.length ? SCROBBLES[plays[plays.length-1]][2] : null };
  }

  const dayGaps = [];
  const betweenCounts = [];
  for (let i = 1; i < plays.length; i++) {
    const dayGap = (SCROBBLES[plays[i]][2] - SCROBBLES[plays[i-1]][2]) / 86400;
    dayGaps.push(dayGap);
    const between = new Set();
    for (let j = plays[i-1] + 1; j < plays[i]; j++) between.add(SCROBBLES[j][1]);
    betweenCounts.push(between.size);
  }

  const sorted = [...dayGaps].sort((a,b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid-1] + sorted[mid]) / 2;

  return {
    count: plays.length,
    avgGap: dayGaps.reduce((s,v) => s+v, 0) / dayGaps.length,
    medianGap: median,
    minGap: sorted[0],
    maxGap: sorted[sorted.length - 1],
    avgBetween: betweenCounts.reduce((s,v) => s+v, 0) / betweenCounts.length,
    firstTs: SCROBBLES[plays[0]][2],
    lastTs: SCROBBLES[plays[plays.length-1]][2]
  };
}

function renderIntelligenceDeck(res, miles, vel, otd, disc, freqStats, currentTrackIdx) {
  const el = document.getElementById('intelligence-deck');
  if (!el) return;
  const maxD = Math.max(...disc, 1);
  const peakH = disc.indexOf(maxD);

  // Compute frequency for the currently playing track
  const fmtGap = d => d === null ? '—' : (d < 1 ? Math.round(d*24) + 'h' : (d < 30 ? Math.round(d) + 'd' : (d < 365 ? Math.round(d/30) + 'mo' : (d/365).toFixed(1) + 'y')));
  const fmtDate = ts => ts ? new Date(ts*1000).toLocaleDateString('en-AU', {day:'numeric',month:'short',year:'numeric'}) : '—';

  let freqHtml = '<div class="stat-sub">No data yet.</div>';
  if (freqStats && currentTrackIdx >= 0 && TRACKS[currentTrackIdx]) {
    const track = TRACKS[currentTrackIdx];
    freqHtml = `<div class="freq-track">${track[1]}</div><div class="freq-artist">${track[0]}</div><div class="freq-plays">${freqStats.count} plays</div><div class="freq-grid"><div class="freq-stat"><div class="freq-stat-val">${fmtGap(freqStats.avgGap)}</div><div class="freq-stat-label">Avg gap</div></div><div class="freq-stat"><div class="freq-stat-val">${fmtGap(freqStats.medianGap)}</div><div class="freq-stat-label">Median gap</div></div><div class="freq-stat"><div class="freq-stat-val">${fmtGap(freqStats.minGap)}</div><div class="freq-stat-label">Min gap</div></div><div class="freq-stat"><div class="freq-stat-val">${fmtGap(freqStats.maxGap)}</div><div class="freq-stat-label">Max gap</div></div></div><div class="freq-between">${freqStats.avgBetween !== null ? Math.round(freqStats.avgBetween).toLocaleString() : '—'} unique songs between plays</div><div class="freq-dates">${fmtDate(freqStats.firstTs)} → ${fmtDate(freqStats.lastTs)}</div>`;
  }

  el.innerHTML = `
    <div class="insight-card"><div class="insight-title">Artist Resurrections</div><div class="insight-content">${res.length ? res.slice(0,2).map(r => `<div class="resurrection-item"><div class="resurrection-name">${r.name}</div><div class="resurrection-meta">Back after ${r.gap}y (${r.lastSeen})</div></div>`).join('') : '<div class="stat-sub">None recently.</div>'}</div></div>
    <div class="insight-card"><div class="insight-title">Milestone Watch</div><div class="insight-content">${miles.length ? miles.slice(0,4).map(m => `<div class="milestone-row"><span class="milestone-artist">${m.name}</span><span>${m.current} &rarr; <span class="milestone-target">${m.target}</span> (-${m.diff})</span></div>`).join('') : '<div class="stat-sub">None near.</div>'}</div></div>
    <div class="insight-card"><div class="insight-title">Discovery Velocity</div><div class="insight-content"><div class="velocity-val">${vel}%</div><div class="discovery-heatmap">${disc.map((v, i) => `<div class="discovery-cell" style="height: ${Math.max(15, (v/maxD)*100)}%; opacity: ${0.2+(v/maxD)*0.8}"></div>`).join('')}</div><div class="velocity-peak">Peak at ${peakH}:00</div></div></div>
    <div class="insight-card otd-card"><div class="insight-title">Time Machine</div><div class="insight-content">${otd.map(o => `<div style="margin-bottom:8px"><div class="otd-year">${o.years}y ago</div><div class="otd-art">${o.artist}</div><div class="otd-track">${o.plays} plays</div></div>`).join('') || '<div class="stat-sub">Empty today.</div>'}</div></div>
    <div class="insight-card freq-card"><div class="insight-title">Track Frequency</div><div class="insight-content">${freqHtml}</div></div>
  `;
}

// --- 4. Sparkline ---

function getArtistSparkline(artistName, currentVal) {
  const history = getMomentumHistory();
  const points = [];
  for (let i = Math.min(history.length - 1, 13); i >= 0; i--) {
    const found = history[i].items.find(it => it.a === artistName);
    if (found) points.push(found.r);
  }
  points.push(currentVal);

  const w = 60, h = 24;

  // Always have at least 2 points
  if (points.length === 1) points.push(currentVal);

  const max = Math.max(...points) || 1;
  const min = Math.min(...points);
  const range = max - min;

  // Add padding so stroke isn't clipped at edges
  const pad = 2;
  const usableH = h - pad * 2;

  const d = points.map((p, i) => {
    const x = (i / (points.length - 1)) * w;
    const normalizedY = range > 0 ? (p - min) / range : 0.5;
    const y = pad + (1 - normalizedY) * usableH;
    return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
  }).join(' ');

  const endNormalized = range > 0 ? (currentVal - min) / range : 0.5;
  const endY = pad + (1 - endNormalized) * usableH;

  return `<svg class="momentum-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path d="${d}" fill="none" stroke="var(--text-dim)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.6" />
    <circle cx="${w}" cy="${endY}" r="2" fill="var(--accent)" />
  </svg>`;
}
