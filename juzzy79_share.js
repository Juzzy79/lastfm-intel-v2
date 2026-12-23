// juzzy79 Last.fm — Shareable Story Cards
// Renders 1080×1920 (9:16) "Wrapped"-style stat cards on a <canvas> and exports
// them as PNGs. Pure canvas (no libs, no remote images) so export never taints.
// Pick which cards to make, swipe the preview, download one or all.

const SW = 1080, SH = 1920;

// ---------- low-level draw helpers ----------

function _rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function _T(ctx, str, x, y, font, color, align, spacing) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'alphabetic';
  try { ctx.letterSpacing = (spacing || 0) + 'px'; } catch (e) {}
  ctx.fillText(str, x, y);
  try { ctx.letterSpacing = '0px'; } catch (e) {}
}

// Shrink a Bebas number/word until it fits maxW
function _fitFont(ctx, str, maxW, base, weight) {
  let s = base;
  for (;;) {
    ctx.font = `${weight || 400} ${s}px "Bebas Neue"`;
    if (ctx.measureText(str).width <= maxW || s <= 48) break;
    s -= 6;
  }
  return ctx.font;
}

function _bg(ctx, accent) {
  ctx.clearRect(0, 0, SW, SH);
  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, SW, SH);
  const g = ctx.createRadialGradient(SW / 2, 470, 60, SW / 2, 470, 980);
  g.addColorStop(0, accent + '40');
  g.addColorStop(1, 'rgba(7,7,9,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, SW, SH);
  const g2 = ctx.createLinearGradient(0, SH - 560, 0, SH);
  g2.addColorStop(0, 'rgba(7,7,9,0)');
  g2.addColorStop(1, accent + '14');
  ctx.fillStyle = g2; ctx.fillRect(0, SH - 560, SW, 560);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2; _rr(ctx, 40, 40, SW - 80, SH - 80, 30); ctx.stroke();
  ctx.fillStyle = accent; _rr(ctx, 40, 40, SW - 80, 9, 4); ctx.fill();
}

function _eyebrow(ctx) {
  _T(ctx, 'JUZZY79 · LAST.FM INTEL', SW / 2, 180, '400 30px "DM Mono"', 'rgba(255,255,255,0.4)', 'center', 8);
}
function _category(ctx, txt) {
  _T(ctx, txt, SW / 2, 470, '400 40px "DM Mono"', 'rgba(255,255,255,0.62)', 'center', 7);
}
function _footer(ctx, accent) {
  _T(ctx, '♪ MANUAL OVERRIDE', SW / 2, SH - 150, '400 32px "DM Mono"', accent, 'center', 6);
  _T(ctx, new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }), SW / 2, SH - 100, '400 26px "DM Mono"', 'rgba(255,255,255,0.32)', 'center', 2);
}
function _fmt(n) { return (n == null ? 0 : n).toLocaleString('en-AU'); }
function _niceDate(s) { try { return new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return s; } }

// A reusable "one big number" layout
function _heroStat(ctx, accent, category, value, unit, sub) {
  _bg(ctx, accent); _eyebrow(ctx); _category(ctx, category);
  ctx.font = _fitFont(ctx, value, SW - 200, 360);
  _T(ctx, value, SW / 2, 1000, ctx.font, '#f2f2f7', 'center', 0);
  if (unit) _T(ctx, unit, SW / 2, 1110, '400 60px "DM Mono"', accent, 'center', 6);
  if (sub) _T(ctx, sub, SW / 2, 1230, '400 38px "DM Sans"', 'rgba(255,255,255,0.6)', 'center', 0);
  _footer(ctx, accent);
}

// ---------- data gathering ----------

