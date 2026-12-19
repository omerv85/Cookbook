# Cookbook – design

A personal recipe journal. Mobile first, served as a web page, installable on
Android as a PWA. Everything is stored on the device; Google Drive backup comes
next.

Screen mockups: [design canvas](https://claude.ai/artifact/NFiZxF2LKy6CzZ94rcnGp8)
(private to the owner).

## Screens

| # | Screen | What's on it |
|---|--------|--------------|
| 1 | **My Cookbook (home)** | Title + recipe count, search (titles and ingredients), list of recipe cards (thumbnail, title, ingredient/photo count, last edited), floating **New recipe** button, gear → Settings. Sorted by last edited. |
| 2 | **Recipe page** | Swipeable photo header with Back and **Edit**; title and dates; ingredients as a plain read-only list; free-text instructions with line breaks kept; photo grid (tap to view full screen). |
| 3 | **New / edit recipe** | Cancel / Save bar; title field; ingredient rows (drag to reorder, × to remove, **Add ingredient**, pasting a multi-line list splits into rows); instructions textarea; photos grid with remove and **Add photo** (camera or gallery); **Delete recipe** (with confirm). New recipe uses the same screen, empty. |
| 4 | **First run** | Empty-state illustration, **Add your first recipe**, "Restore from a backup" link, **Install on your phone** card. |
| 5 | **Settings & backup** | Storage used on this phone, export all recipes (.zip), restore from a file, Google Drive section (next step), install app, version. |

Look: warm paper ground `#F6F4EF`, ink `#1C1B19`, tomato accent `#C2410C`
(primary actions), herb green `#2F6B4F` (secondary actions, checkmarks).
Headings in Bricolage Grotesque, body in Inter. Touch targets ≥ 44 px.

## Hebrew (right-to-left) recipes

Recipes can be written in Hebrew, English, or a mix:

- Every piece of recipe text (title, each ingredient line, instructions, and the
  inputs in the editor and search) uses `dir="auto"`. Each line picks its own
  direction from its first letter, so a Hebrew line is right-aligned with its
  bullet on the right, and an English line stays left-to-right, even in the same recipe.
- Heebo is loaded as the Hebrew font (Inter and Bricolage Grotesque have no
  Hebrew letters); the browser uses it automatically for Hebrew characters.
- Numbers and units inside Hebrew text ("800 גרם") display correctly thanks to the
  browser's bidi handling; nothing to do.
- Search matches Hebrew as typed, and ignores niqqud (vowel marks) so "שַׁקְשׁוּקָה"
  finds "שקשוקה".
- The backup file is UTF-8, so Hebrew survives export, restore and Drive.
- The app's own labels (buttons, headings) stay in English – decided; only
  recipe content is bidirectional.

## Data model

```js
Recipe {
  id: string,            // uuid
  title: string,
  ingredients: string[], // one free-text line each, in order
  instructions: string,  // free text
  photoIds: string[],    // ordered; first one is the cover
  createdAt: number,
  updatedAt: number
}
Photo { id: string, recipeId: string, blob: Blob /* resized JPEG/WebP */ }
```

## Where the data lives

**Not `localStorage`.** It holds only ~5 MB of strings per site, so a handful of
photos (stored as base64) would fill it.

**IndexedDB** instead – the browser's on-device database:

- Stores photo `Blob`s directly, no base64 overhead.
- Quota is a share of free disk space (typically hundreds of MB to GBs on Android).
- Call `navigator.storage.persist()` so the browser doesn't evict it under
  storage pressure (granted automatically for an installed PWA in Chrome).
- Photos are resized on import (e.g. max 1600 px, ~80% quality) to keep each
  around 200–400 KB.

**Backup format:** one `.zip` with `recipes.json` plus a `photos/` folder. The same
file is used for manual export/restore now and uploaded to Google Drive later
(the app's own Drive folder, via the Drive API with the `drive.file` scope).

## Install on Android (PWA)

- `manifest.webmanifest` (name, icons 192/512, `display: standalone`, theme color).
- A service worker caches the app shell so it opens offline.
- Served over HTTPS – GitHub Pages from this repo works.
- Chrome shows its install prompt; the app also offers its own **Install**
  button (via `beforeinstallprompt`) on the first-run screen and in Settings.
