// juzzy79 Last.fm — UI Rendering Engine (v2 Overhaul)
// Includes Smart Dice Modes, Freeroll Bonus & Credit Economy, Smart Query Playlist Builder,
// Unified Pattern Intel Tab, Musical Epochs Timeline, and Canvas-Safe Modals/Toasts.

// --- 0. Canvas-Safe Toast, Clipboard & Custom Modal System ---

function copyTextSafe(text, onDone) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => { if (onDone) onDone(); }).catch(() => _fallbackCopy(text, onDone));
  } else {
    _fallbackCopy(text, onDone);
  }
}

function _fallbackCopy(text, onDone) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  } catch (e) {}
  if (onDone) onDone();
}

function showAppToast(msg) {
  let wrap = document.getElementById('app-toast-container');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'app-toast-container';
    wrap.className = 'app-toast-container';
    document.body.appendChild(wrap);
  }
  const t = document.createElement('div');
  t.className = 'app-toast';
  t.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => { t.remove(); }, 3600);
}
window.showAppToast = showAppToast;

function _ensureDialogDOM() {
  let bd = document.getElementById('app-dialog-backdrop');
  if (bd) return bd;
  bd = document.createElement('div');
  bd.id = 'app-dialog-backdrop';
  bd.className = 'app-dialog-backdrop';
  bd.innerHTML = `
    <div class="app-dialog">
      <div class="app-dialog-title" id="app-dialog-title"></div>
      <div class="app-dialog-msg" id="app-dialog-msg"></div>
      <div class="app-dialog-inputs" id="app-dialog-inputs"></div>
      <div class="app-dialog-actions">
        <button class="btn btn-secondary" id="app-dialog-cancel" type="button">Cancel</button>
        <button class="btn btn-primary" id="app-dialog-confirm" type="button">Confirm</button>
      </div>
    </div>`;
  document.body.appendChild(bd);
  return bd;
}

function openAppDialog(opts) {
  const bd = _ensureDialogDOM();
  document.getElementById('app-dialog-title').textContent = opts.title || 'Manual Override';
  document.getElementById('app-dialog-msg').textContent = opts.message || '';
  const inputsEl = document.getElementById('app-dialog-inputs');
  inputsEl.innerHTML = '';
  const fields = opts.fields || [];
  fields.forEach(f => {
    const inp = document.createElement('input');
    inp.type = f.type || 'text';
    inp.id = 'dlg-field-' + f.id;
    inp.className = 'app-dialog-input';
    inp.placeholder = f.placeholder || '';
    inp.value = f.value || '';
    inputsEl.appendChild(inp);
  });

  const cancelBtn = document.getElementById('app-dialog-cancel');
  const confirmBtn = document.getElementById('app-dialog-confirm');
  cancelBtn.style.display = opts.hideCancel ? 'none' : '';
  confirmBtn.textContent = opts.confirmText || 'Confirm';

  const close = () => bd.classList.remove('open');
  cancelBtn.onclick = () => { close(); if (opts.onCancel) opts.onCancel(); };
  confirmBtn.onclick = () => {
    const vals = {};
    fields.forEach(f => {
      vals[f.id] = document.getElementById('dlg-field-' + f.id)?.value?.trim() || '';
    });
    close();
    if (opts.onConfirm) opts.onConfirm(vals);
  };
  bd.classList.add('open');
}
window.openAppDialog = openAppDialog;

function openSpotifySettingsModal() {
  const loggedIn = typeof isSpotifyLoggedIn === 'function' && isSpotifyLoggedIn();
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SPOTIFY_CONFIG_KEY) || '{}'); } catch (e) { return {}; } })();
  const currentId = (typeof getSpotifyClientId === 'function' ? getSpotifyClientId() : '') || saved.clientId || '';
  const redir = typeof getRedirectUri === 'function' ? getRedirectUri() : (location.origin + location.pathname);

  if (loggedIn) {
    openAppDialog({
      title: 'Spotify PKCE Connected ✓',
      message: `Your Spotify account is connected via PKCE.\nRedirect URI: ${redir}`,
      confirmText: 'Disconnect Spotify',
      onConfirm: () => {
        if (typeof spotifyLogout === 'function') spotifyLogout();
        showAppToast('Disconnected from Spotify.');
      }
    });
    return;
  }

  openAppDialog({
    title: 'Spotify PKCE & API Setup',
    message: `Register this exact Redirect URI in your Spotify Developer Dashboard:\n${redir}\n\nPKCE only requires your Client ID (Client Secret is optional fallback for anonymous search).`,
    fields: [
      { id: 'clientId', placeholder: 'Spotify Client ID', value: currentId },
      { id: 'clientSecret', placeholder: 'Optional: Client Secret (fallback only)', value: saved.clientSecret || '' }
    ],
    confirmText: 'Save & Connect PKCE',
    onConfirm: (vals) => {
      if (!vals.clientId) { showAppToast('Please enter a Spotify Client ID.'); return; }
      try {
        localStorage.setItem(SPOTIFY_CONFIG_KEY, JSON.stringify({ clientId: vals.clientId, clientSecret: vals.clientSecret || '' }));
      } catch (e) {}
      showAppToast('Spotify settings saved.');
      if (typeof spotifyPkceLogin === 'function') spotifyPkceLogin();
    }
  });
}
window.openSpotifySettingsModal = openSpotifySettingsModal;

function openSpendCreditsModal() {
  const bal = typeof getCredits === 'function' ? getCredits() : 15;
  openAppDialog({
    title: `Collect Mode · Spend Credits (${bal}⚡ Available)`,
    message: `Bypass the dice roll and hand-pick your next album commitment:\n• 10⚡ Credits — Pick any Artist (auto-selects a key album)\n• 20⚡ Credits — Hand-pick an Exact Album & Artist`,
    fields: [
      { id: 'artist', placeholder: 'Artist Name (e.g. Sly Withers, Daughtry, +44)' },
      { id: 'album', placeholder: 'Optional: Exact Album Name (costs 20⚡; leave blank for 10⚡ Artist Pick)' }
    ],
    confirmText: 'Spend Credits & Commit',
    onConfirm: (vals) => {
      if (!vals.artist) { showAppToast('Enter an artist name to commit.'); return; }
      const isExactAlbum = !!vals.album;
      const cost = isExactAlbum ? 20 : 10;
      const curBal = typeof getCredits === 'function' ? getCredits() : 15;
      if (curBal < cost) {
        showAppToast(`Need ${cost}⚡ Credits (you have ${curBal}⚡). Complete a Discover roll first!`);
        return;
      }
      if (typeof addCredits === 'function') addCredits(-cost, isExactAlbum ? 'Hand-Picked Album' : 'Hand-Picked Artist');
      const albumTitle = vals.album || `${vals.artist} — Deep Cut Selection`;
      if (typeof addCommitment === 'function') {
        addCommitment(albumTitle, vals.artist, albumTitle, null, 3, 'collect');
      }
    }
  });
}
window.openSpendCreditsModal = openSpendCreditsModal;

// --- 1. Core Dashboard Renderers ---

function renderMomentumUI(items, prevSnapshot) {
  const listEl = document.getElementById('momentum-list');
  if (!listEl) return;
  if (!items || !items.length) {
    listEl.innerHTML = '<div class="loading">No momentum data</div>';
    return;
  }

  const maxPlays = Math.max(...items.map(m => m.recent)) || 1;
  const prevMap = {};
  if (prevSnapshot && prevSnapshot.items) {
    prevSnapshot.items.forEach((it, idx) => prevMap[it.a] = idx);
  }

  listEl.innerHTML = items.map((m, currIdx) => {
    const isNew = m.prior === 0;
    const cls = isNew ? 'momentum-new' : (m.change >= 0 ? 'momentum-up' : 'momentum-down');
    const label = isNew ? 'NEW' : (m.change >= 999 ? '+999%' : (m.change >= 0 ? '+' + m.change + '%' : m.change + '%'));
    const barPct = (m.recent / maxPlays * 100).toFixed(1);

    let rankBadge = '';
    if (prevSnapshot) {
      const prevIdx = prevMap[m.artist];
      if (prevIdx === undefined) {
        rankBadge = '<span class="momentum-rank-new">ENTRY</span>';
      } else {
        const diff = prevIdx - currIdx;
        if (diff > 0) rankBadge = `<span class="momentum-rank-chg momentum-rank-up">↑${diff}</span>`;
        else if (diff < 0) rankBadge = `<span class="momentum-rank-chg momentum-rank-down">↓${Math.abs(diff)}</span>`;
      }
    }

    return `<div class="momentum-row">
      <div class="momentum-artist-wrap">
        <div class="momentum-artist">${m.artist} ${rankBadge}</div>
        <div class="momentum-bar-wrap"><div class="momentum-bar ${m.change >= 0 ? 'up' : ''}" style="width:${barPct}%"></div></div>
      </div>
      <div>${getArtistSparkline(m.artist, m.recent)}</div>
      <div class="momentum-plays">${m.recent}<br><span style="font-size:9px;color:var(--text-dim)">${m.prior} exp/mo</span></div>
      <div class="momentum-change ${cls}">${label}</div>
    </div>`;
  }).join('');
}

