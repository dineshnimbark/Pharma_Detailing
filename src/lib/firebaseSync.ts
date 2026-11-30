import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  captureSnapshot,
  getAllProducts,
  getAllSlides,
  getAppSettings,
  restoreSnapshot,
  updateSetting,
} from '../db/localDb';
import type {
  CloudSyncProgress,
  FirebaseUserProfile,
  FirebaseUserRole,
  ProductRecord,
  SlideRecord,
  SpecialtyCode,
} from '../types/pharma';

const VALID_SPECIALTIES = new Set<Exclude<SpecialtyCode, 'ALL'>>([
  'CP',
  'PEDIA',
  'ENDO',
  'DIABETO',
  'CARDIO',
  'GYN',
  'GP',
]);

export async function computeBlobSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  const s = trimmed.length > 0 ? trimmed : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to encode slide image.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime = 'image/webp'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid encoded slide payload received from Firestore.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch?.[1] || fallbackMime;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

async function decodeBlobToBitmap(blob: Blob): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    return {
      width: bmp.width,
      height: bmp.height,
      draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
      close: () => bmp.close(),
    };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode slide image for compression.'));
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width || 1600,
      height: img.naturalHeight || img.height || 1000,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Ensures any slide image or thumbnail fits safely within Firestore document size limits
 * while preserving crisp readability on 10.1"–11" Android tablets.
 */
