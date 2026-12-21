# Cookbook – design

A personal recipe journal. Mobile first, served as a web page, installable on
Android as a PWA. Everything is stored on the device, with automatic backup to the user's
Google Drive.

Screen mockups: [design canvas](https://claude.ai/artifact/NFiZxF2LKy6CzZ94rcnGp8)
(private to the owner).

## Screens

| # | Screen | What's on it |
|---|--------|--------------|
| 1 | **My Cookbook (home)** | Title + recipe count, search (titles and ingredients), list of recipe cards (thumbnail, title, ingredient/photo count, last edited), floating **New recipe** button, gear → Settings. A **Sort** button opens a sheet: Recently edited (default), Newest first, A–Z, My order, plus **Arrange my own order**, which shows a grip on each card to drag them (the page scrolls when you drag near the edge; each drop is saved). The choice is remembered on the phone. |
| 2 | **Recipe page** | Swipeable photo header with Back and **Edit**; title and dates; ingredients as a plain read-only list; free-text instructions with line breaks kept; photo grid (tap to view full screen). |
| 3 | **New / edit recipe** | Cancel / Save bar; title field; ingredient rows (drag to reorder, × to remove, **Add ingredient**, pasting a multi-line list splits into rows); instructions textarea; photos grid with remove and **Add photo** (camera or gallery); **Delete recipe** (with confirm). New recipe uses the same screen, empty. |
| 4 | **First run** | Empty-state illustration, **Add your first recipe**, "Restore from a backup" link, **Install on your phone** card. |
| 5 | **Settings & backup** | Storage used on this phone, export all recipes (.zip), restore from a file, Google Drive section (connect, backup status, back up now, restore from Drive, disconnect), install app, version. |
| 6 | **Shared recipe (incoming)** | Opened from a friend's link: bottom sheet over the home screen with the recipe title, ingredient count and first few ingredients, a note that photos aren't included, **Add to my cookbook** / **Not now**. |

The Recipe page also has a **Share** button at the bottom, below the photos. On computers,
where it opens WhatsApp directly, it says **Share on WhatsApp**.

Look: warm paper ground `#F6F4EF`, ink `#1C1B19`, tomato accent `#C2410C`
(primary actions), herb green `#2F6B4F` (secondary actions, checkmarks).
Headings in Bricolage Grotesque, body in Inter. Touch targets ≥ 44 px.


## Sharing a recipe over WhatsApp

No server needed – the recipe travels inside the link itself.

1. **Share** packs the recipe (title, ingredients, instructions) into
   JSON, compresses it (deflate via `CompressionStream`) and base64url-encodes it.
2. It builds a link into the app: `https://<app>/#r=<data>`. The data sits after
   `#`, which browsers never send to the web server, so the recipe stays private.
3. On phones it opens the share menu (`navigator.share`) with a **picture of the recipe**
   and the message (title, a line of text, the link) as its caption; the user picks
   WhatsApp. `wa.me` links can't carry a picture. Computers, and browsers that can't share
   files, open `https://wa.me/?text=<message>` with the text only.
4. The friend taps the link:
   - **App installed** – Android opens the installed Cookbook app directly, since the
     link is inside the app's address range.
   - **Not installed** – it opens in Chrome as the web app, which works fully
     there too, and the screen also offers to install it.
5. On start the app sees `#r=`, decodes it and shows screen 6. **Add to my
   cookbook** saves it as a new recipe (never overwrites one), then clears the
   link data from the address bar.

Size: a typical recipe compresses to about 1–3 KB of link, which WhatsApp handles
fine; the link just looks long in the chat.

**The picture** (`js/snapshot.js`) is drawn on a canvas when the recipe page opens, in the
page's look: first photo, title, ingredients, instructions. Drawing it early matters because
browsers only open the share menu right after a tap. Chats shrink tall pictures, so its
height is at most twice its width: longer recipes get a wider picture, and very long ones end
with "open the link for the full recipe". WhatsApp cuts captions at 1,024 characters, which
would break a long link, so in that case the picture goes first and a sheet offers **Send the
link** as a second message.

**Photos travel through the sender's Google Drive** – they're far too big for a link.

- If the recipe has photos and the sender's app is connected to Drive, Share opens a
  sheet: "Uploading 3 photos to your Google Drive…", then **Send**.
  The app zips up to 10 photos into one file in a **Cookbook shared** folder, makes it
  readable by anyone with the link, and adds its file id (`p`) and photo count (`n`)
  to the link's JSON. The link stays short (~170 characters plus the recipe text).
- The same upload is reused for 20 days if the recipe's photos haven't changed, so
  sharing again opens WhatsApp straight away.
- Files in **Cookbook shared** older than 30 days go to the Drive trash (checked at
  most once a day, after a backup). A link opened later brings only the text.
- The friend's import sheet says "Includes 3 photos". **Add to my cookbook**
  downloads the zip with the app's Google API key – no Google account needed –
  re-encodes each photo on the phone (as for photos added there), and saves the
  recipe with them. If the download fails, the recipe is saved without photos and a
  message says why.
- Not connected to Drive, or no API key in `js/config.js`: the sheet explains and
  offers **Send picture and link only** (on computers: **Send without photos**). Recipes without photos skip the sheet.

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
  updatedAt: number,
  pos?: number          // place in "My order"; recipes added later go on top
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
file is used for manual export/restore and for Google Drive backup.

## Google Drive backup

- **Where:** one file, `cookbook-backup.zip`, in a visible **Cookbook backups**
  folder in the user's Drive. Each backup replaces the file's content; Drive keeps
  earlier versions for about 30 days (File → Manage versions).
- **Access:** Google sign-in (Google Identity Services, token model) with the
  `drive.file` scope – the app only sees files it created. No server: the phone
  talks to the Drive API directly. The OAuth Client ID is in `js/config.js`.
- **When:** about 4 seconds after any change (save, delete, reorder, import,
  restore), and straight away when the app is closed or switched away from, if
  changes are waiting. Plus a **Back up now** button.
- **Sign-in:** Google's access lasts about an hour and can't be renewed without a
  tap. So the taps that change recipes (Save, Delete, Add to my cookbook,
  dropping a card in arrange mode) renew it when it has run out or has under
  5 minutes left: a Google window flashes and closes by itself, and the backup
  runs as usual. If that window can't open or is closed, a message offers
  **Back up** (once per app session); one tap re-signs in. Settings always shows the state (backed up / changes waiting /
  sign in again / error).
- **Connecting:** if a backup already exists in Drive (a new phone, or after
  reinstalling), its recipes are merged in first, then everything is backed up –
  so connecting never wipes the Drive copy with an empty phone.
- **Restore from Drive:** merges, the same as restoring from a file (newer copy of
  each recipe wins; nothing on the phone is deleted).
- **Disconnect:** stops backups from this phone; the file stays in Drive.
- **Shared photos:** see "Sharing a recipe over WhatsApp" – they use a separate
  **Cookbook shared** folder.

## Install on Android (PWA)

- `manifest.webmanifest` (name, icons 192/512, `display: standalone`, theme color).
- A service worker caches the app shell so it opens offline.
- Served over HTTPS – GitHub Pages from this repo works.
- Chrome shows its install prompt; the app also offers its own **Install**
  button (via `beforeinstallprompt`) on the first-run screen and in Settings.
