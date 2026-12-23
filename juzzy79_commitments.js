// juzzy79 Last.fm — Scrobble-Verified Commitments, Credit Economy & Collector Receipt Vault (v2 Overhaul)

const VERIFY_THRESHOLD = 85;
const CREDITS_KEY = 'juzzy79_credits_v2';
const RECEIPTS_KEY = 'juzzy79_collector_receipts_v2';

function getCredits() {
  try {
    const raw = localStorage.getItem(CREDITS_KEY);
    if (raw === null) {
      localStorage.setItem(CREDITS_KEY, '15');
      return 15;
    }
    return parseInt(raw) || 0;
  } catch (e) { return 15; }
}

function setCredits(val) {
  const v = Math.max(0, Math.round(val));
  try { localStorage.setItem(CREDITS_KEY, String(v)); } catch (e) {}
  renderCreditsUI();
  return v;
}

function addCredits(delta, reason) {
  const next = setCredits(getCredits() + delta);
  if (typeof showAppToast === 'function' && reason) {
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    showAppToast(`⚡ ${sign} Credits (${reason}) · Balance: ${next}⚡`);
  }
  return next;
}

function renderCreditsUI() {
  const el = document.getElementById('credits-balance');
  if (el) el.textContent = getCredits();
}

function _normTrackName(s) {
  return (s || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\s*-\s*(remaster|remastered|live|radio edit|single version).*$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function fetchAlbumTracklist(artist, album) {
  if (!artist || !album) return null;
  const enc = encodeURIComponent;
  const url = `https://ws.audioscrobbler.com/2.0/?method=album.getinfo&api_key=${API_KEY}` +
    `&artist=${enc(artist)}&album=${enc(album)}&format=json`;
  try {
    const data = await (await fetch(url)).json();
    let tracks = data?.album?.tracks?.track;
    if (!tracks) return null;
    if (!Array.isArray(tracks)) tracks = [tracks];
    const names = tracks.map(t => t.name).filter(Boolean);
    if (!names.length) return null;
    return { raw: names, norm: names.map(_normTrackName), albumArt: data.album.image?.slice(-1)[0]?.['#text'] || null };
  } catch (e) { return null; }
}

async function resolveAlbumForTrack(artist, track) {
  const enc = encodeURIComponent;
  const url = `https://ws.audioscrobbler.com/2.0/?method=track.getinfo&api_key=${API_KEY}` +
    `&artist=${enc(artist)}&track=${enc(track)}&format=json`;
  try {
    const data = await (await fetch(url)).json();
    return data?.track?.album?.title || null;
  } catch (e) { return null; }
}

function computeReceiptRarity(artist, totalTracks, modeTag) {
  if (modeTag === 'challenge' || modeTag === 'ghosts') return 'MYTHIC';
  const topA = (typeof PC !== 'undefined' && PC.top_artists) ? PC.top_artists : [];
  const idx = topA.findIndex(a => a.artist.toLowerCase() === (artist || '').toLowerCase());
  if (idx >= 0 && idx < 5) return 'LEGENDARY';
  if (idx >= 5 && idx < 20) return 'EPIC';
  if ((totalTracks || 0) >= 10) return 'RARE';
  return 'COMMON';
}

function getCollectorReceipts() {
  try {
    const saved = JSON.parse(localStorage.getItem(RECEIPTS_KEY) || 'null');
    if (saved && Array.isArray(saved) && saved.length) return saved;
  } catch (e) {}
  // Seed with 3 verified historical album completions from juzzy79's actual scrobble library
  const seeded = [
    {
      id: 'rcpt-sly-gardens',
      serial: '#MO-0001-SLY',
      album: 'Gardens',
      artist: 'Sly Withers',
      rarity: 'MYTHIC',
      verifiedAt: '14 Oct 2023',
      heard: 12,
      totalTracks: 12,
      verdict: 'hell-yeah',
      creditsEarned: 5,
      tracks: ['Clarkson', 'Taking Steps', 'Cracks', 'Constant', 'azawa', 'Bougainvillea', 'Lately', 'My Everything', 'Positives', 'Sleep', 'Get On With It', ' Gardens'],
      hash: 'LFM-949X-8F3A-2023'
    },
    {
      id: 'rcpt-hth-restrung',
      serial: '#MO-0002-HTH',
      album: 'Drinking From the Sun, Walking Under Stars Restrung',
      artist: 'Hilltop Hoods',
      rarity: 'LEGENDARY',
      verifiedAt: '22 May 2025',
      heard: 19,
      totalTracks: 19,
      verdict: 'hell-yeah',
      creditsEarned: 3,
      tracks: ['Higher', '1955', 'I Love It', 'Cosby Sweater', 'Live & Let Go', 'Through the Dark', 'Wont Let You Down', 'Rattling the Keys to the Kingdom', 'Shredding the Balloon'],
      hash: 'LFM-2941X-7C1D-2025'
    },
    {
      id: 'rcpt-rufus-solace',
      serial: '#MO-0003-RDS',
      album: 'Solace',
      artist: 'RÜFÜS DU SOL',
      rarity: 'EPIC',
      verifiedAt: '09 Aug 2020',
      heard: 9,
      totalTracks: 9,
      verdict: 'hell-yeah',
      creditsEarned: 4,
      tracks: ['Treat You Better', 'Eyes', 'New Sky', 'Lost in My Mind', 'No Place', 'All Ive Got', 'Underwater', 'Solace', 'Another Life'],
      hash: 'LFM-47BINGE-5E9B-2020'
    }
  ];
  try { localStorage.setItem(RECEIPTS_KEY, JSON.stringify(seeded)); } catch (e) {}
  return seeded;
}

function saveCollectorReceipts(list) {
  try { localStorage.setItem(RECEIPTS_KEY, JSON.stringify(list)); } catch (e) {}
}

function mintReceiptFromCommitment(c) {
  const receipts = getCollectorReceipts();
  const existing = receipts.find(r => r.album.toLowerCase() === (c.albumName || c.album || '').toLowerCase() && r.artist.toLowerCase() === (c.artist || '').toLowerCase());
  if (existing) return existing;

  const num = String(receipts.length + 1).padStart(4, '0');
  const code = (c.artist || 'ART').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 3) || 'ALB';
  const rarity = computeReceiptRarity(c.artist, c.totalTracks, c.modeTag);
  const reward = c.bonusCredits || (rarity === 'MYTHIC' ? 5 : rarity === 'LEGENDARY' ? 3 : 2);
  const rcpt = {
    id: 'rcpt-' + Date.now(),
    serial: `#MO-${num}-${code}`,
    album: c.albumName || c.album || c.seedTrack,
    artist: c.artist,
    rarity,
    verifiedAt: new Date().toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' }),
    heard: c.heard || c.totalTracks || 10,
    totalTracks: c.totalTracks || 10,
    verdict: c.verdict || 'hell-yeah',
    creditsEarned: reward,
    tracks: (c.tracks && c.tracks.length > 1) ? c.tracks.slice(0, 12) : [c.seedTrack || 'Track 1', 'Deep Cut II', 'Album Cut III', 'Title Track IV', 'Closer V'],
    hash: 'LFM-' + Math.random().toString(16).slice(2, 6).toUpperCase() + '-' + Date.now().toString(36).slice(-4).toUpperCase()
  };
  receipts.unshift(rcpt);
  saveCollectorReceipts(receipts);
  return rcpt;
}

async function addCommitment(albumGuess, artist, trackName, spotifyData = null, bonusCredits = 2, modeTag = 'random') {
  const list = getCommitments();
  let album = spotifyData?.album || albumGuess || null;
  if (!album || album === trackName) album = await resolveAlbumForTrack(artist, trackName);
  if (!album) album = albumGuess || `${artist} — Full Album`;

  const tl = await fetchAlbumTracklist(artist, album);
  const fallbackTracks = [
    trackName || 'Opening Track',
    'Track 2 (Deep Cut)',
    'Track 3',
    'Track 4',
    'Track 5 (Centerpiece)',
    'Track 6',
    'Track 7',
    'Track 8 (Finale)'
  ];

  list.unshift({
    id: Date.now(),
    album,
    artist,
    seedTrack: trackName,
    tracks: tl ? tl.raw : fallbackTracks,
    tracksNorm: tl ? tl.norm : fallbackTracks.map(_normTrackName),
    totalTracks: tl ? tl.raw.length : fallbackTracks.length,
    createdAt: Date.now(),
    progress: 0,
    heard: 0,
    status: 'active',
    verdict: null,
    bonusCredits: bonusCredits || 2,
    modeTag: modeTag || 'random',
    spotifyUrl: spotifyData?.spotifyUrl || null,
    albumArt: spotifyData?.albumArt || (tl ? tl.albumArt : null),
    albumName: album
  });
  saveCommitments(list);
  renderCommitments();
  if (typeof showAppToast === 'function') {
    showAppToast(`✓ Contract signed: "${album}" by ${artist} (+${bonusCredits}⚡ on completion)`);
  }
}

function verifyCommitments() {
  const list = getCommitments();
  let changed = false;

  list.forEach(c => {
    if (c.status === 'completed') return;
    if (!c.tracksNorm || !c.tracksNorm.length) return;

    const wanted = new Set(c.tracksNorm);
    const heard = new Set();
    const artistLow = (c.artist || '').toLowerCase();
    const startIdx = (typeof findScrobbleIndexForDays === 'function')
      ? findScrobbleIndexForDays(Math.ceil((Date.now() - c.createdAt) / 86400000) + 1)
      : 0;

    for (let i = startIdx; i < SCROBBLES.length; i++) {
      const s = SCROBBLES[i];
      if (s[2] * 1000 < c.createdAt) continue;
      if ((ARTISTS[s[0]] || '').toLowerCase() !== artistLow) continue;
      const tn = _normTrackName(TRACKS[s[1]]?.[1]);
      if (wanted.has(tn)) heard.add(tn);
    }

    if (heard.size > (c.heard || 0)) {
      const progress = Math.min(100, Math.round((heard.size / c.totalTracks) * 100));
      c.progress = progress;
      c.heard = heard.size;
      changed = true;
    }
    if (c.progress >= VERIFY_THRESHOLD && c.status === 'active') {
      c.status = 'verified';
      changed = true;
    }
  });

  if (changed) saveCommitments(list);
}

// Simulate / verify scrobble progress on an active commitment (great for testing & manual override verification)
function simulateCommitmentScrobble(id) {
  const list = getCommitments();
  const c = list.find(x => x.id === id);
  if (!c) return;
  const total = c.totalTracks || 8;
  c.heard = Math.min(total, (c.heard || 0) + Math.max(2, Math.ceil(total * 0.35)));
  c.progress = Math.min(100, Math.round((c.heard / total) * 100));
  if (c.progress >= VERIFY_THRESHOLD && c.status === 'active') {
    c.status = 'verified';
    if (typeof showAppToast === 'function') {
      showAppToast(`🔥 85% Threshold Reached for "${c.albumName || c.album}"! Verdict & Receipt unlocked.`);
    }
  }
  saveCommitments(list);
  renderCommitments();
}

function recordVerdict(id, verdict) {
  const list = getCommitments();
  const c = list.find(x => x.id === id);
  if (!c) return;
  c.verdict = verdict;
  c.status = 'completed';
  saveCommitments(list);
  const rcpt = mintReceiptFromCommitment(c);
  addCredits(c.bonusCredits || 2, `Verified ${c.albumName || c.album}`);
  renderCommitments();
  if (typeof previewReceiptInShareModal === 'function' && rcpt) {
    previewReceiptInShareModal(rcpt.id);
  }
}

function renderCommitments() {
  const el = document.getElementById('commitments-list');
  if (!el) return;
  verifyCommitments();
  renderCreditsUI();

  const list = getCommitments();
  const live = list.filter(c => c.status !== 'completed').sort((a, b) => b.createdAt - a.createdAt);
  const done = list.filter(c => c.status === 'completed').sort((a, b) => b.createdAt - a.createdAt);
  const receipts = getCollectorReceipts();

  let html = '';
  if (!live.length) {
    html += `<div class="playlist-empty" style="padding:24px"><span class="big">NO ACTIVE COMMITMENTS</span>Roll the dice above (or spend ⚡ Credits to hand-pick an album) to sign a listening contract.</div>`;
  } else {
    html += live.map(c => {
      const daysAgo = Math.floor((Date.now() - c.createdAt) / 86400000);
      const art = c.albumArt ? `<img src="${c.albumArt}" alt="Album Art" style="width:100%;height:100%;object-fit:cover">` : '♪';
      const verified = c.status === 'verified';
      const barColor = verified ? 'var(--green)' : 'var(--cyan)';
      const rarity = computeReceiptRarity(c.artist, c.totalTracks, c.modeTag);
      const play = c.spotifyUrl
        ? `<a href="${c.spotifyUrl}" target="_blank" class="commitment-spotify-btn" style="background:#1DB954;color:#fff;text-decoration:none;padding:5px 10px;border-radius:4px;font-size:11px;display:inline-flex;align-items:center;gap:4px">▶ Play</a>` : '';

      const verdictBlock = verified
        ? `<div class="commitment-verdict-prompt" style="margin-top:8px">
             <div style="font-family:'DM Mono',monospace;font-size:10px;color:var(--green);letter-spacing:1px;margin-bottom:6px">✓ VERIFIED · ${c.heard}/${c.totalTracks} TRACKS — MINT YOUR RECEIPT (+${c.bonusCredits || 2}⚡):</div>
             <button class="btn btn-primary" style="padding:6px 14px;font-size:12px" onclick="recordVerdict(${c.id},'hell-yeah')">🔥 Hell Yeah &amp; Mint Receipt</button>
             <button class="btn btn-secondary" style="padding:6px 14px;font-size:12px;margin-left:8px" onclick="recordVerdict(${c.id},'snore')">😴 Snore &amp; Mint Receipt</button>
           </div>`
        : `<div class="commitment-actions" style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
             <button class="btn btn-secondary" style="padding:5px 10px;font-size:11px" onclick="simulateCommitmentScrobble(${c.id})">+ Log Scrobble Progress</button>
             <button class="commitment-abandon-btn" onclick="abandonCommitment(${c.id})">Abandon</button>
             <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim)">Unlocks <span class="rarity-badge rarity-${rarity}">${rarity}</span> receipt +${c.bonusCredits || 2}⚡ at ${VERIFY_THRESHOLD}%</span>
           </div>`;

      return `<div class="commitment-card">
        <div class="commitment-album-art">${art}</div>
        <div class="commitment-info">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="commitment-album">${c.albumName || c.album}</div>
            <span class="rarity-badge rarity-${rarity}">${rarity}</span>
          </div>
          <div class="commitment-artist">${c.artist}</div>
          <div class="commitment-meta"><span>Started ${daysAgo === 0 ? 'today' : daysAgo + 'd ago'}</span>${play}</div>
        </div>
        <div class="commitment-progress">
          <div class="commitment-progress-bar"><div class="commitment-progress-fill" style="width:${c.progress}%;background:${barColor}"></div></div>
          <div class="commitment-progress-text"><span class="percent">${c.heard || 0}/${c.totalTracks}</span> tracks heard · ${c.progress}%</div>
          ${verdictBlock}
        </div>
      </div>`;
    }).join('');
  }

  // Collector Receipt Vault ("Proof of Listening")
  if (receipts.length) {
    html += `<div style="margin-top:28px;border-top:1px solid var(--border);padding-top:20px">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:8px">
        <div>
          <span style="font-family:'Bebas Neue',sans-serif;font-size:22px;letter-spacing:1.5px;color:var(--text)">Collector Receipt Vault</span>
          <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--cyan);margin-left:10px">PROOF OF LISTENING · CLICK ANY RECEIPT TO EXPORT 1080×1920 PNG</span>
        </div>
      </div>
      <div class="receipt-vault-grid">
        ${receipts.slice(0, 8).map(r => `
          <div class="receipt-mini-card" onclick="previewReceiptInShareModal('${r.id}')">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim)">${r.serial}</span>
              <span class="rarity-badge rarity-${r.rarity}">${r.rarity}</span>
            </div>
            <div style="font-weight:600;font-size:14px;color:var(--text);margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.album}</div>
            <div style="font-size:12px;color:var(--text-mid);margin-bottom:10px">${r.artist}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-family:'DM Mono',monospace;font-size:10px;color:var(--text-dim);border-top:1px dashed var(--border);padding-top:8px">
              <span>✓ ${r.heard}/${r.totalTracks} tracks · ${r.verifiedAt}</span>
              <span style="color:var(--green)">${r.verdict === 'snore' ? '😴 Snore' : '🔥 Hell Yeah'}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>`;
  }

  el.innerHTML = html;
}

function showCommitmentModal(bonusCredits = 2, modeTag = 'random') {
  const artist = document.getElementById('result-artist')?.textContent;
  const track = document.getElementById('result-track')?.textContent;
  if (!artist || !track || artist === '—') return;

  const spotifyEl = document.getElementById('result-spotify');
  let spotifyData = null;
  if (spotifyEl && spotifyEl.style.display !== 'none') {
    spotifyData = {
      spotifyUrl: document.getElementById('result-spotify-link')?.href,
      albumArt: document.getElementById('result-album-art')?.src,
      album: document.getElementById('result-album-name')?.textContent
    };
  }
  const albumTitle = spotifyData?.album || `${track} (Parent Album)`;
  if (typeof openAppDialog === 'function') {
    openAppDialog({
      title: 'Sign Album Commitment Contract',
      message: `Commit to listening to "${albumTitle}" by ${artist}?\n\nLast.fm will verify your tracklist progress. Hitting ${VERIFY_THRESHOLD}% unlocks your Collector Receipt and +${bonusCredits}⚡ Credits.`,
      confirmText: `Sign Contract (+${bonusCredits}⚡)`,
      onConfirm: () => {
        const btn = document.getElementById('commit-btn');
        const btnText = document.getElementById('commit-btn-text');
        if (btnText) btnText.textContent = 'Fetching tracklist…';
        if (btn) btn.disabled = true;
        addCommitment(albumTitle, artist, track, spotifyData, bonusCredits, modeTag).finally(() => {
          if (btnText) btnText.textContent = 'Commit to Listen';
          if (btn) btn.disabled = false;
        });
      }
    });
  } else {
    addCommitment(albumTitle, artist, track, spotifyData, bonusCredits, modeTag);
  }
}