// --- Interactive Cross-Filtered Charts State & Engine ---
let _chartState = {
  window: 'all',      // 'all' | '30d' | '90d' | '365d' | 'YYYY'
  year: null,         // clicked year bar e.g. 2024
  month: null,        // clicked month point e.g. '2024-05'
  hour: null,         // clicked hour cell 0..23
  dow: null,          // clicked day-of-week 0..6
  artistQuery: '',    // artist substring filter
  metric: 'plays',    // 'plays' | 'artists' | 'tracks' | 'discoveries'
  monthlySpan: '24'   // '12' | '24' | '36' | 'all'
};
let _artistFilterTimer = null;
let _cachedFirstSeenMap = null;
let _cachedFirstSeenLen = 0;

function _getFirstSeenScrobbleIdxMap() {
  if (_cachedFirstSeenMap && _cachedFirstSeenLen === SCROBBLES.length) return _cachedFirstSeenMap;
  _cachedFirstSeenMap = {};
  for (let i = 0; i < SCROBBLES.length; i++) {
    const aId = SCROBBLES[i][0];
    if (_cachedFirstSeenMap[aId] === undefined) _cachedFirstSeenMap[aId] = i;
  }
  _cachedFirstSeenLen = SCROBBLES.length;
  return _cachedFirstSeenMap;
}

function setChartWindow(win) {
  _chartState.window = win;
  if (/^20\d{2}$/.test(win)) {
    _chartState.year = parseInt(win);
  } else {
    _chartState.year = null;
  }
  _chartState.month = null;
  document.querySelectorAll('#chart-window-pills .chart-filter-pill').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-win') === win);
  });
  refreshInteractiveCharts();
}
window.setChartWindow = setChartWindow;

function onChartControlsChange() {
  const mSel = document.getElementById('chart-metric-mode');
  const sSel = document.getElementById('chart-monthly-span');
  if (mSel) _chartState.metric = mSel.value;
  if (sSel) _chartState.monthlySpan = sSel.value;
  refreshInteractiveCharts();
}
window.onChartControlsChange = onChartControlsChange;

function onChartArtistFilterInput() {
  if (_artistFilterTimer) clearTimeout(_artistFilterTimer);
  _artistFilterTimer = setTimeout(() => {
    const inp = document.getElementById('chart-artist-filter');
    _chartState.artistQuery = (inp?.value || '').trim().toLowerCase();
    refreshInteractiveCharts();
  }, 180);
}
window.onChartArtistFilterInput = onChartArtistFilterInput;

function toggleChartHourFilter(h) {
  _chartState.hour = (_chartState.hour === h) ? null : h;
  refreshInteractiveCharts();
}
window.toggleChartHourFilter = toggleChartHourFilter;

function toggleChartDowFilter(dowIdx) {
  _chartState.dow = (_chartState.dow === dowIdx) ? null : dowIdx;
  refreshInteractiveCharts();
}
window.toggleChartDowFilter = toggleChartDowFilter;

function resetChartFilters() {
  _chartState = {
    window: 'all',
    year: null,
    month: null,
    hour: null,
    dow: null,
    artistQuery: '',
    metric: 'plays',
    monthlySpan: '24'
  };
  const inp = document.getElementById('chart-artist-filter');
  if (inp) inp.value = '';
  const mSel = document.getElementById('chart-metric-mode');
  if (mSel) mSel.value = 'plays';
  const sSel = document.getElementById('chart-monthly-span');
  if (sSel) sSel.value = '24';
  document.querySelectorAll('#chart-window-pills .chart-filter-pill').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-win') === 'all');
  });
  refreshInteractiveCharts();
}
window.resetChartFilters = resetChartFilters;

function sendChartSelectionToPlaylist() {
  const parts = [];
  if (_chartState.year) parts.push(`year ${_chartState.year}`);
  if (_chartState.hour !== null) parts.push(`hours ${_chartState.hour}-${_chartState.hour}`);
  if (_chartState.artistQuery) parts.push(_chartState.artistQuery);
  const qEl = document.getElementById('pl-smart-query');
  if (qEl) {
    qEl.value = parts.join(' ') || 'all time';
    generatePlaylist();
    const plSec = document.getElementById('playlist');
    if (plSec) plSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showAppToast('Loaded active chart selection into Playlist Builder!');
  }
}
window.sendChartSelectionToPlaylist = sendChartSelectionToPlaylist;

// Filter SCROBBLES with optional exclusion of one dimension so each chart can show context
function _filterScrobblesForCharts(ignoreDim) {
  const latestTs = SCROBBLES.length ? SCROBBLES[SCROBBLES.length - 1][2] : (Date.now() / 1000);
  const refNow = Math.max(Date.now() / 1000, latestTs);
  let cutoff = 0;
  if (_chartState.window === '30d') cutoff = refNow - 30 * 86400;
  else if (_chartState.window === '90d') cutoff = refNow - 90 * 86400;
  else if (_chartState.window === '365d') cutoff = refNow - 365 * 86400;

  const aq = _chartState.artistQuery;
  const out = [];

  for (let i = 0; i < SCROBBLES.length; i++) {
    const s = SCROBBLES[i];
    const uts = s[2];
    if (cutoff > 0 && uts < cutoff) continue;

    if (aq) {
      const aName = (ARTISTS[s[0]] || '').toLowerCase();
      const tName = (TRACKS[s[1]]?.[1] || '').toLowerCase();
      if (!aName.includes(aq) && !tName.includes(aq)) continue;
    }

    const d = new Date(uts * 1000);
    if (ignoreDim !== 'year' && _chartState.year !== null) {
      if (d.getFullYear() !== _chartState.year) continue;
    }
    if (ignoreDim !== 'month' && _chartState.month !== null) {
      const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (mKey !== _chartState.month) continue;
    }
    if (ignoreDim !== 'hour' && _chartState.hour !== null) {
      if (d.getHours() !== _chartState.hour) continue;
    }
    if (ignoreDim !== 'dow' && _chartState.dow !== null) {
      if (d.getDay() !== _chartState.dow) continue;
    }
    out.push({ s, idx: i, d });
  }
  return out;
}

function _computeBucketValue(items, metric, firstSeenMap) {
  if (metric === 'plays') return items.length;
  if (metric === 'artists') {
    const set = new Set();
    for (let i = 0; i < items.length; i++) set.add(items[i].s[0]);
    return set.size;
  }
  if (metric === 'tracks') {
    const set = new Set();
    for (let i = 0; i < items.length; i++) set.add(items[i].s[1]);
    return set.size;
  }
  if (metric === 'discoveries') {
    let cnt = 0;
    for (let i = 0; i < items.length; i++) {
      if (firstSeenMap[items[i].s[0]] === items[i].idx) cnt++;
    }
    return cnt;
  }
  return items.length;
}

function refreshInteractiveCharts() {
  renderHourHeatmap();
  renderDOW();
  renderCharts();
  renderChartDrilldownBanner();
}
window.refreshInteractiveCharts = refreshInteractiveCharts;

