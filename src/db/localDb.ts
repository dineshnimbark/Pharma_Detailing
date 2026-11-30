import type { AppSettings, LibraryMetadata, ProductRecord, SlideRecord } from '../types/pharma';

const DB_NAME = 'NysusPharmaDetailingDB';
const DB_VERSION = 1;

const STORE_PRODUCTS = 'products';
const STORE_SLIDES = 'slides';
const STORE_SETTINGS = 'settings';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openLocalDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SLIDES)) {
        const slideStore = db.createObjectStore(STORE_SLIDES, { keyPath: 'id' });
        slideStore.createIndex('by_product', 'productId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open local IndexedDB database.'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function getAllProducts(): Promise<ProductRecord[]> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_PRODUCTS, 'readonly');
  const rows = await reqToPromise(tx.objectStore(STORE_PRODUCTS).getAll());
  return (rows as ProductRecord[]).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getProductById(id: string): Promise<ProductRecord | undefined> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_PRODUCTS, 'readonly');
  return (await reqToPromise(tx.objectStore(STORE_PRODUCTS).get(id))) as ProductRecord | undefined;
}

export async function saveProduct(product: ProductRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  tx.objectStore(STORE_PRODUCTS).put(product);
  await txDone(tx);
}

export async function deleteProductAndSlides(productId: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction([STORE_PRODUCTS, STORE_SLIDES], 'readwrite');
  tx.objectStore(STORE_PRODUCTS).delete(productId);

  const slideStore = tx.objectStore(STORE_SLIDES);
  const index = slideStore.index('by_product');
  const slides = (await reqToPromise(index.getAll(productId))) as SlideRecord[];
  for (const slide of slides) {
    slideStore.delete(slide.id);
  }
  await txDone(tx);
}

export async function getAllSlides(): Promise<SlideRecord[]> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SLIDES, 'readonly');
  const rows = (await reqToPromise(tx.objectStore(STORE_SLIDES).getAll())) as SlideRecord[];
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getSlidesForProduct(productId: string): Promise<SlideRecord[]> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SLIDES, 'readonly');
  const index = tx.objectStore(STORE_SLIDES).index('by_product');
  const rows = (await reqToPromise(index.getAll(productId))) as SlideRecord[];
  // Strictly enforce explicit sortOrder — never filename or filesystem order
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function saveSlidesBatch(slides: SlideRecord[]): Promise<void> {
  if (slides.length === 0) return;
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SLIDES, 'readwrite');
  const store = tx.objectStore(STORE_SLIDES);
  for (const slide of slides) {
    store.put(slide);
  }
  await txDone(tx);
}

export async function saveSlide(slide: SlideRecord): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SLIDES, 'readwrite');
  tx.objectStore(STORE_SLIDES).put(slide);
  await txDone(tx);
}

export async function deleteSlideAndReindex(productId: string, slideId: string): Promise<SlideRecord[]> {
  const db = await openLocalDb();
  const remaining = (await getSlidesForProduct(productId)).filter((s) => s.id !== slideId);
  const reindexed = remaining.map((slide, idx) => ({ ...slide, sortOrder: idx }));

  const tx = db.transaction(STORE_SLIDES, 'readwrite');
  const store = tx.objectStore(STORE_SLIDES);
  store.delete(slideId);
  for (const slide of reindexed) {
    store.put(slide);
  }
  await txDone(tx);
  return reindexed;
}

export async function reorderSlidesForProduct(productId: string, orderedSlideIds: string[]): Promise<SlideRecord[]> {
  const current = await getSlidesForProduct(productId);
  const map = new Map(current.map((s) => [s.id, s]));
  const updated: SlideRecord[] = [];
  orderedSlideIds.forEach((id, index) => {
    const existing = map.get(id);
    if (existing) {
      updated.push({ ...existing, sortOrder: index });
    }
  });
  await saveSlidesBatch(updated);
  return updated;
}

