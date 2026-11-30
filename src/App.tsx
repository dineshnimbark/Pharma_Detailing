import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged } from 'firebase/auth';
import { AboutView } from './components/AboutView';
import { AdminConsole } from './components/AdminConsole';
import type { AdminTab } from './components/AdminConsole';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { MRSyncView } from './components/MRSyncView';
import { PresentationViewer } from './components/PresentationViewer';
import { ProductDetailView } from './components/ProductDetailView';
import { TopBar } from './components/TopBar';
import type { ActiveRoute } from './components/TopBar';
import {
  estimateLocalStorageBytes,
  getAllProducts,
  getAllSlides,
  getAppSettings,
  requestPersistentStorage,
  updateSetting,
} from './db/localDb';
import { auth, testFirestoreConnection } from './firebase';
import type { ConnectionCheckStatus } from './firebase';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  checkForCloudUpdates,
  fetchRemoteBrandingFromFirebase,
  resolveCurrentUserProfile,
  syncLibraryFromFirebase,
} from './lib/firebaseSync';
import type { CloudUpdateSummary } from './lib/firebaseSync';
import { ensureSampleLibrarySeeded } from './lib/sampleSeeder';
import {
  checkTeamServerUpdates,
  dataUrlToSafeBlob,
  fetchAuthStatus,
  logoutTeamAccount,
  syncLibraryFromTeamServer,
} from './lib/teamSync';
import type {
  AppSettings,
  CloudSyncProgress,
  FirebaseUserProfile,
  ProductRecord,
  SlideRecord,
  SpecialtyCode,
  TeamBrandingPayload,
  TeamSession,
  TeamSyncManifest,
} from './types/pharma';

const DEFAULT_SETTINGS: AppSettings = {
  companyName: 'Pharma Detailing',
  customLogoBlob: null,
  adminPinHash: null,
  libraryMeta: {
    packageVersion: '1.0.0',
    lastImportDate: null,
    lastImportFileName: null,
    lastExportDate: null,
    packageChecksum: null,
    lastSyncDate: null,
    latestCloudVersion: null,
  },
};