function renderChartDrilldownBanner() {
  const banner = document.getElementById('charts-drilldown-banner');
  if (!banner) return;

  const hasFilter = _chartState.window !== 'all' || _chartState.year !== null || _chartState.month !== null || _chartState.hour !== null || _chartState.dow !== null || !!_chartState.artistQuery;
  if (!hasFilter) {
    banner.style.display = 'none';
    return;
  }

  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const badges = [];
  if (_chartState.window !== 'all' && !_chartState.year) badges.push(`Window: ${_chartState.window.toUpperCase()}`);
  if (_chartState.year !== null) badges.push(`Year: ${_chartState.year}`);
  if (_chartState.month !== null) badges.push(`Month: ${_chartState.month}`);
  if (_chartState.hour !== null) badges.push(`Hour: ${_chartState.hour}:00–${_chartState.hour}:59`);
  if (_chartState.dow !== null) badges.push(`Day: ${dayNames[_chartState.dow]}`);
  if (_chartState.artistQuery) badges.push(`Query: "${_chartState.artistQuery}"`);

  const matched = _filterScrobblesForCharts(null);
  const artCounts = {}, trkCounts = {};
  const uniqArtists = new Set(), uniqTracks = new Set();
  matched.forEach(({ s }) => {
    uniqArtists.add(s[0]);
    uniqTracks.add(s[1]);
    const aName = ARTISTS[s[0]] || 'Unknown';
    artCounts[aName] = (artCounts[aName] || 0) + 1;
    const tEntry = TRACKS[s[1]];
    if (tEntry) {
      const tKey = `${tEntry[1]} — ${tEntry[0]}`;
      trkCounts[tKey] = (trkCounts[tKey] || 0) + 1;
    }
  });

  const topA = Object.entries(artCounts).sort((a,b) => b[1]-a[1]).slice(0, 5);
  const topT = Object.entries(trkCounts).sort((a,b) => b[1]-a[1]).slice(0, 5);

  banner.style.display = 'flex';
  banner.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-family:'DM Mono',monospace;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--cyan);font-weight:600">⚡ Active Cross-Filter:</span>
        ${badges.map(b => `<span style="font-family:'DM Mono',monospace;font-size:11px;padding:3px 9px;background:var(--surface);border:1px solid var(--cyan);border-radius:4px;color:var(--text)">${b}</span>`).join('')}
        <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--text-mid);margin-left:6px">
          <strong>${matched.length.toLocaleString()}</strong> plays · <strong>${uniqArtists.size.toLocaleString()}</strong> artists · <strong>${uniqTracks.size.toLocaleString()}</strong> tracks
        </span>
      </div>
      <div style="display:flex;gap:8px">
        <button type="button" class="btn btn-primary" style="padding:5px 12px;font-size:10px" onclick="sendChartSelectionToPlaylist()">▶ Send Selection to Playlist Builder</button>
        <button type="button" class="btn btn-secondary" style="padding:5px 10px;font-size:10px" onclick="resetChartFilters()">✕ Clear Filter</button>
      </div>
    </div>
    <div class="charts-drilldown-grid">
      <div class="charts-drilldown-col">
        <div style="font-family:'DM Mono',monospace;font-size:9px;text-transform:uppercase;color:var(--cyan);margin-bottom:6px">Top Artists in Selection</div>
        ${topA.length ? topA.map(([a, c], i) => `
          <div style="display:flex;justify-content:space-between;font-size:12px;padding:2px 0;color:${i===0?'var(--text)':'var(--text-mid)'}">
            <span>${i+1}. ${a}</span>
            <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--cyan)">${c.toLocaleString()}</span>
          </div>
        `).join('') : '<div style="font-size:11px;color:var(--text-dim)">No plays in selection</div>'}
      </div>
      <div class="charts-drilldown-col">
        <div style="font-family:'DM Mono',monospace;font-size:9px;text-transform:uppercase;color:var(--gold);margin-bottom:6px">Top Tracks in Selection</div>
        ${topT.length ? topT.map(([t, c], i) => `
          <div style="display:flex;justify-content:space-between;font-size:12px;padding:2px 0;color:${i===0?'var(--text)':'var(--text-mid)'}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px">${i+1}. ${t}</span>
            <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--gold)">${c.toLocaleString()}</span>
          </div>
        `).join('') : '<div style="font-size:11px;color:var(--text-dim)">No tracks in selection</div>'}
      </div>
    </div>
  `;
}

function renderHourHeatmap() {
  const rows = _filterScrobblesForCharts('hour');
  const firstSeenMap = _chartState.metric === 'discoveries' ? _getFirstSeenScrobbleIdxMap() : null;
  const buckets = Array.from({length: 24}, () => []);
  const hourTopArtist = Array.from({length: 24}, () => ({}));

  for (let i = 0; i < rows.length; i++) {
    const h = rows[i].d.getHours();
    buckets[h].push(rows[i]);
    const aName = ARTISTS[rows[i].s[0]] || '';
    if (aName) hourTopArtist[h][aName] = (hourTopArtist[h][aName] || 0) + 1;
  }

  const values = buckets.map(b => _computeBucketValue(b, _chartState.metric, firstSeenMap));
  const max = Math.max(...values) || 1;
  const el = document.getElementById('hour-heatmap');
  if (el) {
    el.innerHTML = values.map((v, h) => {
      const pct = v / max;
      const r = Math.round(80 + pct * 175);
      const g = Math.round(48 + pct * 60);
      const b = Math.round(64 - pct * 40);
      const topA = Object.entries(hourTopArtist[h]).sort((x,y) => y[1]-x[1])[0];
      const topAStr = topA ? ` · Top: ${topA[0]} (${topA[1]})` : '';
      const isSel = _chartState.hour === h;
      return `<div class="heatmap-cell ${isSel ? 'selected-cell' : ''}" onclick="toggleChartHourFilter(${h})" style="background:rgba(${r},${g},${b},${0.18+pct*0.82})" title="${h}:00 — ${v.toLocaleString()} ${_chartState.metric}${topAStr}"></div>`;
    }).join('');
  }
  const lbls = document.getElementById('hour-labels');
  if (lbls) {
    lbls.innerHTML = values.map((_,h) => `<div class="heatmap-label" style="${_chartState.hour===h?'color:var(--cyan);font-weight:700':''}">${h%3===0?h:''}</div>`).join('');
  }
}

function renderDOW() {
  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const rows = _filterScrobblesForCharts('dow');
  const firstSeenMap = _chartState.metric === 'discoveries' ? _getFirstSeenScrobbleIdxMap() : null;
  const buckets = Array.from({length: 7}, () => []);
  const dowTopArtist = Array.from({length: 7}, () => ({}));

  for (let i = 0; i < rows.length; i++) {
    const dow = rows[i].d.getDay();
    buckets[dow].push(rows[i]);
    const aName = ARTISTS[rows[i].s[0]] || '';
    if (aName) dowTopArtist[dow][aName] = (dowTopArtist[dow][aName] || 0) + 1;
  }

  const data = dayNames.map((day, idx) => {
    const topA = Object.entries(dowTopArtist[idx]).sort((x,y) => y[1]-x[1])[0];
    return {
      idx,
      day,
      count: _computeBucketValue(buckets[idx], _chartState.metric, firstSeenMap),
      topArtist: topA ? `${topA[0]} (${topA[1]})` : ''
    };
  });

  const el = document.getElementById('dow-bars');
  if (!el) return;
  const max = Math.max(...data.map(d => d.count)) || 1;
  el.innerHTML = data.map(d => {
    const pct = (d.count / max * 100).toFixed(1);
    const isSel = _chartState.dow === d.idx;
    return `<div class="dow-row ${isSel ? 'selected-dow' : ''}" onclick="toggleChartDowFilter(${d.idx})" title="Click to filter by ${d.day}${d.topArtist ? ' · Top: ' + d.topArtist : ''}">
      <div class="dow-name" style="${isSel ? 'color:var(--cyan);font-weight:700' : ''}">${d.day.slice(0,3)}</div>
      <div class="dow-bar-wrap"><div class="dow-bar-fill" style="width:${pct}%">
        <span class="dow-count">${d.count.toLocaleString()}</span>
      </div></div>
    </div>`;
  }).join('');
}

function renderCharts() {
  if (typeof window.Chart === 'undefined') {
    setTimeout(renderCharts, 500);
    return;
  }

  const firstSeenMap = _chartState.metric === 'discoveries' ? _getFirstSeenScrobbleIdxMap() : null;
  const metricLabels = {
    plays: 'Scrobbles',
    artists: 'Unique Artists',
    tracks: 'Unique Tracks',
    discoveries: 'New Artist Discoveries'
  };
  const mLabel = metricLabels[_chartState.metric] || 'Scrobbles';

  const yTitle = document.getElementById('chart-yearly-title');
  if (yTitle) yTitle.textContent = `${mLabel} by Year`;

  // 1. Yearly Chart (reactive + clickable bars)
  const yearlyCanvas = document.getElementById('chart-yearly');
  if (yearlyCanvas) {
    try {
      if (window.yearlyChartInstance) window.yearlyChartInstance.destroy();
      const rowsY = _filterScrobblesForCharts('year');
      const yearBuckets = {};
      for (let i = 0; i < rowsY.length; i++) {
        const y = rowsY[i].d.getFullYear();
        if (!yearBuckets[y]) yearBuckets[y] = [];
        yearBuckets[y].push(rowsY[i]);
      }
      const sortedY = Object.keys(yearBuckets).map(Number).sort((a, b) => a - b);
      const countsY = sortedY.map(y => _computeBucketValue(yearBuckets[y], _chartState.metric, firstSeenMap));

      const bgColors = sortedY.map(y =>
        (_chartState.year === y) ? '#00d4ff' : 'rgba(255, 48, 64, 0.48)'
      );
      const borderColors = sortedY.map(y =>
        (_chartState.year === y) ? '#00d4ff' : '#ff3040'
      );

      window.yearlyChartInstance = new Chart(yearlyCanvas, {
        type: 'bar',
        data: {
          labels: sortedY,
          datasets: [{
            label: mLabel,
            data: countsY,
            backgroundColor: bgColors,
            borderColor: borderColors,
            borderWidth: 1.5,
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (evt, elements) => {
            if (elements && elements.length > 0) {
              const clickedYear = sortedY[elements[0].index];
              if (_chartState.year === clickedYear) {
                setChartWindow('all');
              } else {
                setChartWindow(String(clickedYear));
              }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                afterLabel: (ctx) => {
                  const yr = sortedY[ctx.dataIndex];
                  const bucket = yearBuckets[yr] || [];
                  const ac = {};
                  bucket.forEach(r => { const a = ARTISTS[r.s[0]]; if (a) ac[a] = (ac[a]||0)+1; });
                  const top = Object.entries(ac).sort((a,b)=>b[1]-a[1])[0];
                  return top ? `#1 Artist: ${top[0]} (${top[1]} plays) · Click to filter` : 'Click to filter';
                }
              }
            }
          },
          scales: {
            y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#5a5a7a' } },
            x: { grid: { display: false }, ticks: { color: '#9aafc4' } }
          }
        }
      });
    } catch(e) { console.warn('Yearly chart fail:', e); }
  }

  // 2. Monthly Trend Chart (reactive + clickable points + span selector)
  const monthlyCanvas = document.getElementById('chart-monthly');
  if (monthlyCanvas) {
    try {
      if (window.monthlyChartInstance) window.monthlyChartInstance.destroy();
      const rowsM = _filterScrobblesForCharts('month');
      const monthBuckets = {};
      for (let i = 0; i < rowsM.length; i++) {
        const d = rowsM[i].d;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (!monthBuckets[key]) monthBuckets[key] = [];
        monthBuckets[key].push(rowsM[i]);
      }
      let sortedKeys = Object.keys(monthBuckets).sort((a, b) => a.localeCompare(b));
      if (_chartState.year === null && _chartState.window === 'all' && _chartState.monthlySpan !== 'all') {
        const spanN = parseInt(_chartState.monthlySpan) || 24;
        sortedKeys = sortedKeys.slice(-spanN);
      }

      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const labelsM = sortedKeys.map(m => {
        const [y, mo] = m.split('-');
        return `${months[parseInt(mo) - 1]} '${String(y).slice(2)}`;
      });
      const dataM = sortedKeys.map(k => _computeBucketValue(monthBuckets[k], _chartState.metric, firstSeenMap));
      const pointRadii = sortedKeys.map(k => _chartState.month === k ? 6 : 2.5);
      const pointColors = sortedKeys.map(k => _chartState.month === k ? '#ff3040' : '#00d4ff');

      window.monthlyChartInstance = new Chart(monthlyCanvas, {
        type: 'line',
        data: {
          labels: labelsM,
          datasets: [{
            label: mLabel,
            data: dataM,
            borderColor: '#00d4ff',
            backgroundColor: 'rgba(0, 212, 255, 0.12)',
            fill: true,
            tension: 0.35,
            pointRadius: pointRadii,
            pointHoverRadius: 6,
            pointBackgroundColor: pointColors
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (evt, elements) => {
            if (elements && elements.length > 0) {
              const clickedKey = sortedKeys[elements[0].index];
              _chartState.month = (_chartState.month === clickedKey) ? null : clickedKey;
              refreshInteractiveCharts();
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                afterLabel: (ctx) => {
                  const mk = sortedKeys[ctx.dataIndex];
                  const bucket = monthBuckets[mk] || [];
                  const ac = {};
                  bucket.forEach(r => { const a = ARTISTS[r.s[0]]; if (a) ac[a] = (ac[a]||0)+1; });
                  const top = Object.entries(ac).sort((a,b)=>b[1]-a[1])[0];
                  return top ? `#1 Artist: ${top[0]} (${top[1]} plays) · Click to drill down` : 'Click to drill down';
                }
              }
            }
          },
          scales: {
            y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#5a5a7a' } },
            x: { grid: { display: false }, ticks: { color: '#9aafc4', maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } }
          }
        }
      });
    } catch(e) { console.warn('Monthly chart fail:', e); }
  }
}