const DEFAULT_META: LibraryMetadata = {
  packageVersion: '1.0.0',
  lastImportDate: null,
  lastImportFileName: null,
  lastExportDate: null,
  packageChecksum: null,
};

export async function getAppSettings(): Promise<AppSettings> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const store = tx.objectStore(STORE_SETTINGS);

  const [companyRec, logoRec, pinRec, metaRec] = await Promise.all([
    reqToPromise(store.get('companyName')),
    reqToPromise(store.get('customLogoBlob')),
    reqToPromise(store.get('adminPinHash')),
    reqToPromise(store.get('libraryMeta')),
  ]);

  const rawCompany = (companyRec?.value as string | undefined)?.trim();
  const normalizedCompany =
    !rawCompany || rawCompany === 'NYSUS Pharma Detailing' ? 'Pharma Detailing' : rawCompany;

  return {
    companyName: normalizedCompany,
    customLogoBlob: (logoRec?.value as Blob | null | undefined) ?? null,
    adminPinHash: (pinRec?.value as string | null | undefined) ?? null,
    libraryMeta: (metaRec?.value as LibraryMetadata | undefined) ?? DEFAULT_META,
  };
}

export async function updateSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put({ key, value });
  await txDone(tx);
}

export async function clearAllProductsAndSlides(): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction([STORE_PRODUCTS, STORE_SLIDES], 'readwrite');
  tx.objectStore(STORE_PRODUCTS).clear();
  tx.objectStore(STORE_SLIDES).clear();
  await txDone(tx);
}

export interface LibrarySnapshot {
  products: ProductRecord[];
  slides: SlideRecord[];
  settings: AppSettings;
}

export async function captureSnapshot(): Promise<LibrarySnapshot> {
  const [products, slides, settings] = await Promise.all([
    getAllProducts(),
    getAllSlides(),
    getAppSettings(),
  ]);
  return { products, slides, settings };
}

export async function restoreSnapshot(snapshot: LibrarySnapshot): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction([STORE_PRODUCTS, STORE_SLIDES, STORE_SETTINGS], 'readwrite');
  const pStore = tx.objectStore(STORE_PRODUCTS);
  const sStore = tx.objectStore(STORE_SLIDES);
  const cfgStore = tx.objectStore(STORE_SETTINGS);

  pStore.clear();
  sStore.clear();

  for (const p of snapshot.products) {
    pStore.put(p);
  }
  for (const s of snapshot.slides) {
    sStore.put(s);
  }
  cfgStore.put({ key: 'companyName', value: snapshot.settings.companyName });
  cfgStore.put({ key: 'customLogoBlob', value: snapshot.settings.customLogoBlob });
  cfgStore.put({ key: 'adminPinHash', value: snapshot.settings.adminPinHash });
  cfgStore.put({ key: 'libraryMeta', value: snapshot.settings.libraryMeta });

  await txDone(tx);
}

export async function hashPinOffline(pin: string): Promise<string> {
  const encoded = new TextEncoder().encode(`nysus-offline-salt::${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getSeedFlag(): Promise<boolean> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const rec = await reqToPromise(tx.objectStore(STORE_SETTINGS).get('hasSeededOnce'));
  return Boolean(rec?.value);
}

export async function markSeededOnce(): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put({ key: 'hasSeededOnce', value: true });
  await txDone(tx);
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const alreadyPersisted = await navigator.storage.persisted?.();
      if (alreadyPersisted) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported environments
  }
  return false;
}

export async function estimateLocalStorageBytes(): Promise<{
  slidesBytes: number;
  slideCount: number;
  productCount: number;
}> {
  const [products, slides] = await Promise.all([getAllProducts(), getAllSlides()]);
  let slidesBytes = 0;
  for (const slide of slides) {
    slidesBytes += (slide.imageBlob?.size ?? 0) + (slide.thumbnailBlob?.size ?? 0);
  }
  return {
    slidesBytes,
    slideCount: slides.length,
    productCount: products.length,
  };
}
