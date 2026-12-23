// juzzy79 Last.fm — Spotify PKCE Auth + Playlist Export
// Authorization Code + PKCE flow: no client secret in the browser, and a real
// user token so we can CREATE playlists straight into the user's Spotify.
//
// The legacy client-credentials flow (juzzy79_lastfm_api.js) still handles
// anonymous album-art search; this layer adds user-scoped powers on top.

const SPOTIFY_TOKEN_KEY = 'spotify_user_token';
const SPOTIFY_VERIFIER_KEY = 'spotify_pkce_verifier';
const SPOTIFY_SCOPES = 'playlist-modify-public playlist-modify-private user-read-currently-playing user-read-recently-played';

// ---------- config helpers ----------

const _SPOTIFY_CLIENT_ID = 'f08610aa3b50459fb48afe855ec0a58c';

function getSpotifyClientId() {
  try { return (JSON.parse(localStorage.getItem(SPOTIFY_CONFIG_KEY) || '{}').clientId) || _SPOTIFY_CLIENT_ID; } catch (e) { return _SPOTIFY_CLIENT_ID; }
}

// Redirect URI must EXACTLY match one registered in the Spotify app settings.
// Spotify requires HTTPS or a loopback IP — http://127.0.0.1 is allowed, http://localhost is not.
function getRedirectUri() {
  return location.origin + location.pathname;
}

// ---------- PKCE crypto ----------

function _genVerifier(len) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}
async function _sha256(plain) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain));
}
function _base64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- token storage ----------

function _storeTokens(data, fallbackRefresh) {
  const tok = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || fallbackRefresh || null,
    expires_at: Date.now() + (data.expires_in || 3600) * 1000
  };
  localStorage.setItem(SPOTIFY_TOKEN_KEY, JSON.stringify(tok));
  return tok;
}

function isSpotifyLoggedIn() {
  try { return !!JSON.parse(localStorage.getItem(SPOTIFY_TOKEN_KEY) || 'null')?.refresh_token; } catch (e) { return false; }
}

function spotifyLogout() {
  localStorage.removeItem(SPOTIFY_TOKEN_KEY);
  updateSpotifyUI();
}

// Valid user access token, refreshing if needed. null if not logged in.
async function getUserToken() {
  let t;
  try { t = JSON.parse(localStorage.getItem(SPOTIFY_TOKEN_KEY) || 'null'); } catch (e) { return null; }
  if (!t) return null;
  if (Date.now() < t.expires_at - 60000) return t.access_token;
  if (!t.refresh_token) return null;
  const clientId = getSpotifyClientId();
  if (!clientId) return null;
  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token })
    });
    const data = await res.json();
    if (data.access_token) return _storeTokens(data, t.refresh_token).access_token;
  } catch (e) { console.warn('[Spotify] refresh failed', e); }
  return null;
}

// ---------- auth flow ----------

async function spotifyPkceLogin() {
  const clientId = getSpotifyClientId();
  if (!clientId) { manageSpotify(); return; }
  const verifier = _genVerifier(64);
  const challenge = _base64url(await _sha256(verifier));
  localStorage.setItem(SPOTIFY_VERIFIER_KEY, verifier);
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SPOTIFY_SCOPES
  });
  location.href = 'https://accounts.spotify.com/authorize?' + params.toString();
}

// Run on load: if we came back from Spotify with ?code=, exchange it for tokens.
async function handleSpotifyRedirect() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return false;
  const verifier = localStorage.getItem(SPOTIFY_VERIFIER_KEY);
  const clientId = getSpotifyClientId();
  if (verifier && clientId) {
    try {
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: getRedirectUri(),
          code_verifier: verifier
        })
      });
      const data = await res.json();
      if (data.access_token) _storeTokens(data);
      else console.warn('[Spotify] token exchange returned no access_token', data);
    } catch (e) { console.warn('[Spotify] token exchange failed', e); }
  }
  localStorage.removeItem(SPOTIFY_VERIFIER_KEY);
  history.replaceState({}, '', getRedirectUri()); // strip ?code from the URL
  return true;
}

// Single entry point for the "Spotify ⚙" link.
function manageSpotify() {
  if (typeof openSpotifySettingsModal === 'function') {
    openSpotifySettingsModal();
    return;
  }
}

