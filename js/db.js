// On-device storage (IndexedDB).
//   recipes: { id, title, ingredients[], instructions, photoIds[], createdAt, updatedAt, pos? }
//            pos = place in the user's own order (missing for recipes added since the last arrange)
//   photos:  { id, recipeId, blob, thumb }

const DB_NAME = 'cookbook';
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('recipes')) db.createObjectStore('recipes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('photos')) {
          db.createObjectStore('photos', { keyPath: 'id' }).createIndex('recipeId', 'recipeId');
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbPromise;
}

const wrap = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(tx)).then((v) => { result = v; }, (e) => { try { tx.abort(); } catch {} reject(e); });
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

export const newId = () => crypto.randomUUID();

// Lets the app hear about every change (used for Drive backup).
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const changed = (v) => { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); return v; };

export function listRecipes() {
  return run(['recipes'], 'readonly', (tx) => wrap(tx.objectStore('recipes').getAll()));
}

export function getRecipe(id) {
  return run(['recipes'], 'readonly', (tx) => wrap(tx.objectStore('recipes').get(id)));
}

export function getPhoto(id) {
  return run(['photos'], 'readonly', (tx) => wrap(tx.objectStore('photos').get(id)));
}

export function getPhotos(ids) {
  return run(['photos'], 'readonly', (tx) => Promise.all(ids.map((id) => wrap(tx.objectStore('photos').get(id)))));
}

export function listPhotos() {
  return run(['photos'], 'readonly', (tx) => wrap(tx.objectStore('photos').getAll()));
}

/** Saves a recipe plus its photo changes in one transaction. */
export function saveRecipe(recipe, { addPhotos = [], removePhotoIds = [] } = {}) {
  return run(['recipes', 'photos'], 'readwrite', async (tx) => {
    const photos = tx.objectStore('photos');
    for (const p of addPhotos) photos.put({ id: p.id, recipeId: recipe.id, blob: p.blob, thumb: p.thumb });
    for (const id of removePhotoIds) photos.delete(id);
    tx.objectStore('recipes').put(recipe);
    return recipe;
  }).then(changed);
}

/** Saves the user's own order: recipe ids top to bottom. Doesn't change updatedAt. */
export function setOrder(ids) {
  return run(['recipes'], 'readwrite', async (tx) => {
    const store = tx.objectStore('recipes');
    const all = await wrap(store.getAll());
    const pos = new Map(ids.map((id, i) => [id, i]));
    for (const r of all) {
      if (pos.has(r.id) && r.pos !== pos.get(r.id)) { r.pos = pos.get(r.id); store.put(r); }
    }
  }).then(changed);
}

export function deleteRecipe(id) {
  return run(['recipes', 'photos'], 'readwrite', async (tx) => {
    const keys = await wrap(tx.objectStore('photos').index('recipeId').getAllKeys(id));
    for (const k of keys) tx.objectStore('photos').delete(k);
    tx.objectStore('recipes').delete(id);
  }).then(changed);
}

/** Asks the browser not to clear our data when the phone runs low on space. */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {}
}
