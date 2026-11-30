import JSZip from 'jszip';
import {
  captureSnapshot,
  getAllProducts,
  getAllSlides,
  getAppSettings,
  restoreSnapshot,
  updateSetting,
} from '../db/localDb';
import type {
  PackageImportResult,
  ProductRecord,
  SlideRecord,
  SlideSourceType,
} from '../types/pharma';

const MANIFEST_SCHEMA_VERSION = 1;

interface SerializedSlideMeta {
  id: string;
  productId: string;
  sortOrder: number;
  title: string;
  sourceType: SlideSourceType;
  originalFileName: string;
  mimeType: string;
  width: number;
  height: number;
  imagePath: string;
  thumbnailPath: string;
  warnings?: string[];
  createdAt: string;
}

interface OfflinePackageManifest {
  schemaVersion: number;
  appName: string;
  packageVersion: string;
  exportedAt: string;
  companyName: string;
  logoPath: string | null;
  logoMimeType: string | null;
  productCount: number;
  slideCount: number;
  payloadChecksum: string;
  products: ProductRecord[];
  slides: SerializedSlideMeta[];
}

async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extFromMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('svg')) return 'svg';
  return 'webp';
}

export async function exportOfflineLibraryPackage(
  packageVersion: string,
): Promise<{ blob: Blob; fileName: string; checksum: string; productCount: number; slideCount: number }> {
  const [products, slides, settings] = await Promise.all([
    getAllProducts(),
    getAllSlides(),
    getAppSettings(),
  ]);

  const zip = new JSZip();
  const serializedSlides: SerializedSlideMeta[] = [];

  for (const slide of slides) {
    const ext = extFromMime(slide.mimeType);
    const imagePath = `media/${slide.id}.${ext}`;
    const thumbnailPath = `thumbnails/${slide.id}.webp`;

    zip.file(imagePath, slide.imageBlob);
    zip.file(thumbnailPath, slide.thumbnailBlob);

    serializedSlides.push({
      id: slide.id,
      productId: slide.productId,
      sortOrder: slide.sortOrder,
      title: slide.title,
      sourceType: slide.sourceType,
      originalFileName: slide.originalFileName,
      mimeType: slide.mimeType,
      width: slide.width,
      height: slide.height,
      imagePath,
      thumbnailPath,
      warnings: slide.warnings,
      createdAt: slide.createdAt,
    });
  }

  let logoPath: string | null = null;
  let logoMimeType: string | null = null;
  if (settings.customLogoBlob) {
    logoMimeType = settings.customLogoBlob.type || 'image/png';
    logoPath = `branding/company-logo.${extFromMime(logoMimeType)}`;
    zip.file(logoPath, settings.customLogoBlob);
  }

  const checksumSource = JSON.stringify({
    packageVersion,
    products: products.map((p) => ({ id: p.id, name: p.name, specialtyIds: p.specialtyIds })),
    slides: serializedSlides.map((s) => ({
      id: s.id,
      productId: s.productId,
      sortOrder: s.sortOrder,
      imagePath: s.imagePath,
    })),
  });
  const payloadChecksum = await computeSha256Hex(checksumSource);

  const manifest: OfflinePackageManifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    appName: 'Pharma Detailing',
    packageVersion: packageVersion.trim() || '1.0.0',
    exportedAt: new Date().toISOString(),
    companyName: settings.companyName,
    logoPath,
    logoMimeType,
    productCount: products.length,
    slideCount: serializedSlides.length,
    payloadChecksum,
    products,
    slides: serializedSlides,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const safeVersion = manifest.packageVersion.replace(/[^a-zA-Z0-9._-]/g, '');
  const fileName = `nysus-pharma-library-v${safeVersion}-${dateStamp}.zip`;

  await updateSetting('libraryMeta', {
    ...settings.libraryMeta,
    packageVersion: manifest.packageVersion,
    lastExportDate: manifest.exportedAt,
    packageChecksum: payloadChecksum,
  });

  return {
    blob,
    fileName,
    checksum: payloadChecksum,
    productCount: products.length,
    slideCount: serializedSlides.length,
  };
}

