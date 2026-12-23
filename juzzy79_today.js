// juzzy79 Last.fm — "Today" Panel
// The daily-use hook: a glanceable strip at the top answering "what about today?"
// Streak · today vs your usual weekday · on-this-day flashback · next milestone.

function _dayKey(ts) {
  const d = new Date(ts * 1000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function computeTodayStats() {
  const now = new Date();
  const todayKey = _dayKey(Date.now() / 1000);
  const todayDow = now.getDay();
  const todayMonth = now.getMonth();
  const todayDate = now.getDate();
  const thisYear = now.getFullYear();

  // Single pass: today count, per-day set, this-weekday day-counts, week count, on-this-day
  const dayCounts = {};
  const dowDayCounts = {};            // dayKey -> count, only for matching weekday
  let todayCount = 0, weekCount = 0;
  const weekAgo = Date.now() / 1000 - 7 * 86400;
  const onThisDay = {};              // year -> {artistId -> plays}

  for (let i = 0; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const ts = s[2];
    const d = new Date(ts * 1000);
    const key = _dayKey(ts);
    dayCounts[key] = (dayCounts[key] || 0) + 1;

    if (key === todayKey) todayCount++;
    if (ts >= weekAgo) weekCount++;
    if (d.getDay() === todayDow) dowDayCounts[key] = (dowDayCounts[key] || 0) + 1;

    if (d.getMonth() === todayMonth && d.getDate() === todayDate && d.getFullYear() !== thisYear) {
      const yr = d.getFullYear();
      if (!onThisDay[yr]) onThisDay[yr] = {};
      onThisDay[yr][s[0]] = (onThisDay[yr][s[0]] || 0) + 1;
    }
  }

  // Typical for this weekday = average plays on the active days of that weekday
  const dowVals = Object.values(dowDayCounts);
  const typicalDow = dowVals.length ? Math.round(dowVals.reduce((a, b) => a + b, 0) / dowVals.length) : 0;

  // Current streak: consecutive days with scrobbles, ending today or yesterday
  let streak = 0;
  const cursor = new Date();
  if (!dayCounts[todayKey]) cursor.setDate(cursor.getDate() - 1); // allow "today not started yet"
  for (;;) {
    const k = cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-' + String(cursor.getDate()).padStart(2, '0');
    if (dayCounts[k]) { streak++; cursor.setDate(cursor.getDate() - 1); } else break;
  }

  // On this day: pick the most recent prior year that had plays, name its top artist
  let flashback = null;
  const years = Object.keys(onThisDay).map(Number).sort((a, b) => b - a);
  if (years.length) {
    const yr = years[0];
    const top = Object.entries(onThisDay[yr]).sort((a, b) => b[1] - a[1])[0];
    flashback = { yearsAgo: thisYear - yr, artist: ARTISTS[top[0]], plays: top[1] };
  }

  // Next milestone: closest artist below a play threshold (uses live overlay if present)
  const artistTotals = {};
  for (let i = 0; i < SCROBBLES.length; i++) artistTotals[SCROBBLES[i][0]] = (artistTotals[SCROBBLES[i][0]] || 0) + 1;
  const thresholds = [250, 500, 1000, 2500, 5000, 10000];
  let nextMilestone = null;
  Object.keys(artistTotals).forEach(id => {
    let c = artistTotals[id];
    const name = ARTISTS[id];
    if (name && window.LIVE_STATS_OVERLAY?.artists[name.toLowerCase()]) c = Math.max(c, window.LIVE_STATS_OVERLAY.artists[name.toLowerCase()]);
    const next = thresholds.find(t => t > c);
    if (next && name) {
      const diff = next - c;
      if (!nextMilestone || diff < nextMilestone.diff) nextMilestone = { artist: name, current: c, target: next, diff };
    }
  });

  return { todayCount, typicalDow, todayDow, streak, weekCount, flashback, nextMilestone };
}

function renderTodayPanel() {
  const el = document.getElementById('today-panel');
  if (!el) return;
  let t;
  try { t = computeTodayStats(); } catch (e) { console.warn('today panel', e); return; }

  const dowNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dow = dowNames[t.todayDow];

  // Today vs usual
  let todayDelta = '';
  if (t.typicalDow > 0) {
    const pct = Math.round(((t.todayCount - t.typicalDow) / t.typicalDow) * 100);
    if (t.todayCount === 0) todayDelta = `usual ${dow}: ~${t.typicalDow}`;
    else if (pct >= 0) todayDelta = `▲ ${pct}% vs usual ${dow}`;
    else todayDelta = `▼ ${Math.abs(pct)}% vs usual ${dow}`;
  } else todayDelta = `usual ${dow}: —`;

  const tile = (label, value, sub, color) => `
    <div style="flex:1;min-width:140px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px;position:relative;overflow:hidden">
      <div style="position:absolute;top:0;left:0;right:0;height:2px;background:${color}"></div>
      <div style="font-family:'DM Mono',monospace;font-size:9px;letter-spacing:2px;text-transform:uppercase;color:var(--text-dim);margin-bottom:8px">${label}</div>
      <div style="font-family:'Bebas Neue',sans-serif;font-size:30px;line-height:1;color:var(--text);margin-bottom:4px">${value}</div>
      <div style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-mid)">${sub}</div>
    </div>`;

  const flash = t.flashback
    ? tile('On This Day', t.flashback.yearsAgo + 'y ago', `${t.flashback.artist} · ${t.flashback.plays} plays`, 'var(--gold)')
    : tile('On This Day', '—', 'No plays on this date before', 'var(--gold)');

  const mile = t.nextMilestone
    ? tile('Next Milestone', t.nextMilestone.target.toLocaleString(), `${t.nextMilestone.artist} · ${t.nextMilestone.diff} to go`, '#a78bfa')
    : tile('Next Milestone', '—', 'None close', '#a78bfa');

  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
      <span style="font-family:'DM Mono',monospace;font-size:10px;letter-spacing:3px;text-transform:uppercase;color:var(--text-dim)">Today</span>
      <span style="flex:1;height:1px;background:var(--border)"></span>
      <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim)">${new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
    </div>
    <div style="display:flex;gap:12px;flex-wrap:wrap">
      ${tile('Scrobbles Today', t.todayCount.toLocaleString(), todayDelta, 'var(--red)')}
      ${tile('Current Streak', t.streak + (t.streak === 1 ? ' day' : ' days'), t.streak >= 3 ? '🔥 on a roll' : 'keep it going', 'var(--cyan)')}
      ${tile('This Week', t.weekCount.toLocaleString(), 'last 7 days', 'var(--green)')}
      ${flash}
      ${mile}
    </div>`;
}