function renderRankedList(elId, items, nameFn, subFn, countFn) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!items || !items.length) {
    el.innerHTML = '<div class="loading">No data</div>';
    return;
  }
  const max = countFn(items[0]) || 1;
  el.innerHTML = items.slice(0,15).map((item,i) => {
    const pct = (countFn(item)/max*100).toFixed(1);
    const sub = subFn(item);
    return `<div class="ranked-item">
      <div class="ranked-num">${i+1}</div>
      <div class="ranked-info">
        <div class="ranked-name">${nameFn(item)}</div>
        ${sub ? `<div class="ranked-sub">${sub}</div>` : ''}
        <div class="ranked-bar-wrap"><div class="ranked-bar" style="width:${pct}%"></div></div>
      </div>
      <div class="ranked-count">${countFn(item).toLocaleString()}</div>
    </div>`;
  }).join('');
}

function renderAllTimeTopLists() {
  renderRankedList('list-artists', PC.top_artists, a=>a.artist, _=>null, a=>a.count);
  renderRankedList('list-tracks', PC.top_tracks, t=>t.track, t=>t.artist, t=>t.count);
  renderRankedList('list-albums', PC.top_albums, a=>a.album, a=>a.artist, a=>a.count);
}

// --- 2. Smart Query & Natural-Language Playlist Generator ---

function populatePlaylistYears() {
  const sel = document.getElementById('pl-year');
  if (!sel) return;
  const years = new Set();
  if (PC && PC.yearly) PC.yearly.forEach(y => years.add(y.year));
  for (let i = 0; i < SCROBBLES.length; i++) years.add(new Date(SCROBBLES[i][2] * 1000).getFullYear());
  const sorted = [...years].sort((a, b) => b - a);
  sel.innerHTML = sorted.map(y => `<option value="${y}">${y}</option>`).join('');
}

function updatePlaylistControls() {
  const m = document.getElementById('pl-mode').value;
  document.getElementById('pl-dow-wrap').style.display = m==='dow'?'':'none';
  document.getElementById('pl-month-wrap').style.display = m==='month'?'':'none';
  document.getElementById('pl-year-wrap').style.display = m==='year'?'':'none';
  document.getElementById('pl-range-wrap').style.display = m==='range'?'':'none';
  document.getElementById('pl-range-wrap2').style.display = m==='range'?'':'none';
}

function applySmartPreset(preset) {
  const qEl = document.getElementById('pl-smart-query');
  if (!qEl) return;
  const presets = {
    ghosts: 'forgotten ghosts >20 plays',
    deadofnight: 'hours 0-4 dead of night',
    commute: 'hours 6-9 morning commute',
    slyera: 'years 2022-2024 sly withers era',
    ohw: 'one hit wonders >25 plays',
    hiphop2019: 'year 2019 hilltop hoods or illy or eminem'
  };
  qEl.value = presets[preset] || preset;
  generatePlaylist();
}

function clearSmartQuery() {
  const qEl = document.getElementById('pl-smart-query');
  if (qEl) qEl.value = '';
  generatePlaylist();
}

