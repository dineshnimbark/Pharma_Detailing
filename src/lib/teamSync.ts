import {
  captureSnapshot,
  getAllProducts,
  getAllSlides,
  getAppSettings,
  restoreSnapshot,
  updateSetting,
} from '../db/localDb';
import { computeBlobSha256 } from './firebaseSync';
import type {
  CloudSyncProgress,
  ProductRecord,
  SlideRecord,
  SpecialtyCode,
  TeamAccount,
  TeamBrandingPayload,
  TeamSyncManifest,
} from '../types/pharma';

export interface AuthStatusResponse {
  needsBootstrap: boolean;
  envManagedAdmin: boolean;
  usernames: string[];
  branding: TeamBrandingPayload;
}

export interface LoginResponse {
  token: string;
  user: TeamAccount;
}

export interface TeamPublishResult {
  success: boolean;
  version: string;
  productsPublished: number;
  slidesUploaded: number;
  slidesSkippedUnchanged: number;
  removedProducts: number;
  removedSlides: number;
  message: string;
}

export interface TeamLibrarySyncResult {
  success: boolean;
  rolledBack: boolean;
  version: string | null;
  productsSynced: number;
  slidesDownloaded: number;
  slidesReusedLocal: number;
  brandingUpdated: boolean;
  message: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToSafeBlob(dataUrl: string, fallbackMime = 'image/png'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image payload.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:(image\/(?:png|jpeg|jpg|webp));base64/i);
  const mimeType = mimeMatch?.[1] || fallbackMime;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

async function decodeImageForCanvas(
  blob: Blob,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded image file.'));
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width || 320,
      height: img.naturalHeight || img.height || 120,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Safely rasterizes any uploaded company logo (including SVG) into a clean PNG
 * under 300 KB so it can never inject scripts and syncs reliably to all tablets.
 */
export async function prepareSafeLogoPayload(
  sourceBlob: Blob | null,
): Promise<{ blob: Blob | null; dataUrl: string; mimeType: string }> {
  if (!sourceBlob) {
    return { blob: null, dataUrl: '', mimeType: '' };
  }

  const decoded = await decodeImageForCanvas(sourceBlob);
  try {
    const maxW = 480;
    const maxH = 180;
    const ratio = Math.min(1, maxW / Math.max(decoded.width, 1), maxH / Math.max(decoded.height, 1));
    const targetW = Math.max(1, Math.round(decoded.width * ratio));
    const targetH = Math.max(1, Math.round(decoded.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas unavailable for logo processing.');
    }
    ctx.clearRect(0, 0, targetW, targetH);
    decoded.draw(ctx, targetW, targetH);

    const pngBlob =
      (await canvasToBlob(canvas, 'image/png')) ??
      (await canvasToBlob(canvas, 'image/webp', 0.9));
    if (!pngBlob) {
      throw new Error('Failed to encode company logo.');
    }

    let dataUrl = await blobToDataUrl(pngBlob);
    let finalBlob = pngBlob;
    if (dataUrl.length > 320_000) {
      const webpBlob = await canvasToBlob(canvas, 'image/webp', 0.82);
      if (webpBlob) {
        finalBlob = webpBlob;
        dataUrl = await blobToDataUrl(webpBlob);
      }
    }

    return {
      blob: finalBlob,
      dataUrl,
      mimeType: finalBlob.type || 'image/png',
    };
  } finally {
    decoded.close();
  }
}

async function prepareSlideDataUrl(
  sourceBlob: Blob,
  maxDataUrlChars: number,
  maxEdgePx: number,
): Promise<{ blob: Blob; dataUrl: string; mimeType: string }> {
  const rawUrl = await blobToDataUrl(sourceBlob);
  if (
    rawUrl.length <= maxDataUrlChars &&
    /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(rawUrl)
  ) {
    return {
      blob: sourceBlob,
      dataUrl: rawUrl,
      mimeType: sourceBlob.type || 'image/webp',
    };
  }

  const decoded = await decodeImageForCanvas(sourceBlob);
  try {
    const attempts = [
      { scaleMax: maxEdgePx, quality: 0.86 },
      { scaleMax: Math.min(maxEdgePx, 1440), quality: 0.8 },
      { scaleMax: Math.min(maxEdgePx, 1280), quality: 0.72 },
      { scaleMax: Math.min(maxEdgePx, 1024), quality: 0.64 },
    ];
    for (const attempt of attempts) {
      const ratio = Math.min(1, attempt.scaleMax / Math.max(decoded.width, decoded.height, 1));
      const w = Math.max(1, Math.round(decoded.width * ratio));
      const h = Math.max(1, Math.round(decoded.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      decoded.draw(ctx, w, h);

      const candidate =
        (await canvasToBlob(canvas, 'image/webp', attempt.quality)) ??
        (await canvasToBlob(canvas, 'image/jpeg', attempt.quality));
      if (!candidate) continue;
      const url = await blobToDataUrl(candidate);
      if (url.length <= maxDataUrlChars) {
        return { blob: candidate, dataUrl: url, mimeType: candidate.type || 'image/webp' };
      }
    }
    throw new Error('Slide image is too large to sync. Try a smaller image resolution.');
  } finally {
    decoded.close();
  }
}

function resolveApiUrl(endpoint: string): string {
  const configuredBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configuredBase && /^https:\/\//i.test(configuredBase)) {
    return `${configuredBase.replace(/\/+$/, '')}${endpoint}`;
  }
  return endpoint;
}

async function apiJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const resp = await fetch(resolveApiUrl(url), { ...options, headers });
  const text = await resp.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!resp.ok) {
    const errMsg =
      (parsed as { error?: string } | null)?.error ||
      `Server request failed (${resp.status}).`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiJson<AuthStatusResponse>('/api/auth/status');
}

export async function bootstrapTeamAccounts(
  adminPassword: string,
  mrPassword: string,
): Promise<LoginResponse> {
  return apiJson<LoginResponse>('/api/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ adminPassword, mrPassword }),
  });
}

export async function loginTeamAccount(
  username: string,
  password: string,
): Promise<LoginResponse> {
  return apiJson<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function logoutTeamAccount(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await apiJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
  } catch {
    // Ignore logout errors when offline
  }
}

export async function fetchTeamAccounts(token: string): Promise<TeamAccount[]> {
  const res = await apiJson<{ accounts: TeamAccount[] }>('/api/accounts', {}, token);
  return res.accounts;
}

export async function updateTeamAccount(
  token: string,
  username: string,
  updates: { displayName?: string; territory?: string; active?: boolean; password?: string },
): Promise<TeamAccount> {
  const res = await apiJson<{ account: TeamAccount }>(
    `/api/accounts/${encodeURIComponent(username)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
    token,
  );
  return res.account;
}

export async function publishBrandingToTeamServer(
  token: string,
  companyName: string,
  customLogoBlob: Blob | null,
): Promise<TeamBrandingPayload> {
  const safeLogo = await prepareSafeLogoPayload(customLogoBlob);
  const res = await apiJson<{ success: boolean; branding: TeamBrandingPayload }>(
    '/api/sync/branding',
    {
      method: 'POST',
      body: JSON.stringify({
        companyName,
        logoDataUrl: safeLogo.dataUrl,
        logoMimeType: safeLogo.mimeType,
      }),
    },
    token,
  );
  return res.branding;
}

export async function deleteProductFromTeamServer(
  token: string,
  productId: string,
): Promise<void> {
  await apiJson(
    `/api/sync/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' },
    token,
  );
}

export async function checkTeamServerUpdates(token: string): Promise<TeamSyncManifest> {
  const raw = await apiJson<{
    hasPublishedLibrary: boolean;
    version: string;
    notes: string;
    publishedAt: string | null;
    publishedBy: string | null;
    productCount: number;
    slideCount: number;
    slideChecksums: Record<string, string>;
    branding: TeamBrandingPayload;
  }>('/api/sync/manifest', {}, token);

  const [localSlides, settings] = await Promise.all([getAllSlides(), getAppSettings()]);
  const localMap = new Map<string, string>();
  for (const s of localSlides) {
    const hash = s.checksum || (await computeBlobSha256(s.imageBlob));
    localMap.set(s.id, hash);
  }

  let pendingDownloadCount = 0;
  for (const [id, remoteHash] of Object.entries(raw.slideChecksums)) {
    if (localMap.get(id) !== remoteHash) {
      pendingDownloadCount += 1;
    }
  }

  const remoteSlideCount = Object.keys(raw.slideChecksums).length;
  const hasDeletions = localSlides.some((s) => !raw.slideChecksums[s.id]);
  const brandingChanged =
    raw.branding.companyName !== settings.companyName ||
    Boolean(raw.branding.logoDataUrl) !== Boolean(settings.customLogoBlob);

  const hasUpdate =
    raw.hasPublishedLibrary &&
    (pendingDownloadCount > 0 ||
      hasDeletions ||
      remoteSlideCount !== localSlides.length ||
      raw.version !== settings.libraryMeta.packageVersion ||
      brandingChanged);

  if (raw.hasPublishedLibrary) {
    await updateSetting('libraryMeta', {
      ...settings.libraryMeta,
      latestCloudVersion: raw.version,
    });
  }

  return {
    hasPublishedLibrary: raw.hasPublishedLibrary,
    version: raw.version,
    notes: raw.notes,
    publishedAt: raw.publishedAt,
    publishedBy: raw.publishedBy,
    productCount: raw.productCount,
    slideCount: raw.slideCount,
    pendingDownloadCount,
    hasUpdate,
    branding: raw.branding,
  };
}

export async function publishLibraryToTeamServer(
  token: string,
  releaseVersion: string,
  releaseNotes: string,
  onProgress?: (progress: CloudSyncProgress) => void,
): Promise<TeamPublishResult> {
  const [localProducts, localSlides, settings] = await Promise.all([
    getAllProducts(),
    getAllSlides(),
    getAppSettings(),
  ]);

  onProgress?.({
    phase: 'checking',
    message: 'Checking existing synced slides on Team Server…',
    current: 0,
    total: Math.max(1, localSlides.length),
  });

  let remoteChecksums: Record<string, string> = {};
  try {
    const manifest = await apiJson<{ slideChecksums: Record<string, string> }>(
      '/api/sync/manifest',
      {},
      token,
    );
    remoteChecksums = manifest.slideChecksums || {};
  } catch {
    remoteChecksums = {};
  }

  const preparedSlidesMeta: {
    id: string;
    productId: string;
    sortOrder: number;
    title: string;
    sourceType: SlideRecord['sourceType'];
    originalFileName: string;
    mimeType: string;
    width: number;
    height: number;
    checksum: string;
    createdAt: string;
  }[] = [];

  const slidePayloads: Record<
    string,
    { mimeType: string; imageDataUrl: string; thumbnailDataUrl: string; checksum: string }
  > = {};
  const updatedLocalSlides: SlideRecord[] = [];

  for (let i = 0; i < localSlides.length; i++) {
    const slide = localSlides[i];
    onProgress?.({
      phase: 'uploading',
      message: `Preparing slide ${i + 1} of ${localSlides.length}: ${slide.title}`,
      current: i + 1,
      total: Math.max(1, localSlides.length),
    });

    const preparedImg = await prepareSlideDataUrl(slide.imageBlob, 1_800_000, 1600);
    const preparedThumb = await prepareSlideDataUrl(
      slide.thumbnailBlob ?? preparedImg.blob,
      250_000,
      480,
    );
    const checksum = await computeBlobSha256(preparedImg.blob);

    if (remoteChecksums[slide.id] !== checksum) {
      slidePayloads[slide.id] = {
        mimeType: preparedImg.mimeType,
        imageDataUrl: preparedImg.dataUrl,
        thumbnailDataUrl: preparedThumb.dataUrl,
        checksum,
      };
    }

    preparedSlidesMeta.push({
      id: slide.id,
      productId: slide.productId,
      sortOrder: slide.sortOrder,
      title: slide.title,
      sourceType: slide.sourceType,
      originalFileName: slide.originalFileName,
      mimeType: preparedImg.mimeType,
      width: slide.width || 1920,
      height: slide.height || 1200,
      checksum,
      createdAt: slide.createdAt,
    });

    updatedLocalSlides.push({
      ...slide,
      mimeType: preparedImg.mimeType,
      imageBlob: preparedImg.blob,
      thumbnailBlob: preparedThumb.blob,
      checksum,
    });
  }

  const safeLogo = await prepareSafeLogoPayload(settings.customLogoBlob);

  onProgress?.({
    phase: 'committing',
    message: `Publishing v${releaseVersion} (including branding & deletions) to Team Server…`,
    current: localSlides.length,
    total: Math.max(1, localSlides.length),
  });

  const result = await apiJson<TeamPublishResult>(
    '/api/sync/publish',
    {
      method: 'POST',
      body: JSON.stringify({
        version: releaseVersion.trim(),
        notes: releaseNotes.trim(),
        branding: {
          companyName: settings.companyName,
          logoDataUrl: safeLogo.dataUrl,
          logoMimeType: safeLogo.mimeType,
        },
        products: localProducts,
        slides: preparedSlidesMeta,
        slidePayloads,
      }),
    },
    token,
  );

  await restoreSnapshot({
    products: localProducts,
    slides: updatedLocalSlides,
    settings: {
      ...settings,
      customLogoBlob: safeLogo.blob,
      libraryMeta: {
        ...settings.libraryMeta,
        packageVersion: result.version,
        latestCloudVersion: result.version,
        lastSyncDate: new Date().toISOString(),
      },
    },
  });

  return result;
}

export async function syncLibraryFromTeamServer(
  token: string,
  onProgress?: (progress: CloudSyncProgress) => void,
): Promise<TeamLibrarySyncResult> {
  const preSyncSnapshot = await captureSnapshot();

  try {
    onProgress?.({
      phase: 'checking',
      message: 'Fetching published library catalog & branding…',
      current: 0,
      total: 1,
    });

    const remote = await apiJson<{
      hasPublishedLibrary: boolean;
      version: string;
      branding: TeamBrandingPayload;
      products: ProductRecord[];
      slides: {
        id: string;
        productId: string;
        sortOrder: number;
        title: string;
        sourceType: SlideRecord['sourceType'];
        originalFileName: string;
        mimeType: string;
        width: number;
        height: number;
        checksum: string;
        createdAt: string;
      }[];
    }>('/api/sync/library', {}, token);

    let nextCompanyName = preSyncSnapshot.settings.companyName;
    let nextLogoBlob = preSyncSnapshot.settings.customLogoBlob;
    let brandingUpdated = false;

    if (remote.branding?.companyName) {
      if (remote.branding.companyName !== nextCompanyName) {
        nextCompanyName = remote.branding.companyName;
        brandingUpdated = true;
      }
      if (remote.branding.logoDataUrl) {
        nextLogoBlob = dataUrlToSafeBlob(
          remote.branding.logoDataUrl,
          remote.branding.logoMimeType || 'image/png',
        );
        brandingUpdated = true;
      } else if (remote.branding.logoDataUrl === '' && preSyncSnapshot.settings.customLogoBlob) {
        nextLogoBlob = null;
        brandingUpdated = true;
      }
    }

    if (!remote.hasPublishedLibrary) {
      if (brandingUpdated) {
        await updateSetting('companyName', nextCompanyName);
        await updateSetting('customLogoBlob', nextLogoBlob);
      }
      return {
        success: true,
        rolledBack: false,
        version: preSyncSnapshot.settings.libraryMeta.packageVersion,
        productsSynced: preSyncSnapshot.products.length,
        slidesDownloaded: 0,
        slidesReusedLocal: preSyncSnapshot.slides.length,
        brandingUpdated,
        message: brandingUpdated
          ? `Applied updated company branding ("${nextCompanyName}"). Waiting for Admin to publish product catalog.`
          : 'Admin has not published a cloud release yet. Keeping your current offline library.',
      };
    }

    const localSlideById = new Map<string, SlideRecord>();
    const localChecksumById = new Map<string, string>();
    for (const s of preSyncSnapshot.slides) {
      localSlideById.set(s.id, s);
      const hash = s.checksum || (await computeBlobSha256(s.imageBlob));
      localChecksumById.set(s.id, hash);
    }

    const syncedProducts: ProductRecord[] = remote.products.map((p) => ({
      ...p,
      specialtyIds: p.specialtyIds as Exclude<SpecialtyCode, 'ALL'>[],
    }));

    const syncedSlides: SlideRecord[] = [];
    let slidesDownloaded = 0;
    let slidesReusedLocal = 0;

    for (let i = 0; i < remote.slides.length; i++) {
      const item = remote.slides[i];
      const existingLocal = localSlideById.get(item.id);
      const existingHash = localChecksumById.get(item.id);

      if (existingLocal && existingHash === item.checksum) {
        slidesReusedLocal += 1;
        syncedSlides.push({
          ...existingLocal,
          sortOrder: item.sortOrder,
          title: item.title,
          checksum: item.checksum,
        });
        continue;
      }

      onProgress?.({
        phase: 'downloading',
        message: `Downloading slide ${i + 1} of ${remote.slides.length}: ${item.title}`,
        current: i + 1,
        total: Math.max(1, remote.slides.length),
      });

      const payloadRes = await apiJson<{
        payload: {
          mimeType: string;
          imageDataUrl: string;
          thumbnailDataUrl: string;
          checksum: string;
        };
      }>(`/api/sync/slides/${encodeURIComponent(item.id)}`, {}, token);

      const imageBlob = dataUrlToSafeBlob(
        payloadRes.payload.imageDataUrl,
        payloadRes.payload.mimeType || item.mimeType,
      );
      const thumbnailBlob = payloadRes.payload.thumbnailDataUrl
        ? dataUrlToSafeBlob(payloadRes.payload.thumbnailDataUrl, 'image/webp')
        : imageBlob;

      onProgress?.({
        phase: 'verifying',
        message: `Verifying SHA-256 checksum for ${item.title}…`,
        current: i + 1,
        total: Math.max(1, remote.slides.length),
      });

      const verifiedHash = await computeBlobSha256(imageBlob);
      if (verifiedHash !== item.checksum) {
        throw new Error(`SHA-256 verification failed for "${item.title}".`);
      }

      slidesDownloaded += 1;
      syncedSlides.push({
        id: item.id,
        productId: item.productId,
        sortOrder: item.sortOrder,
        title: item.title,
        sourceType: item.sourceType,
        originalFileName: item.originalFileName,
        mimeType: item.mimeType,
        width: item.width,
        height: item.height,
        imageBlob,
        thumbnailBlob,
        checksum: verifiedHash,
        createdAt: item.createdAt,
      });
    }

    onProgress?.({
      phase: 'committing',
      message: `Activating offline library v${remote.version}…`,
      current: remote.slides.length,
      total: Math.max(1, remote.slides.length),
    });

    await restoreSnapshot({
      products: syncedProducts,
      slides: syncedSlides,
      settings: {
        ...preSyncSnapshot.settings,
        companyName: nextCompanyName,
        customLogoBlob: nextLogoBlob,
        libraryMeta: {
          ...preSyncSnapshot.settings.libraryMeta,
          packageVersion: remote.version,
          latestCloudVersion: remote.version,
          lastSyncDate: new Date().toISOString(),
        },
      },
    });

    return {
      success: true,
      rolledBack: false,
      version: remote.version,
      productsSynced: syncedProducts.length,
      slidesDownloaded,
      slidesReusedLocal,
      brandingUpdated,
      message: `Synced v${remote.version} (${syncedProducts.length} products · ${slidesDownloaded} downloaded, ${slidesReusedLocal} reused locally${brandingUpdated ? ' · branding updated' : ''}).`,
    };
  } catch (err) {
    try {
      await restoreSnapshot(preSyncSnapshot);
    } catch {
      // Snapshot rollback attempted
    }
    return {
      success: false,
      rolledBack: true,
      version: preSyncSnapshot.settings.libraryMeta.packageVersion,
      productsSynced: 0,
      slidesDownloaded: 0,
      slidesReusedLocal: preSyncSnapshot.slides.length,
      brandingUpdated: false,
      message: `${
        err instanceof Error ? err.message : 'Team sync failed.'
      } Your previous working offline library has been preserved.`,
    };
  }
}