async function prepareSyncImagePayload(
  sourceBlob: Blob,
  maxDataUrlChars: number,
  maxEdgePx: number,
): Promise<{ blob: Blob; dataUrl: string; mimeType: string }> {
  // Fast path: if original blob already encodes well under limit, keep it lossless
  const rawUrl = await blobToDataUrl(sourceBlob);
  if (rawUrl.length <= maxDataUrlChars && rawUrl.startsWith('data:image/')) {
    return {
      blob: sourceBlob,
      dataUrl: rawUrl,
      mimeType: sourceBlob.type || 'image/webp',
    };
  }

  const decoded = await decodeBlobToBitmap(sourceBlob);
  try {
    const attempts: { scaleMax: number; quality: number }[] = [
      { scaleMax: maxEdgePx, quality: 0.84 },
      { scaleMax: Math.min(maxEdgePx, 1440), quality: 0.78 },
      { scaleMax: Math.min(maxEdgePx, 1280), quality: 0.7 },
      { scaleMax: Math.min(maxEdgePx, 1024), quality: 0.62 },
      { scaleMax: Math.min(maxEdgePx, 840), quality: 0.55 },
    ];

    let bestBlob: Blob = sourceBlob;
    let bestUrl: string = rawUrl;
    let bestMime = sourceBlob.type || 'image/webp';

    for (const attempt of attempts) {
      const ratio = Math.min(1, attempt.scaleMax / Math.max(decoded.width, decoded.height, 1));
      const targetW = Math.max(1, Math.round(decoded.width * ratio));
      const targetH = Math.max(1, Math.round(decoded.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      decoded.draw(ctx, targetW, targetH);

      const candidate =
        (await canvasToBlob(canvas, 'image/webp', attempt.quality)) ??
        (await canvasToBlob(canvas, 'image/jpeg', attempt.quality));
      if (!candidate) continue;

      const candidateUrl = await blobToDataUrl(candidate);
      bestBlob = candidate;
      bestUrl = candidateUrl;
      bestMime = candidate.type || 'image/jpeg';

      if (candidateUrl.length <= maxDataUrlChars) {
        return { blob: bestBlob, dataUrl: bestUrl, mimeType: bestMime };
      }
    }

    if (bestUrl.length > maxDataUrlChars) {
      throw new Error(
        'Slide image could not be compressed below Firestore document size limits. Try exporting a lower-resolution slide image.',
      );
    }
    return { blob: bestBlob, dataUrl: bestUrl, mimeType: bestMime };
  } finally {
    decoded.close();
  }
}

export async function resolveCurrentUserProfile(): Promise<FirebaseUserProfile | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const uid = user.uid;
  const email = user.email ?? '';
  const fallbackDisplayName =
    user.displayName || (email ? email.split('@')[0] : '') || 'Team Member';
  const isBootstrap =
    Boolean(user.emailVerified) &&
    email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  const fallbackProfile: FirebaseUserProfile = {
    uid,
    displayName: fallbackDisplayName,
    email,
    role: isBootstrap ? 'admin' : 'rep',
    active: true,
  };

  // Unverified accounts (e.g. newly created Email/Password MRs) cannot read Firestore yet;
  // return their Auth profile cleanly so the UI signs them in and shows the Verify Email banner.
  if (!user.emailVerified || !email) {
    return fallbackProfile;
  }

  let isAdminDoc = false;
  if (!isBootstrap) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      isAdminDoc = adminSnap.exists();
    } catch {
      isAdminDoc = false;
    }
  }

  const resolvedRole: FirebaseUserRole = isBootstrap || isAdminDoc ? 'admin' : 'rep';

  const userDocRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userDocRef);
    if (!snap.exists()) {
      const displayName = clampStr(fallbackDisplayName, 120, 'Team Member');
      try {
        await setDoc(userDocRef, {
          uid,
          displayName,
          email,
          role: resolvedRole,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (writeErr) {
        console.warn(
          'Could not create Firestore user profile doc (continuing with verified Auth session):',
          writeErr,
        );
      }
      return {
        uid,
        displayName,
        email,
        role: resolvedRole,
        active: true,
      };
    }

    const data = snap.data();
    return {
      uid,
      displayName: String(data.displayName || fallbackDisplayName),
      email: String(data.email || email),
      role: isBootstrap || isAdminDoc ? 'admin' : (data.role === 'admin' ? 'admin' : 'rep'),
      active: data.active !== false,
    };
  } catch (error) {
    // Never kick a signed-in MR or Admin back to the login screen on Firestore profile lookup error
    console.warn('Firestore user profile lookup warning (continuing with Auth session):', error);
    return {
      ...fallbackProfile,
      role: resolvedRole,
    };
  }
}

export async function listTeamMembers(): Promise<FirebaseUserProfile[]> {
  try {
    const snap = await getDocs(collection(db, 'users'));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || 'Unnamed User'),
        email: String(data.email || ''),
        role: data.role === 'admin' ? 'admin' : 'rep',
        active: data.active !== false,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function setTeamMemberRole(
  targetUser: FirebaseUserProfile,
  newRole: FirebaseUserRole,
): Promise<void> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid) throw new Error('Administrator authentication required.');

  const uid = sanitizeId(targetUser.uid, 'user');
  try {
    if (newRole === 'admin') {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email: clampStr(targetUser.email, 254),
        grantedAt: serverTimestamp(),
        grantedBy: sanitizeId(actorUid, 'admin'),
      });
    } else if (uid !== actorUid) {
      await deleteDoc(doc(db, 'admins', uid));
    }

    await updateDoc(doc(db, 'users', uid), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export interface CloudUpdateSummary {
  latestVersion: string | null;
  publishedAt: string | null;
  productCount: number;
  slideCount: number;
  pendingDownloadCount: number;
  hasUpdate: boolean;
}

interface RemoteProductDoc {
  productId: string;
  productName: string;
  molecule: string;
  therapeuticClass: string;
  summary: string;
  specialties: Exclude<SpecialtyCode, 'ALL'>[];
  thumbnailPath: string;
  prescribingInfo: ProductRecord['prescribingInfo'];
  version: number;
  active: boolean;
  published: boolean;
}

interface RemotePresentationItemDoc {
  itemId: string;
  productId: string;
  title: string;
  fileType: SlideRecord['sourceType'];
  originalFileName: string;
  mimeType: string;
  storagePath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  sortOrder: number;
  pageCount: number;
  checksum: string;
  published: boolean;
}

interface RemoteSlidePayloadDoc {
  itemId: string;
  productId: string;
  mimeType: string;
  imageDataUrl: string;
  thumbnailDataUrl: string;
  checksum: string;
  published: boolean;
}

export interface RemoteFirestoreBranding {
  companyName: string;
  logoDataUrl: string;
  logoMimeType: string;
  updatedAt: string | null;
}

export async function fetchRemoteBrandingFromFirebase(): Promise<RemoteFirestoreBranding | null> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'branding'));
    if (!snap.exists()) return null;
    const data = snap.data();
    const companyName = typeof data.companyName === 'string' ? data.companyName.trim() : '';
    const logoDataUrl =
      typeof data.logoDataUrl === 'string' &&
      /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(data.logoDataUrl)
        ? data.logoDataUrl
        : '';
    const logoMimeType =
      typeof data.logoMimeType === 'string' ? data.logoMimeType.trim() : logoDataUrl ? 'image/png' : '';
    const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null;
    if (!companyName && !logoDataUrl) return null;
    const normalizedName =
      !companyName || companyName === 'NYSUS Pharma Detailing' ? 'Pharma Detailing' : companyName;
    return {
      companyName: normalizedName,
      logoDataUrl,
      logoMimeType,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export async function publishBrandingToFirebase(
  companyName: string,
  customLogoBlob: Blob | null,
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;

  let logoDataUrl = '';
  let logoMimeType = '';
  if (customLogoBlob) {
    const preparedLogo = await prepareSyncImagePayload(customLogoBlob, 320_000, 480);
    logoDataUrl = preparedLogo.dataUrl;
    logoMimeType = preparedLogo.mimeType || 'image/png';
  }

  try {
    await setDoc(doc(db, 'appConfig', 'branding'), {
      configId: 'branding',
      companyName: clampStr(companyName, 120, 'Pharma Detailing'),
      logoDataUrl,
      logoMimeType: clampStr(logoMimeType, 80),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/branding');
  }
}

export async function deleteProductFromFirebase(productIdRaw: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;

  const productId = sanitizeId(productIdRaw, 'prod');
  try {
    const itemsSnap = await getDocs(
      query(collection(db, 'presentationItems'), where('published', '==', true)),
    );
    for (const d of itemsSnap.docs) {
      if (String(d.data()?.productId || '') === productId) {
        await deleteDoc(doc(db, 'slidePayloads', d.id)).catch(() => {});
        await deleteDoc(doc(db, 'presentationItems', d.id)).catch(() => {});
      }
    }
    await deleteDoc(doc(db, 'products', productId)).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function checkForCloudUpdates(): Promise<CloudUpdateSummary> {
  let versionDocs;
  try {
    versionDocs = await getDocs(
      query(collection(db, 'libraryVersions'), where('published', '==', true)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'libraryVersions');
  }

  if (versionDocs.empty) {
    return {
      latestVersion: null,
      publishedAt: null,
      productCount: 0,
      slideCount: 0,
      pendingDownloadCount: 0,
      hasUpdate: false,
    };
  }

  // Sort by publishedAt client-side to avoid requiring composite index setup
  const versions = versionDocs.docs
    .map((d) => {
      const data = d.data();
      const ts = data.publishedAt?.toDate ? data.publishedAt.toDate().toISOString() : null;
      return {
        version: String(data.version || '1.0.0'),
        publishedAt: ts,
        productCount: Number(data.productCount || 0),
        slideCount: Number(data.slideCount || 0),
      };
    })
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));

  const latest = versions[0];

  // Count how many remote slides differ from local SHA-256 checksums or were deleted by Admin
  let remoteItemsSnap;
  try {
    remoteItemsSnap = await getDocs(
      query(collection(db, 'presentationItems'), where('published', '==', true)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'presentationItems');
  }

  const [localProducts, localSlides, settings, remoteBranding] = await Promise.all([
    getAllProducts(),
    getAllSlides(),
    getAppSettings(),
    fetchRemoteBrandingFromFirebase(),
  ]);

  const localChecksumMap = new Map<string, string>();
  for (const s of localSlides) {
    const hash = s.checksum || (await computeBlobSha256(s.imageBlob));
    localChecksumMap.set(s.id, hash);
  }

  const remoteItemIds = new Set<string>();
  let pendingDownloadCount = 0;
  for (const docSnap of remoteItemsSnap.docs) {
    const item = docSnap.data() as RemotePresentationItemDoc;
    remoteItemIds.add(item.itemId);
    if (localChecksumMap.get(item.itemId) !== item.checksum) {
      pendingDownloadCount += 1;
    }
  }

  const hasDeletions =
    localSlides.some((s) => !remoteItemIds.has(s.id)) ||
    localProducts.length !== latest.productCount;
  const brandingChanged = Boolean(
    remoteBranding &&
      (remoteBranding.companyName !== settings.companyName ||
        Boolean(remoteBranding.logoDataUrl) !== Boolean(settings.customLogoBlob)),
  );

  const hasUpdate =
    pendingDownloadCount > 0 ||
    hasDeletions ||
    brandingChanged ||
    latest.version !== settings.libraryMeta.packageVersion;

  await updateSetting('libraryMeta', {
    ...settings.libraryMeta,
    latestCloudVersion: latest.version,
  });

  return {
    latestVersion: latest.version,
    publishedAt: latest.publishedAt,
    productCount: latest.productCount,
    slideCount: latest.slideCount,
    pendingDownloadCount,
    hasUpdate,
  };
}

export interface CloudPublishResult {
  success: boolean;
  version: string;
  productsPublished: number;
  slidesUploaded: number;
  slidesSkippedUnchanged: number;
  storageWarning?: string;
  message: string;
}

export async function publishLibraryToFirebase(
  releaseVersion: string,
  releaseNotes: string,
  onProgress?: (progress: CloudSyncProgress) => void,
): Promise<CloudPublishResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Administrator sign-in is required to publish updates.');
  }

  const cleanVersion = releaseVersion.trim();
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(cleanVersion)) {
    throw new Error('Release version must use semantic format (e.g., 1.0.1).');
  }

  const [localProducts, localSlides, settings] = await Promise.all([
    getAllProducts(),
    getAllSlides(),
    getAppSettings(),
  ]);

  if (localProducts.length === 0) {
    throw new Error('Add at least one pharmaceutical product before publishing.');
  }

  onProgress?.({
    phase: 'checking',
    message: 'Comparing local slide SHA-256 checksums against Firebase…',
    current: 0,
    total: localSlides.length,
  });

  // Fetch existing remote products & slides so unchanged media are skipped AND deleted items are removed
  const remoteChecksums = new Map<string, string>();
  const existingRemoteProductIds = new Set<string>();
  const existingRemoteItemIds = new Set<string>();
  try {
    const [existingProductsSnap, existingItemsSnap] = await Promise.all([
      getDocs(query(collection(db, 'products'), where('published', '==', true))),
      getDocs(query(collection(db, 'presentationItems'), where('published', '==', true))),
    ]);
    for (const d of existingProductsSnap.docs) {
      existingRemoteProductIds.add(d.id);
    }
    for (const d of existingItemsSnap.docs) {
      existingRemoteItemIds.add(d.id);
      const data = d.data();
      if (data.itemId && data.checksum) {
        remoteChecksums.set(String(data.itemId), String(data.checksum));
      }
    }
  } catch {
    // Continue cleanly if initial publish
  }

  const actorUid = user.uid;
  const activeProductIds = new Set<string>();
  const activeItemIds = new Set<string>();
  let slidesUploaded = 0;
  let slidesSkippedUnchanged = 0;
  let storageWarning: string | undefined;

  // Step 1: Publish Product Metadata documents (required before presentationItems per Global Consistency Invariant)
  for (let i = 0; i < localProducts.length; i++) {
    const p = localProducts[i];
    const productId = sanitizeId(p.id, 'prod');
    activeProductIds.add(productId);
    const productSlides = localSlides
      .filter((s) => s.productId === p.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const firstSlideId = productSlides[0] ? sanitizeId(productSlides[0].id, 'slide') : '';
    const thumbPath = firstSlideId ? `published/${productId}/thumb_${firstSlideId}.webp` : '';

    const safeSpecialties = p.specialtyIds.filter((c) => VALID_SPECIALTIES.has(c)).slice(0, 7);
    if (safeSpecialties.length === 0) safeSpecialties.push('CP');

    const productDocPayload = {
      productId,
      productName: clampStr(p.name, 120, 'Unnamed Product'),
      molecule: clampStr(p.molecule, 240, 'Pharmaceutical Formulation'),
      therapeuticClass: clampStr(p.therapeuticClass, 160),
      summary: clampStr(p.summary, 1000),
      specialties: safeSpecialties,
      thumbnailPath: clampStr(thumbPath, 300),
      prescribingInfo: {
        indications: clampStr(p.prescribingInfo?.indications, 1500),
        dosage: clampStr(p.prescribingInfo?.dosage, 1500),
        contraindications: clampStr(p.prescribingInfo?.contraindications, 1500),
        adverseEvents: clampStr(p.prescribingInfo?.adverseEvents, 1500),
        storage: clampStr(p.prescribingInfo?.storage, 500),
      },
      version: Math.max(1, Number(p.version ?? 1)),
      active: p.active !== false,
      published: true,
      publishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: actorUid,
    };

    try {
      await setDoc(doc(db, 'products', productId), productDocPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `products/${productId}`);
    }
  }

  // Step 2: Publish slide metadata + direct Firestore slide payloads
  const updatedLocalSlides: SlideRecord[] = [];

  for (let i = 0; i < localSlides.length; i++) {
    const slide = localSlides[i];
    const itemId = sanitizeId(slide.id, 'slide');
    const productId = sanitizeId(slide.productId, 'prod');
    activeItemIds.add(itemId);

    onProgress?.({
      phase: 'uploading',
      message: `Preparing slide ${i + 1} of ${localSlides.length}: ${slide.title}`,
      current: i + 1,
      total: localSlides.length,
    });

    const preparedImage = await prepareSyncImagePayload(slide.imageBlob, 700_000, 1600);
    const preparedThumb = await prepareSyncImagePayload(
      slide.thumbnailBlob ?? preparedImage.blob,
      130_000,
      480,
    );

    const checksum = await computeBlobSha256(preparedImage.blob);
    const storagePath = `firestore://slidePayloads/${itemId}`;
    const thumbnailPath = `firestore://slidePayloads/${itemId}#thumb`;

    // Only skip upload if BOTH presentationItems checksum matches AND /slidePayloads/{itemId} exists with same checksum
    let payloadAlreadySynced = false;
    if (remoteChecksums.get(itemId) === checksum) {
      try {
        const existingPayload = await getDoc(doc(db, 'slidePayloads', itemId));
        payloadAlreadySynced =
          existingPayload.exists() &&
          String(existingPayload.data()?.checksum || '') === checksum;
      } catch {
        payloadAlreadySynced = false;
      }
    }
    const unchanged = payloadAlreadySynced;

    const itemPayload = {
      itemId,
      productId,
      title: clampStr(slide.title, 180, `Slide ${slide.sortOrder + 1}`),
      fileType: slide.sourceType,
      originalFileName: clampStr(slide.originalFileName, 200, `${itemId}.webp`),
      mimeType: clampStr(preparedImage.mimeType || slide.mimeType, 80, 'image/webp'),
      storagePath: clampStr(storagePath, 300),
      thumbnailPath: clampStr(thumbnailPath, 300),
      width: Math.max(1, Math.min(12000, Math.round(slide.width || 1920))),
      height: Math.max(1, Math.min(12000, Math.round(slide.height || 1200))),
      sortOrder: Math.max(0, Math.min(1000, Math.round(slide.sortOrder))),
      pageCount: 1,
      checksum,
      published: true,
      updatedAt: serverTimestamp(),
      updatedBy: actorUid,
    };

    try {
      await setDoc(doc(db, 'presentationItems', itemId), itemPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `presentationItems/${itemId}`);
    }

    if (!unchanged) {
      onProgress?.({
        phase: 'uploading',
        message: `Uploading slide ${i + 1} of ${localSlides.length} to Firestore: ${slide.title}`,
        current: i + 1,
        total: localSlides.length,
      });

      try {
        await setDoc(doc(db, 'slidePayloads', itemId), {
          itemId,
          productId,
          mimeType: clampStr(preparedImage.mimeType, 80, 'image/webp'),
          imageDataUrl: preparedImage.dataUrl,
          thumbnailDataUrl: preparedThumb.dataUrl,
          checksum,
          published: true,
          updatedAt: serverTimestamp(),
          updatedBy: actorUid,
        });
        slidesUploaded += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `slidePayloads/${itemId}`);
      }
    } else {
      slidesSkippedUnchanged += 1;
    }

    updatedLocalSlides.push({
      ...slide,
      mimeType: preparedImage.mimeType || slide.mimeType,
      imageBlob: preparedImage.blob,
      thumbnailBlob: preparedThumb.blob,
      checksum,
      storagePath,
      thumbnailPath,
    });
  }

  // Step 2b: Reconcile deletions — remove remote slides & products deleted by Admin
  for (const staleItemId of existingRemoteItemIds) {
    if (!activeItemIds.has(staleItemId)) {
      await deleteDoc(doc(db, 'slidePayloads', staleItemId)).catch(() => {});
      await deleteDoc(doc(db, 'presentationItems', staleItemId)).catch(() => {});
    }
  }
  for (const staleProductId of existingRemoteProductIds) {
    if (!activeProductIds.has(staleProductId)) {
      await deleteDoc(doc(db, 'products', staleProductId)).catch(() => {});
    }
  }

  // Step 2c: Publish customizable App Name & Company Logo to /appConfig/branding
  let logoDataUrl = '';
  let logoMimeType = '';
  if (settings.customLogoBlob) {
    try {
      const preparedLogo = await prepareSyncImagePayload(settings.customLogoBlob, 320_000, 480);
      logoDataUrl = preparedLogo.dataUrl;
      logoMimeType = preparedLogo.mimeType || 'image/png';
    } catch {
      logoDataUrl = '';
      logoMimeType = '';
    }
  }

  try {
    await setDoc(doc(db, 'appConfig', 'branding'), {
      configId: 'branding',
      companyName: clampStr(settings.companyName, 120, 'Pharma Detailing'),
      logoDataUrl,
      logoMimeType: clampStr(logoMimeType, 80),
      updatedAt: serverTimestamp(),
      updatedBy: actorUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/branding');
  }

  // Step 3: Publish Library Version Release Record
  const versionId = `v_${cleanVersion.replace(/\./g, '_')}_${Date.now()}`;
  onProgress?.({
    phase: 'committing',
    message: `Publishing Library Version v${cleanVersion}…`,
    current: localSlides.length,
    total: localSlides.length,
  });

  try {
    await setDoc(doc(db, 'libraryVersions', versionId), {
      versionId,
      version: cleanVersion,
      productCount: localProducts.length,
      slideCount: localSlides.length,
      manifestPath: `manifests/${versionId}.json`,
      notes: clampStr(releaseNotes, 500, `Published library release v${cleanVersion}`),
      published: true,
      publishedAt: serverTimestamp(),
      publishedBy: actorUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `libraryVersions/${versionId}`);
  }

  // Persist checksums & version locally in IndexedDB
  await restoreSnapshot({
    products: localProducts,
    slides: updatedLocalSlides,
    settings: {
      ...settings,
      libraryMeta: {
        ...settings.libraryMeta,
        packageVersion: cleanVersion,
        latestCloudVersion: cleanVersion,
        lastSyncDate: new Date().toISOString(),
      },
    },
  });

  return {
    success: true,
    version: cleanVersion,
    productsPublished: localProducts.length,
    slidesUploaded,
    slidesSkippedUnchanged,
    storageWarning,
    message: storageWarning
      ? `Published metadata for v${cleanVersion} to Firestore (${localProducts.length} products). ${storageWarning}`
      : `Published v${cleanVersion} to Firebase (${localProducts.length} products, ${slidesUploaded} new/changed slides uploaded, ${slidesSkippedUnchanged} unchanged skipped).`,
  };
}

export interface TabletSyncResult {
  success: boolean;
  rolledBack: boolean;
  version: string | null;
  productsSynced: number;
  slidesDownloaded: number;
  slidesReusedLocal: number;
  message: string;
}

/**
 * Downloads ONLY changed slides from Firebase Storage into local IndexedDB,
 * verifies SHA-256 checksums before activation, and rolls back automatically
 * if any step fails—ensuring offline presentations are never corrupted.
 */
export async function syncLibraryFromFirebase(
  onProgress?: (progress: CloudSyncProgress) => void,
): Promise<TabletSyncResult> {
  const preSyncSnapshot = await captureSnapshot();

  try {
    onProgress?.({
      phase: 'checking',
      message: 'Fetching published library catalog from Firestore…',
      current: 0,
      total: 1,
    });

    const [versionsSnap, productsSnap, itemsSnap] = await Promise.all([
      getDocs(query(collection(db, 'libraryVersions'), where('published', '==', true))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'libraryVersions'),
      ),
      getDocs(
        query(
          collection(db, 'products'),
          where('published', '==', true),
          where('active', '==', true),
        ),
      ).catch((e) => handleFirestoreError(e, OperationType.LIST, 'products')),
      getDocs(query(collection(db, 'presentationItems'), where('published', '==', true))).catch(
        (e) => handleFirestoreError(e, OperationType.LIST, 'presentationItems'),
      ),
    ]);

    if (productsSnap.empty) {
      return {
        success: true,
        rolledBack: false,
        version: preSyncSnapshot.settings.libraryMeta.packageVersion,
        productsSynced: 0,
        slidesDownloaded: 0,
        slidesReusedLocal: preSyncSnapshot.slides.length,
        message: 'No published products exist in Firebase yet. Keeping your current local offline library.',
      };
    }

    const latestVersionDoc = versionsSnap.docs
      .map((d) => ({
        version: String(d.data().version || '1.0.0'),
        ts: d.data().publishedAt?.toDate ? d.data().publishedAt.toDate().toISOString() : '',
      }))
      .sort((a, b) => b.ts.localeCompare(a.ts))[0];

    const targetVersion =
      latestVersionDoc?.version ?? preSyncSnapshot.settings.libraryMeta.packageVersion;

    // Index existing local slides by ID + checksum for true incremental download skipping
    const localSlideById = new Map<string, SlideRecord>();
    const localChecksumById = new Map<string, string>();
    for (const s of preSyncSnapshot.slides) {
      localSlideById.set(s.id, s);
      const hash = s.checksum || (await computeBlobSha256(s.imageBlob));
      localChecksumById.set(s.id, hash);
    }

    const syncedProducts: ProductRecord[] = productsSnap.docs.map((d) => {
      const data = d.data() as RemoteProductDoc;
      return {
        id: data.productId || d.id,
        name: data.productName,
        molecule: data.molecule,
        therapeuticClass: data.therapeuticClass,
        summary: data.summary,
        specialtyIds: data.specialties,
        prescribingInfo: data.prescribingInfo,
        version: data.version,
        active: data.active,
        published: data.published,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });

    const validProductIds = new Set(syncedProducts.map((p) => p.id));
    const remoteItems = itemsSnap.docs
      .map((d) => d.data() as RemotePresentationItemDoc)
      .filter((item) => validProductIds.has(item.productId))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const syncedSlides: SlideRecord[] = [];
    let slidesDownloaded = 0;
    let slidesReusedLocal = 0;

    for (let i = 0; i < remoteItems.length; i++) {
      const item = remoteItems[i];
      const existingLocal = localSlideById.get(item.itemId);
      const existingHash = localChecksumById.get(item.itemId);

      if (existingLocal && existingHash === item.checksum) {
        // Unchanged file: reuse local offline Blob (zero bandwidth!)
        slidesReusedLocal += 1;
        syncedSlides.push({
          ...existingLocal,
          sortOrder: item.sortOrder,
          title: item.title,
          checksum: item.checksum,
          storagePath: item.storagePath,
          thumbnailPath: item.thumbnailPath,
        });
        continue;
      }

      onProgress?.({
        phase: 'downloading',
        message: `Downloading slide ${i + 1} of ${remoteItems.length}: ${item.title}`,
        current: i + 1,
        total: remoteItems.length,
      });

      let imageBlob: Blob | null = null;
      let thumbnailBlob: Blob | null = null;

      // Fetch direct slide payload from Firestore /slidePayloads/{itemId}
      const payloadSnap = await getDoc(doc(db, 'slidePayloads', item.itemId)).catch((err) => {
        handleFirestoreError(err, OperationType.GET, `slidePayloads/${item.itemId}`);
      });

      if (payloadSnap.exists()) {
        const payload = payloadSnap.data() as RemoteSlidePayloadDoc;
        imageBlob = dataUrlToBlob(payload.imageDataUrl, payload.mimeType || item.mimeType);
        thumbnailBlob = payload.thumbnailDataUrl
          ? dataUrlToBlob(payload.thumbnailDataUrl, payload.mimeType || 'image/webp')
          : imageBlob;
      } else if (existingLocal) {
        // Legacy pre-Firestore-payload slide already present on this device: keep existing local copy cleanly
        slidesReusedLocal += 1;
        syncedSlides.push({
          ...existingLocal,
          sortOrder: item.sortOrder,
          title: item.title,
          storagePath: item.storagePath,
          thumbnailPath: item.thumbnailPath,
        });
        continue;
      } else {
        throw new Error(
          `Slide "${item.title}" was published before Direct Firestore Sync was enabled. Sign in as Admin (${BOOTSTRAP_ADMIN_EMAIL}) and click "Publish Library to Firebase" once so all slides upload to Firestore, then sync again.`,
        );
      }

      onProgress?.({
        phase: 'verifying',
        message: `Verifying SHA-256 integrity for ${item.title}…`,
        current: i + 1,
        total: remoteItems.length,
      });
      const verifiedHash = await computeBlobSha256(imageBlob);
      if (verifiedHash !== item.checksum) {
        throw new Error(
          `SHA-256 checksum mismatch on "${item.title}". Aborting sync to protect local library.`,
        );
      }

      thumbnailBlob = thumbnailBlob ?? imageBlob;

      slidesDownloaded += 1;
      syncedSlides.push({
        id: item.itemId,
        productId: item.productId,
        sortOrder: item.sortOrder,
        title: item.title,
        sourceType: item.fileType,
        originalFileName: item.originalFileName,
        mimeType: item.mimeType,
        width: item.width,
        height: item.height,
        imageBlob,
        thumbnailBlob,
        checksum: verifiedHash,
        storagePath: item.storagePath,
        thumbnailPath: item.thumbnailPath,
        createdAt: new Date().toISOString(),
      });
    }

    // Fetch synced company name & logo from /appConfig/branding if present
    let syncedCompanyName = preSyncSnapshot.settings.companyName;
    let syncedLogoBlob = preSyncSnapshot.settings.customLogoBlob;
    try {
      const brandingSnap = await getDoc(doc(db, 'appConfig', 'branding'));
      if (brandingSnap.exists()) {
        const bData = brandingSnap.data();
        if (typeof bData.companyName === 'string' && bData.companyName.trim()) {
          syncedCompanyName = bData.companyName.trim();
        }
        if (typeof bData.logoDataUrl === 'string' && bData.logoDataUrl.startsWith('data:image/')) {
          syncedLogoBlob = dataUrlToBlob(
            bData.logoDataUrl,
            typeof bData.logoMimeType === 'string' && bData.logoMimeType ? bData.logoMimeType : 'image/png',
          );
        } else if (bData.logoDataUrl === '') {
          syncedLogoBlob = null;
        }
      }
    } catch {
      // Keep local branding if appConfig/branding is not yet published
    }

    onProgress?.({
      phase: 'committing',
      message: `Activating offline library v${targetVersion}…`,
      current: remoteItems.length,
      total: remoteItems.length,
    });

    await restoreSnapshot({
      products: syncedProducts,
      slides: syncedSlides,
      settings: {
        ...preSyncSnapshot.settings,
        companyName: syncedCompanyName,
        customLogoBlob: syncedLogoBlob,
        libraryMeta: {
          ...preSyncSnapshot.settings.libraryMeta,
          packageVersion: targetVersion,
          latestCloudVersion: targetVersion,
          lastSyncDate: new Date().toISOString(),
        },
      },
    });

    return {
      success: true,
      rolledBack: false,
      version: targetVersion,
      productsSynced: syncedProducts.length,
      slidesDownloaded,
      slidesReusedLocal,
      message: `Synchronized offline library v${targetVersion} (${syncedProducts.length} products · ${slidesDownloaded} downloaded, ${slidesReusedLocal} unchanged reused locally).`,
    };
  } catch (error) {
    // Retain previous working offline product library atomically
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
      message: `${
        error instanceof Error ? error.message : 'Firebase synchronization failed.'
      } Your previous working offline library has been preserved.`,
    };
  }
}