function generatePlaylist() {
  const m = document.getElementById('pl-mode').value;
  const n = parseInt(document.getElementById('pl-n').value) || 40;
  const queryRaw = (document.getElementById('pl-smart-query')?.value || '').trim().toLowerCase();
  const dN = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const mN = ['','January','February','March','April','May','June','July','August','September','October','November','December'];

  let sorted = [];
  let totalMatchedPlays = 0;
  let lb = 'All Time';

  const ins = window.INSIGHTS_DATA || {};

  // Special Smart Query fast-paths (Forgotten Ghosts / One-Hit Wonders)
  if (queryRaw.includes('ghost')) {
    const minP = (() => { const m = queryRaw.match(/>\s*(\d+)/); return m ? parseInt(m[1]) : 20; })();
    const ghosts = (ins.ghosts || []).filter(g => g.count >= minP).slice(0, n);
    sorted = ghosts.map(g => ({ artist: g.artist, track: g.track, count: g.count, badge: `Last heard ${g.lastHeard}` }));
    totalMatchedPlays = sorted.reduce((s, x) => s + x.count, 0);
    lb = `Forgotten Ghosts (>${minP} plays, silent 2+ yrs)`;
  } else if (queryRaw.includes('one hit') || queryRaw.includes('ohw')) {
    const minP = (() => { const m = queryRaw.match(/>\s*(\d+)/); return m ? parseInt(m[1]) : 25; })();
    const ohw = (ins.oneHitWonders || []).filter(o => o.totalPlays >= minP).slice(0, n);
    sorted = ohw.map(o => ({ artist: o.artist, track: o.track, count: o.topTrackPlays, badge: `${o.sharePct}% of artist plays` }));
    totalMatchedPlays = sorted.reduce((s, x) => s + x.count, 0);
    lb = `One-Hit Wonders (≥75% on 1 song)`;
  } else {
    // Standard + Natural Language Query filter over SCROBBLES
    let f = SCROBBLES;
    if (!queryRaw) {
      if (m === 'dow') { const dv = parseInt(document.getElementById('pl-dow').value); lb = dN[dv] + 's'; f = SCROBBLES.filter(s => new Date(s[2]*1000).getDay() === dv); }
      else if (m === 'month') { const mv = parseInt(document.getElementById('pl-month').value); lb = mN[mv]; f = SCROBBLES.filter(s => new Date(s[2]*1000).getMonth() + 1 === mv); }
      else if (m === 'year') { const yv = parseInt(document.getElementById('pl-year').value); lb = 'Year ' + yv; f = SCROBBLES.filter(s => new Date(s[2]*1000).getFullYear() === yv); }
      else if (m === 'range') {
        const fromEl = document.getElementById('pl-from').value, toEl = document.getElementById('pl-to').value;
        const fromTs = fromEl ? new Date(fromEl).getTime()/1000 : 0;
        const toTs = toEl ? new Date(toEl).getTime()/1000 + 86400 : Infinity;
        lb = (fromEl || '…') + ' → ' + (toEl || '…');
        f = SCROBBLES.filter(s => s[2] >= fromTs && s[2] < toTs);
      }
    } else {
      lb = `Smart Query: "${queryRaw}"`;
      // Parse natural-language hour range e.g. "hours 0-4" or "hours 6-9"
      const hrMatch = queryRaw.match(/hours?\s+(\d{1,2})\s*[-–to]+\s*(\d{1,2})/);
      // Parse year range e.g. "2022-2024" or single year "2019"
      const yrRangeMatch = queryRaw.match(/(20\d{2})\s*[-–to]+\s*(20\d{2})/);
      const singleYrMatch = !yrRangeMatch ? queryRaw.match(/\b(20\d{2})\b/) : null;
      // Extract remaining artist/keyword tokens
      let cleanText = queryRaw
        .replace(/hours?\s+\d{1,2}\s*[-–to]+\s*\d{1,2}/g, '')
        .replace(/years?\s*20\d{2}\s*[-–to]+\s*20\d{2}/g, '')
        .replace(/\b(year|in|from|dead of night|morning commute|era)\b/g, '')
        .replace(/\b20\d{2}\b/g, '')
        .replace(/>\s*\d+\s*plays?/g, '')
        .trim();
      const keywords = cleanText ? cleanText.split(/\s+or\s+|,/).map(k => k.trim()).filter(Boolean) : [];

      f = SCROBBLES.filter(s => {
        const dt = new Date(s[2] * 1000);
        if (hrMatch) {
          const h1 = parseInt(hrMatch[1]), h2 = parseInt(hrMatch[2]);
          const h = dt.getHours();
          const inHr = h1 <= h2 ? (h >= h1 && h <= h2) : (h >= h1 || h <= h2);
          if (!inHr) return false;
        }
        if (yrRangeMatch) {
          const y1 = parseInt(yrRangeMatch[1]), y2 = parseInt(yrRangeMatch[2]);
          const yr = dt.getFullYear();
          if (yr < y1 || yr > y2) return false;
        } else if (singleYrMatch) {
          if (dt.getFullYear() !== parseInt(singleYrMatch[1])) return false;
        }
        if (keywords.length) {
          const an = (ARTISTS[s[0]] || '').toLowerCase();
          const tn = (TRACKS[s[1]]?.[1] || '').toLowerCase();
          if (!keywords.some(kw => an.includes(kw) || tn.includes(kw))) return false;
        }
        return true;
      });
    }

    const c = {};
    f.forEach(s => { c[s[1]] = (c[s[1]] || 0) + 1; });
    let pairs = Object.entries(c).sort((a,b) => b[1] - a[1]);

    // If compact dataset in Canvas and no specific scrobble hits for an older year, fall back to precomputed epoch/alltime
    if (pairs.length === 0 && PC && PC.top_tracks) {
      sorted = PC.top_tracks.slice(0, n).map(t => ({ artist: t.artist, track: t.track, count: t.count }));
      totalMatchedPlays = sorted.reduce((s, x) => s + x.count, 0);
    } else {
      sorted = pairs.slice(0, n).map(([ti, v]) => ({
        artist: TRACKS[ti]?.[0] || 'Unknown',
        track: TRACKS[ti]?.[1] || 'Unknown',
        count: v
      }));
      totalMatchedPlays = f.length;
    }
  }

  window._currentPlaylist = { label: lb, tracks: sorted.map(t => ({ artist: t.artist, track: t.track })) };
  if (typeof updateSpotifyUI === 'function') updateSpotifyUI();
  document.getElementById('pl-empty').style.display = 'none';
  document.getElementById('pl-results').style.display = 'block';
  document.getElementById('pl-meta').innerHTML = `<span><strong>${totalMatchedPlays.toLocaleString()}</strong> matching plays</span><span><strong>${lb}</strong></span>`;
  document.getElementById('pl-list').innerHTML = sorted.map((t, i) => `
    <div class="playlist-row">
      <div class="playlist-num">${i+1}</div>
      <div class="playlist-track">${t.track} ${t.badge ? `<span style="font-family:'DM Mono',monospace;font-size:9px;color:var(--cyan);margin-left:6px">[${t.badge}]</span>` : ''}</div>
      <div class="playlist-artist">${t.artist}</div>
      <div class="playlist-count">${t.count}</div>
    </div>`).join('');
  document.getElementById('pl-copy-text').value = `Playlist for ${lb}:\n` + sorted.map((t, i) => `${i+1}. "${t.track}" by ${t.artist} (${t.count} plays)`).join('\n');
}

function copyPlaylist() {
  const val = document.getElementById('pl-copy-text')?.value || '';
  copyTextSafe(val, () => {
    const b = document.getElementById('copy-feedback');
    if (b) { b.textContent = '✓ Copied!'; setTimeout(() => b.textContent = '', 2000); }
  });
}

// --- 3. Smart Dice Roll Discovery + Freeroll Economy ---

let _diceSortedTracks = null;
let _diceRolling = false;
let _diceHistory = [];
let _currentDiceMode = 'random'; // 'random' | 'ghosts' | 'ohw' | 'heavy'
const DICE_HISTORY_KEY = 'juzzy79_dice_history';
const MAX_DICE_HISTORY = 50;

function loadDiceHistory() {
  try { _diceHistory = JSON.parse(localStorage.getItem(DICE_HISTORY_KEY)) || []; } catch(e) { _diceHistory = []; }
}
function saveDiceHistory() {
  try { localStorage.setItem(DICE_HISTORY_KEY, JSON.stringify(_diceHistory.slice(0, MAX_DICE_HISTORY))); } catch(e) {}
}

function setDiceMode(mode) {
  _currentDiceMode = mode;
  document.querySelectorAll('.dice-mode-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
  });
  const modeDesc = {
    random: 'Pure 1–6 multi-hop random walk across your entire 18,812-track library.',
    ghosts: 'Forgotten Ghosts: 86 tracks with 20+ plays that you have not touched in 2+ years.',
    ohw: 'One-Hit Wonders: 96 artists where ≥75% of your plays are on a single track — roll to explore their full album.',
    heavy: 'Heavy Rotation / Freeroll: Roll strictly among your 100+ play favourite artists to trigger Freeroll / Deep-Cut Challenge bonuses.'
  };
  const subEl = document.getElementById('dice-mode-desc');
  if (subEl) subEl.textContent = modeDesc[mode] || '';
}
window.setDiceMode = setDiceMode;

function _buildDicePool() {
  const ins = window.INSIGHTS_DATA || {};
  if (_currentDiceMode === 'ghosts' && ins.ghosts && ins.ghosts.length) {
    return ins.ghosts.map((g, idx) => ({
      artist: g.artist,
      track: g.track,
      count: g.count,
      rank: idx + 1,
      extraMeta: `Ghost · Last heard ${g.lastHeard}`,
      modeTag: 'ghosts'
    }));
  }
  if (_currentDiceMode === 'ohw' && ins.oneHitWonders && ins.oneHitWonders.length) {
    return ins.oneHitWonders.map((o, idx) => ({
      artist: o.artist,
      track: o.track,
      count: o.topTrackPlays,
      rank: idx + 1,
      extraMeta: `One-Hit Wonder · ${o.sharePct}% of ${o.totalPlays} artist plays`,
      modeTag: 'ohw'
    }));
  }

  if (!_diceSortedTracks) {
    if (SCROBBLES.length >= 50000) {
      const trackCounts = {};
      SCROBBLES.forEach(s => { trackCounts[s[1]] = (trackCounts[s[1]] || 0) + 1; });
      _diceSortedTracks = Object.entries(trackCounts)
        .map(([trackIdx, count], idx) => {
          const t = TRACKS[parseInt(trackIdx)] || ['Unknown', 'Unknown'];
          return { artist: t[0], track: t[1], count, rank: idx + 1, modeTag: 'random' };
        })
        .sort((a, b) => b.count - a.count)
        .map((item, idx) => ({ ...item, rank: idx + 1 }));
    } else {
      const combined = [];
      (PC.top_tracks || []).forEach((t, idx) => {
        combined.push({ artist: t.artist, track: t.track, count: t.count, rank: idx + 1, modeTag: 'random' });
      });
      (ins.ghosts || []).forEach((g, idx) => {
        combined.push({ artist: g.artist, track: g.track, count: g.count, rank: 60 + idx, modeTag: 'random' });
      });
      (ins.oneHitWonders || []).forEach((o, idx) => {
        combined.push({ artist: o.artist, track: o.track, count: o.topTrackPlays, rank: 150 + idx, modeTag: 'random' });
      });
      _diceSortedTracks = combined;
    }
  }

  if (_currentDiceMode === 'heavy') {
    const heavyArtists = new Set((PC.top_artists || []).filter(a => a.count >= 100).map(a => a.artist.toLowerCase()));
    const filtered = _diceSortedTracks.filter(t => heavyArtists.has(t.artist.toLowerCase()));
    return filtered.length ? filtered : _diceSortedTracks.slice(0, 50);
  }

  return _diceSortedTracks;
}

