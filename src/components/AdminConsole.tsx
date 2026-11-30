import React, { useMemo, useRef, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Code2,
  Download,
  FileArchive,
  GripVertical,
  ImagePlus,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteProductAndSlides,
  deleteSlideAndReindex,
  hashPinOffline,
  reorderSlidesForProduct,
  saveProduct,
  saveSlide,
  saveSlidesBatch,
  updateSetting,
} from '../db/localDb';
import { auth, googleProvider } from '../firebase';
import type { ConnectionCheckStatus } from '../firebase';
import {
  ANDROID_BLUEPRINT_FILES,
  generateAndroidProjectZip,
} from '../lib/androidProjectGenerator';
import {
  checkForCloudUpdates,
  deleteProductFromFirebase,
  publishBrandingToFirebase,
  publishLibraryToFirebase,
  syncLibraryFromFirebase,
} from '../lib/firebaseSync';
import type { CloudUpdateSummary } from '../lib/firebaseSync';
import { importMediaFilesOffline } from '../lib/mediaImporter';
import {
  exportOfflineLibraryPackage,
  importOfflineLibraryPackage,
} from '../lib/packageManager';
import { ensureSampleLibrarySeeded } from '../lib/sampleSeeder';
import {
  deleteProductFromTeamServer,
  prepareSafeLogoPayload,
  publishBrandingToTeamServer,
  publishLibraryToTeamServer,
} from '../lib/teamSync';
import { ASSIGNABLE_SPECIALTIES } from '../types/pharma';
import type {
  AppSettings,
  CloudSyncProgress,
  FirebaseUserProfile,
  ImportProgressEvent,
  PackageImportResult,
  ProductRecord,
  SlideRecord,
  SpecialtyCode,
  TeamSession,
  TeamSyncManifest,
} from '../types/pharma';
import { BlobImage } from './BlobImage';
import { FirebaseSyncPanel } from './FirebaseSyncPanel';
import { TeamAccountsPanel } from './TeamAccountsPanel';

export type AdminTab = 'products' | 'team' | 'branding' | 'firebase' | 'packages' | 'android';

interface AdminConsoleProps {
  teamSession: TeamSession;
  teamManifest: TeamSyncManifest | null;
  onRefreshTeamManifest: () => Promise<void>;
  products: ProductRecord[];
  slidesByProduct: Map<string, SlideRecord[]>;
  settings: AppSettings;
  storageBytes: number;
  initialProductId?: string | null;
  initialTab?: AdminTab;
  onRefreshLibrary: () => Promise<void>;
  onBrandingUpdated?: () => Promise<void>;
  onPreviewProduct: (productId: string) => void;
  firebaseUserProfile: FirebaseUserProfile | null;
  firebaseAuthLoading: boolean;
  firebaseAuthError?: string | null;
  firebaseConnection: ConnectionCheckStatus;
  isOnline: boolean;
  cloudUpdateSummary: CloudUpdateSummary | null;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  onCloudUpdateSummaryChange: (summary: CloudUpdateSummary | null) => void;
  onReloadUserProfile?: () => Promise<void>;
}