function _dayKeyLocal(ts) {
  const d = new Date(ts * 1000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function _biggestDay() {
  const c = {};
  for (let i = 0; i < SCROBBLES.length; i++) { const k = _dayKeyLocal(SCROBBLES[i][2]); c[k] = (c[k] || 0) + 1; }
  let best = null;
  for (const k in c) if (!best || c[k] > best.count) best = { date: k, count: c[k] };
  return best;
}
function _longestStreak() {
  const days = [...new Set(SCROBBLES.map(s => _dayKeyLocal(s[2])))].sort();
  if (!days.length) return null;
  let longest = 1, cur = 1, start = days[0], ls = days[0], le = days[0];
  for (let i = 1; i < days.length; i++) {
    const diff = (new Date(days[i]) - new Date(days[i - 1])) / 86400000;
    if (diff === 1) { cur++; if (cur > longest) { longest = cur; ls = start; le = days[i]; } }
    else { cur = 1; start = days[i]; }
  }
  return { days: longest, start: ls, end: le };
}
function _biggestBinge() {
  let bestA = -1, bestC = 0, a = -1, c = 0, ts = 0, bts = 0;
  for (let i = 0; i < SCROBBLES.length; i++) {
    if (SCROBBLES[i][0] === a) c++;
    else { if (c > bestC) { bestC = c; bestA = a; bts = ts; } a = SCROBBLES[i][0]; c = 1; ts = SCROBBLES[i][2]; }
  }
  if (c > bestC) { bestC = c; bestA = a; bts = ts; }
  return bestA >= 0 ? { artist: ARTISTS[bestA], count: bestC, date: _dayKeyLocal(bts) } : null;
}
async function _genreFingerprint() {
  const top = (PC.top_artists || []).slice(0, 15);
  if (typeof getArtistTags === 'function') {
    const cache = JSON.parse(localStorage.getItem('lfm_artist_tags_v1') || '{}');
    for (const a of top) { if (!cache[a.artist.toLowerCase()]) { try { await getArtistTags(a.artist); } catch (e) {} } }
  }
  const fresh = JSON.parse(localStorage.getItem('lfm_artist_tags_v1') || '{}');
  const stop = (typeof _GENRE_STOP_TAGS !== 'undefined') ? _GENRE_STOP_TAGS : new Set();
  const counts = {};
  top.forEach(a => (fresh[a.artist.toLowerCase()] || []).slice(0, 3).forEach(t => {
    if (!stop.has(t.name)) counts[t.name] = (counts[t.name] || 0) + a.count;
  }));
  return Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([genre, count]) => ({ genre, count }));
}
function _thisWeek() {
  const t7 = (typeof computeRollingToplists === 'function') ? computeRollingToplists(7) : { artists: [], tracks: [], total: 0 };
  const newRot = (typeof getNewToRotation === 'function') ? getNewToRotation(7) : { artists: [] };
  return { topArtist: t7.artists[0], topTrack: t7.tracks[0], total: t7.total, newArtists: newRot.artists.length };
}

async function gatherShareData() {
  const first = SCROBBLES[0][2], last = SCROBBLES[SCROBBLES.length - 1][2];
  const years = Math.max(1, Math.floor((last - first) / (365.25 * 86400)));
  const total = SCROBBLES.length;
  const top = (PC.top_artists || [])[0];
  return {
    totals: { scrobbles: total, artists: ARTISTS.length, tracks: TRACKS.length, years },
    topArtist: top ? { name: top.artist, count: top.count, pct: Math.round(top.count / total * 1000) / 10 } : null,
    topTrack: (PC.top_tracks || [])[0] || null,
    topAlbum: (PC.top_albums || [])[0] || null,
    today: (typeof computeTodayStats === 'function') ? computeTodayStats() : null,
    biggestDay: _biggestDay(),
    longestStreak: _longestStreak(),
    biggestBinge: _biggestBinge(),
    genres: await _genreFingerprint(),
    thisWeek: _thisWeek(),
    activeReceipt: window._selectedReceiptForShare || (typeof getCollectorReceipts === 'function' ? getCollectorReceipts()[0] : null)
  };
}

// ---------- card definitions ----------

const SHARE_CARDS = [
  {
    id: 'snapshot', label: 'Snapshot · totals', accent: '#ff3040', def: true,
    has: S => true,
    draw: (ctx, S) => {
      _bg(ctx, '#ff3040'); _eyebrow(ctx); _category(ctx, 'ALL-TIME');
      _T(ctx, _fmt(S.totals.scrobbles), SW / 2, 980, _fitFont(ctx, _fmt(S.totals.scrobbles), SW - 200, 360) && ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, 'SCROBBLES', SW / 2, 1090, '400 56px "DM Mono"', '#ff3040', 'center', 8);
      const cols = [['Artists', S.totals.artists], ['Tracks', S.totals.tracks], ['Years', S.totals.years]];
      const cw = (SW - 200) / 3;
      cols.forEach((c, i) => {
        const cx = 100 + cw * i + cw / 2;
        _T(ctx, _fmt(c[1]), cx, 1380, '400 86px "Bebas Neue"', '#f2f2f7', 'center', 0);
        _T(ctx, c[0].toUpperCase(), cx, 1440, '400 28px "DM Mono"', 'rgba(255,255,255,0.45)', 'center', 4);
      });
      _footer(ctx, '#ff3040');
    }
  },
  {
    id: 'artist', label: '#1 Artist', accent: '#00d4ff', def: true,
    has: S => !!S.topArtist,
    draw: (ctx, S) => {
      _bg(ctx, '#00d4ff'); _eyebrow(ctx); _category(ctx, 'YOUR #1 ARTIST');
      ctx.font = _fitFont(ctx, S.topArtist.name, SW - 160, 180);
      _T(ctx, S.topArtist.name, SW / 2, 920, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, _fmt(S.topArtist.count), SW / 2, 1180, '400 200px "Bebas Neue"', '#00d4ff', 'center', 0);
      _T(ctx, 'PLAYS · ' + S.topArtist.pct + '% OF EVERYTHING', SW / 2, 1270, '400 38px "DM Mono"', 'rgba(255,255,255,0.55)', 'center', 4);
      _footer(ctx, '#00d4ff');
    }
  },
  {
    id: 'track', label: '#1 Track', accent: '#00e676', def: true,
    has: S => !!S.topTrack,
    draw: (ctx, S) => {
      _bg(ctx, '#00e676'); _eyebrow(ctx); _category(ctx, 'MOST-PLAYED TRACK');
      ctx.font = _fitFont(ctx, '“' + S.topTrack.track + '”', SW - 160, 150);
      _T(ctx, '“' + S.topTrack.track + '”', SW / 2, 880, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, S.topTrack.artist, SW / 2, 970, '400 46px "DM Sans"', 'rgba(255,255,255,0.7)', 'center', 0);
      _T(ctx, _fmt(S.topTrack.count), SW / 2, 1230, '400 200px "Bebas Neue"', '#00e676', 'center', 0);
      _T(ctx, 'PLAYS', SW / 2, 1310, '400 40px "DM Mono"', 'rgba(255,255,255,0.55)', 'center', 8);
      _footer(ctx, '#00e676');
    }
  },
  {
    id: 'album', label: '#1 Album', accent: '#f5a623', def: false,
    has: S => !!S.topAlbum,
    draw: (ctx, S) => {
      _bg(ctx, '#f5a623'); _eyebrow(ctx); _category(ctx, 'MOST-PLAYED ALBUM');
      ctx.font = _fitFont(ctx, S.topAlbum.album, SW - 160, 150);
      _T(ctx, S.topAlbum.album, SW / 2, 880, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, S.topAlbum.artist, SW / 2, 970, '400 46px "DM Sans"', 'rgba(255,255,255,0.7)', 'center', 0);
      _T(ctx, _fmt(S.topAlbum.count), SW / 2, 1230, '400 200px "Bebas Neue"', '#f5a623', 'center', 0);
      _T(ctx, 'PLAYS', SW / 2, 1310, '400 40px "DM Mono"', 'rgba(255,255,255,0.55)', 'center', 8);
      _footer(ctx, '#f5a623');
    }
  },
  {
    id: 'streak', label: 'Current streak', accent: '#00d4ff', def: false,
    has: S => !!S.today,
    draw: (ctx, S) => _heroStat(ctx, '#00d4ff', 'CURRENT STREAK', _fmt(S.today.streak), S.today.streak === 1 ? 'DAY' : 'DAYS',
      S.today.weekCount + ' scrobbles in the last 7 days')
  },
  {
    id: 'bigday', label: 'Biggest day ever', accent: '#ff3040', def: true,
    has: S => !!S.biggestDay,
    draw: (ctx, S) => _heroStat(ctx, '#ff3040', 'BIGGEST DAY EVER', _fmt(S.biggestDay.count), 'PLAYS IN ONE DAY', _niceDate(S.biggestDay.date))
  },
  {
    id: 'longstreak', label: 'Longest streak', accent: '#f5a623', def: false,
    has: S => !!S.longestStreak,
    draw: (ctx, S) => _heroStat(ctx, '#f5a623', 'LONGEST STREAK', _fmt(S.longestStreak.days), 'DAYS IN A ROW',
      _niceDate(S.longestStreak.start) + '  →  ' + _niceDate(S.longestStreak.end))
  },
  {
    id: 'binge', label: 'Biggest binge', accent: '#a78bfa', def: true,
    has: S => !!S.biggestBinge,
    draw: (ctx, S) => {
      _bg(ctx, '#a78bfa'); _eyebrow(ctx); _category(ctx, 'BIGGEST BINGE');
      _T(ctx, _fmt(S.biggestBinge.count) + '×', SW / 2, 980, '400 300px "Bebas Neue"', '#a78bfa', 'center', 0);
      ctx.font = _fitFont(ctx, S.biggestBinge.artist, SW - 160, 110);
      _T(ctx, S.biggestBinge.artist, SW / 2, 1150, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, 'IN A ROW · ' + _niceDate(S.biggestBinge.date), SW / 2, 1230, '400 34px "DM Mono"', 'rgba(255,255,255,0.55)', 'center', 4);
      _footer(ctx, '#a78bfa');
    }
  },
  {
    id: 'genres', label: 'Genre fingerprint', accent: '#00e676', def: true,
    has: S => S.genres && S.genres.length > 0,
    draw: (ctx, S) => {
      _bg(ctx, '#00e676'); _eyebrow(ctx); _category(ctx, 'YOUR GENRE FINGERPRINT');
      const max = S.genres[0].count || 1;
      const palette = ['#00e676', '#00d4ff', '#f5a623', '#ff3040', '#a78bfa', '#ff6ec7'];
      let y = 700;
      S.genres.forEach((g, i) => {
        const bw = 120 + (g.count / max) * (SW - 360);
        ctx.fillStyle = palette[i % palette.length] + '33';
        _rr(ctx, 120, y, bw, 110, 16); ctx.fill();
        ctx.fillStyle = palette[i % palette.length];
        _rr(ctx, 120, y, 10, 110, 5); ctx.fill();
        _T(ctx, g.genre, 160, y + 72, '400 56px "Bebas Neue"', '#f2f2f7', 'left', 1);
        y += 150;
      });
      _footer(ctx, '#00e676');
    }
  },
  {
    id: 'onthisday', label: 'On this day', accent: '#f5a623', def: false,
    has: S => !!(S.today && S.today.flashback),
    draw: (ctx, S) => {
      const f = S.today.flashback;
      _bg(ctx, '#f5a623'); _eyebrow(ctx); _category(ctx, 'ON THIS DAY');
      _T(ctx, f.yearsAgo + (f.yearsAgo === 1 ? ' YEAR' : ' YEARS') + ' AGO', SW / 2, 880, '400 90px "Bebas Neue"', '#f5a623', 'center', 4);
      _T(ctx, 'you were playing', SW / 2, 980, '400 40px "DM Sans"', 'rgba(255,255,255,0.55)', 'center', 0);
      ctx.font = _fitFont(ctx, f.artist, SW - 160, 150);
      _T(ctx, f.artist, SW / 2, 1180, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, f.plays + ' plays that day', SW / 2, 1270, '400 36px "DM Mono"', 'rgba(255,255,255,0.55)', 'center', 2);
      _footer(ctx, '#f5a623');
    }
  },
  {
    id: 'thisweek', label: 'This week recap', accent: '#00d4ff', def: false,
    has: S => !!(S.thisWeek && S.thisWeek.topArtist),
    draw: (ctx, S) => {
      const w = S.thisWeek;
      _bg(ctx, '#00d4ff'); _eyebrow(ctx); _category(ctx, 'THIS WEEK IN MUSIC');
      _T(ctx, _fmt(w.total), SW / 2, 760, '400 200px "Bebas Neue"', '#00d4ff', 'center', 0);
      _T(ctx, 'SCROBBLES · LAST 7 DAYS', SW / 2, 840, '400 34px "DM Mono"', 'rgba(255,255,255,0.5)', 'center', 4);
      _T(ctx, 'ON HEAVY ROTATION', SW / 2, 1040, '400 32px "DM Mono"', 'rgba(255,255,255,0.45)', 'center', 5);
      ctx.font = _fitFont(ctx, w.topArtist.name, SW - 160, 130);
      _T(ctx, w.topArtist.name, SW / 2, 1170, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, w.topArtist.plays + ' plays', SW / 2, 1240, '400 38px "DM Sans"', 'rgba(255,255,255,0.6)', 'center', 0);
      if (w.newArtists) _T(ctx, '+ ' + w.newArtists + ' new artist' + (w.newArtists > 1 ? 's' : '') + ' discovered', SW / 2, 1360, '400 36px "DM Sans"', '#00e676', 'center', 0);
      _footer(ctx, '#00d4ff');
    }
  },
  {
    id: 'receipt', label: 'Collector Receipt · Proof of Listening', accent: '#00e676', def: true,
    has: S => !!(S.activeReceipt),
    draw: (ctx, S) => {
      const R = S.activeReceipt;
      const rarityColors = { MYTHIC: '#ff3040', LEGENDARY: '#f5a623', EPIC: '#a78bfa', RARE: '#00d4ff', COMMON: '#00e676' };
      const acc = rarityColors[R.rarity] || '#00e676';
      _bg(ctx, acc);
      _eyebrow(ctx);
      // Receipt outer paper frame
      ctx.fillStyle = 'rgba(13, 17, 23, 0.94)';
      ctx.strokeStyle = acc;
      ctx.lineWidth = 3;
      _rr(ctx, 110, 240, SW - 220, SH - 440, 24);
      ctx.fill();
      ctx.stroke();

      _T(ctx, 'PROOF OF LISTENING RECEIPT', SW / 2, 330, '400 34px "DM Mono"', acc, 'center', 5);
      _T(ctx, R.serial + '  ·  ' + R.rarity + ' TIER', SW / 2, 385, '400 28px "DM Mono"', 'rgba(255,255,255,0.65)', 'center', 3);

      // Dashed divider
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(160, 430); ctx.lineTo(SW - 160, 430); ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = _fitFont(ctx, R.album, SW - 320, 110);
      _T(ctx, R.album, SW / 2, 555, ctx.font, '#f2f2f7', 'center', 0);
      _T(ctx, R.artist, SW / 2, 625, '400 42px "DM Sans"', acc, 'center', 0);

      // Track checklist
      const trks = (R.tracks || []).slice(0, 8);
      let ty = 720;
      trks.forEach((t, idx) => {
        const num = String(idx + 1).padStart(2, '0');
        const label = t.length > 34 ? t.slice(0, 34) + '…' : t;
        _T(ctx, `${num}. ${label}`, 180, ty, '400 28px "DM Mono"', '#e2e2f0', 'left', 1);
        _T(ctx, '✓ SCROBBLED', SW - 180, ty, '400 24px "DM Mono"', '#00e676', 'right', 2);
        ty += 64;
      });

      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(160, 1280); ctx.lineTo(SW - 160, 1280); ctx.stroke();
      ctx.setLineDash([]);

      _T(ctx, `VERIFIED: ${R.heard}/${R.totalTracks} TRACKS (100%)`, 180, 1350, '400 30px "DM Mono"', '#f2f2f7', 'left', 2);
      _T(ctx, `+${R.creditsEarned || 3} CREDITS`, SW - 180, 1350, '400 30px "DM Mono"', acc, 'right', 2);
      _T(ctx, `DATE: ${R.verifiedAt}   ·   VERDICT: ${R.verdict === 'snore' ? 'SNORE' : 'HELL YEAH'}`, 180, 1410, '400 26px "DM Mono"', 'rgba(255,255,255,0.6)', 'left', 1);
      _T(ctx, `HASH: ${R.hash || 'LFM-VERIFIED'}`, 180, 1465, '400 24px "DM Mono"', 'rgba(255,255,255,0.4)', 'left', 2);

      _footer(ctx, acc);
    }
  }
];

// ---------- modal + preview + export ----------

let _shareSelected = [];   // ids in order
let _shareIndex = 0;
let _shareDataCache = null;

function _ensureFonts() {
  try {
    return Promise.all([
      document.fonts.load('400 200px "Bebas Neue"'),
      document.fonts.load('400 30px "DM Mono"'),
      document.fonts.load('400 40px "DM Sans"')
    ]).then(() => document.fonts.ready);
  } catch (e) { return Promise.resolve(); }
}

function _buildShareModal() {
  if (document.getElementById('share-modal')) return;
  const m = document.createElement('div');
  m.id = 'share-modal';
  m.className = 'share-modal';
  m.innerHTML = `
    <div class="share-panel">
      <button class="sync-close" onclick="closeShareModal()">✕</button>
      <div class="sync-panel-title">Share Cards</div>
      <div class="sync-panel-sub">Pick the stats you want, swipe the preview, and download phone-sized cards (1080×1920) to post.</div>
      <div class="share-body">
        <div class="share-picker" id="share-picker"></div>
        <div class="share-preview-wrap">
          <button class="share-nav" id="share-prev" onclick="shareNav(-1)">‹</button>
          <div class="share-canvas-frame"><canvas id="share-canvas" width="${SW}" height="${SH}"></canvas></div>
          <button class="share-nav" id="share-next" onclick="shareNav(1)">›</button>
        </div>
      </div>
      <div class="share-meta" id="share-meta"></div>
      <div class="sync-actions">
        <button class="btn btn-primary" onclick="downloadCurrentCard()">Download This Card</button>
        <button class="btn btn-secondary" onclick="downloadAllCards()">Download All Selected</button>
      </div>
    </div>`;
  document.body.appendChild(m);

  const style = document.createElement('style');
  style.textContent = `
    .share-modal{position:fixed;inset:0;background:rgba(4,4,8,0.82);backdrop-filter:blur(6px);z-index:2000;display:none;align-items:center;justify-content:center;padding:20px}
    .share-modal.open{display:flex}
    .share-panel{background:var(--surface,#0c0c12);border:1px solid var(--border,#1e1e2e);border-radius:18px;padding:28px;max-width:760px;width:100%;position:relative;max-height:92vh;overflow:auto}
    .share-body{display:flex;gap:24px;margin-top:20px;flex-wrap:wrap}
    .share-picker{flex:1;min-width:230px;display:flex;flex-direction:column;gap:8px}
    .share-pick{display:flex;align-items:center;gap:10px;font-family:'DM Mono',monospace;font-size:12px;color:var(--text-mid,#9090b0);cursor:pointer;padding:9px 12px;border:1px solid var(--border,#1e1e2e);border-radius:8px;transition:all .15s}
    .share-pick:hover{border-color:var(--text-dim,#5a5a7a);color:var(--text,#e2e2f0)}
    .share-pick input{accent-color:var(--cyan,#00d4ff);width:15px;height:15px}
    .share-pick.on{border-color:var(--cyan,#00d4ff);color:var(--text,#e2e2f0)}
    .share-preview-wrap{display:flex;align-items:center;gap:10px}
    .share-canvas-frame{width:280px;border-radius:18px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,0.5)}
    #share-canvas{width:280px;height:auto;display:block}
    .share-nav{background:var(--surface,#12121c);border:1px solid var(--border,#1e1e2e);color:var(--text,#e2e2f0);width:42px;height:42px;border-radius:50%;font-size:22px;cursor:pointer;flex-shrink:0}
    .share-nav:hover{border-color:var(--cyan,#00d4ff)}
    .share-meta{font-family:'DM Mono',monospace;font-size:11px;color:var(--text-dim,#5a5a7a);text-align:center;margin:14px 0 4px}`;
  document.head.appendChild(style);
}

function _renderPicker() {
  const p = document.getElementById('share-picker');
  p.innerHTML = SHARE_CARDS.filter(c => c.has(_shareDataCache)).map(c => {
    const on = _shareSelected.includes(c.id);
    return `<label class="share-pick ${on ? 'on' : ''}">
      <input type="checkbox" ${on ? 'checked' : ''} onchange="toggleShareCard('${c.id}', this.checked)">
      <span>${c.label}</span>
    </label>`;
  }).join('');
}

function toggleShareCard(id, on) {
  if (on && !_shareSelected.includes(id)) _shareSelected.push(id);
  if (!on) _shareSelected = _shareSelected.filter(x => x !== id);
  if (_shareIndex >= _shareSelected.length) _shareIndex = Math.max(0, _shareSelected.length - 1);
  _renderPicker();
  _drawCurrent();
}

function _cardById(id) { return SHARE_CARDS.find(c => c.id === id); }

function _drawCurrent() {
  const canvas = document.getElementById('share-canvas');
  const meta = document.getElementById('share-meta');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!_shareSelected.length) {
    _bg(ctx, '#5a5a7a'); _eyebrow(ctx);
    _T(ctx, 'Pick a stat →', SW / 2, SH / 2, '400 80px "Bebas Neue"', 'rgba(255,255,255,0.4)', 'center', 0);
    if (meta) meta.textContent = 'No cards selected';
    return;
  }
  const card = _cardById(_shareSelected[_shareIndex]);
  try { card.draw(ctx, _shareDataCache); } catch (e) { console.warn('share draw', card.id, e); }
  if (meta) meta.textContent = `${_shareIndex + 1} / ${_shareSelected.length}  ·  ${card.label}`;
}