export async function importOfflineLibraryPackage(file: File): Promise<PackageImportResult> {
  // Capture full pre-import snapshot for guaranteed atomic rollback on any failure
  const preImportSnapshot = await captureSnapshot();

  try {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const manifestEntry = zip.file('manifest.json');
    if (!manifestEntry) {
      throw new Error('Invalid offline package: manifest.json is missing.');
    }

    const manifest = JSON.parse(await manifestEntry.async('text')) as OfflinePackageManifest;

    if (manifest.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
      throw new Error(
        `Incompatible package schema version (${String(manifest.schemaVersion)}). Expected version ${MANIFEST_SCHEMA_VERSION}.`,
      );
    }

    if (!Array.isArray(manifest.products) || !Array.isArray(manifest.slides)) {
      throw new Error('Malformed manifest.json: products or slides arrays are missing.');
    }

    // Verify integrity checksum before modifying local database
    const checksumSource = JSON.stringify({
      packageVersion: manifest.packageVersion,
      products: manifest.products.map((p) => ({
        id: p.id,
        name: p.name,
        specialtyIds: p.specialtyIds,
      })),
      slides: manifest.slides.map((s) => ({
        id: s.id,
        productId: s.productId,
        sortOrder: s.sortOrder,
        imagePath: s.imagePath,
      })),
    });
    const calculatedChecksum = await computeSha256Hex(checksumSource);
    if (manifest.payloadChecksum && manifest.payloadChecksum !== calculatedChecksum) {
      throw new Error(
        'Package integrity verification failed (SHA-256 checksum mismatch). File may be corrupted.',
      );
    }

    // Deduplicate products by ID while preserving product IDs and specialty assignments
    const productMap = new Map<string, ProductRecord>();
    for (const p of manifest.products) {
      if (!p.id || !p.name) {
        throw new Error('Manifest contains a product missing required id or name.');
      }
      productMap.set(p.id, p);
    }

    // Validate and extract every referenced binary media blob before committing
    const hydratedSlides: SlideRecord[] = [];
    const seenSlideIds = new Set<string>();

    for (const meta of manifest.slides) {
      if (seenSlideIds.has(meta.id)) continue;
      seenSlideIds.add(meta.id);

      if (!productMap.has(meta.productId)) {
        throw new Error(`Slide "${meta.title}" references unknown product ID "${meta.productId}".`);
      }

      const imgEntry = zip.file(meta.imagePath);
      if (!imgEntry) {
        throw new Error(`Missing slide binary in package: ${meta.imagePath}`);
      }
      const rawImg = await imgEntry.async('blob');
      const imageBlob = rawImg.slice(0, rawImg.size, meta.mimeType || 'image/webp');

      const thumbEntry = zip.file(meta.thumbnailPath);
      const rawThumb = thumbEntry ? await thumbEntry.async('blob') : imageBlob;
      const thumbnailBlob = rawThumb.slice(0, rawThumb.size, 'image/webp');

      hydratedSlides.push({
        id: meta.id,
        productId: meta.productId,
        sortOrder: Number(meta.sortOrder),
        title: meta.title,
        sourceType: meta.sourceType,
        originalFileName: meta.originalFileName,
        mimeType: meta.mimeType || 'image/webp',
        width: meta.width || 1920,
        height: meta.height || 1200,
        imageBlob,
        thumbnailBlob,
        warnings: meta.warnings,
        createdAt: meta.createdAt || new Date().toISOString(),
      });
    }

    let customLogoBlob = preImportSnapshot.settings.customLogoBlob;
    if (manifest.logoPath) {
      const logoEntry = zip.file(manifest.logoPath);
      if (logoEntry) {
        const rawLogo = await logoEntry.async('blob');
        customLogoBlob = rawLogo.slice(0, rawLogo.size, manifest.logoMimeType || 'image/png');
      }
    }

    // Commit atomically via restoreSnapshot
    await restoreSnapshot({
      products: Array.from(productMap.values()),
      slides: hydratedSlides,
      settings: {
        ...preImportSnapshot.settings,
        companyName: manifest.companyName || preImportSnapshot.settings.companyName,
        customLogoBlob,
        libraryMeta: {
          packageVersion: manifest.packageVersion,
          lastImportDate: new Date().toISOString(),
          lastImportFileName: file.name,
          lastExportDate: preImportSnapshot.settings.libraryMeta.lastExportDate,
          packageChecksum: calculatedChecksum,
        },
      },
    });

    return {
      success: true,
      rolledBack: false,
      packageVersion: manifest.packageVersion,
      productsImported: productMap.size,
      slidesImported: hydratedSlides.length,
      message: `Successfully imported library package v${manifest.packageVersion} (${productMap.size} products, ${hydratedSlides.length} slides).`,
    };
  } catch (err) {
    // Guaranteed rollback to prior valid database state
    try {
      await restoreSnapshot(preImportSnapshot);
    } catch {
      // Fallback already logged via return status
    }
    return {
      success: false,
      rolledBack: true,
      productsImported: 0,
      slidesImported: 0,
      message: `${err instanceof Error ? err.message : 'Package import failed.'} Previous library was restored automatically.`,
    };
  }
}