const ACCEPTANCE_CHECKLIST = [
  'App opens with Airplane Mode enabled (Wi-Fi & Mobile Data OFF)',
  'App operates with zero internet connection and zero login',
  'JPG, JPEG, PNG, and WEBP images display sharply without distortion',
  'Multi-page PDF documents render cleanly page-by-page',
  'PPTX presentations render locally with unsupported effects flagged',
  'Every slide fits 10.1" and 11" landscape tablet screens with letterboxing',
  'Exact admin-defined slide sequence (sortOrder) is preserved',
  'Mixed formats (Image + PDF + PPTX) play seamlessly inside one product',
  'Multi-specialty products appear under all assigned specialties without duplicating files',
  'Admin can add, edit, delete, replace, and reorder presentation items',
  'Offline library .zip export and validated import with rollback succeed',
  'No external app (PowerPoint/PDF viewer) launches during presentation',
  'Library persists reliably after restarting the tablet',
];

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function createEmptyProduct(): ProductRecord {
  const now = new Date().toISOString();
  return {
    id: `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    molecule: '',
    therapeuticClass: '',
    summary: '',
    specialtyIds: ['CP'],
    prescribingInfo: {
      indications: '',
      dosage: '',
      contraindications: '',
      adverseEvents: '',
      storage: 'Store below 25°C in a dry place protected from light.',
    },
    version: 1,
    active: true,
    published: false,
    createdAt: now,
    updatedAt: now,
  };
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  teamSession,
  teamManifest,
  onRefreshTeamManifest,
  products,
  slidesByProduct,
  settings,
  storageBytes,
  initialProductId = null,
  initialTab = 'products',
  onRefreshLibrary,
  onBrandingUpdated,
  onPreviewProduct,
  firebaseUserProfile,
  firebaseAuthLoading,
  firebaseAuthError = null,
  firebaseConnection,
  isOnline,
  cloudUpdateSummary,
  autoSyncEnabled,
  onToggleAutoSync,
  onCloudUpdateSummaryChange,
  onReloadUserProfile,
}) => {
  // Local Admin PIN Gate (only active if user configured a local PIN)
  const [pinUnlocked, setPinUnlocked] = useState<boolean>(() => !settings.adminPinHash);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    initialProductId ?? products[0]?.id ?? null,
  );
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(
    () => !initialProductId && products.length === 0,
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  // Editable form state synced to selectedProduct
  const [draft, setDraft] = useState<ProductRecord>(() =>
    selectedProduct ? { ...selectedProduct } : createEmptyProduct(),
  );
  const [savingProduct, setSavingProduct] = useState(false);
  const [formErrors, setFormErrors] = useState<{ name?: string; specialties?: string }>({});
  const [productFormFeedback, setProductFormFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const specialtiesRef = useRef<HTMLDivElement | null>(null);
  const productRowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState(false);

  // Slide import & drag-and-drop state
  const [importProgress, setImportProgress] = useState<ImportProgressEvent | null>(null);
  const [importWarnings, setImportWarnings] = useState<
    { fileName: string; slideIndex?: number; message: string }[]
  >([]);
  const [dragSlideId, setDragSlideId] = useState<string | null>(null);
  const [editingSlideTitleId, setEditingSlideTitleId] = useState<string | null>(null);
  const [editingSlideTitleValue, setEditingSlideTitleValue] = useState('');
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [slideIdBeingReplaced, setSlideIdBeingReplaced] = useState<string | null>(null);

  // Offline package state
  const [exportVersion, setExportVersion] = useState(() => {
    const parts = settings.libraryMeta.packageVersion.split('.').map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    }
    return '1.0.1';
  });
  const [exportingPkg, setExportingPkg] = useState(false);
  const [importingPkg, setImportingPkg] = useState(false);
  const [pkgResult, setPkgResult] = useState<PackageImportResult | null>(null);

  // Branding & PIN setup state
  const [companyNameInput, setCompanyNameInput] = useState(settings.companyName);
  const [syncingBranding, setSyncingBranding] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [confirmResetSamples, setConfirmResetSamples] = useState(false);

  const totalSlideCount = useMemo(
    () => Array.from(slidesByProduct.values()).reduce((sum, list) => sum + list.length, 0),
    [slidesByProduct],
  );

  // Unified Permanent Cloud Publish & Sync state (prevents local work from wiping out)
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [unifiedPublishProgress, setUnifiedPublishProgress] = useState<CloudSyncProgress | null>(
    null,
  );
  const [connectingCloud, setConnectingCloud] = useState(false);
  const [pullingAdminCloud, setPullingAdminCloud] = useState(false);

  const isFirebaseAdmin = firebaseUserProfile?.role === 'admin';

  const nextReleaseVersion = useMemo(() => {
    const candidates = [
      settings.libraryMeta.packageVersion,
      cloudUpdateSummary?.latestVersion ?? '',
      teamManifest?.version ?? '',
    ];
    let best: [number, number, number] = [1, 0, 0];
    for (const c of candidates) {
      const parts = c.split('.').map(Number);
      if (parts.length === 3 && !parts.some(Number.isNaN)) {
        if (
          parts[0] > best[0] ||
          (parts[0] === best[0] && parts[1] > best[1]) ||
          (parts[0] === best[0] && parts[1] === best[1] && parts[2] > best[2])
        ) {
          best = [parts[0], parts[1], parts[2]];
        }
      }
    }
    return `${best[0]}.${best[1]}.${best[2] + 1}`;
  }, [
    settings.libraryMeta.packageVersion,
    cloudUpdateSummary?.latestVersion,
    teamManifest?.version,
  ]);

  const handleConnectPermanentCloud = async () => {
    setConnectingCloud(true);
    setStatusNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
      if (onReloadUserProfile) {
        await onReloadUserProfile();
      }
      setStatusNotice({
        type: 'success',
        text: 'Connected to Permanent Cloud Database. Click "Publish All to MR1–MR9" to save your products permanently so all MR tablets sync automatically.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Admin Google account.';
      setStatusNotice({
        type: 'error',
        text: `Permanent Cloud Sign-In failed: ${msg}`,
      });
    } finally {
      setConnectingCloud(false);
    }
  };

  const handleUnifiedPublishAll = async () => {
    if (!isOnline || unifiedPublishProgress) return;
    if (products.length === 0) {
      setStatusNotice({
        type: 'error',
        text: 'Add at least one product before publishing to MR1–MR9.',
      });
      return;
    }

    const version = nextReleaseVersion;
    const notes = `Admin published ${products.length} products and ${totalSlideCount} slides.`;
    let firestoreOk = false;
    let teamServerOk = false;
    let firestoreError: string | null = null;
    let teamServerError: string | null = null;

    setStatusNotice(null);
    setUnifiedPublishProgress({
      phase: 'checking',
      message: `Preparing release v${version}…`,
      current: 0,
      total: Math.max(1, totalSlideCount),
    });

    try {
      if (isFirebaseAdmin) {
        try {
          const fsRes = await publishLibraryToFirebase(version, notes, (p) =>
            setUnifiedPublishProgress(p),
          );
          firestoreOk = fsRes.success;
        } catch (err) {
          firestoreError = err instanceof Error ? err.message : 'Firestore publish failed.';
        }
      }

      if (teamSession.token) {
        try {
          const tsRes = await publishLibraryToTeamServer(teamSession.token, version, notes, (p) => {
            if (!isFirebaseAdmin) setUnifiedPublishProgress(p);
          });
          teamServerOk = tsRes.success;
        } catch (err) {
          teamServerError = err instanceof Error ? err.message : 'Team server publish failed.';
        }
      }

      await onRefreshLibrary();
      await onRefreshTeamManifest();
      const refreshedSummary = await checkForCloudUpdates().catch(() => null);
      if (refreshedSummary) {
        onCloudUpdateSummaryChange(refreshedSummary);
      }

      if (firestoreOk) {
        setHasUnpublishedChanges(false);
        setStatusNotice({
          type: 'success',
          text: `Published v${version} (${products.length} products, ${totalSlideCount} slides, branding & deletions) to Permanent Cloud Database. All MR1–MR9 devices will automatically update on login — no Admin login needed on MR tablets.`,
        });
      } else if (teamServerOk) {
        setHasUnpublishedChanges(false);
        setStatusNotice({
          type: 'info',
          text: `Published v${version} to Team Server.${
            firestoreError ? ` (Permanent Cloud note: ${firestoreError})` : ''
          } Connect Permanent Cloud Save (Admin Google Sign-In) so products stay permanently backed up across all servers and Android APKs.`,
        });
      } else {
        setStatusNotice({
          type: 'error',
          text:
            firestoreError ||
            teamServerError ||
            'Could not publish updates. Please connect Permanent Cloud Save (Admin Google Sign-In) and ensure you are online.',
        });
      }
    } finally {
      setUnifiedPublishProgress(null);
    }
  };

  const handlePullAdminCloudLibrary = async () => {
    if (!isOnline || pullingAdminCloud) return;
    setPullingAdminCloud(true);
    setStatusNotice(null);
    try {
      const res = await syncLibraryFromFirebase((p) => setUnifiedPublishProgress(p));
      if (res.success) {
        await onRefreshLibrary();
        const refreshed = await checkForCloudUpdates().catch(() => null);
        if (refreshed) onCloudUpdateSummaryChange(refreshed);
        setHasUnpublishedChanges(false);
        setStatusNotice({
          type: 'success',
          text: `Loaded saved Permanent Cloud library v${res.version ?? ''} (${res.productsSynced} products, ${res.slidesDownloaded + res.slidesReusedLocal} slides) onto this Admin device.`,
        });
      } else {
        setStatusNotice({
          type: 'error',
          text: res.message,
        });
      }
    } finally {
      setUnifiedPublishProgress(null);
      setPullingAdminCloud(false);
    }
  };

  // Android blueprint explorer state
  const [selectedBlueprintPath, setSelectedBlueprintPath] = useState(
    ANDROID_BLUEPRINT_FILES[0].path,
  );
  const [checkedTests, setCheckedTests] = useState<Record<number, boolean>>({});
  const [downloadingAndroidZip, setDownloadingAndroidZip] = useState(false);

  const currentSlides = useMemo(() => {
    if (!selectedProduct || isCreatingNew) return [];
    return [...(slidesByProduct.get(selectedProduct.id) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
  }, [selectedProduct, slidesByProduct, isCreatingNew]);

  const selectExistingProduct = (product: ProductRecord) => {
    setIsCreatingNew(false);
    setSelectedProductId(product.id);
    setDraft({
      ...product,
      specialtyIds: [...product.specialtyIds],
      prescribingInfo: { ...product.prescribingInfo },
    });
    setFormErrors({});
    setProductFormFeedback(null);
    setConfirmDeleteProduct(false);
    setImportWarnings([]);
    setStatusNotice(null);
  };

  const startNewProduct = () => {
    setIsCreatingNew(true);
    setSelectedProductId(null);
    setDraft(createEmptyProduct());
    setFormErrors({});
    setProductFormFeedback(null);
    setConfirmDeleteProduct(false);
    setImportWarnings([]);
    setStatusNotice(null);
    requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
  };

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.adminPinHash) {
      setPinUnlocked(true);
      return;
    }
    const enteredHash = await hashPinOffline(pinEntry.trim());
    if (enteredHash === settings.adminPinHash) {
      setPinUnlocked(true);
      setPinEntry('');
      setPinError('');
    } else {
      setPinError('Incorrect local Admin PIN. Please try again.');
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;

    const trimmedName = draft.name.trim();
    const nextErrors: { name?: string; specialties?: string } = {};

    if (!trimmedName) {
      nextErrors.name = 'Product Brand Name is required.';
    } else if (trimmedName.length > 120) {
      nextErrors.name = 'Product Brand Name must be 120 characters or fewer.';
    }

    if (draft.specialtyIds.length === 0) {
      nextErrors.specialties = 'Select at least one specialty category for this product.';
    }

    if (nextErrors.name || nextErrors.specialties) {
      setFormErrors(nextErrors);
      const summaryMsg =
        nextErrors.name && nextErrors.specialties
          ? 'Please enter a Product Brand Name and select at least one specialty category.'
          : (nextErrors.name ?? nextErrors.specialties ?? 'Please fix the highlighted fields.');
      setProductFormFeedback({ type: 'error', text: summaryMsg });
      setStatusNotice({ type: 'error', text: summaryMsg });
      if (nextErrors.name) {
        nameInputRef.current?.focus();
      } else if (nextErrors.specialties) {
        specialtiesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    setSavingProduct(true);
    setFormErrors({});
    setProductFormFeedback(null);

    const wasCreating = isCreatingNew || !selectedProduct;
    const now = new Date().toISOString();
    const recordId = wasCreating
      ? `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      : draft.id;

    const record: ProductRecord = {
      ...draft,
      id: recordId,
      name: trimmedName,
      molecule: draft.molecule.trim() || 'Pharmaceutical Formulation',
      therapeuticClass: draft.therapeuticClass.trim() || 'Clinical Portfolio',
      summary: draft.summary.trim(),
      specialtyIds: [...draft.specialtyIds],
      prescribingInfo: {
        indications: draft.prescribingInfo.indications.trim(),
        dosage: draft.prescribingInfo.dosage.trim(),
        contraindications: draft.prescribingInfo.contraindications.trim(),
        adverseEvents: draft.prescribingInfo.adverseEvents.trim(),
        storage:
          draft.prescribingInfo.storage.trim() ||
          'Store below 25°C in a dry place protected from light.',
      },
      version: draft.version ?? 1,
      active: draft.active ?? true,
      published: draft.published ?? false,
      createdAt: wasCreating ? now : (draft.createdAt || now),
      updatedAt: now,
    };

    try {
      await saveProduct(record);
      await onRefreshLibrary();
      setIsCreatingNew(false);
      setSelectedProductId(record.id);
      setDraft(record);
      setHasUnpublishedChanges(true);
      const successText = wasCreating
        ? `Created "${record.name}" locally. Import slides below, then tap "Publish All to MR1–MR9" above to save permanently to cloud.`
        : `Saved changes to "${record.name}" locally. Tap "Publish All to MR1–MR9" above to push to all MR tablets.`;
      setProductFormFeedback({ type: 'success', text: successText });
      setStatusNotice({ type: 'success', text: successText });
      requestAnimationFrame(() => {
        productRowRefs.current.get(record.id)?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    } catch (err) {
      const errorText =
        err instanceof Error
          ? `Could not save product to local IndexedDB: ${err.message}`
          : 'Could not save product to local IndexedDB. Please check tablet storage availability.';
      setProductFormFeedback({ type: 'error', text: errorText });
      setStatusNotice({ type: 'error', text: errorText });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteSelectedProduct = async () => {
    if (!selectedProduct) return;
    const deletedId = selectedProduct.id;
    const deletedName = selectedProduct.name;
    await deleteProductAndSlides(deletedId);
    let syncedCloud = false;
    let syncedServer = false;
    if (isFirebaseAdmin && isOnline) {
      try {
        syncedCloud = await deleteProductFromFirebase(deletedId);
      } catch {
        // Will be fully reconciled on next Publish All
      }
    }
    if (teamSession.token && isOnline) {
      try {
        await deleteProductFromTeamServer(teamSession.token, deletedId);
        await onRefreshTeamManifest();
        syncedServer = true;
      } catch {
        // Product may only have existed locally before first publish
      }
    }
    setHasUnpublishedChanges(true);
    await onRefreshLibrary();
    const remaining = products.filter((p) => p.id !== deletedId);
    if (remaining[0]) {
      selectExistingProduct(remaining[0]);
    } else {
      startNewProduct();
    }
    setConfirmDeleteProduct(false);
    setStatusNotice({
      type: 'info',
      text:
        syncedCloud || syncedServer
          ? `Deleted "${deletedName}" locally and remotely. Tap "Publish All to MR1–MR9" to bump the version so all MR tablets remove it automatically.`
          : `Deleted "${deletedName}" locally. Tap "Publish All to MR1–MR9" to sync the deletion to all MR tablets.`,
    });
  };

  const toggleSpecialty = (code: Exclude<SpecialtyCode, 'ALL'>) => {
    const exists = draft.specialtyIds.includes(code);
    const nextSpecialties = exists
      ? draft.specialtyIds.filter((c) => c !== code)
      : [...draft.specialtyIds, code];

    setDraft((prev) => ({
      ...prev,
      specialtyIds: nextSpecialties,
    }));

    if (nextSpecialties.length > 0 && formErrors.specialties) {
      setFormErrors((errs) => ({ ...errs, specialties: undefined }));
      if (productFormFeedback?.type === 'error') {
        setProductFormFeedback(null);
      }
    }
  };

  const handleUploadSlides = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !selectedProduct) return;
    setStatusNotice(null);
    setImportWarnings([]);

    try {
      const report = await importMediaFilesOffline(
        fileList,
        selectedProduct.id,
        currentSlides.length,
        (ev) => setImportProgress(ev),
      );
      if (report.slidesAdded.length > 0) {
        await saveSlidesBatch(report.slidesAdded);
        await onRefreshLibrary();
        setHasUnpublishedChanges(true);
      }
      setImportWarnings(report.warnings);
      setStatusNotice({
        type: 'success',
        text: `Imported ${report.slidesAdded.length} slide${
          report.slidesAdded.length === 1 ? '' : 's'
        } into "${selectedProduct.name}". Tap "Publish All to MR1–MR9" above to save permanently to cloud.`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to import media files.',
      });
    } finally {
      setImportProgress(null);
    }
  };

  const handleReplaceSingleSlide = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !selectedProduct || !slideIdBeingReplaced) return;
    const existing = currentSlides.find((s) => s.id === slideIdBeingReplaced);
    if (!existing) return;

    try {
      const report = await importMediaFilesOffline(
        [fileList[0]],
        selectedProduct.id,
        existing.sortOrder,
        (ev) => setImportProgress(ev),
      );
      if (report.slidesAdded.length > 0) {
        const replacement = report.slidesAdded[0];
        await saveSlide({
          ...replacement,
          id: existing.id,
          sortOrder: existing.sortOrder,
          title: existing.title,
        });
        await onRefreshLibrary();
        setHasUnpublishedChanges(true);
        setStatusNotice({
          type: 'success',
          text: `Replaced slide "${existing.title}" while preserving its exact sequence position. Tap "Publish All to MR1–MR9" to sync.`,
        });
      }
      if (report.warnings.length > 0) {
        setImportWarnings(report.warnings);
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not replace slide file.',
      });
    } finally {
      setImportProgress(null);
      setSlideIdBeingReplaced(null);
    }
  };

  const handleMoveSlide = async (index: number, direction: -1 | 1) => {
    if (!selectedProduct) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= currentSlides.length) return;
    const nextOrder = [...currentSlides];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);
    await reorderSlidesForProduct(
      selectedProduct.id,
      nextOrder.map((s) => s.id),
    );
    setHasUnpublishedChanges(true);
    await onRefreshLibrary();
  };

  const handleDropSlide = async (targetSlideId: string) => {
    if (!dragSlideId || !selectedProduct || dragSlideId === targetSlideId) {
      setDragSlideId(null);
      return;
    }
    const fromIdx = currentSlides.findIndex((s) => s.id === dragSlideId);
    const toIdx = currentSlides.findIndex((s) => s.id === targetSlideId);
    if (fromIdx === -1 || toIdx === -1) {
      setDragSlideId(null);
      return;
    }
    const nextOrder = [...currentSlides];
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    await reorderSlidesForProduct(
      selectedProduct.id,
      nextOrder.map((s) => s.id),
    );
    setHasUnpublishedChanges(true);
    await onRefreshLibrary();
    setDragSlideId(null);
  };

  const handleDeleteSlide = async (slideId: string) => {
    if (!selectedProduct) return;
    await deleteSlideAndReindex(selectedProduct.id, slideId);
    setHasUnpublishedChanges(true);
    await onRefreshLibrary();
  };

  const handleSaveSlideTitle = async (slide: SlideRecord) => {
    const trimmed = editingSlideTitleValue.trim();
    if (trimmed && trimmed !== slide.title) {
      await saveSlide({ ...slide, title: trimmed });
      setHasUnpublishedChanges(true);
      await onRefreshLibrary();
    }
    setEditingSlideTitleId(null);
  };

  const handleExportPackage = async () => {
    setExportingPkg(true);
    setPkgResult(null);
    try {
      const result = await exportOfflineLibraryPackage(exportVersion);
      triggerDownload(result.blob, result.fileName);
      await onRefreshLibrary();
      setPkgResult({
        success: true,
        rolledBack: false,
        packageVersion: exportVersion,
        productsImported: result.productCount,
        slidesImported: result.slideCount,
        message: `Exported "${result.fileName}" (${result.productCount} products, ${result.slideCount} slides). Transfer via USB/OTG to medical representative tablets.`,
      });
    } catch (err) {
      setPkgResult({
        success: false,
        rolledBack: false,
        productsImported: 0,
        slidesImported: 0,
        message: err instanceof Error ? err.message : 'Package export failed.',
      });
    } finally {
      setExportingPkg(false);
    }
  };

  const handleImportPackage = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImportingPkg(true);
    setPkgResult(null);
    try {
      const result = await importOfflineLibraryPackage(fileList[0]);
      setPkgResult(result);
      await onRefreshLibrary();
    } finally {
      setImportingPkg(false);
    }
  };

  const handleLogoUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0];
    setSyncingBranding(true);
    try {
      const safeLogo = await prepareSafeLogoPayload(file);
      await updateSetting('customLogoBlob', safeLogo.blob);
      await onRefreshLibrary();

      let syncedCloud = false;
      let syncedServer = false;
      if (isFirebaseAdmin && isOnline) {
        try {
          syncedCloud = await publishBrandingToFirebase(settings.companyName, safeLogo.blob);
        } catch {
          // Saved locally
        }
      }
      if (teamSession.token && isOnline) {
        try {
          await publishBrandingToTeamServer(teamSession.token, settings.companyName, safeLogo.blob);
          await onRefreshTeamManifest();
          syncedServer = true;
        } catch {
          // Saved locally even if server is temporarily unreachable
        }
      }
      if (!syncedCloud) setHasUnpublishedChanges(true);
      if (onBrandingUpdated) await onBrandingUpdated();

      setStatusNotice({
        type: 'success',
        text: syncedCloud
          ? 'Company logo updated and saved permanently to cloud — now shown on Admin & MR1–MR9 login screens.'
          : syncedServer
            ? 'Company logo updated and synced to Team Server — now shown on Admin & MR1–MR9 login screens.'
            : 'Company logo updated locally. Sync when online to show it on all MR login screens.',
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process uploaded logo image.',
      });
    } finally {
      setSyncingBranding(false);
    }
  };

  const handleResetLogo = async () => {
    setSyncingBranding(true);
    try {
      await updateSetting('customLogoBlob', null);
      await onRefreshLibrary();
      let syncedCloud = false;
      let syncedServer = false;
      if (isFirebaseAdmin && isOnline) {
        try {
          syncedCloud = await publishBrandingToFirebase(settings.companyName, null);
        } catch {
          // Local reset succeeded
        }
      }
      if (teamSession.token && isOnline) {
        try {
          await publishBrandingToTeamServer(teamSession.token, settings.companyName, null);
          await onRefreshTeamManifest();
          syncedServer = true;
        } catch {
          // Local reset succeeded
        }
      }
      if (!syncedCloud) setHasUnpublishedChanges(true);
      if (onBrandingUpdated) await onBrandingUpdated();
      setStatusNotice({
        type: 'info',
        text:
          syncedCloud || syncedServer
            ? 'Restored default brand emblem locally and synced to Admin & MR1–MR9 login screens.'
            : 'Restored default brand emblem locally.',
      });
    } finally {
      setSyncingBranding(false);
    }
  };

  const handleSaveCompanyName = async () => {
    const nextName = companyNameInput.trim() || 'Pharma Detailing';
    setSyncingBranding(true);
    try {
      await updateSetting('companyName', nextName);
      await onRefreshLibrary();
      let syncedCloud = false;
      let syncedServer = false;
      if (isFirebaseAdmin && isOnline) {
        try {
          syncedCloud = await publishBrandingToFirebase(nextName, settings.customLogoBlob);
        } catch {
          // Saved locally
        }
      }
      if (teamSession.token && isOnline) {
        try {
          await publishBrandingToTeamServer(teamSession.token, nextName, settings.customLogoBlob);
          await onRefreshTeamManifest();
          syncedServer = true;
        } catch {
          // Saved locally
        }
      }
      if (!syncedCloud) setHasUnpublishedChanges(true);
      if (onBrandingUpdated) await onBrandingUpdated();
      setStatusNotice({
        type: 'success',
        text: syncedCloud
          ? `Updated Company Name to "${nextName}" and saved permanently to cloud — now shown on Admin & MR1–MR9 login screens.`
          : syncedServer
            ? `Updated Company Name to "${nextName}" and synced to Team Server for Admin & MR1–MR9 login screens.`
            : `Updated Company Name locally to "${nextName}".`,
      });
    } finally {
      setSyncingBranding(false);
    }
  };

  const handleSyncBrandingNow = async () => {
    if (!isOnline) return;
    setSyncingBranding(true);
    try {
      const nextName = companyNameInput.trim() || settings.companyName || 'Pharma Detailing';
      if (nextName !== settings.companyName) {
        await updateSetting('companyName', nextName);
      }
      let syncedCloud = false;
      if (isFirebaseAdmin) {
        syncedCloud = await publishBrandingToFirebase(nextName, settings.customLogoBlob);
      }
      if (teamSession.token) {
        await publishBrandingToTeamServer(teamSession.token, nextName, settings.customLogoBlob);
        await onRefreshTeamManifest();
      }
      await onRefreshLibrary();
      if (onBrandingUpdated) await onBrandingUpdated();
      setStatusNotice({
        type: 'success',
        text: syncedCloud
          ? `Company Name ("${nextName}") and Logo saved permanently to Cloud Database — visible on Admin & all MR1–MR9 login screens.`
          : `Company Name ("${nextName}") and Logo synced to Team Server — visible on Admin & all MR1–MR9 login screens.`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync company branding right now.',
      });
    } finally {
      setSyncingBranding(false);
    }
  };

  const handleSetLocalPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(newPinInput)) {
      setStatusNotice({ type: 'error', text: 'Admin PIN must be 4 to 6 numeric digits.' });
      return;
    }
    if (newPinInput !== confirmPinInput) {
      setStatusNotice({ type: 'error', text: 'PIN confirmation does not match.' });
      return;
    }
    const hashed = await hashPinOffline(newPinInput);
    await updateSetting('adminPinHash', hashed);
    await onRefreshLibrary();
    setNewPinInput('');
    setConfirmPinInput('');
    setStatusNotice({
      type: 'success',
      text: 'Local offline Admin PIN enabled. Stored as SHA-256 hash on this device.',
    });
  };

  const handleRemovePin = async () => {
    await updateSetting('adminPinHash', null);
    await onRefreshLibrary();
    setStatusNotice({ type: 'info', text: 'Local Admin PIN removed.' });
  };

  const handleResetSamples = async () => {
    await ensureSampleLibrarySeeded(true);
    await onRefreshLibrary();
    setConfirmResetSamples(false);
    setStatusNotice({
      type: 'success',
      text: 'Restored default 6 pharmaceutical detailing products including NYSOVIA 60K.',
    });
  };

  const handleDownloadAndroidZip = async () => {
    setDownloadingAndroidZip(true);
    try {
      const zipBlob = await generateAndroidProjectZip();
      triggerDownload(zipBlob, 'Pharma-Detailing-Android-Project.zip');
    } finally {
      setDownloadingAndroidZip(false);
    }
  };

  // PIN Lock Screen when local PIN is configured (MR Cloud Sync tab remains accessible without Admin PIN)
  if (!pinUnlocked && settings.adminPinHash && activeTab !== 'firebase') {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#064e3b] text-white">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-[#0f172a]">
            Admin Library Locked
          </h1>
          <p className="mt-1.5 text-sm text-[#64748b]">
            Enter the local device PIN to manage products, slides, or offline packages. Verified
            100% offline.
          </p>

          <form onSubmit={handleUnlockPin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-pin-input" className="block text-xs font-semibold text-[#404944]">
                Local Admin PIN
              </label>
              <input
                id="admin-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinEntry}
                onChange={(e) => setPinEntry(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 4–6 digit PIN"
                className="mt-1.5 min-h-[52px] w-full rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 font-mono text-lg tracking-[0.35em] text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
              />
            </div>

            {pinError && <p className="text-xs font-semibold text-[#ba1a1a]">{pinError}</p>}

            <button
              type="submit"
              className="min-h-[52px] w-full rounded-lg bg-[#064e3b] text-sm font-semibold text-white hover:bg-[#003527]"
            >
              Unlock Admin Console
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('firebase')}
              className="min-h-[48px] w-full rounded-lg border border-[#0d9488] bg-white text-sm font-semibold text-[#0d9488] hover:bg-[#0d9488]/5"
            >
              MR Login &amp; Cloud Sync (No PIN Needed)
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeBlueprintFile =
    ANDROID_BLUEPRINT_FILES.find((f) => f.path === selectedBlueprintPath) ??
    ANDROID_BLUEPRINT_FILES[0];

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-4 py-5 sm:px-6 lg:px-8">
      {/* Hidden input for replacing a single slide */}
      <input
        ref={replaceInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.pdf,.pptx,image/*"
        className="hidden"
        onChange={(e) => {
          handleReplaceSingleSlide(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Admin Header + Tablet-Friendly Scrollable Segmented Control */}
      <div className="flex flex-col gap-4 border-b border-[#e2e8f0] pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold text-[#0d9488]">
            Administrator Workspace ({teamSession.user.username}) · Upload, Delete, Branding &amp; Sync
          </p>
          <h1 className="mt-1 font-display text-xl font-bold text-[#0f172a] sm:text-2xl">
            Admin Product, Team &amp; Branding Management
          </h1>
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-xl bg-[#eceef0] p-1">
          {(
            [
              { id: 'products', label: 'Products & Slides' },
              { id: 'team', label: 'Team Sync & MRs' },
              { id: 'branding', label: 'Company & Logo' },
              { id: 'firebase', label: 'Firebase Sync' },
              { id: 'packages', label: 'Offline Packages' },
              { id: 'android', label: 'Android APK' },
            ] as { id: AdminTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setStatusNotice(null);
              }}
              className={`min-h-[44px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 sm:text-sm ${
                activeTab === tab.id
                  ? 'bg-[#064e3b] text-white'
                  : 'text-[#404944] hover:text-[#0f172a]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Permanent Cloud Publish & Auto-Sync Bar (Admin Publishes Once → All MR1–MR9 Auto-Sync) */}
      {(activeTab === 'products' ||
        activeTab === 'team' ||
        activeTab === 'branding' ||
        activeTab === 'firebase') && (
        <div
          className={`mt-5 rounded-2xl border p-4 sm:px-5 ${
            hasUnpublishedChanges
              ? 'border-[#c59b27]/60 bg-[#ffdf98]/20'
              : isFirebaseAdmin
                ? 'border-[#0d9488]/30 bg-white'
                : 'border-[#e2e8f0] bg-white'
          }`}
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-bold text-[#003527]">
                  {isFirebaseAdmin
                    ? 'Permanent Cloud Save Connected (Firestore)'
                    : 'Connect Permanent Cloud Save for One-Click MR Sync'}
                </span>
                {hasUnpublishedChanges && (
                  <span className="rounded bg-[#c59b27]/20 px-2 py-0.5 text-[11px] font-bold text-[#574100]">
                    Unpublished Changes
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[#404944]">
                {isFirebaseAdmin ? (
                  <>
                    Signed in as <strong>{firebaseUserProfile?.email}</strong> · Publish once here
                    and all MR1–MR9 tablets auto-sync automatically on login (no Admin login needed
                    on MR devices).
                    {cloudUpdateSummary?.latestVersion && (
                      <>
                        {' '}
                        Cloud Version:{' '}
                        <strong className="font-mono">v{cloudUpdateSummary.latestVersion}</strong> (
                        {cloudUpdateSummary.productCount} products)
                      </>
                    )}
                  </>
                ) : (
                  <>
                    Sign in once with your Admin Google account to permanently back up all uploaded
                    products across specialties so nothing wipes out and MR1–MR9 tablets auto-sync
                    automatically.
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isFirebaseAdmin && (
                <button
                  type="button"
                  onClick={() => void handleConnectPermanentCloud()}
                  disabled={!isOnline || connectingCloud}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#064e3b] bg-white px-3.5 text-xs font-semibold text-[#064e3b] hover:bg-[#064e3b]/5 disabled:opacity-45 whitespace-nowrap"
                >
                  <Shield className="h-4 w-4" />
                  {connectingCloud ? 'Connecting…' : 'Connect Permanent Cloud (Admin Google)'}
                </button>
              )}

              {cloudUpdateSummary?.latestVersion && isOnline && (
                <button
                  type="button"
                  onClick={() => void handlePullAdminCloudLibrary()}
                  disabled={pullingAdminCloud || Boolean(unifiedPublishProgress)}
                  title="Optional: pull your previously published cloud products onto this Admin device"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 text-xs font-semibold text-[#0f172a] hover:bg-[#eceef0] disabled:opacity-45 whitespace-nowrap"
                >
                  <CloudDownload className="h-4 w-4 text-[#0d9488]" />
                  {pullingAdminCloud
                    ? 'Loading Cloud…'
                    : `Load Cloud v${cloudUpdateSummary.latestVersion}`}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleUnifiedPublishAll()}
                disabled={!isOnline || Boolean(unifiedPublishProgress) || pullingAdminCloud}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#064e3b] px-4 text-xs font-semibold text-white hover:bg-[#003527] disabled:opacity-45 whitespace-nowrap"
              >
                <CloudUpload className="h-4 w-4" />
                {unifiedPublishProgress
                  ? 'Publishing…'
                  : `Publish All to MR1–MR9 (v${nextReleaseVersion})`}
              </button>
            </div>
          </div>

          {unifiedPublishProgress && (
            <div className="mt-3 rounded-xl border border-[#0d9488]/30 bg-[#0d9488]/10 px-3.5 py-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#003527]">
                <span className="truncate pr-3">{unifiedPublishProgress.message}</span>
                <span className="font-mono tabular-nums shrink-0">
                  {unifiedPublishProgress.current} / {Math.max(1, unifiedPublishProgress.total)}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full bg-[#0d9488] transition-all duration-150"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (unifiedPublishProgress.current /
                          Math.max(1, unifiedPublishProgress.total)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Global Status Banner */}
      {statusNotice && (
        <div
          className={`mt-5 flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            statusNotice.type === 'error'
              ? 'border-[#ba1a1a]/30 bg-[#ffdad6]/50 text-[#93000a]'
              : statusNotice.type === 'success'
                ? 'border-[#0d9488]/30 bg-[#0d9488]/10 text-[#003527]'
                : 'border-[#e2e8f0] bg-white text-[#404944]'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: PRODUCTS & SLIDES */}
      {activeTab === 'products' && (
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Left 4 Columns: Product Selector */}
          <div className="md:col-span-4">
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e2e8f0]">
                <h2 className="font-display text-sm font-bold text-[#003527]">
                  Products ({products.length})
                </h2>
                <button
                  type="button"
                  onClick={startNewProduct}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#064e3b] px-3 text-xs font-semibold text-white hover:bg-[#003527] whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  New Product
                </button>
              </div>

              <div className="mt-3 space-y-1.5 max-h-[68vh] overflow-y-auto">
                {products.map((p) => {
                  const active = !isCreatingNew && p.id === selectedProductId;
                  const slideCount = slidesByProduct.get(p.id)?.length ?? 0;
                  return (
                    <button
                      key={p.id}
                      ref={(el) => {
                        if (el) productRowRefs.current.set(p.id, el);
                        else productRowRefs.current.delete(p.id);
                      }}
                      type="button"
                      onClick={() => selectExistingProduct(p)}
                      className={`flex min-h-[56px] w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? 'bg-[#064e3b] text-white'
                          : 'bg-transparent text-[#0f172a] hover:bg-[#f2f4f6]'
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate font-display text-sm font-bold">{p.name}</p>
                        <p
                          className={`truncate text-xs ${
                            active ? 'text-white/80' : 'text-[#64748b]'
                          }`}
                        >
                          {p.specialtyIds.join(' · ')}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          active ? 'text-[#86f2e4]' : 'text-[#64748b]'
                        }`}
                      >
                        {slideCount} slides
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 8 Columns: Product Form + Slide Importer & Sequence Reorder */}
          <div className="space-y-6 md:col-span-8">
            <form
              onSubmit={handleSaveProduct}
              noValidate
              className="rounded-2xl border border-[#e2e8f0] bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0f172a]">
                    {isCreatingNew || !selectedProduct
                      ? 'Add New Pharmaceutical Product'
                      : `Edit ${draft.name || selectedProduct.name}`}
                  </h2>
                  <p className="text-xs text-[#64748b]">
                    Assign to multiple specialties without duplicating presentation files
                  </p>
                </div>

                {!isCreatingNew && selectedProduct && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPreviewProduct(selectedProduct.id)}
                      disabled={currentSlides.length === 0}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#0d9488] px-3.5 text-xs font-semibold text-[#0d9488] hover:bg-[#0d9488]/10 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Preview Presentation
                    </button>
                    {!confirmDeleteProduct ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProduct(true)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] px-3.5 text-xs font-semibold text-[#ba1a1a] hover:bg-[#ffdad6]/40 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleDeleteSelectedProduct}
                          className="min-h-[44px] rounded-lg bg-[#ba1a1a] px-3 text-xs font-semibold text-white"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProduct(false)}
                          className="min-h-[44px] rounded-lg border border-[#e2e8f0] px-3 text-xs font-semibold text-[#404944]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="product-brand-name"
                    className="block text-xs font-semibold text-[#404944]"
                  >
                    Product Brand Name *
                  </label>
                  <input
                    id="product-brand-name"
                    ref={nameInputRef}
                    type="text"
                    maxLength={120}
                    aria-invalid={Boolean(formErrors.name)}
                    value={draft.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setDraft({ ...draft, name: nextName });
                      if (formErrors.name && nextName.trim()) {
                        setFormErrors((errs) => ({ ...errs, name: undefined }));
                      }
                      if (productFormFeedback?.type === 'error') {
                        setProductFormFeedback(null);
                      }
                    }}
                    placeholder="e.g., NYSOVIA 60K"
                    className={`mt-1.5 min-h-[46px] w-full rounded-lg border px-3.5 text-sm text-[#0f172a] focus:bg-white focus:outline-none ${
                      formErrors.name
                        ? 'border-[#ba1a1a] bg-[#ffdad6]/20 focus:border-[#ba1a1a]'
                        : 'border-[#e2e8f0] bg-[#f7f9fb] focus:border-[#0d9488]'
                    }`}
                  />
                  {formErrors.name && (
                    <p className="mt-1.5 text-xs font-semibold text-[#ba1a1a]">
                      {formErrors.name}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#404944]">
                    Active Molecule / Composition
                  </label>
                  <input
                    type="text"
                    value={draft.molecule}
                    onChange={(e) => setDraft({ ...draft, molecule: e.target.value })}
                    placeholder="e.g., Cholecalciferol 60,000 IU Softgel"
                    className="mt-1.5 min-h-[46px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#404944]">
                    Therapeutic Class
                  </label>
                  <input
                    type="text"
                    value={draft.therapeuticClass}
                    onChange={(e) => setDraft({ ...draft, therapeuticClass: e.target.value })}
                    placeholder="e.g., Vitamin D3 Supplement"
                    className="mt-1.5 min-h-[46px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#404944]">
                    Clinical Summary
                  </label>
                  <input
                    type="text"
                    value={draft.summary}
                    onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                    placeholder="Short clinical positioning statement"
                    className="mt-1.5 min-h-[46px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Multi-Specialty Assignment Matrix */}
              <div ref={specialtiesRef} className="mt-5">
                <label className="block text-xs font-semibold text-[#404944]">
                  Assigned Specialties (Select One or Multiple) *
                </label>
                <div
                  className={`mt-2 flex flex-wrap gap-2 rounded-xl p-1 ${
                    formErrors.specialties ? 'ring-1 ring-[#ba1a1a] bg-[#ffdad6]/15 p-2.5' : ''
                  }`}
                >
                  {ASSIGNABLE_SPECIALTIES.map((spec) => {
                    const code = spec.code as Exclude<SpecialtyCode, 'ALL'>;
                    const checked = draft.specialtyIds.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleSpecialty(code)}
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          checked
                            ? 'border-[#064e3b] bg-[#064e3b] text-white'
                            : 'border-[#e2e8f0] bg-[#f7f9fb] text-[#404944] hover:border-[#0d9488]'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                        <span>{spec.shortLabel}</span>
                        <span className={checked ? 'text-white/75' : 'text-[#64748b]'}>
                          {spec.fullName}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {formErrors.specialties && (
                  <p className="mt-1.5 text-xs font-semibold text-[#ba1a1a]">
                    {formErrors.specialties}
                  </p>
                )}
              </div>

              {/* Collapsible Prescribing Info Inputs */}
              <details className="mt-5 rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4">
                <summary className="cursor-pointer text-xs font-bold text-[#064e3b]">
                  Prescribing Information (Indications, Dosage, Contraindications)
                </summary>
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#404944]">Indications</label>
                    <textarea
                      rows={2}
                      value={draft.prescribingInfo.indications}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          prescribingInfo: { ...draft.prescribingInfo, indications: e.target.value },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#e2e8f0] bg-white p-2.5 text-xs text-[#0f172a]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#404944]">
                      Dosage & Administration
                    </label>
                    <textarea
                      rows={2}
                      value={draft.prescribingInfo.dosage}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          prescribingInfo: { ...draft.prescribingInfo, dosage: e.target.value },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#e2e8f0] bg-white p-2.5 text-xs text-[#0f172a]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#404944]">
                      Contraindications
                    </label>
                    <textarea
                      rows={2}
                      value={draft.prescribingInfo.contraindications}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          prescribingInfo: {
                            ...draft.prescribingInfo,
                            contraindications: e.target.value,
                          },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#e2e8f0] bg-white p-2.5 text-xs text-[#0f172a]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#404944]">
                      Adverse Reactions
                    </label>
                    <textarea
                      rows={2}
                      value={draft.prescribingInfo.adverseEvents}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          prescribingInfo: {
                            ...draft.prescribingInfo,
                            adverseEvents: e.target.value,
                          },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#e2e8f0] bg-white p-2.5 text-xs text-[#0f172a]"
                    />
                  </div>
                </div>
              </details>

              {productFormFeedback && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
                    productFormFeedback.type === 'error'
                      ? 'border-[#ba1a1a]/30 bg-[#ffdad6]/50 text-[#93000a]'
                      : 'border-[#0d9488]/30 bg-[#0d9488]/10 text-[#003527]'
                  }`}
                >
                  {productFormFeedback.type === 'success' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0d9488]" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ba1a1a]" />
                  )}
                  <span>{productFormFeedback.text}</span>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#64748b]">
                  Fields marked with * are required. Stored 100% locally in IndexedDB.
                </p>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#064e3b] px-6 text-sm font-semibold text-white hover:bg-[#003527] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingProduct
                    ? isCreatingNew || !selectedProduct
                      ? 'Creating Product…'
                      : 'Saving Changes…'
                    : isCreatingNew || !selectedProduct
                      ? 'Create Product'
                      : 'Save Product Changes'}
                </button>
              </div>
            </form>

            {/* Offline Multi-Format File Importer & Sequence Reordering */}
            {!isCreatingNew && selectedProduct && (
              <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0f172a]">
                      Presentation Files & Exact Sequence ({currentSlides.length})
                    </h3>
                    <p className="text-xs text-[#64748b]">
                      Supports JPG, JPEG, PNG, WEBP, multi-page PDF, and multi-slide PPTX — processed
                      100% offline. Drag rows or tap Up/Down to set exact slide order.
                    </p>
                  </div>

                  <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg bg-[#0d9488] px-5 text-sm font-semibold text-white hover:bg-[#006a61] whitespace-nowrap">
                    <Upload className="h-4 w-4" />
                    Import JPG / PDF / PPTX
                    <input
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp,.pdf,.pptx,image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleUploadSlides(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {/* Live Offline Import Progress */}
                {importProgress && (
                  <div className="mt-4 rounded-xl border border-[#0d9488]/30 bg-[#0d9488]/8 p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#003527]">
                      <span>{importProgress.stage}</span>
                      <span className="font-mono tabular-nums">
                        {importProgress.current} / {importProgress.total}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[#404944]">{importProgress.fileName}</p>
                  </div>
                )}

                {/* PPTX Unsupported Features / Compatibility Report */}
                {importWarnings.length > 0 && (
                  <div className="mt-4 rounded-xl border border-[#c59b27]/50 bg-[#ffdf98]/25 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#574100]">
                      <AlertTriangle className="h-4 w-4 text-[#c59b27]" />
                      Offline PPTX / Media Compatibility Report ({importWarnings.length})
                    </div>
                    <ul className="mt-2 space-y-1 text-xs text-[#574100]">
                      {importWarnings.map((w, i) => (
                        <li key={i}>
                          <strong>{w.fileName}</strong>
                          {w.slideIndex ? ` (Slide ${w.slideIndex})` : ''}: {w.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Ordered Slide List */}
                {currentSlides.length === 0 ? (
                  <div className="mt-6 rounded-xl border border-dashed border-[#bfc9c3] bg-[#f7f9fb] p-10 text-center">
                    <p className="text-sm font-semibold text-[#0f172a]">
                      No slides uploaded for {selectedProduct.name} yet
                    </p>
                    <p className="mt-1 text-xs text-[#64748b]">
                      Upload images, PDF documents, or PowerPoint (.pptx) decks from local tablet
                      storage.
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-[#e2e8f0] rounded-xl border border-[#e2e8f0]">
                    {currentSlides.map((slide, idx) => (
                      <div
                        key={slide.id}
                        draggable
                        onDragStart={() => setDragSlideId(slide.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDropSlide(slide.id)}
                        className={`flex flex-wrap items-center gap-3 p-3 transition-colors sm:flex-nowrap ${
                          dragSlideId === slide.id ? 'bg-[#0d9488]/10' : 'bg-white hover:bg-[#f7f9fb]'
                        }`}
                      >
                        <div className="flex items-center gap-2 shrink-0">
                          <GripVertical
                            className="h-5 w-5 cursor-grab text-[#64748b]"
                            aria-hidden="true"
                          />
                          <span className="w-8 text-center font-mono text-sm font-bold text-[#064e3b] tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </div>

                        <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-[#e2e8f0] bg-[#f2f4f6]">
                          <BlobImage
                            blob={slide.thumbnailBlob}
                            alt={slide.title}
                            className="h-full w-full object-contain"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          {editingSlideTitleId === slide.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingSlideTitleValue}
                                onChange={(e) => setEditingSlideTitleValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveSlideTitle(slide);
                                  if (e.key === 'Escape') setEditingSlideTitleId(null);
                                }}
                                autoFocus
                                className="min-h-[38px] flex-1 rounded-md border border-[#0d9488] px-2.5 text-sm text-[#0f172a]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveSlideTitle(slide)}
                                className="min-h-[38px] rounded-md bg-[#064e3b] px-3 text-xs font-semibold text-white"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSlideTitleId(slide.id);
                                setEditingSlideTitleValue(slide.title);
                              }}
                              className="max-w-full truncate text-left text-sm font-semibold text-[#0f172a] hover:text-[#0d9488]"
                              title="Tap to rename slide"
                            >
                              {slide.title}
                            </button>
                          )}
                          <p className="mt-0.5 truncate text-xs text-[#64748b] tabular-nums">
                            {slide.sourceType.replace('-', ' ')} · {slide.width}×{slide.height} ·{' '}
                            {slide.originalFileName}
                          </p>
                        </div>

                        {/* Touch-friendly Up/Down, Replace, Delete */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveSlide(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move slide up"
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e2e8f0] text-[#404944] hover:bg-[#f2f4f6] disabled:opacity-30"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveSlide(idx, 1)}
                            disabled={idx === currentSlides.length - 1}
                            aria-label="Move slide down"
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e2e8f0] text-[#404944] hover:bg-[#f2f4f6] disabled:opacity-30"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSlideIdBeingReplaced(slide.id);
                              replaceInputRef.current?.click();
                            }}
                            aria-label="Replace slide file"
                            title="Replace file"
                            className="flex h-10 items-center gap-1 rounded-lg border border-[#e2e8f0] px-2.5 text-xs font-semibold text-[#064e3b] hover:bg-[#f2f4f6]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSlide(slide.id)}
                            aria-label="Delete slide"
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e2e8f0] text-[#ba1a1a] hover:bg-[#ffdad6]/40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TEAM SYNC & 1 ADMIN + 9 MR ACCOUNTS */}
      {activeTab === 'team' && (
        <TeamAccountsPanel
          session={teamSession}
          libraryMeta={settings.libraryMeta}
          teamManifest={teamManifest}
          productCount={products.length}
          slideCount={totalSlideCount}
          isOnline={isOnline}
          onRefreshLibrary={onRefreshLibrary}
          onManifestRefresh={onRefreshTeamManifest}
        />
      )}

      {/* TAB 3: FIREBASE CLOUD SYNC & ROLES */}
      {activeTab === 'firebase' && (
        <FirebaseSyncPanel
          userProfile={firebaseUserProfile}
          authLoading={firebaseAuthLoading}
          externalAuthError={firebaseAuthError}
          connectionStatus={firebaseConnection}
          isOnline={isOnline}
          libraryMeta={settings.libraryMeta}
          updateSummary={cloudUpdateSummary}
          autoSyncEnabled={autoSyncEnabled}
          onToggleAutoSync={onToggleAutoSync}
          onUpdateSummaryChange={onCloudUpdateSummaryChange}
          onRefreshLibrary={onRefreshLibrary}
          onReloadUserProfile={onReloadUserProfile}
        />
      )}

      {/* TAB 3: OFFLINE PACKAGES (.ZIP EXPORT & VALIDATED IMPORT WITH ROLLBACK) */}
      {activeTab === 'packages' && (
        <div className="mt-6 space-y-6">
          {/* Package Version & Integrity Summary */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <p className="text-xs font-semibold text-[#64748b]">Active Library Version</p>
              <p className="mt-1 font-display text-3xl font-extrabold text-[#003527] tabular-nums">
                v{settings.libraryMeta.packageVersion}
              </p>
              <p className="mt-1 text-xs text-[#404944]">
                {products.length} products stored locally
              </p>
            </div>
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <p className="text-xs font-semibold text-[#64748b]">Last Successful Import</p>
              <p className="mt-1 font-display text-xl font-bold text-[#0f172a]">
                {settings.libraryMeta.lastImportDate
                  ? new Date(settings.libraryMeta.lastImportDate).toLocaleString()
                  : 'No external package imported yet'}
              </p>
              <p className="mt-1 truncate text-xs text-[#64748b]">
                {settings.libraryMeta.lastImportFileName ?? 'Using pre-seeded offline library'}
              </p>
            </div>
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <p className="text-xs font-semibold text-[#64748b]">SHA-256 Checksum</p>
              <p className="mt-2 truncate font-mono text-xs text-[#064e3b]">
                {settings.libraryMeta.packageChecksum ?? 'Generated on next export or import'}
              </p>
              <p className="mt-2 text-xs text-[#64748b]">
                Validates structure & prevents corrupt updates
              </p>
            </div>
          </div>

          {pkgResult && (
            <div
              className={`rounded-xl border p-4 text-sm ${
                pkgResult.success
                  ? 'border-[#0d9488]/40 bg-[#0d9488]/10 text-[#003527]'
                  : 'border-[#ba1a1a]/40 bg-[#ffdad6]/50 text-[#93000a]'
              }`}
            >
              <p className="font-bold">
                {pkgResult.success
                  ? 'Offline Package Transfer Complete'
                  : pkgResult.rolledBack
                    ? 'Import Failed — Automatic Rollback Completed'
                    : 'Package Operation Failed'}
              </p>
              <p className="mt-1">{pkgResult.message}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Export Offline Package */}
            <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <FileArchive className="h-7 w-7 text-[#064e3b]" />
              <h2 className="mt-4 font-display text-xl font-bold text-[#0f172a]">
                Export Complete Offline Library Package
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">
                Packages all products, multi-specialty assignments, explicit slide sequences, high-res
                media files, and company logo into a single versioned <code className="font-mono text-xs">.zip</code>{' '}
                for USB, USB OTG, SD card, or local device-to-device transfer.
              </p>

              <div className="mt-5">
                <label className="block text-xs font-semibold text-[#404944]">
                  Release Package Version
                </label>
                <input
                  type="text"
                  value={exportVersion}
                  onChange={(e) => setExportVersion(e.target.value)}
                  placeholder="1.0.1"
                  className="mt-1.5 min-h-[48px] w-full max-w-xs rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-4 font-mono text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleExportPackage}
                disabled={exportingPkg}
                className="mt-5 inline-flex min-h-[52px] items-center gap-2 rounded-lg bg-[#064e3b] px-6 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {exportingPkg ? 'Building Offline Package…' : 'Export Offline Library (.zip)'}
              </button>
            </section>

            {/* Import Offline Package */}
            <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <Shield className="h-7 w-7 text-[#0d9488]" />
              <h2 className="mt-4 font-display text-xl font-bold text-[#0f172a]">
                Import Updated Library Package (With Rollback)
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">
                Select a <code className="font-mono text-xs">.zip</code> library package transferred
                via USB OTG or SD card. The importer validates <code className="font-mono text-xs">manifest.json</code>,
                SHA-256 integrity, product IDs, and every media file before committing—rolling back
                automatically if anything fails.
              </p>

              <div className="mt-6">
                <label className="inline-flex min-h-[52px] cursor-pointer items-center gap-2 rounded-lg border-[1.5px] border-[#0d9488] bg-white px-6 text-sm font-semibold text-[#0d9488] hover:bg-[#0d9488]/10">
                  <Upload className="h-4 w-4" />
                  {importingPkg ? 'Validating & Importing…' : 'Select Offline Library (.zip)'}
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    disabled={importingPkg}
                    className="hidden"
                    onChange={(e) => {
                      handleImportPackage(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: COMPANY NAME, LOGO ATTACHMENT & LOCAL ADMIN PIN */}
      {activeTab === 'branding' && (
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Customizable Company Name & Logo Attachment */}
          <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
            <ImagePlus className="h-6 w-6 text-[#0d9488]" />
            <h2 className="mt-3 font-display text-xl font-bold text-[#0f172a]">
              Upload Company Name &amp; Logo
            </h2>
            <p className="mt-1 text-sm text-[#404944]">
              Upload your Company Logo and set your Company Name. Your uploaded Company Name &amp;
              Logo appear automatically on the <strong>Login Screen</strong> for{' '}
              <strong>Admin</strong> as well as all <strong>MR1–MR9</strong> accounts across
              tablets.
            </p>

            {/* Live Login Screen Preview */}
            <div className="mt-5 rounded-xl bg-[#064e3b] p-4 text-white">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86f2e4]">
                Login Screen Preview (Shown to Admin &amp; MR1–MR9) · Pharma Detailing
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3.5">
                {settings.customLogoBlob ? (
                  <div className="flex h-14 max-w-[180px] items-center justify-center overflow-hidden rounded-lg bg-white px-3 py-1.5">
                    <BlobImage
                      blob={settings.customLogoBlob}
                      alt="Uploaded company logo preview"
                      className="h-10 max-w-[156px] object-contain"
                    />
                  </div>
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white/15 font-display text-xl font-extrabold text-white">
                    {((companyNameInput.trim() || settings.companyName.trim())[0] || 'P').toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate font-display text-lg font-extrabold text-white">
                    {companyNameInput.trim() || settings.companyName || 'Pharma Detailing'}
                  </p>
                  <p className="text-xs text-white/75">
                    Displayed on Admin &amp; MR1–MR9 Login Screen
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg bg-[#064e3b] px-4 text-xs font-semibold text-white hover:bg-[#003527]">
                <Upload className="h-3.5 w-3.5" />
                {syncingBranding ? 'Processing…' : 'Upload Company Logo'}
                <input
                  type="file"
                  accept="image/png,image/svg+xml,image/jpeg,image/webp"
                  disabled={syncingBranding}
                  className="hidden"
                  onChange={(e) => {
                    void handleLogoUpload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {settings.customLogoBlob && (
                <button
                  type="button"
                  onClick={() => void handleResetLogo()}
                  disabled={syncingBranding}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-4 text-xs font-semibold text-[#404944] hover:bg-[#f2f4f6] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Remove Logo
                </button>
              )}
            </div>

            <div className="mt-5">
              <label className="block text-xs font-semibold text-[#404944]">
                Company Name (Displayed on Admin &amp; MR Login Screen)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={companyNameInput}
                  onChange={(e) => setCompanyNameInput(e.target.value)}
                  placeholder="Enter your Pharmaceutical Company Name"
                  className="min-h-[46px] flex-1 rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveCompanyName()}
                  disabled={syncingBranding}
                  className="min-h-[46px] rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="mt-5 border-t border-[#e2e8f0] pt-4">
              <button
                type="button"
                onClick={() => void handleSyncBrandingNow()}
                disabled={!isOnline || (!teamSession.token && !isFirebaseAdmin) || syncingBranding}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0d9488] bg-white px-4 text-xs font-semibold text-[#0d9488] hover:bg-[#0d9488]/10 disabled:opacity-45"
              >
                <CloudUpload className="h-4 w-4" />
                {syncingBranding ? 'Syncing Branding…' : 'Sync Company & Logo to All Login Screens'}
              </button>
            </div>
          </section>

          {/* Optional Local Admin PIN */}
          <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
            <KeyRound className="h-6 w-6 text-[#064e3b]" />
            <h2 className="mt-3 font-display text-xl font-bold text-[#0f172a]">
              Optional Local Admin PIN
            </h2>
            <p className="mt-1 text-sm text-[#404944]">
              Protect Admin Library edits from accidental taps during field visits. Verified 100%
              offline via local SHA-256 hash—never requires internet.
            </p>

            <p className="mt-4 text-xs font-semibold text-[#064e3b]">
              Current Status:{' '}
              {settings.adminPinHash ? 'PIN Protection Active' : 'Open Access (No PIN Set)'}
            </p>

            <form onSubmit={handleSetLocalPin} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="New 4–6 digit PIN"
                  className="min-h-[46px] rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 font-mono text-sm"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Confirm PIN"
                  className="min-h-[46px] rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3.5 font-mono text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  className="min-h-[46px] rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527]"
                >
                  {settings.adminPinHash ? 'Update Local PIN' : 'Enable Local PIN'}
                </button>
                {settings.adminPinHash && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPinUnlocked(false)}
                      className="min-h-[46px] rounded-lg border border-[#0d9488] px-4 text-sm font-semibold text-[#0d9488]"
                    >
                      Lock Now
                    </button>
                    <button
                      type="button"
                      onClick={handleRemovePin}
                      className="min-h-[46px] rounded-lg border border-[#e2e8f0] px-4 text-sm font-semibold text-[#ba1a1a]"
                    >
                      Disable PIN
                    </button>
                  </>
                )}
              </div>
            </form>

            {/* Local Storage Maintenance */}
            <div className="mt-6 border-t border-[#e2e8f0] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#404944]">
                    Local Storage Used: <span className="font-mono tabular-nums">{formatBytes(storageBytes)}</span>
                  </p>
                  <p className="text-xs text-[#64748b]">
                    Restore default sample pharmaceutical portfolio if needed
                  </p>
                </div>
                {!confirmResetSamples ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetSamples(true)}
                    className="min-h-[44px] rounded-lg border border-[#e2e8f0] px-4 text-xs font-semibold text-[#404944] hover:bg-[#f2f4f6]"
                  >
                    Restore Sample Library
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetSamples}
                      className="min-h-[44px] rounded-lg bg-[#ba1a1a] px-4 text-xs font-semibold text-white"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetSamples(false)}
                      className="min-h-[44px] rounded-lg border border-[#e2e8f0] px-3 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: ADMIN-CONTROLLED ANDROID APK & ACCEPTANCE TESTING */}
      {activeTab === 'android' && (
        <div className="mt-6 space-y-6">
          {/* Admin-Controlled Capacitor Android APK Build Guide */}
          <section className="rounded-2xl border border-[#0d9488]/40 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e2e8f0] pb-4">
              <div className="max-w-3xl">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0d9488]">
                  <Smartphone className="h-4 w-4" />
                  Admin-Controlled Android APK · Strictly Admin-Only Management · Auto-Sync for MR1–MR9
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
                  Build Your Admin-Controlled Android APK
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">
                  This app&apos;s synced Capacitor Android project (<code className="font-mono text-xs">/android</code>)
                  enforces strict <strong>Admin-only control</strong>: only the <strong>Admin</strong> account
                  can upload/delete products, customize the App Name &amp; Company Logo, manage MR1–MR9
                  accounts, and publish updates. All <strong>MR1–MR9</strong> accounts inside the APK
                  are read-only and automatically sync published updates from Permanent Cloud Firestore.
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 py-2.5 text-right">
                <p className="text-[11px] font-semibold text-[#64748b]">APK Access Policy</p>
                <p className="font-display text-sm font-bold text-[#064e3b]">Admin-Only Control</p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4">
                <p className="text-xs font-bold text-[#064e3b]">Option 1 · Automatic GitHub Actions APK</p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#404944]">
                  Push this repository to GitHub, open the <strong>Actions</strong> tab, and run{' '}
                  <code className="font-mono text-[11px]">Build Admin-Controlled Android APK</code>{' '}
                  (<code className="font-mono text-[11px]">.github/workflows/build-android-apk.yml</code>).
                  Download the compiled <code className="font-mono text-[11px]">app-debug.apk</code> artifact
                  — no Android Studio installation required.
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4">
                <p className="text-xs font-bold text-[#064e3b]">Option 2 · Android Studio Local APK</p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#404944]">
                  Open the synced <code className="font-mono text-[11px]">android/</code> folder in
                  Android Studio and choose{' '}
                  <strong>Build → Build Bundle(s) / APK(s) → Build APK(s)</strong> (or run{' '}
                  <code className="font-mono text-[11px]">./gradlew assembleDebug</code> inside{' '}
                  <code className="font-mono text-[11px]">android/</code>).
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4">
                <p className="text-xs font-bold text-[#064e3b]">Option 3 · Instant Tablet Install (PWA)</p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#404944]">
                  Open the shared app URL in Chrome on any 10.1&quot; or 11&quot; Android tablet and tap{' '}
                  <strong>Install App</strong> for immediate full-screen offline detailing and automatic
                  MR1–MR9 cloud sync without waiting for APK sideloading.
                </p>
              </div>
            </div>
          </section>

          {/* Header Action Card: Offline Kotlin Blueprint */}
          <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[#e2e8f0] bg-white p-6 lg:flex-row lg:items-center">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold text-[#0d9488]">
                Native Android Kotlin · Jetpack Compose · Room SQLite · Android PdfRenderer
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
                Offline Native Kotlin Android Studio Blueprint (.zip)
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">
                Download the complete Android Studio Kotlin + Jetpack Compose project with zero{' '}
                <code className="font-mono text-xs">INTERNET</code> permission, forced landscape
                tablet mode, Room multi-specialty schema, low-RAM{' '}
                <code className="font-mono text-xs">PdfRenderer</code>, offline desktop PPTX
                conversion utility (<code className="font-mono text-xs">pptx_to_nysus_pack.py</code>),
                and release APK signing instructions.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadAndroidZip}
              disabled={downloadingAndroidZip}
              className="inline-flex min-h-[52px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#064e3b] px-6 text-sm font-semibold text-white hover:bg-[#003527] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              {downloadingAndroidZip ? 'Packaging Project…' : 'Download Android Project (.zip)'}
            </button>
          </div>

          {/* Clear Separation: On-Tablet vs Desktop Preprocessing */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <h3 className="font-display text-base font-bold text-[#064e3b]">
                Works Directly On-Tablet (Zero PC Required)
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-[#404944]">
                <li>• JPG, JPEG, PNG, and WEBP import via Android Storage Access Framework</li>
                <li>• Multi-page PDF offline rasterization via Android native PdfRenderer</li>
                <li>• Standard OOXML PPTX text, image, and table conversion offline</li>
                <li>• Multi-specialty product assignment, drag-and-drop sequence ordering, and .zip library import/export</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
              <h3 className="font-display text-base font-bold text-[#574100]">
                Optional Offline Desktop Preprocessing (Complex PowerPoint)
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-[#404944]">
                <li>• Decks using proprietary corporate fonts not installed on Android</li>
                <li>• Complex SmartArt diagrams, 3D charts, or PowerPoint vector animations</li>
                <li>• Use bundled offline <code className="font-mono text-xs">tools/pptx_to_nysus_pack.py</code> (LibreOffice + Poppler) to export pixel-exact 220 DPI PNG/PDF slides before transferring via USB</li>
              </ul>
            </div>
          </div>

          {/* Interactive Source File Explorer */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4 lg:col-span-4">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
                <Code2 className="h-4 w-4 text-[#0d9488]" />
                <h3 className="font-display text-sm font-bold text-[#0f172a]">
                  Android Project Files ({ANDROID_BLUEPRINT_FILES.length})
                </h3>
              </div>
              <div className="mt-2 space-y-1">
                {ANDROID_BLUEPRINT_FILES.map((file) => {
                  const active = file.path === activeBlueprintFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedBlueprintPath(file.path)}
                      className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                        active
                          ? 'bg-[#064e3b] text-white'
                          : 'text-[#191c1e] hover:bg-[#f2f4f6]'
                      }`}
                    >
                      <p className="truncate font-mono text-xs font-semibold">
                        {file.path.split('/').pop()}
                      </p>
                      <p
                        className={`mt-0.5 truncate text-[11px] ${
                          active ? 'text-white/75' : 'text-[#64748b]'
                        }`}
                      >
                        {file.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-[#0f172a] lg:col-span-8">
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
                <span className="truncate font-mono text-xs font-semibold text-slate-200">
                  {activeBlueprintFile.path}
                </span>
                <span className="font-mono text-[11px] text-[#86f2e4]">
                  {activeBlueprintFile.language}
                </span>
              </div>
              <pre className="max-h-[480px] flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed text-slate-100">
                <code>{activeBlueprintFile.content}</code>
              </pre>
            </div>
          </div>

          {/* Interactive Acceptance Testing Checklist */}
          <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0f172a]">
                  Airplane Mode Acceptance Testing Checklist
                </h3>
                <p className="text-xs text-[#64748b]">
                  Verify each requirement on target 10.1" and 11" Android tablets before field
                  rollout
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#064e3b] tabular-nums">
                {Object.values(checkedTests).filter(Boolean).length} / {ACCEPTANCE_CHECKLIST.length}{' '}
                verified
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
              {ACCEPTANCE_CHECKLIST.map((item, idx) => {
                const done = Boolean(checkedTests[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setCheckedTests((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className={`flex min-h-[48px] items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors ${
                      done
                        ? 'border-[#0d9488]/40 bg-[#0d9488]/8 text-[#003527]'
                        : 'border-[#e2e8f0] bg-white text-[#404944] hover:bg-[#f7f9fb]'
                    }`}
                  >
                    <CheckCircle2
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        done ? 'text-[#0d9488]' : 'text-[#bfc9c3]'
                      }`}
                    />
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
