// juzzy79 Last.fm — Rolling Intelligence Engine
// Windowed stats, weekly trends, session analysis, commute profile

var _rollingCache = null;
var _rollingDataLoaded = false;

function _rollingRefNow() {
  var latest = SCROBBLES.length > 0 ? SCROBBLES[SCROBBLES.length - 1][2] : 0;
  return Math.max(Date.now() / 1000, latest);
}

function _rollingFindIndex(daysBack) {
  if (!SCROBBLES || !SCROBBLES.length) return 0;
  var cutoff = _rollingRefNow() - (daysBack * 86400);
  if (SCROBBLES.length === 1) return SCROBBLES[0][2] >= cutoff ? 0 : 1;
  var lo = 0, hi = SCROBBLES.length - 1;
  while (lo < hi) {
    var mid = (lo + hi) >> 1;
    if (SCROBBLES[mid][2] < cutoff) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function _getWindow(days) {
  var start = _rollingFindIndex(days);
  return { scrobbles: SCROBBLES.slice(start), startIdx: start, count: SCROBBLES.length - start };
}

// 1. Rolling Toplists (7d / 30d)
function computeRollingToplists(days) {
  var win = _getWindow(days);
  if (win.count < 1) return { artists: [], tracks: [], total: 0 };

  var artCnt = {}, trkCnt = {};
  for (var i = 0; i < win.scrobbles.length; i++) {
    var s = win.scrobbles[i];
    var artist = ARTISTS[s[0]];
    var te = TRACKS[s[1]];
    if (!artist || !te) continue;
    artCnt[artist] = (artCnt[artist] || 0) + 1;
    var tk = te[1] + '|||' + artist;
    trkCnt[tk] = (trkCnt[tk] || 0) + 1;
  }

  var a = Object.keys(artCnt).map(function(n) { return { name: n, plays: artCnt[n] }; }).sort(function(a,b) { return b.plays - a.plays; }).slice(0, 10);
  var t = Object.keys(trkCnt).map(function(k) {
    var p = k.split('|||');
    return { track: p[0], artist: p[1], plays: trkCnt[k] };
  }).sort(function(a,b) { return b.plays - a.plays; }).slice(0, 10);

  return { artists: a, tracks: t, total: win.count };
}

// 2. Weekly Trends (this 7d vs prior 7d)
function getWeeklyTrends() {
  var twStart = _rollingFindIndex(7);
  var lwStart = _rollingFindIndex(14);

  var twCnt = {}, lwCnt = {};
  for (var i = twStart; i < SCROBBLES.length; i++) {
    var s = SCROBBLES[i], artist = ARTISTS[s[0]];
    twCnt[artist] = (twCnt[artist] || 0) + 1;
  }
  for (var j = lwStart; j < twStart; j++) {
    var s2 = SCROBBLES[j], artist2 = ARTISTS[s2[0]];
    lwCnt[artist2] = (lwCnt[artist2] || 0) + 1;
  }

  // Hottest track velocity
  var twTracks = {};
  for (var k = twStart; k < SCROBBLES.length; k++) {
    var s3 = SCROBBLES[k], te = TRACKS[s3[1]];
    if (te) {
      var tk = te[1] + '|||' + ARTISTS[s3[0]];
      twTracks[tk] = (twTracks[tk] || 0) + 1;
    }
  }
  var hottest = '', hottestA = '', hottestV = 0;
  for (var tk2 in twTracks) {
    var v = twTracks[tk2] / 7;
    if (v > hottestV) { hottestV = v; hottest = tk2; }
  }
  if (hottest) {
    var hp = hottest.split('|||');
    hottest = hp[0]; hottestA = hp[1];
  }

  var allA = {};
  for (var a in twCnt) allA[a] = 1;
  for (var a2 in lwCnt) allA[a2] = 1;

  var rising = [], falling = [], steady = [];
  for (var an in allA) {
    var t = twCnt[an] || 0, l = lwCnt[an] || 0;
    if (t === 0 && l === 0) continue;
    if (l === 0) { rising.push({ artist: an, thisWeek: t, lastWeek: 0, change: 999 }); }
    else {
      var ch = Math.round(((t - l) / l) * 100);
      if (ch > 20) rising.push({ artist: an, thisWeek: t, lastWeek: l, change: ch });
      else if (ch < -20) falling.push({ artist: an, thisWeek: t, lastWeek: l, change: ch });
      else steady.push({ artist: an, thisWeek: t, lastWeek: l, change: ch });
    }
  }
  rising.sort(function(a,b) { return b.change - a.change; });
  falling.sort(function(a,b) { return a.change - b.change; });
  steady.sort(function(a,b) { return b.thisWeek - a.thisWeek; });

  return {
    rising: rising.slice(0, 8),
    falling: falling.slice(0, 8),
    steady: steady.slice(0, 5),
    hottestTrack: hottest, hottestArtist: hottestA,
    hottestVelocity: Math.round(hottestV * 100) / 100
  };
}

// 3. Session Analysis (repeat rate + characterization)
function analyzeSessions(days) {
  days = days || 30;
  var startIdx = _rollingFindIndex(days);
  if (startIdx >= SCROBBLES.length) return { totalSessions: 0, totalTracks: 0, overallRepeatRate: 0, sessionTypes: { binge: 0, repeatHeavy: 0, variety: 0, focused: 0, loop: 0 }, mostLooped: [], sessionDetails: [] };

  var GAP = 1800;
  var sessions = [];
  var cur = [{ a: SCROBBLES[startIdx][0], t: SCROBBLES[startIdx][1], ts: SCROBBLES[startIdx][2] }];

  for (var i = startIdx + 1; i < SCROBBLES.length; i++) {
    if (SCROBBLES[i][2] - SCROBBLES[i-1][2] > GAP) {
      sessions.push(cur);
      cur = [];
    }
    cur.push({ a: SCROBBLES[i][0], t: SCROBBLES[i][1], ts: SCROBBLES[i][2] });
  }
  sessions.push(cur);

  var totalT = 0, totalR = 0;
  var looped = {};
  var types = { binge: 0, repeatHeavy: 0, variety: 0, focused: 0, loop: 0 };
  var details = [];

  for (var si = 0; si < sessions.length; si++) {
    var sess = sessions[si];
    if (sess.length < 2) continue;
    totalT += sess.length;

    var ua = {}, ut = {};
    for (var si2 = 0; si2 < sess.length; si2++) {
      ua[sess[si2].a] = 1;
      ut[sess[si2].a + ':' + sess[si2].t] = 1;
    }
    var uaCount = Object.keys(ua).length;
    var utCount = Object.keys(ut).length;
    totalR += sess.length - utCount;

    // Track repeats
    var tc = {};
    for (var si3 = 0; si3 < sess.length; si3++) {
      var key = sess[si3].a + ':' + sess[si3].t;
      tc[key] = (tc[key] || 0) + 1;
    }
    for (var tk in tc) {
      if (tc[tk] >= 2) {
        var parts = tk.split(':');
        var tn = TRACKS[parseInt(parts[1])];
        if (tn) {
          var label = tn[1] + ' \u2014 ' + ARTISTS[parseInt(parts[0])];
          looped[label] = (looped[label] || 0) + 1;
        }
      }
    }

    // Characterize
    var rr = (sess.length - utCount) / sess.length;
    var maxAR = 0;
    for (var aid in ua) {
      var c = 0;
      for (var si4 = 0; si4 < sess.length; si4++) {
        if (sess[si4].a == aid) c++;
      }
      if (c > maxAR) maxAR = c;
    }
    var dar = maxAR / sess.length;
    var maxTR = 0;
    for (var tkk in tc) { if (tc[tkk] > maxTR) maxTR = tc[tkk]; }

    var type, desc;
    if (maxTR >= 3) {
      type = 'loop'; types.loop++;
      var lk = Object.keys(tc).filter(function(k) { return tc[k] === maxTR; })[0];
      var lp = lk.split(':');
      var lt = TRACKS[parseInt(lp[1])];
      desc = '\u201C' + lt[1] + '\u201D looped ' + maxTR + 'x';
    } else if (dar >= 0.7 && uaCount <= 2) {
      type = 'binge'; types.binge++;
      desc = ARTISTS[parseInt(Object.keys(ua)[0])] + ' binge (' + maxAR + '/' + sess.length + ')';
    } else if (rr >= 0.4) {
      type = 'repeatHeavy'; types.repeatHeavy++;
      desc = 'Heavy repeats (' + Math.round(rr * 100) + '%)';
    } else if (uaCount >= 5 && rr <= 0.2) {
      type = 'variety'; types.variety++;
      desc = uaCount + ' artists in rotation';
    } else {
      type = 'focused'; types.focused++;
      desc = uaCount + ' artists, measured listening';
    }
    details.push({ type: type, length: sess.length, repeatRate: Math.round(rr * 100), desc: desc });
  }

  var orr = totalT > 0 ? Math.round((totalR / totalT) * 100) : 0;
  var sl = Object.keys(looped).map(function(n) { return { name: n, sessions: looped[n] }; }).sort(function(a,b) { return b.sessions - a.sessions; }).slice(0, 8);

  return {
    totalSessions: sessions.length, totalTracks: totalT,
    overallRepeatRate: orr, sessionTypes: types,
    mostLooped: sl, sessionDetails: details.slice(0, 8)
  };
}

// 4. New to Rotation (first-time plays in window)
function getNewToRotation(days) {
  days = days || 30;
  var cutoff = _rollingRefNow() - (days * 86400);
  var win = _getWindow(days);
  if (win.count < 1) return { artists: [], tracks: [] };

  var afs = {}, tfs = {};
  for (var i = 0; i < SCROBBLES.length; i++) {
    var s = SCROBBLES[i];
    if (afs[s[0]] === undefined) afs[s[0]] = s[2];
    if (tfs[s[1]] === undefined) tfs[s[1]] = s[2];
  }

  var na = {}, nt = {};
  for (var j = 0; j < win.scrobbles.length; j++) {
    var s2 = win.scrobbles[j];
    if (afs[s2[0]] >= cutoff) {
      var an = ARTISTS[s2[0]];
      if (an) na[an] = (na[an] || 0) + 1;
    }
    var te = TRACKS[s2[1]];
    if (tfs[s2[1]] >= cutoff && te) {
      var tk = te[1] + '|||' + ARTISTS[s2[0]];
      nt[tk] = (nt[tk] || 0) + 1;
    }
  }

  var artists = Object.keys(na).map(function(n) { return { name: n, plays: na[n] }; }).sort(function(a,b) { return b.plays - a.plays; }).slice(0, 8);
  var tracks = Object.keys(nt).map(function(k) {
    var p = k.split('|||');
    return { track: p[0], artist: p[1], plays: nt[k] };
  }).sort(function(a,b) { return b.plays - a.plays; }).slice(0, 8);

  return { artists: artists, tracks: tracks };
}

// 5. Commute Profile
function getCommuteProfile() {
  var startIdx = _rollingFindIndex(90);
  var hc = {}, hac = {};

  for (var i = startIdx; i < SCROBBLES.length; i++) {
    var s = SCROBBLES[i];
    var hour = new Date(s[2] * 1000).getHours();
    var artist = ARTISTS[s[0]];
    hc[hour] = (hc[hour] || 0) + 1;
    if (!hac[hour]) hac[hour] = {};
    hac[hour][artist] = (hac[hour][artist] || 0) + 1;
  }

  var total = 0;
  for (var h in hc) total += hc[h];

  var mH = [6,7,8,9], eH = [16,17,18,19];
  var mPlays = 0, ePlays = 0;
  for (var mi = 0; mi < mH.length; mi++) mPlays += hc[mH[mi]] || 0;
  for (var ei = 0; ei < eH.length; ei++) ePlays += hc[eH[ei]] || 0;

  var mPct = total > 0 ? Math.round((mPlays / total) * 100) : 0;
  var ePct = total > 0 ? Math.round((ePlays / total) * 100) : 0;

  function getTop(hours, limit) {
    limit = limit || 5;
    var c = {};
    for (var hi = 0; hi < hours.length; hi++) {
      var h2 = hours[hi];
      if (hac[h2]) {
        for (var an in hac[h2]) {
          c[an] = (c[an] || 0) + hac[h2][an];
        }
      }
    }
    return Object.keys(c).map(function(n) { return { name: n, plays: c[n] }; }).sort(function(a,b) { return b.plays - a.plays; }).slice(0, limit);
  }

  var dow = {};
  for (var di = startIdx; di < SCROBBLES.length; di++) {
    var dayN = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    var d = new Date(SCROBBLES[di][2] * 1000).getDay();
    dow[dayN[d]] = (dow[dayN[d]] || 0) + 1;
  }
  var peakD = null, peakMax = 0;
  for (var dn in dow) {
    if (dow[dn] > peakMax) { peakMax = dow[dn]; peakD = dn; }
  }

  var wePlays = (dow['Saturday'] || 0) + (dow['Sunday'] || 0);

  return {
    morning: { pct: mPct, plays: mPlays, topArtists: getTop(mH) },
    evening: { pct: ePct, plays: ePlays, topArtists: getTop(eH) },
    peakDay: peakD ? { name: peakD, plays: peakMax } : null,
    isCommuter: mPct > 15 || ePct > 15,
    isWeekendWarrior: total > 0 ? wePlays / total > 0.35 : false,
    total90d: total
  };
}

// 6. Weekly Narrative
function generateWeeklyNarrative(t7, t30, trends, sessions, newRot, commute) {
  if (!t7.artists.length) return { summary: 'No recent listening data to report.', highlights: [] };

  var h = [];
  var ta = t7.artists[0];
  if (ta) {
    var trend = null;
    for (var ri = 0; ri < trends.rising.length; ri++) {
      if (trends.rising[ri].artist === ta.name) { trend = trends.rising[ri]; break; }
    }
    if (trend) h.push('<strong>' + ta.name + '</strong> dominated with <strong>' + ta.plays + '</strong> plays, up <strong>' + trend.change + '%</strong> from last week.');
    else h.push('<strong>' + ta.name + '</strong> led the week with <strong>' + ta.plays + '</strong> plays.');
  }

  if (trends.hottestTrack) {
    h.push('Hottest track: <strong>\u201C' + trends.hottestTrack + '\u201D</strong> by ' + trends.hottestArtist + ' (' + trends.hottestVelocity.toFixed(1) + ' plays/day).');
  }

  if (sessions.overallRepeatRate > 30) {
    h.push('Repeat rate at <strong>' + sessions.overallRepeatRate + '%</strong> \u2014 heavy rotation on familiar tracks.');
  }

  if (newRot.artists.length > 0) {
    h.push('<strong>' + newRot.artists.length + '</strong> new artist' + (newRot.artists.length > 1 ? 's' : '') + ' discovered \u2014 top find: <strong>' + newRot.artists[0].name + '</strong> (' + newRot.artists[0].plays + ' plays).');
  }

  if (commute.isCommuter) {
    h.push('Commute accounts for <strong>' + (commute.morning.pct + commute.evening.pct) + '%</strong> of listening.');
  }

  var topTracks = t7.tracks;
  if (topTracks.length > 0) {
    h.push('Most played track: <strong>\u201C' + topTracks[0].track + '\u201D</strong> (' + topTracks[0].plays + ' plays).');
  }

  h.push(t7.total.toLocaleString() + ' scrobbles this week.');

  return { summary: h.join(' '), highlights: h };
}

// 7. Main Orchestrator
async function loadRollingMetrics() {
  // Recalculate on every visit for fresh data
  _rollingDataLoaded = false;

  await new Promise(function(r) { setTimeout(r, 50); });
  var t7 = computeRollingToplists(7);
  await new Promise(function(r) { setTimeout(r, 30); });
  var t30 = computeRollingToplists(30);
  await new Promise(function(r) { setTimeout(r, 30); });
  var trends = getWeeklyTrends();
  await new Promise(function(r) { setTimeout(r, 30); });
  var sessions = analyzeSessions(30);
  await new Promise(function(r) { setTimeout(r, 30); });
  var newRot = getNewToRotation(30);
  await new Promise(function(r) { setTimeout(r, 30); });
  var commute = getCommuteProfile();
  await new Promise(function(r) { setTimeout(r, 30); });
  var narrative = generateWeeklyNarrative(t7, t30, trends, sessions, newRot, commute);

  _rollingCache = { toplists7d: t7, toplists30d: t30, trends: trends, sessions: sessions, newToRotation: newRot, commute: commute, narrative: narrative };
  _rollingDataLoaded = true;
  return true;
}

function invalidateRollingCache() {
  _rollingDataLoaded = false;
  _rollingCache = null;
}