// ---------- playlist export ----------

// Search using the USER token so PKCE-only setups (Client ID, no secret) work.
async function _searchTrackUri(artist, track, token) {
  const q = encodeURIComponent(`track:"${track}" artist:"${artist}"`);
  try {
    const res = await fetch(`https://api.spotify.com/v1/search?q=${q}&type=track&limit=1`, {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    const data = await res.json();
    return data?.tracks?.items?.[0]?.uri || null;
  } catch (e) { return null; }
}

async function _resolveTrackUris(tracks, onProgress) {
  const token = await getUserToken();
  if (!token) throw new Error('not_logged_in');
  const uris = [];
  let done = 0;
  for (const t of tracks) {
    const uri = await _searchTrackUri(t.artist, t.track, token);
    if (uri) uris.push(uri);
    done++;
    if (onProgress) onProgress(done, tracks.length, uris.length);
    await new Promise(r => setTimeout(r, 60)); // gentle pacing
  }
  return uris;
}

async function createSpotifyPlaylist(name, description, trackUris) {
  const token = await getUserToken();
  if (!token) throw new Error('not_logged_in');
  const auth = { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' };

  const me = await (await fetch('https://api.spotify.com/v1/me', { headers: auth })).json();
  if (!me.id) throw new Error('no_user');

  const pl = await (await fetch(`https://api.spotify.com/v1/users/${me.id}/playlists`, {
    method: 'POST', headers: auth,
    body: JSON.stringify({ name, description: description || '', public: false })
  })).json();
  if (!pl.id) throw new Error('create_failed');

  for (let i = 0; i < trackUris.length; i += 100) {
    await fetch(`https://api.spotify.com/v1/playlists/${pl.id}/tracks`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ uris: trackUris.slice(i, i + 100) })
    });
  }
  return pl;
}

// Wired to the "Create in Spotify" button — uses the playlist the user just generated.
async function createCurrentPlaylistInSpotify() {
  const pl = window._currentPlaylist;
  const statusEl = document.getElementById('spotify-create-status');
  const btn = document.getElementById('spotify-create-btn');
  const setStatus = m => { if (statusEl) statusEl.textContent = m; };

  if (!pl || !pl.tracks?.length) { setStatus('Generate a playlist first.'); return; }
  if (!getSpotifyClientId()) { manageSpotify(); return; }
  if (!isSpotifyLoggedIn()) {
    setStatus('Connecting to Spotify…');
    spotifyPkceLogin(); // redirects away; user re-clicks after returning
    return;
  }

  if (btn) btn.disabled = true;
  try {
    setStatus('Matching tracks on Spotify…');
    const uris = await _resolveTrackUris(pl.tracks, (d, t, found) => setStatus(`Matching ${d}/${t} (${found} found)…`));
    if (!uris.length) { setStatus('No tracks could be matched on Spotify.'); return; }
    setStatus('Creating playlist…');
    const name = `Manual Override — ${pl.label}`;
    const created = await createSpotifyPlaylist(name, `${pl.tracks.length} tracks · ${pl.label} · built from your Last.fm history`, uris);
    setStatus(`✓ Created "${name}" (${uris.length} tracks). Opening…`);
    if (created.external_urls?.spotify) window.open(created.external_urls.spotify, '_blank');
  } catch (e) {
    if (e.message === 'not_logged_in') { spotifyPkceLogin(); return; }
    console.warn('[Spotify] playlist create failed', e);
    setStatus('Playlist creation failed — try reconnecting Spotify (⚙).');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------- UI sync ----------

function updateSpotifyUI() {
  const dot = document.getElementById('spotify-status');
  if (dot) dot.style.display = isSpotifyLoggedIn() ? 'block' : 'none';
  const gear = document.querySelector('.nav a[onclick*="manageSpotify"], .nav a[onclick*="showSpotifyConfig"]');
  if (gear) gear.textContent = isSpotifyLoggedIn() ? 'Spotify ✓' : 'Spotify ⚙';
  const createBtn = document.getElementById('spotify-create-btn');
  if (createBtn) createBtn.textContent = isSpotifyLoggedIn() ? 'Create in Spotify' : 'Connect & Create';
}