function _getArtistAllTimePlays(artistName) {
  const low = (artistName || '').toLowerCase();
  const topMatch = (PC.top_artists || []).find(a => a.artist.toLowerCase() === low);
  if (topMatch) return topMatch.count;
  let cnt = 0;
  for (let i = 0; i < SCROBBLES.length; i++) {
    if ((ARTISTS[SCROBBLES[i][0]] || '').toLowerCase() === low) cnt++;
  }
  return cnt;
}

function rollDiceDiscovery() {
  if (_diceRolling) return;
  _diceRolling = true;

  const btn = document.getElementById('dice-roll-btn');
  const btnText = document.getElementById('dice-btn-text');
  const face = document.getElementById('dice-face');
  const hopEl = document.getElementById('hop-display');
  const resultEl = document.getElementById('discovery-result');
  const freerollEl = document.getElementById('freeroll-banner');

  btn.disabled = true;
  btnText.textContent = 'Rolling…';
  resultEl.style.display = 'none';
  if (freerollEl) freerollEl.style.display = 'none';

  const pool = _buildDicePool();
  const total = pool.length || 1;

  face.classList.add('rolling');
  let faceInterval = setInterval(() => {
    face.setAttribute('data-value', Math.floor(Math.random() * 6) + 1);
  }, 100);

  setTimeout(() => {
    clearInterval(faceInterval);
    const diceValue = Math.floor(Math.random() * 6) + 1;
    face.setAttribute('data-value', diceValue);
    face.classList.remove('rolling');

    let hop = 0;
    let lastIdx = 0;

    function doHop() {
      if (hop >= diceValue) {
        const winner = pool[lastIdx] || pool[0];
        const artistTotalPlays = _getArtistAllTimePlays(winner.artist);
        const isFreeroll = artistTotalPlays >= 100 || _currentDiceMode === 'heavy';

        document.getElementById('result-track').textContent = winner.track;
        document.getElementById('result-artist').textContent = winner.artist;
        const metaStr = winner.extraMeta
          ? `${winner.extraMeta} · ${winner.count.toLocaleString()} track plays`
          : `#${winner.rank.toLocaleString()} in pool · ${winner.count.toLocaleString()} track plays · ${artistTotalPlays.toLocaleString()} artist plays`;
        document.getElementById('result-meta').textContent = metaStr;
        resultEl.style.display = 'block';

        // Show Freeroll Bonus Banner if artist has >=100 plays
        if (freerollEl) {
          if (isFreeroll) {
            document.getElementById('freeroll-artist-name').textContent = `${winner.artist} (${artistTotalPlays.toLocaleString()} all-time plays)`;
            freerollEl.style.display = 'block';
          } else {
            freerollEl.style.display = 'none';
          }
        }

        // Search Spotify (now routed through PKCE user token first!)
        searchSpotify(winner.artist, winner.track).then(spotifyData => {
          const spotifyEl = document.getElementById('result-spotify');
          if (spotifyData) {
            document.getElementById('result-album-art').src = spotifyData.albumArt;
            document.getElementById('result-album-art').style.display = 'block';
            document.getElementById('result-album-name').textContent = spotifyData.album;
            const link = document.getElementById('result-spotify-link');
            link.href = spotifyData.spotifyUrl;
            spotifyEl.style.display = 'block';
          } else {
            spotifyEl.style.display = 'none';
          }
        });

        _diceHistory.unshift({
          track: winner.track,
          artist: winner.artist,
          rank: winner.rank,
          plays: winner.count,
          dice: diceValue,
          mode: _currentDiceMode,
          ts: Date.now()
        });
        if (_diceHistory.length > MAX_DICE_HISTORY) _diceHistory.pop();
        saveDiceHistory();
        renderDiceHistory(total);

        btn.disabled = false;
        btnText.textContent = 'Roll Again';
        _diceRolling = false;

        const commitBtn = document.getElementById('commit-btn');
        if (commitBtn) commitBtn.style.display = 'inline-block';
        return;
      }

      const randomIdx = Math.floor(Math.random() * total);
      const entry = pool[randomIdx] || pool[0];
      lastIdx = randomIdx;
      hop++;

      hopEl.innerHTML = `<div class="hop-track enter">${entry.track}</div><div class="hop-rank">${entry.artist} · #${entry.rank.toLocaleString()}</div>`;
      const delay = hop < diceValue ? 220 + (hop * 70) : 360;
      setTimeout(doHop, delay);
    }

    doHop();
  }, 900);
}

function acceptFreerollEasyWin() {
  showCommitmentModal(2, 'freeroll');
}
window.acceptFreerollEasyWin = acceptFreerollEasyWin;

function acceptFreerollChallenge() {
  const artist = document.getElementById('result-artist')?.textContent || 'Artist';
  const track = document.getElementById('result-track')?.textContent || 'Deep Cut';
  if (typeof addCommitment === 'function') {
    addCommitment(`${artist} — Deep-Cut Challenge Album`, artist, track, null, 5, 'challenge');
  }
}
window.acceptFreerollChallenge = acceptFreerollChallenge;

function copyDiscoveredArtist() {
  const artist = document.getElementById('result-artist').textContent;
  const track = document.getElementById('result-track').textContent;
  copyTextSafe(artist + ' - ' + track, () => {
    const fb = document.getElementById('dice-copy-feedback');
    if (fb) { fb.textContent = '✓ Copied!'; setTimeout(() => fb.textContent = '', 2000); }
  });
}

function renderDiceHistory(total) {
  const container = document.getElementById('dice-history');
  const list = document.getElementById('dice-history-list');
  if (!_diceHistory.length) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'block';
  list.innerHTML = _diceHistory.map((h, i) => {
    const modeBadge = h.mode && h.mode !== 'random' ? `[${h.mode.toUpperCase()}] ` : '';
    return `<div class="dice-history-item">
      <div class="dice-history-num">#${_diceHistory.length - i}</div>
      <div class="dice-history-track" title="${h.track}">${modeBadge}${h.track}</div>
      <div class="dice-history-artist" title="${h.artist}">${h.artist}</div>
      <div class="dice-history-rank">${h.plays} plays</div>
    </div>`;
  }).join('');
}

function clearDiceHistory() {
  _diceHistory = [];
  try { localStorage.removeItem(DICE_HISTORY_KEY); } catch(e) {}
  renderDiceHistory(0);
}

// --- 4. Commitments Base Storage Helpers ---

const COMMITMENTS_KEY = 'juzzy79_commitments';

function getCommitments() {
  try { return JSON.parse(localStorage.getItem(COMMITMENTS_KEY)) || []; }
  catch(e) { return []; }
}

function saveCommitments(commitments) {
  try { localStorage.setItem(COMMITMENTS_KEY, JSON.stringify(commitments)); } catch(e) {}
}

function abandonCommitment(id) {
  const commitments = getCommitments().filter(c => c.id !== id);
  saveCommitments(commitments);
  if (typeof renderCommitments === 'function') renderCommitments();
}

// --- 5. Friend Recommendations System (Canvas-Safe Modal) ---

const FRIENDS_KEY = 'juzzy79_friend_recommendations';

function getFriendRecommendations() {
  try { return JSON.parse(localStorage.getItem(FRIENDS_KEY)) || []; }
  catch(e) { return []; }
}

function saveFriendRecommendations(recommendations) {
  try { localStorage.setItem(FRIENDS_KEY, JSON.stringify(recommendations)); } catch(e) {}
}

function showAddRecommendationModal() {
  openAppDialog({
    title: 'Log Friend Recommendation',
    message: 'Add an album or track recommended by a friend. Completing it earns +1⚡ Credit and tracks their Trusted Ear score.',
    fields: [
      { id: 'friendName', placeholder: 'Friend Name (e.g. Matt, Dave)' },
      { id: 'artist', placeholder: 'Artist Name' },
      { id: 'albumOrTrack', placeholder: 'Album or Track Name' }
    ],
    confirmText: 'Add Recommendation',
    onConfirm: (vals) => {
      if (!vals.friendName || !vals.artist || !vals.albumOrTrack) {
        showAppToast('Please fill in friend name, artist, and album/track.');
        return;
      }
      addFriendRecommendation(vals.friendName, vals.artist, vals.albumOrTrack);
      showAppToast(`Added ${vals.artist} — "${vals.albumOrTrack}" from ${vals.friendName}`);
    }
  });
}

function addFriendRecommendation(friendName, artist, albumOrTrack) {
  const recs = getFriendRecommendations();
  recs.unshift({
    id: Date.now(),
    friendName,
    artist,
    albumOrTrack,
    addedAt: Date.now(),
    rating: null,
    status: 'pending'
  });
  saveFriendRecommendations(recs);
  renderFriendRecommendations();
}