const DEFAULT_USERNAMES = ['Admin', 'MR1', 'MR2', 'MR3', 'MR4', 'MR5', 'MR6', 'MR7', 'MR8', 'MR9'];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [slides, setSlides] = useState<SlideRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [storageBytes, setStorageBytes] = useState(0);

  // Team Auth State (Bearer token held strictly in React memory — never localStorage/sessionStorage)
  const [authStatusLoading, setAuthStatusLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [availableUsernames, setAvailableUsernames] = useState<string[]>(DEFAULT_USERNAMES);
  const [remoteBranding, setRemoteBranding] = useState<TeamBrandingPayload | null>(null);
  const [teamSession, setTeamSession] = useState<TeamSession | null>(null);
  const [teamManifest, setTeamManifest] = useState<TeamSyncManifest | null>(null);

  const [route, setRoute] = useState<ActiveRoute>('dashboard');
  const [selectedSpecialty, setSelectedSpecialty] = useState<SpecialtyCode>('ALL');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('products');
  const [adminInitialProductId, setAdminInitialProductId] = useState<string | null>(null);

  // Full-screen presentation session state (blocks background sync from interrupting)
  const [presenting, setPresenting] = useState<{
    productId: string;
    startIndex: number;
  } | null>(null);

  // Optional Firebase Cloud Sync State (never blocks offline launch or detailing)
  const [firebaseConnection, setFirebaseConnection] =
    useState<ConnectionCheckStatus>('checking');
  const [firebaseAuthLoading, setFirebaseAuthLoading] = useState(true);
  const [firebaseUserProfile, setFirebaseUserProfile] =
    useState<FirebaseUserProfile | null>(null);
  const [firebaseAuthError, setFirebaseAuthError] = useState<string | null>(null);
  const [cloudUpdateSummary, setCloudUpdateSummary] =
    useState<CloudUpdateSummary | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('nysus_auto_sync');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [mrAutoSyncProgress, setMrAutoSyncProgress] = useState<CloudSyncProgress | null>(null);
  const [mrAutoSyncNotice, setMrAutoSyncNotice] = useState<string | null>(null);
  const autoSyncRunningRef = useRef(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const refreshLibrary = useCallback(async () => {
    const [loadedProducts, loadedSlides, loadedSettings, stats] = await Promise.all([
      getAllProducts(),
      getAllSlides(),
      getAppSettings(),
      estimateLocalStorageBytes(),
    ]);
    setProducts(loadedProducts);
    setSlides(loadedSlides);
    setSettings(loadedSettings);
    setStorageBytes(stats.slidesBytes);
  }, []);

  const loadServerAuthStatus = useCallback(async () => {
    try {
      const [statusResult, cloudBrandResult] = await Promise.allSettled([
        fetchAuthStatus(),
        fetchRemoteBrandingFromFirebase(),
      ]);

      let serverBranding: TeamBrandingPayload | null = null;
      if (statusResult.status === 'fulfilled') {
        const status = statusResult.value;
        setNeedsBootstrap(status.needsBootstrap);
        if (Array.isArray(status.usernames) && status.usernames.length > 0) {
          setAvailableUsernames(status.usernames);
        }
        if (status.branding) {
          serverBranding = status.branding;
        }
      }

      const firestoreBrandingRaw =
        cloudBrandResult.status === 'fulfilled' ? cloudBrandResult.value : null;
      const firestoreBranding: TeamBrandingPayload | null = firestoreBrandingRaw
        ? {
            companyName: firestoreBrandingRaw.companyName,
            logoDataUrl: firestoreBrandingRaw.logoDataUrl || '',
            logoMimeType: firestoreBrandingRaw.logoMimeType || '',
            updatedAt: firestoreBrandingRaw.updatedAt || '',
            updatedBy: 'Admin',
          }
        : null;

      // Pick the freshest branding between Permanent Cloud Firestore and Team Server
      const isCustomized = (b: TeamBrandingPayload | null) =>
        Boolean(b && (b.logoDataUrl || (b.companyName && b.companyName !== 'Pharma Detailing')));

      let chosenBranding: TeamBrandingPayload | null = null;
      if (firestoreBranding && serverBranding) {
        const fsCustom = isCustomized(firestoreBranding);
        const srvCustom = isCustomized(serverBranding);
        if (fsCustom && !srvCustom) {
          chosenBranding = firestoreBranding;
        } else if (srvCustom && !fsCustom) {
          chosenBranding = serverBranding;
        } else {
          const fsTime = firestoreBranding.updatedAt ? Date.parse(firestoreBranding.updatedAt) : 0;
          const srvTime = serverBranding.updatedAt ? Date.parse(serverBranding.updatedAt) : 0;
          chosenBranding = srvTime > fsTime ? serverBranding : firestoreBranding;
        }
      } else {
        chosenBranding = firestoreBranding ?? serverBranding;
      }

      if (chosenBranding) {
        setRemoteBranding(chosenBranding);
        // Mirror Admin's published Company Name & Logo to local cache when customized so offline Login screens show it too
        if (isCustomized(chosenBranding)) {
          try {
            let localUpdated = false;
            const currentSettings = await getAppSettings();
            if (
              chosenBranding.companyName &&
              chosenBranding.companyName !== currentSettings.companyName
            ) {
              await updateSetting('companyName', chosenBranding.companyName);
              localUpdated = true;
            }
            if (chosenBranding.logoDataUrl) {
              const safeBlob = dataUrlToSafeBlob(
                chosenBranding.logoDataUrl,
                chosenBranding.logoMimeType || 'image/png',
              );
              await updateSetting('customLogoBlob', safeBlob);
              localUpdated = true;
            }
            if (localUpdated) {
              await refreshLibrary();
            }
          } catch {
            // Keep existing local cache if decoding fails
          }
        }
      }
    } catch {
      // Offline or standalone preview — retain local fallback list
    } finally {
      setAuthStatusLoading(false);
    }
  }, [refreshLibrary]);

  const refreshTeamManifest = useCallback(async () => {
    if (!teamSession?.token || !isOnline) return;
    try {
      const next = await checkTeamServerUpdates(teamSession.token);
      setTeamManifest(next);
      if (next.branding) {
        setRemoteBranding((prev) => prev ?? next.branding);
      }
    } catch {
      // Never block local detailing when offline or server unavailable
    }
  }, [teamSession?.token, isOnline]);

  // 1. Local Offline IndexedDB Initialization (runs instantaneously without internet)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        void requestPersistentStorage();
        await ensureSampleLibrarySeeded(false);
        if (active) {
          await refreshLibrary();
          setBooting(false);
        }
      } catch (err) {
        if (active) {
          setBootError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize local offline storage on this device.',
          );
          setBooting(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshLibrary]);

  // 2. Fetch Team Auth Status & Published Branding
  useEffect(() => {
    void loadServerAuthStatus();
  }, [loadServerAuthStatus, isOnline]);

  // 3. Keep Browser Tab / PWA Title Synchronized with Custom Company Name
  useEffect(() => {
    const title = settings.companyName?.trim() || 'Pharma Detailing';
    document.title = title;
  }, [settings.companyName]);

  // 4. Refresh Team Sync Manifest When Authenticated and Idle (never during active presentation)
  useEffect(() => {
    if (presenting || !isOnline || !teamSession?.token || booting) {
      return;
    }
    void refreshTeamManifest();
  }, [presenting, isOnline, teamSession?.token, booting, refreshTeamManifest]);

  // 5. Startup Firestore Connection Validation (non-blocking for offline presentations)
  useEffect(() => {
    let active = true;
    testFirestoreConnection().then((status) => {
      if (active) setFirebaseConnection(status);
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  // 6. Firebase Auth Listener (optional secondary cloud sync)
  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      const code = (err as { code?: string })?.code;
      const msg = err instanceof Error ? err.message : String(err);
      if (code && code !== 'auth/no-auth-event') {
        setFirebaseAuthError(`[${code}] ${msg}`);
      }
    });

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setFirebaseUserProfile(null);
        setCloudUpdateSummary(null);
        setFirebaseAuthLoading(false);
        return;
      }
      setFirebaseAuthError(null);
      try {
        const profile = await resolveCurrentUserProfile();
        setFirebaseUserProfile(
          profile ?? {
            uid: user.uid,
            displayName: user.displayName || user.email?.split('@')[0] || 'Team Member',
            email: user.email || '',
            role: 'rep',
            active: true,
          },
        );
      } catch {
        setFirebaseUserProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Team Member',
          email: user.email || '',
          role: 'rep',
          active: true,
        });
      } finally {
        setFirebaseAuthLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // 7. Permanent Cloud Update Detection & Automatic MR1–MR9 Sync
  // CRITICAL: NEVER auto-overwrite Admin's local uploads — auto-sync ONLY runs for MR ('rep') accounts.
  useEffect(() => {
    if (presenting || !isOnline || booting || !teamSession) {
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const summary = await checkForCloudUpdates();
        if (cancelled) return;
        setCloudUpdateSummary(summary);

        // STRICT ANTI-WIPE GUARD: Never auto-sync/overwrite an Admin's local IndexedDB workspace!
        if (teamSession.user.role !== 'rep') {
          return;
        }

        if (!autoSyncEnabled || autoSyncRunningRef.current) {
          return;
        }

        // Priority 1: Permanent Cloud Database (Firestore) — works across all devices & Android APKs
        if (summary.hasUpdate && summary.latestVersion) {
          autoSyncRunningRef.current = true;
          try {
            const res = await syncLibraryFromFirebase((p) => {
              if (!cancelled) setMrAutoSyncProgress(p);
            });
            if (!cancelled && res.success) {
              await refreshLibrary();
              const updatedSummary = await checkForCloudUpdates().catch(() => null);
              if (!cancelled && updatedSummary) setCloudUpdateSummary(updatedSummary);
              setMrAutoSyncNotice(
                `Updated automatically to Admin release v${res.version ?? summary.latestVersion} (${res.productsSynced} products, ${res.slidesDownloaded + res.slidesReusedLocal} slides).`,
              );
            }
          } finally {
            autoSyncRunningRef.current = false;
            if (!cancelled) setMrAutoSyncProgress(null);
          }
          return;
        }

        // Priority 2: Fallback to Team Server if Admin hasn't published to Firestore yet
        if (!summary.latestVersion && teamSession.token) {
          const manifest = await checkTeamServerUpdates(teamSession.token).catch(() => null);
          if (cancelled || !manifest) return;
          setTeamManifest(manifest);
          if (manifest.hasUpdate && manifest.hasPublishedLibrary) {
            autoSyncRunningRef.current = true;
            try {
              const res = await syncLibraryFromTeamServer(teamSession.token, (p) => {
                if (!cancelled) setMrAutoSyncProgress(p);
              });
              if (!cancelled && res.success) {
                await refreshLibrary();
                await refreshTeamManifest();
                setMrAutoSyncNotice(
                  `Updated automatically to Team release v${res.version ?? manifest.version} (${res.productsSynced} products, ${res.slidesDownloaded + res.slidesReusedLocal} slides).`,
                );
              }
            } finally {
              autoSyncRunningRef.current = false;
              if (!cancelled) setMrAutoSyncProgress(null);
            }
          }
        }
      } catch {
        // Offline or transient network issue must never disturb local detailing
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    presenting,
    isOnline,
    booting,
    teamSession,
    autoSyncEnabled,
    refreshLibrary,
    refreshTeamManifest,
  ]);

  const handleToggleAutoSync = (enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    try {
      window.localStorage.setItem('nysus_auto_sync', String(enabled));
    } catch {
      // Ignore storage quota restrictions
    }
  };

  const handleTeamAuthenticated = useCallback(
    async (session: TeamSession) => {
      setTeamSession(session);
      setNeedsBootstrap(false);
      setRoute('dashboard');

      // Apply latest server branding onto local device on MR login or fresh default tablet
      if (remoteBranding) {
        const shouldHydrateBranding =
          session.user.role === 'rep' ||
          (settings.companyName === DEFAULT_SETTINGS.companyName && !settings.customLogoBlob);
        if (shouldHydrateBranding) {
          try {
            let changed = false;
            if (remoteBranding.companyName && remoteBranding.companyName !== settings.companyName) {
              await updateSetting('companyName', remoteBranding.companyName);
              changed = true;
            }
            if (remoteBranding.logoDataUrl) {
              const safeBlob = dataUrlToSafeBlob(
                remoteBranding.logoDataUrl,
                remoteBranding.logoMimeType || 'image/png',
              );
              await updateSetting('customLogoBlob', safeBlob);
              changed = true;
            } else if (session.user.role === 'rep' && settings.customLogoBlob) {
              await updateSetting('customLogoBlob', null);
              changed = true;
            }
            if (changed) {
              await refreshLibrary();
            }
          } catch {
            // Keep existing local branding if payload cannot be decoded
          }
        }
      }

      if (session.token && isOnline) {
        try {
          const manifest = await checkTeamServerUpdates(session.token);
          setTeamManifest(manifest);
          if (manifest.branding) {
            setRemoteBranding(manifest.branding);
          }
        } catch {
          // Ignore transient network errors
        }
      }
    },
    [remoteBranding, settings.companyName, settings.customLogoBlob, refreshLibrary, isOnline],
  );

  const handleOfflineDetailing = () => {
    setTeamSession({
      token: '',
      user: {
        username: 'Offline-MR',
        role: 'rep',
        displayName: 'Offline Detailing Mode',
        territory: 'Local Tablet Library',
        active: true,
        lastLoginAt: null,
        updatedAt: new Date().toISOString(),
      },
    });
    setRoute('dashboard');
  };

  const handleLogout = async () => {
    const tokenToRevoke = teamSession?.token ?? null;
    setPresenting(null);
    setTeamSession(null);
    setTeamManifest(null);
    setMrAutoSyncProgress(null);
    setMrAutoSyncNotice(null);
    setRoute('dashboard');
    await logoutTeamAccount(tokenToRevoke);
    await loadServerAuthStatus();
  };

  const slidesByProduct = useMemo(() => {
    const map = new Map<string, SlideRecord[]>();
    for (const s of slides) {
      const list = map.get(s.productId) ?? [];
      list.push(s);
      map.set(s.productId, list);
    }
    for (const [key, list] of map.entries()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
      map.set(key, list);
    }
    return map;
  }, [slides]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const presentingProduct = useMemo(
    () => (presenting ? products.find((p) => p.id === presenting.productId) ?? null : null),
    [products, presenting],
  );

  const openProductDetail = (productId: string) => {
    setSelectedProductId(productId);
    setRoute('product');
  };

  const startPresentation = (productId: string, startIndex = 0) => {
    setPresenting({ productId, startIndex });
  };

  const hasRemoteCustomBrand = Boolean(
    remoteBranding &&
      (remoteBranding.logoDataUrl ||
        (remoteBranding.companyName && remoteBranding.companyName !== DEFAULT_SETTINGS.companyName)),
  );
  const displayBrandName = hasRemoteCustomBrand && remoteBranding?.companyName
    ? remoteBranding.companyName
    : settings.companyName || DEFAULT_SETTINGS.companyName;
  const brandInitial = (displayBrandName.trim()[0] || 'P').toUpperCase();

  if (booting || authStatusLoading) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f7f9fb] px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#064e3b] font-display text-2xl font-extrabold text-white">
          {brandInitial}
        </div>
        <h1 className="mt-4 font-display text-xl font-bold text-[#003527]">
          {displayBrandName}
        </h1>
        <p className="mt-1 text-sm text-[#64748b]">
          Preparing local offline product library…
        </p>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f7f9fb] px-6 text-center">
        <div className="max-w-md rounded-2xl border border-[#e2e8f0] bg-white p-8">
          <h1 className="font-display text-xl font-bold text-[#93000a]">
            Local Offline Storage Error
          </h1>
          <p className="mt-2 text-sm text-[#404944]">{bootError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-[48px] rounded-lg bg-[#064e3b] px-6 text-sm font-semibold text-white"
          >
            Retry Initialization
          </button>
        </div>
      </div>
    );
  }

  // Account Login / First-Run 10-Account Activation Gate
  if (!teamSession) {
    return (
      <LoginView
        companyName={displayBrandName}
        customLogoBlob={settings.customLogoBlob}
        remoteLogoDataUrl={remoteBranding?.logoDataUrl}
        needsBootstrap={needsBootstrap}
        usernames={availableUsernames}
        isOnline={isOnline}
        hasLocalLibrary={products.length > 0}
        onAuthenticated={(session) => {
          void handleTeamAuthenticated(session);
        }}
        onOfflineDetailing={handleOfflineDetailing}
      />
    );
  }

  const isAdmin = teamSession.user.role === 'admin';
  const effectiveRoute: ActiveRoute = !isAdmin && route === 'admin' ? 'sync' : route;

  const pendingUpdateCount = isAdmin
    ? 0
    : cloudUpdateSummary?.hasUpdate
      ? Math.max(1, cloudUpdateSummary.pendingDownloadCount)
      : teamManifest?.hasUpdate
        ? Math.max(1, teamManifest.pendingDownloadCount)
        : 0;

  const bannerUpdateVersion = isAdmin
    ? null
    : cloudUpdateSummary?.hasUpdate
      ? cloudUpdateSummary.latestVersion
      : teamManifest?.hasUpdate
        ? teamManifest.version
        : null;

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#f7f9fb] text-[#191c1e]">
      <TopBar
        companyName={settings.companyName}
        customLogoBlob={settings.customLogoBlob}
        activeRoute={effectiveRoute}
        currentUser={teamSession.user}
        pendingUpdateCount={pendingUpdateCount}
        onNavigate={(next) => {
          if (next === 'admin') {
            if (!isAdmin) {
              setRoute('sync');
              return;
            }
            setAdminInitialTab('products');
            setAdminInitialProductId(selectedProductId);
          }
          setRoute(next);
        }}
        canInstallPWA={isInstallable && !isInstalled}
        onInstallPWA={() => {
          void install();
        }}
        onLogout={() => {
          void handleLogout();
        }}
      />

      {/* Non-Blocking Automatic Sync Progress / Confirmation Strip for MR1–MR9 */}
      {!isAdmin && mrAutoSyncProgress && (
        <div className="border-b border-[#0d9488]/30 bg-[#0d9488]/10 px-4 py-2 text-xs text-[#003527] sm:px-6">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4">
            <span className="truncate font-semibold">
              Auto-Syncing Latest Admin Products: {mrAutoSyncProgress.message}
            </span>
            <span className="font-mono font-bold tabular-nums shrink-0">
              {mrAutoSyncProgress.current} / {Math.max(1, mrAutoSyncProgress.total)}
            </span>
          </div>
        </div>
      )}

      {!isAdmin && !mrAutoSyncProgress && mrAutoSyncNotice && (
        <div className="border-b border-[#0d9488]/30 bg-[#0d9488]/10 px-4 py-2 text-xs text-[#003527] sm:px-6">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4">
            <span className="font-semibold">{mrAutoSyncNotice}</span>
            <button
              type="button"
              onClick={() => setMrAutoSyncNotice(null)}
              className="font-bold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {effectiveRoute === 'dashboard' && (
        <DashboardView
          companyName={settings.companyName}
          isAdmin={isAdmin}
          products={products}
          slidesByProduct={slidesByProduct}
          selectedSpecialty={selectedSpecialty}
          onSelectSpecialty={setSelectedSpecialty}
          onSelectProduct={openProductDetail}
          onStartPresentation={startPresentation}
          libraryMeta={settings.libraryMeta}
          onGoToAdmin={() => {
            if (!isAdmin) return;
            setAdminInitialTab('products');
            setRoute('admin');
          }}
          cloudUpdateVersion={bannerUpdateVersion}
          pendingDownloadCount={pendingUpdateCount}
          onOpenCloudSync={() => {
            if (isAdmin) {
              setAdminInitialTab('team');
              setRoute('admin');
            } else {
              setRoute('sync');
            }
          }}
        />
      )}

      {effectiveRoute === 'product' && activeProduct && (
        <ProductDetailView
          isAdmin={isAdmin}
          product={activeProduct}
          slides={slidesByProduct.get(activeProduct.id) ?? []}
          onBack={() => setRoute('dashboard')}
          onStartPresentation={(idx) => startPresentation(activeProduct.id, idx)}
          onEditInAdmin={() => {
            if (!isAdmin) return;
            setAdminInitialProductId(activeProduct.id);
            setAdminInitialTab('products');
            setRoute('admin');
          }}
        />
      )}

      {effectiveRoute === 'sync' && (
        <MRSyncView
          session={teamSession}
          companyName={settings.companyName}
          libraryMeta={settings.libraryMeta}
          teamManifest={teamManifest}
          cloudUpdateSummary={cloudUpdateSummary}
          isOnline={isOnline}
          productCount={products.length}
          slideCount={slides.length}
          onManifestChange={setTeamManifest}
          onCloudSummaryChange={setCloudUpdateSummary}
          onRefreshLibrary={refreshLibrary}
          onBackToDashboard={() => setRoute('dashboard')}
        />
      )}

      {effectiveRoute === 'admin' && isAdmin && (
        <AdminConsole
          key={`${adminInitialTab}-${adminInitialProductId ?? 'default'}`}
          teamSession={teamSession}
          teamManifest={teamManifest}
          onRefreshTeamManifest={refreshTeamManifest}
          products={products}
          slidesByProduct={slidesByProduct}
          settings={settings}
          storageBytes={storageBytes}
          initialProductId={adminInitialProductId}
          initialTab={adminInitialTab}
          onRefreshLibrary={refreshLibrary}
          onBrandingUpdated={loadServerAuthStatus}
          onPreviewProduct={(productId) => startPresentation(productId, 0)}
          firebaseUserProfile={firebaseUserProfile}
          firebaseAuthLoading={firebaseAuthLoading}
          firebaseAuthError={firebaseAuthError}
          firebaseConnection={firebaseConnection}
          isOnline={isOnline}
          cloudUpdateSummary={cloudUpdateSummary}
          autoSyncEnabled={autoSyncEnabled}
          onToggleAutoSync={handleToggleAutoSync}
          onCloudUpdateSummaryChange={setCloudUpdateSummary}
          onReloadUserProfile={async () => {
            const refreshed = await resolveCurrentUserProfile();
            if (refreshed) setFirebaseUserProfile(refreshed);
          }}
        />
      )}

      {effectiveRoute === 'about' && (
        <AboutView
          isAdmin={isAdmin}
          companyName={settings.companyName}
          libraryMeta={settings.libraryMeta}
          productCount={products.length}
          slideCount={slides.length}
          storageBytes={storageBytes}
          isOnline={isOnline}
          isInstallable={isInstallable}
          isInstalled={isInstalled}
          isIOS={isIOS}
          onInstallPWA={install}
          onOpenAdminBlueprint={() => {
            if (!isAdmin) return;
            setAdminInitialTab('android');
            setRoute('admin');
          }}
        />
      )}

      {/* Full-Screen Product Presentation Overlay — ALWAYS renders from local IndexedDB Blobs */}
      {presenting && presentingProduct && (
        <PresentationViewer
          product={presentingProduct}
          slides={slidesByProduct.get(presentingProduct.id) ?? []}
          initialSlideIndex={presenting.startIndex}
          onExit={() => setPresenting(null)}
          onHome={() => {
            setPresenting(null);
            setRoute('dashboard');
          }}
        />
      )}
    </div>
  );
}
