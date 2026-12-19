# Cookbook

A personal recipe journal for your phone: add recipes with a title, ingredients,
free-text instructions and photos, and edit them any time. Recipes can be in
Hebrew or English.

- Mobile-first web app, installable on Android (PWA)
- Recipes and photos stored on the device (IndexedDB), works offline
- Backup to a file now, Google Drive backup next

- Share a recipe over WhatsApp as a link (text only, no server)

Status: first version (0.1). Design: [docs/DESIGN.md](docs/DESIGN.md).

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

## Files

| File | What it does |
|------|--------------|
| `index.html` | App shell |
| `css/app.css` | All styles |
| `js/app.js` | Screens, navigation, backup, import of shared recipes |
| `js/db.js` | IndexedDB storage for recipes and photos |
| `js/photos.js` | Shrinks photos (1600 px + 360 px thumbnail, WebP) |
| `js/share.js` | Packs a recipe into a link and back |
| `js/zip.js` | Minimal .zip writer/reader for backup files |
| `js/ui.js` | Icons and small helpers |
| `sw.js` | Service worker: offline support and updates |
| `manifest.webmanifest`, `icons/` | Install-as-app details |