function rateRecommendation(id, rating) {
  const recs = getFriendRecommendations();
  const idx = recs.findIndex(r => r.id === id);
  if (idx !== -1) {
    const wasUnrated = recs[idx].rating === null;
    recs[idx].rating = rating;
    recs[idx].status = rating >= 4 ? 'hell-yeah' : (rating <= 2 ? 'snore' : 'neutral');
    saveFriendRecommendations(recs);
    if (wasUnrated && typeof addCredits === 'function') {
      addCredits(1, `Rated ${recs[idx].friendName}'s recommendation`);
    }
    renderFriendRecommendations();
  }
}

function commitToFriendRec(id) {
  const recs = getFriendRecommendations();
  const r = recs.find(x => x.id === id);
  if (!r || typeof addCommitment !== 'function') return;
  addCommitment(r.albumOrTrack, r.artist, r.albumOrTrack, null, 2, 'friend');
}
window.commitToFriendRec = commitToFriendRec;

function renderFriendRecommendations() {
  const list = document.getElementById('friends-recommendations-list');
  if (!list) return;
  const recs = getFriendRecommendations();
  if (!recs.length) {
    list.innerHTML = `<div class="playlist-empty"><span class="big">NO RECOMMENDATIONS YET</span>Click "Add Recommendation" above to track friend suggestions and Trusted Ear ratings.</div>`;
    return;
  }
  const initials = name => (name || 'FR').split(' ').map(n => n[0]).join('').toUpperCase().slice(0,2);
  list.innerHTML = recs.map(r => `<div class="friend-rec-card">
    <div class="friend-rec-avatar">${initials(r.friendName)}</div>
    <div class="friend-rec-info">
      <div class="friend-rec-by">Recommended by ${r.friendName}</div>
      <div class="friend-rec-artist">${r.artist}</div>
      <div class="friend-rec-album">${r.albumOrTrack}</div>
    </div>
    <div class="friend-rec-rating" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <button class="btn btn-secondary" style="padding:4px 8px;font-size:10px" onclick="commitToFriendRec(${r.id})">Commit</button>
      ${[1,2,3,4,5].map(n => `<button class="friend-rec-rating-btn ${r.rating === n ? 'selected' : ''}" onclick="rateRecommendation(${r.id}, ${n})">${n <= 2 ? '😴' : (n === 3 ? '😐' : '🔥')}</button>`).join('')}
    </div>
  </div>`).join('');
}

function showMyRecommendations() {
  const recs = getFriendRecommendations();
  const trusted = {};
  recs.forEach(r => {
    if (!trusted[r.friendName]) trusted[r.friendName] = { total: 0, hits: 0 };
    trusted[r.friendName].total++;
    if (r.rating >= 4) trusted[r.friendName].hits++;
  });
  const lines = Object.entries(trusted).map(([f, s]) => `• ${f}: ${s.hits}/${s.total} Hell Yeahs`);
  openAppDialog({
    title: 'Trusted Ear Leaderboard',
    message: lines.length ? lines.join('\n') : 'Rate friend recommendations with 🔥 to build your Trusted Ear leaderboard!',
    hideCancel: true,
    confirmText: 'Close'
  });
}

// --- 6. Unified Pattern Intel & Musical Epochs Renderers ---

