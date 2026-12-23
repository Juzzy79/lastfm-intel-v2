# Last.fm Intel v2 (Manual Override Edition)

Interactive Last.fm listening intelligence dashboard featuring cross-filtering analytics, Musical Epochs, Smart Dice discovery modes with a credit/freeroll economy, Smart Query Playlist Builder, Collector Receipt Vault, and optional Spotify PKCE integration.

## Running Locally

1. Place your personal `juzzy79_lastfm_data.js` file in this directory (it is intentionally not bundled in this clean source package).
2. Start the no-cache local server:
   ```bash
   python3 serve.py
   ```
3. Open `http://127.0.0.1:8765` in your browser (`index.html` redirects to `juzzy79_lastfm.html`).

## Key Files

- `index.html` — Root entry point redirecting to `juzzy79_lastfm.html`.
- `juzzy79_lastfm.html` / `juzzy79_lastfm.css` — Unified v2 interface and styling.
- `juzzy79_insights.html` / `juzzy79_insights_data.js` — Deep intelligence insights view and data helpers.
- `juzzy79_lastfm_engine.js` / `juzzy79_lastfm_api.js` / `juzzy79_sync.js` — Core analytics engine, Last.fm API client, and IndexedDB delta sync.
- `juzzy79_dynamic.js` / `juzzy79_dynamic_ui.js` — Interactive cross-filtering charts and drill-down inspector.
- `juzzy79_rolling.js` / `juzzy79_rolling_ui.js` — Rolling trend windows.
- `juzzy79_commitments.js` / `juzzy79_today.js` / `juzzy79_share.js` / `juzzy79_audio.js` — Commitments, daily view, share cards, and audio tag helpers.
- `juzzy79_spotify_auth.js` — Spotify PKCE OAuth helper.
- `serve.py` — Tiny no-cache HTTP server for local development.

## Security Notes

- Do **not** embed a GitHub Personal Access Token (PAT) in `.git/config` remote URLs. Use SSH keys or the GitHub CLI (`gh auth login`) instead.
- If publishing to GitHub Pages, add the deployed HTTPS URL to your Spotify Developer Dashboard **Redirect URIs**.
- Client-side `API_KEY` (Last.fm) and `_SPOTIFY_CLIENT_ID` values live in the JS files; if making the repository public, review whether you want those values exposed.

## Pushing to GitHub

To push to a **new repository**:

```bash
git init -b main
git add .
git commit -m "Initial commit: Last.fm Intel v2 (Manual Override Edition)"
git remote add origin https://github.com/Juzzy79/<your-repo-name>.git
git push -u origin main
```

To push as a new branch on your existing backup repo:

```bash
git init -b v2-overhaul
git add .
git commit -m "Add Last.fm Intel v2 overhaul modules"
git remote add origin https://github.com/Juzzy79/Backup-LastFM-Intel-Pre-Manual-Override-Enhancements.git
git push -u origin v2-overhaul
```