function shareNav(d) {
  if (!_shareSelected.length) return;
  _shareIndex = (_shareIndex + d + _shareSelected.length) % _shareSelected.length;
  _drawCurrent();
}

async function openShareModal() {
  _buildShareModal();
  document.getElementById('share-modal').classList.add('open');
  const meta = document.getElementById('share-meta');
  if (meta) meta.textContent = 'Gathering your stats…';
  await _ensureFonts();
  _shareDataCache = await gatherShareData();
  if (!_shareSelected.length) _shareSelected = SHARE_CARDS.filter(c => c.def && c.has(_shareDataCache)).map(c => c.id);
  _shareIndex = 0;
  _renderPicker();
  _drawCurrent();
}
function closeShareModal() { document.getElementById('share-modal')?.classList.remove('open'); }

function _downloadCanvas(card) {
  return new Promise(resolve => {
    const canvas = document.getElementById('share-canvas');
    card.draw(canvas.getContext('2d'), _shareDataCache);
    canvas.toBlob(blob => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `juzzy79-${card.id}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { URL.revokeObjectURL(a.href); resolve(); }, 200);
    }, 'image/png');
  });
}

async function downloadCurrentCard() {
  if (!_shareSelected.length) return;
  await _downloadCanvas(_cardById(_shareSelected[_shareIndex]));
  _drawCurrent();
}

async function downloadAllCards() {
  for (const id of _shareSelected) {
    await _downloadCanvas(_cardById(id));
    await new Promise(r => setTimeout(r, 350)); // let each download register
  }
  _drawCurrent();
}

async function previewReceiptInShareModal(receiptId) {
  if (typeof getCollectorReceipts === 'function') {
    const list = getCollectorReceipts();
    const found = list.find(r => r.id === receiptId) || list[0];
    if (found) window._selectedReceiptForShare = found;
  }
  await openShareModal();
  if (!_shareSelected.includes('receipt')) _shareSelected.unshift('receipt');
  _shareIndex = _shareSelected.indexOf('receipt');
  _renderPicker();
  _drawCurrent();
}
window.previewReceiptInShareModal = previewReceiptInShareModal;