function renderUnifiedPatternIntel() {
  const container = document.getElementById('pattern-intel-body');
  if (!container) return;
  const DATA = (typeof recomputeInsightsData === 'function') ? recomputeInsightsData() : window.INSIGHTS_DATA;
  if (!DATA) return;

  const fmt = n => (n || 0).toLocaleString('en-AU');
  const dDate = s => { try { return new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return s; } };

  const bigDay = DATA.streaks.top_days[0] || { count: 241, date: '2020-05-14' };
  const biggestBinge = (DATA.binges.top_events || [])[0] || { count: 47, artist: 'RÜFÜS DU SOL', start: '9 Aug 2020' };
  const topArtist = (PC.top_artists || [])[0] || { artist: 'Hilltop Hoods', count: 2941 };
  const topTrack = (PC.top_tracks || [])[0] || { track: 'Clarkson', artist: 'Sly Withers', count: 312 };
  const topAlbum = (PC.top_albums || [])[0] || { album: 'Gardens', artist: 'Sly Withers', count: 1120 };

  const latestBinge = (DATA.binges.top_events || []).reduce((a,b) => (b.start_ts || 0) > (a.start_ts || 0) ? b : a, biggestBinge);
  const daysSinceBinge = Math.max(0, Math.floor((Date.now()/1000 - (latestBinge.start_ts || Date.now()/1000)) / 86400));

  const personaIcons = {
    'Dead of Night': '🌑', 'Early Bird': '🌅', 'Morning': '☕',
    'Lunch': '🌤', 'Afternoon': '🌞', 'Evening': '🌆', 'Night Owl': '🦉'
  };

  const totalScrobbles = DATA.totalHistoricalScrobbles || SCROBBLES.length;
  const donTotal = DATA.personas['Dead of Night']?.total || 0;
  const donPct = Math.round(donTotal / Math.max(1, totalScrobbles) * 100);

  container.innerHTML = `
    <!-- Hall of Fame -->
    <div style="margin-bottom:10px;font-family:'DM Mono',monospace;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--cyan)">★ Hall of Fame · Live Synced Records (${fmt(totalScrobbles)} Scrobbles)</div>
    <div class="pi-hof-grid">
      <div class="pi-hof-tile"><div class="stat-label">Biggest Day</div><div class="stat-value" style="color:var(--red);font-size:28px">${fmt(bigDay.count)}</div><div class="stat-sub">${dDate(bigDay.date)}</div></div>
      <div class="pi-hof-tile"><div class="stat-label">Longest Streak</div><div class="stat-value" style="color:var(--gold);font-size:28px">${fmt(DATA.streaks.longest)}d</div><div class="stat-sub">${dDate(DATA.streaks.longestStart)} → ${dDate(DATA.streaks.longestEnd)}</div></div>
      <div class="pi-hof-tile"><div class="stat-label">Biggest Binge</div><div class="stat-value" style="color:#a78bfa;font-size:28px">${fmt(biggestBinge.count)}×</div><div class="stat-sub">${biggestBinge.artist} (${biggestBinge.start})</div></div>
      <div class="pi-hof-tile"><div class="stat-label">#1 Artist</div><div class="stat-value" style="color:var(--cyan);font-size:28px">${fmt(topArtist.count)}</div><div class="stat-sub">${topArtist.artist}</div></div>
      <div class="pi-hof-tile"><div class="stat-label">#1 Track</div><div class="stat-value" style="color:var(--green);font-size:28px">${fmt(topTrack.count)}</div><div class="stat-sub">“${topTrack.track}” · ${topTrack.artist}</div></div>
      <div class="pi-hof-tile"><div class="stat-label">Since Major Binge</div><div class="stat-value" style="color:var(--gold);font-size:28px">${daysSinceBinge}d</div><div class="stat-sub">Last: ${latestBinge.artist} (${latestBinge.count}×)</div></div>
    </div>

    <!-- Temporal Personas -->
    <div style="margin:22px 0 10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap">
      <span style="font-family:'DM Mono',monospace;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--cyan)">01 · Temporal Personas (Real One-Pass Per-Hour Counts)</span>
      <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--text-mid)">Dead of Night (12am–5am): <strong>${fmt(donTotal)} plays (${donPct}%)</strong></span>
    </div>
    <div class="pi-persona-grid">
      ${Object.entries(DATA.personas).map(([slot, p]) => `
        <div class="pi-persona-card">
          <div style="font-size:20px;margin-bottom:6px">${personaIcons[slot] || '🎵'}</div>
          <div style="font-family:'DM Mono',monospace;font-size:10px;text-transform:uppercase;color:var(--text-dim)">${slot}</div>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:24px;color:var(--text);margin-bottom:8px">${fmt(p.total)} plays</div>
          ${(p.top_artists || []).slice(0, 4).map((a, idx) => `
            <div style="display:flex;justify-content:space-between;font-size:11px;color:${idx===0?'var(--text)':'var(--text-mid)'};padding:2px 0">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${a.artist}</span>
              <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim)">${a.count}</span>
            </div>
          `).join('')}
        </div>
      `).join('')}
    </div>

    <!-- Binges + Fixed Gateways & Pairs -->
    <div class="pi-two-col">
      <div class="dynamic-card">
        <div class="dynamic-card-title">02 · Top Binge Sessions (5+ Consecutive Plays)</div>
        <div class="dynamic-card-subtitle">${fmt(DATA.binges.total_events)} career obsession episodes detected</div>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px">
          ${(DATA.binges.top_events || []).slice(0, 6).map((ev, i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border)">
              <div>
                <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--red);margin-right:8px">#${i+1}</span>
                <strong style="color:var(--text)">${ev.artist}</strong>
                <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim);margin-left:6px">${ev.start} · ${ev.unique_tracks} tracks</span>
              </div>
              <span style="font-family:'Bebas Neue',sans-serif;font-size:22px;color:var(--gold)">${ev.count}×</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="dynamic-card">
        <div class="dynamic-card-title">03 · True Gateway Artists &amp; Session Pairs (Fixed Math)</div>
        <div class="dynamic-card-subtitle">Artists playing immediately before a first-ever artist discovery in the same session</div>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px">
          ${(DATA.pairs.top_gateways || []).slice(0, 5).map(g => `
            <div style="padding-bottom:8px;border-bottom:1px solid var(--border)">
              <div style="display:flex;justify-content:space-between;margin-bottom:4px">
                <strong style="color:var(--text)">${g.artist}</strong>
                <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--cyan)">→ introduced ${g.count} artists</span>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px">
                ${(g.introduced || []).slice(0, 5).map(x => `<span style="font-family:'DM Mono',monospace;font-size:9px;padding:2px 6px;background:var(--surface2);border:1px solid var(--border);border-radius:4px;color:var(--text-mid)">${x}</span>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}
window.renderUnifiedPatternIntel = renderUnifiedPatternIntel;

function buildEpochPlaylist(epochId) {
  const qEl = document.getElementById('pl-smart-query');
  if (!qEl) return;
  const map = {
    '2009-2016': 'years 2009-2016',
    '2018': 'year 2018',
    '2019': 'year 2019',
    '2020': 'year 2020',
    '2021': 'year 2021',
    '2022-2024': 'years 2022-2024',
    '2025-2026': 'years 2025-2026'
  };
  qEl.value = map[epochId] || `year ${epochId}`;
  generatePlaylist();
  const plSec = document.getElementById('playlist');
  if (plSec) plSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showAppToast(`Loaded Epoch ${epochId} into Playlist Builder!`);
}
window.buildEpochPlaylist = buildEpochPlaylist;

function renderMusicalEpochs() {
  const container = document.getElementById('epochs-body');
  if (!container) return;
  const DATA = window.INSIGHTS_DATA || (typeof recomputeInsightsData === 'function' ? recomputeInsightsData() : null);
  const epochs = DATA?.epochs || [];
  if (!epochs.length) {
    container.innerHTML = '<div class="loading">No epoch data available</div>';
    return;
  }

  container.innerHTML = `
    <div class="rolling-narrative" style="margin-bottom:18px">
      <div class="rolling-narrative-inner">
        <div class="rolling-narrative-icon">◈</div>
        <div class="rolling-narrative-body">
          <div class="rolling-narrative-title">16-Year Taste-Drift &amp; Musical Epochs (2009–2026)</div>
          <div class="rolling-narrative-text">Cosine-similarity vector analysis across your 104,506+ scrobbles segments your library into <strong>7 distinct eras</strong> — tracking how your anchor artists shifted from <strong>Daughtry &amp; Eminem (2015–16)</strong> → <strong>Randy Houser Country Detour (2018, 92% taste shift)</strong> → <strong>Hilltop Hoods Aussie Rap Boom (2019)</strong> → <strong>Skillet &amp; Yellowcard (2020)</strong> → <strong>The Butterfly Effect (2021)</strong> → <strong>3-Year Sly Withers Punk/Emo Reign (2022–24)</strong> → <strong>Hilltop Hoods &amp; Papa Roach (2025–26)</strong>.</div>
        </div>
      </div>
    </div>
    <div class="epochs-grid">
      ${epochs.map((ep, idx) => `
        <div class="epoch-card">
          <div class="epoch-card-bar" style="background:${ep.color}"></div>
          <div>
            <div class="epoch-header">
              <div class="epoch-years" style="color:${ep.color}">${ep.id}</div>
              <div class="epoch-drift">${idx === 0 ? 'BASELINE ERA' : `⚡ ${ep.driftPct}% Taste Shift`}</div>
            </div>
            <div class="epoch-title">${ep.title}</div>
            <div class="epoch-vibe">${ep.vibe}</div>
            <div class="epoch-metrics">
              <div><div class="epoch-metric-val">${ep.plays.toLocaleString()}</div><div class="epoch-metric-lbl">Scrobbles</div></div>
              <div><div class="epoch-metric-val">${ep.newArtists.toLocaleString()}</div><div class="epoch-metric-lbl">New Artists</div></div>
              <div><div class="epoch-metric-val">${ep.peakHour}:00</div><div class="epoch-metric-lbl">Peak Hour</div></div>
            </div>
            <div class="epoch-artists">
              <div style="font-family:'DM Mono',monospace;font-size:9px;color:var(--text-dim);text-transform:uppercase;margin-bottom:2px">Anchor Artists</div>
              ${(ep.topArtists || []).slice(0, 4).map((a, i) => `
                <div class="epoch-artist-row">
                  <span style="${i===0?'color:var(--text);font-weight:600':''}">${i+1}. ${a.artist}</span>
                  <span style="font-family:'DM Mono',monospace;font-size:11px;color:${ep.color}">${a.count.toLocaleString()}</span>
                </div>
              `).join('')}
            </div>
          </div>
          <button class="btn btn-secondary" style="width:100%;font-size:11px;padding:8px" onclick="buildEpochPlaylist('${ep.id}')">
            ▶ Load ${ep.id} Era into Playlist Builder
          </button>
        </div>
      `).join('')}
    </div>
  `;
}
window.renderMusicalEpochs = renderMusicalEpochs;

// --- 7. Orchestrator ---

function init() {
  loadDiceHistory();
  populatePlaylistYears();
  if (typeof renderCreditsUI === 'function') renderCreditsUI();
  if (typeof renderCommitments === 'function') renderCommitments();
  renderFriendRecommendations();

  if (typeof initDynamicUI === 'function') initDynamicUI();
  if (typeof initRollingUI === 'function') initRollingUI();

  if (typeof handleSpotifyRedirect === 'function') {
    handleSpotifyRedirect().then(() => updateSpotifyUI()).catch(() => updateSpotifyUI());
  } else if (typeof updateSpotifyUI === 'function') {
    updateSpotifyUI();
  }

  const comps = [
    { name: 'Today', fn: () => { if (typeof renderTodayPanel === 'function') renderTodayPanel(); } },
    { name: 'Heatmap', fn: renderHourHeatmap },
    { name: 'DOW', fn: renderDOW },
    { name: 'Charts', fn: renderCharts },
    { name: 'AllTimeLists', fn: renderAllTimeTopLists }
  ];
  comps.forEach(c => { try { c.fn(); } catch(e) { console.warn(c.name, e); } });
  loadRecent().then(() => startCountdown()).catch(() => startCountdown());

  if (typeof syncScrobbles === 'function') {
    syncScrobbles(updateSyncStatus)
      .then(() => onScrobblesUpdated())
      .catch(e => console.warn('[Sync] startup sync failed', e));
  }
}

function onScrobblesUpdated() {
  _diceSortedTracks = null;
  try { if (typeof recomputeAllTimeLeaderboards === 'function') recomputeAllTimeLeaderboards(); } catch(e) {}
  try { if (typeof recomputeInsightsData === 'function') recomputeInsightsData(); } catch(e) {}
  try { renderHourHeatmap(); } catch(e) {}
  try { renderDOW(); } catch(e) {}
  try { renderCharts(); } catch(e) {}
  try { renderAllTimeTopLists(); } catch(e) {}
  try { populatePlaylistYears(); } catch(e) {}
  if (typeof invalidateRollingCache === 'function') invalidateRollingCache();
  if (typeof invalidateDynamicCache === 'function') invalidateDynamicCache();
  try { renderCommitments(); } catch(e) {}
  try { if (typeof renderTodayPanel === 'function') renderTodayPanel(); } catch(e) {}
  try {
    ['rolling', 'behavioral', 'velocity', 'pattern-intel', 'epochs'].forEach(sec => {
      const el = document.getElementById(sec);
      if (el && el.style.display === 'block' && typeof showDynamicSection === 'function') showDynamicSection(sec);
    });
  } catch(e) {}
}

function updateSyncStatus(stage, info) {
  info = info || {};
  const log = document.getElementById('sync-log');
  const bar = document.getElementById('sync-bar');
  const msgs = {
    checking: 'Checking Last.fm for new scrobbles…',
    found: `Found ${info.total?.toLocaleString?.() || info.total} new scrobbles across ${info.pages} page(s)…`,
    fetching: `Fetching page ${info.page} of ${info.pages}…`,
    uptodate: 'Already up to date — nothing new to sync.',
    done: `Synced ${info.added?.toLocaleString?.() || info.added} new scrobbles. ✓`,
    error: 'Sync error — check your connection.'
  };
  const msg = msgs[stage] || stage;
  if (log) log.textContent = msg;
  if (bar) {
    let pct = 10;
    if (stage === 'found') pct = 20;
    else if (stage === 'fetching') pct = 20 + Math.round((info.page / Math.max(info.pages, 1)) * 70);
    else if (stage === 'done' || stage === 'uptodate') pct = 100;
    bar.style.width = pct + '%';
  }
}

window.addEventListener('load', init);
