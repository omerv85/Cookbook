# Cookbook

A personal recipe journal for your phone: add recipes with a title, ingredients,
free-text instructions and photos, and edit them any time. Recipes can be in
Hebrew or English.

- Mobile-first web app, installable on Android (PWA)
- Recipes and photos stored on the device (IndexedDB), works offline
- Backup to a file, and automatic backup to Google Drive
- Share a recipe over WhatsApp as a picture plus a link; photos travel through your Google Drive

Status: version 0.6. Design: [docs/DESIGN.md](docs/DESIGN.md).

## Run it locally

Plain HTML, CSS and JavaScript – no build step. Serve the folder over HTTP:

```
python -m http.server 8137
```

then open http://localhost:8137.

## Publish

GitHub Pages: Settings → Pages → deploy from the `main` branch, root folder.
The app then lives at `https://<user>.github.io/Cookbook/`.

When releasing a change, bump `VERSION` in `sw.js`, otherwise installed phones
keep running the cached old files.

## Google Drive backup setup

Drive backup needs an OAuth Client ID from Google Cloud (free). Until
`js/config.js` has one, Settings shows Drive backup as not set up.

1. Go to https://console.cloud.google.com, create a project (e.g. "Cookbook").
2. **APIs & Services → Library**: enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform): app name
   "Cookbook", your email as support and developer contact, audience
   **External**. Under **Data access**, add the scope
   `https://www.googleapis.com/auth/drive.file`. Under **Audience → Test users**,
   add every Google account that will use backup.
4. **Clients → Create client**: type **Web application**. Authorized JavaScript
   origins: `https://omerv85.github.io` and `http://localhost:8137`. No redirect
   URIs are needed.
5. Copy the Client ID (ends with `.apps.googleusercontent.com`) into
   `js/config.js`. It's not a secret – it only works from the origins above.

### API key (for sharing photos)

The friend's app downloads shared photos without signing in, which needs an API key
from the same project:

1. **APIs & Services → Credentials → Create credentials → API key**.
2. Edit the key. **Application restrictions: Websites**, add
   `https://omerv85.github.io/*` and `http://localhost:8137/*`.
   **API restrictions: Restrict key → Google Drive API**. Save.
3. Copy the key into `GOOGLE_API_KEY` in `js/config.js`. Like the Client ID it isn't
   a secret – it only works from those websites and only for the Drive API.

While the consent screen is in "Testing", only the listed test users can sign in,
and Google shows an "unverified app" warning the first time (Continue).

## Files

| File | What it does |
|------|--------------|
| `index.html` | App shell |
| `css/app.css` | All styles |
| `js/app.js` | Screens, navigation, backup, import of shared recipes |
| `js/db.js` | IndexedDB storage for recipes and photos |
| `js/photos.js` | Shrinks photos (1600 px + 360 px thumbnail, WebP) |
| `js/share.js` | Packs a recipe into a link and back |
| `js/snapshot.js` | Draws a recipe as a picture for sharing |
| `js/zip.js` | Minimal .zip writer/reader for backup files |
| `js/drive.js` | Google sign-in and Drive backup/restore |
| `js/config.js` | Google OAuth Client ID |
| `js/ui.js` | Icons and small helpers |
| `sw.js` | Service worker: offline support and updates |
| `manifest.webmanifest`, `icons/` | Install-as-app details |
