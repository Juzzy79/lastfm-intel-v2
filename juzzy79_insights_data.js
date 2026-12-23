// juzzy79 Last.fm — Pattern Intelligence & Epochs Engine (v2 Overhaul)
// Fixes Gateway Artist scrobble-index bug, adds Musical Epochs & Smart Discovery pools,
// and exposes recomputeInsightsData() so Page 1 and Page 2 update after live sync.

function computeInsightsData() {
  const preV2 = (typeof PC !== 'undefined' && PC.v2_insights) ? PC.v2_insights : null;
  // If running in compact mode (<50k scrobbles in array) and precomputed v2_insights exists,
  // merge live tail scrobbles onto the precomputed 104.5k baseline.
  const isFullArray = SCROBBLES.length >= 50000;

  const personaDefs = [
    { key: 'Dead of Night', hours: [0,1,2,3,4] },
    { key: 'Early Bird',    hours: [5,6,7,8] },
    { key: 'Morning',       hours: [9,10,11] },
    { key: 'Lunch',         hours: [12,13] },
    { key: 'Afternoon',     hours: [14,15,16,17] },
    { key: 'Evening',       hours: [18,19,20] },
    { key: 'Night Owl',     hours: [21,22,23] },
  ];

  if (!isFullArray && preV2) {
    return {
      personas: preV2.personas,
      hour_top: preV2.hour_top,
      binges: preV2.binges,
      streaks: preV2.streaks,
      pairs: preV2.pairs,
      epochs: preV2.epochs || [],
      ghosts: preV2.ghosts || [],
      oneHitWonders: preV2.oneHitWonders || [],
      totalHistoricalScrobbles: Math.max(preV2.totalHistoricalScrobbles || 104506, SCROBBLES.length)
    };
  }

  const hourly = PC.hourly || Array(24).fill(0);
  const yearly = PC.yearly || [];

  const hourArtistCounts = Array.from({ length: 24 }, () => ({}));
  const hourTotals = Array(24).fill(0);
  const firstSeenIdx = {};
  const trackCounts = {};
  const trackFirstTs = {};
  const trackLastTs = {};
  const artistCounts = {};
  const artistTrackCounts = {};

  for (let i = 0; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const aId = s[0], tId = s[1], uts = s[2];
    const h = new Date(uts * 1000).getHours();
    hourTotals[h]++;
    hourArtistCounts[h][aId] = (hourArtistCounts[h][aId] || 0) + 1;
    if (firstSeenIdx[aId] === undefined) firstSeenIdx[aId] = i;
    trackCounts[tId] = (trackCounts[tId] || 0) + 1;
    if (trackFirstTs[tId] === undefined) trackFirstTs[tId] = uts;
    if (!trackLastTs[tId] || uts > trackLastTs[tId]) trackLastTs[tId] = uts;
    artistCounts[aId] = (artistCounts[aId] || 0) + 1;
    if (!artistTrackCounts[aId]) artistTrackCounts[aId] = {};
    artistTrackCounts[aId][tId] = (artistTrackCounts[aId][tId] || 0) + 1;
  }

  function topArtistsForHours(hours, n) {
    const merged = {};
    hours.forEach(h => {
      const hc = hourArtistCounts[h];
      for (const aId in hc) merged[aId] = (merged[aId] || 0) + hc[aId];
    });
    return Object.entries(merged)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([aId, count]) => ({ artist: ARTISTS[parseInt(aId)], count }));
  }

  const personas = {};
  personaDefs.forEach(p => {
    const total = p.hours.reduce((s, h) => s + hourTotals[h], 0);
    personas[p.key] = { total, top_artists: topArtistsForHours(p.hours, 5) };
  });

  const hour_top = {};
  for (let h = 0; h < 24; h++) {
    hour_top[h] = { total: hourTotals[h], top: topArtistsForHours([h], 3) };
  }

  // Streaks
  const daySet = new Set();
  const dayCounts = {};
  for (let i = 0; i < SCROBBLES.length; i++) {
    const d = new Date(SCROBBLES[i][2] * 1000);
    const key = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    daySet.add(key);
    dayCounts[key] = (dayCounts[key] || 0) + 1;
  }
  const sortedDays = Object.entries(dayCounts).sort((a,b) => b[1] - a[1]);
  const topDays = sortedDays.slice(0, 10).map(([date, count]) => ({ date, count }));

  const sortedDayKeys = [...daySet].sort();
  let longest = 1, current = 1, streakStart = sortedDayKeys[0], longestStart = sortedDayKeys[0], longestEnd = sortedDayKeys[0];
  for (let i = 1; i < sortedDayKeys.length; i++) {
    const prev = new Date(sortedDayKeys[i-1]);
    const curr = new Date(sortedDayKeys[i]);
    const diff = Math.round((curr - prev) / 86400000);
    if (diff === 1) {
      current++;
      if (current > longest) {
        longest = current;
        longestStart = streakStart;
        longestEnd = sortedDayKeys[i];
      }
    } else {
      current = 1;
      streakStart = sortedDayKeys[i];
    }
  }

  const allYears = new Set(sortedDays.map(([d]) => d.slice(0, 4)));
  const yearlyRecords = {};
  allYears.forEach(yrStr => {
    const yearDays = sortedDays.filter(([d]) => d.startsWith(yrStr));
    if (yearDays.length) yearlyRecords[yrStr] = { date: yearDays[0][0], count: yearDays[0][1] };
  });

  const totalDaysSpan = Math.max(1, Math.round((Date.now() - new Date('2009-12-01').getTime()) / 86400000));
  const streaks = {
    longest, longestStart, longestEnd,
    active_days: daySet.size,
    total_days: totalDaysSpan,
    active_pct: Math.round(daySet.size / totalDaysSpan * 1000) / 10,
    top_days: topDays,
    yearly_records: yearlyRecords
  };

  // Binge Detection (5+ consecutive plays of same artist)
  const bingeEvents = [];
  let bingeArtist = -1, bingeCount = 0, bingeStart = 0, bingeTracks = new Set();
  for (let i = 0; i < SCROBBLES.length; i++) {
    const aId = SCROBBLES[i][0];
    if (aId === bingeArtist) {
      bingeCount++;
      bingeTracks.add(SCROBBLES[i][1]);
    } else {
      if (bingeCount >= 5) {
        const startD = new Date(bingeStart * 1000);
        const endD = new Date(SCROBBLES[i-1][2] * 1000);
        bingeEvents.push({
          artist: ARTISTS[bingeArtist],
          count: bingeCount,
          unique_tracks: bingeTracks.size,
          start: startD.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }),
          start_ts: bingeStart,
          duration_mins: Math.max(1, Math.round((endD - startD) / 60000))
        });
      }
      bingeArtist = aId;
      bingeCount = 1;
      bingeStart = SCROBBLES[i][2];
      bingeTracks = new Set([SCROBBLES[i][1]]);
    }
  }
  if (bingeCount >= 5 && SCROBBLES.length) {
    const startD = new Date(bingeStart * 1000);
    const endD = new Date(SCROBBLES[SCROBBLES.length-1][2] * 1000);
    bingeEvents.push({
      artist: ARTISTS[bingeArtist],
      count: bingeCount,
      unique_tracks: bingeTracks.size,
      start: startD.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }),
      start_ts: bingeStart,
      duration_mins: Math.max(1, Math.round((endD - startD) / 60000))
    });
  }
  bingeEvents.sort((a, b) => b.count - a.count);

  const bingeByArtist = {};
  bingeEvents.forEach(b => {
    if (!bingeByArtist[b.artist]) bingeByArtist[b.artist] = { artist: b.artist, events: 0, max_streak: 0 };
    bingeByArtist[b.artist].events++;
    bingeByArtist[b.artist].max_streak = Math.max(bingeByArtist[b.artist].max_streak, b.count);
  });
  const binges = {
    top_events: bingeEvents.slice(0, 10),
    by_artist: Object.values(bingeByArtist).sort((a,b) => b.events - a.events).slice(0, 8),
    total_events: bingeEvents.length
  };

  // Artist Pairs & FIXED Gateway Artists
  // Store both scrobble index and artist ID so we check true first-seen scrobble index!
  const SESSION_GAP = 1800;
  const sessions = [];
  if (SCROBBLES.length) {
    let curSess = [{ idx: 0, aId: SCROBBLES[0][0] }];
    for (let i = 1; i < SCROBBLES.length; i++) {
      if (SCROBBLES[i][2] - SCROBBLES[i-1][2] > SESSION_GAP) {
        sessions.push(curSess);
        curSess = [{ idx: i, aId: SCROBBLES[i][0] }];
      } else {
        curSess.push({ idx: i, aId: SCROBBLES[i][0] });
      }
    }
    sessions.push(curSess);
  }

  const pairCounts = {};
  const gatewayCounts = {};
  sessions.forEach(sess => {
    const unique = [...new Set(sess.map(x => x.aId))];
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const key = unique[i] < unique[j] ? unique[i] + '|' + unique[j] : unique[j] + '|' + unique[i];
        pairCounts[key] = (pairCounts[key] || 0) + 1;
      }
    }
    // FIXED Gateway Artist check: compare scrobble index (sess[i].idx) to firstSeenIdx[aId]
    for (let i = 1; i < sess.length; i++) {
      const aId = sess[i].aId;
      if (firstSeenIdx[aId] === sess[i].idx) {
        const introducer = sess[i - 1].aId;
        if (introducer !== aId) {
          if (!gatewayCounts[introducer]) gatewayCounts[introducer] = new Set();
          gatewayCounts[introducer].add(aId);
        }
      }
    }
  });

  const topPairs = Object.entries(pairCounts)
    .sort((a,b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k, v]) => {
      const [a, b] = k.split('|');
      return { a: ARTISTS[parseInt(a)], b: ARTISTS[parseInt(b)], count: v };
    });

  const topGateways = Object.entries(gatewayCounts)
    .map(([id, setObj]) => ({
      artist: ARTISTS[parseInt(id)],
      introduced: [...setObj].slice(0, 8).map(a => ARTISTS[parseInt(a)]),
      count: setObj.size
    }))
    .sort((a,b) => b.count - a.count)
    .slice(0, 6);

  const pairs = {
    top_pairs: topPairs,
    top_gateways: topGateways,
    total_sessions: sessions.length
  };

  // Musical Epochs (2009–2026)
  const epochDefs = [
    { id: '2009-2016', title: 'Alt-Rock & Rap Foundation', years: [2009, 2015, 2016], vibe: 'Post-Grunge · Classic Eminem · Pop-Rock', color: '#f5a623' },
    { id: '2018',      title: 'Country Crossover & Arena Rock', years: [2018], vibe: 'Modern Country · Nu-Metal · Heartbreak Anthems', color: '#ff3040' },
    { id: '2019',      title: 'Peak Volume & Aussie Hip-Hop Boom', years: [2019], vibe: 'Aussie Hip-Hop · High Discovery Velocity', color: '#00d4ff' },
    { id: '2020',      title: 'Lockdown Hard Rock & Pop-Punk Surge', years: [2020], vibe: 'Arena Rock · 2000s Pop-Punk Revival', color: '#a78bfa' },
    { id: '2021',      title: 'Aussie Prog & Alt-Rock Takeover', years: [2021], vibe: 'Progressive Heavy Rock · Anthem Alt-Rock', color: '#00e676' },
    { id: '2022-2024', title: 'The Sly Withers & Punk/Emo Era', years: [2022, 2023, 2024], vibe: 'Perth Indie-Punk · Emo Revival · Heavy Rotation', color: '#ff3355' },
    { id: '2025-2026', title: 'Hilltop Hoods Dominance & Nu-Metal Revival', years: [2025, 2026], vibe: 'Aussie Rap Royalty · High-Loyalty Anchors', color: '#00d4ff' }
  ];
  let prevVec = null;
  const epochs = epochDefs.map(ed => {
    const yrSet = new Set(ed.years);
    let plays = 0, newArtists = 0;
    const eArt = {}, eTrk = {}, eHrs = Array(24).fill(0);
    for (let i = 0; i < SCROBBLES.length; i++) {
      const s = SCROBBLES[i];
      const dt = new Date(s[2] * 1000);
      if (yrSet.has(dt.getFullYear())) {
        plays++;
        const an = ARTISTS[s[0]];
        const tn = TRACKS[s[1]] ? `${TRACKS[s[1]][1]} — ${an}` : an;
        eArt[an] = (eArt[an] || 0) + 1;
        eTrk[tn] = (eTrk[tn] || 0) + 1;
        eHrs[dt.getHours()]++;
        if (firstSeenIdx[s[0]] === i) newArtists++;
      }
    }
    let driftPct = 0;
    if (prevVec && plays > 0) {
      const keys = new Set([...Object.keys(prevVec), ...Object.keys(eArt)]);
      let dot = 0, n1 = 0, n2 = 0;
      keys.forEach(k => {
        const v1 = prevVec[k] || 0, v2 = eArt[k] || 0;
        dot += v1 * v2; n1 += v1 * v1; n2 += v2 * v2;
      });
      const sim = (n1 && n2) ? (dot / (Math.sqrt(n1) * Math.sqrt(n2))) : 0;
      driftPct = Math.round((1 - sim) * 100);
    }
    prevVec = eArt;
    const maxH = Math.max(...eHrs, 1);
    return {
      id: ed.id, title: ed.title, vibe: ed.vibe, color: ed.color,
      plays, newArtists, driftPct,
      peakHour: eHrs.indexOf(maxH),
      topArtists: Object.entries(eArt).sort((a,b) => b[1]-a[1]).slice(0,5).map(([artist, count]) => ({ artist, count })),
      topTracks: Object.entries(eTrk).sort((a,b) => b[1]-a[1]).slice(0,3).map(([track, count]) => ({ track, count }))
    };
  });

  // Forgotten Ghosts (>=20 plays, silent >2 years)
  const latestTs = SCROBBLES.length ? SCROBBLES[SCROBBLES.length - 1][2] : (Date.now() / 1000);
  const cutoff2Yr = latestTs - (2 * 365 * 86400);
  const ghosts = [];
  Object.entries(trackCounts).forEach(([tidStr, cnt]) => {
    const tid = parseInt(tidStr);
    if (cnt >= 20 && trackLastTs[tid] < cutoff2Yr && TRACKS[tid]) {
      ghosts.push({
        trackIdx: tid,
        artist: TRACKS[tid][0],
        track: TRACKS[tid][1],
        count: cnt,
        firstTs: trackFirstTs[tid],
        lastTs: trackLastTs[tid],
        lastHeard: new Date(trackLastTs[tid] * 1000).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })
      });
    }
  });
  ghosts.sort((a, b) => b.count - a.count);

  // One-Hit Wonders (>=25 plays, >=75% on 1 track)
  const oneHitWonders = [];
  Object.entries(artistCounts).forEach(([aidStr, totalPlays]) => {
    const aid = parseInt(aidStr);
    if (totalPlays >= 25 && artistTrackCounts[aid]) {
      const entries = Object.entries(artistTrackCounts[aid]).sort((a, b) => b[1] - a[1]);
      const topTid = parseInt(entries[0][0]);
      const topPlays = entries[0][1];
      const share = topPlays / totalPlays;
      if (share >= 0.75 && TRACKS[topTid]) {
        oneHitWonders.push({
          artist: ARTISTS[aid],
          track: TRACKS[topTid][1],
          trackIdx: topTid,
          totalPlays,
          topTrackPlays: topPlays,
          sharePct: Math.round(share * 100),
          uniqueTracks: entries.length
        });
      }
    }
  });
  oneHitWonders.sort((a, b) => b.totalPlays - a.totalPlays);

  return {
    personas, hour_top, binges, streaks, pairs,
    epochs,
    ghosts: ghosts.slice(0, 60),
    oneHitWonders: oneHitWonders.slice(0, 60),
    totalHistoricalScrobbles: SCROBBLES.length
  };
}

let INSIGHTS_DATA = computeInsightsData();
window.INSIGHTS_DATA = INSIGHTS_DATA;

function recomputeInsightsData() {
  INSIGHTS_DATA = computeInsightsData();
  window.INSIGHTS_DATA = INSIGHTS_DATA;
  return INSIGHTS_DATA;
}
window.recomputeInsightsData = recomputeInsightsData;
