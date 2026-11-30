import React, { useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  checkForCloudUpdates,
  syncLibraryFromFirebase,
} from '../lib/firebaseSync';
import type { CloudUpdateSummary } from '../lib/firebaseSync';
import {
  checkTeamServerUpdates,
  syncLibraryFromTeamServer,
} from '../lib/teamSync';
import type {
  CloudSyncProgress,
  LibraryMetadata,
  TeamSession,
  TeamSyncManifest,
} from '../types/pharma';

interface MRSyncViewProps {
  session: TeamSession;
  companyName: string;
  libraryMeta: LibraryMetadata;
  teamManifest: TeamSyncManifest | null;
  cloudUpdateSummary: CloudUpdateSummary | null;
  isOnline: boolean;
  productCount: number;
  slideCount: number;
  onManifestChange: (manifest: TeamSyncManifest | null) => void;
  onCloudSummaryChange: (summary: CloudUpdateSummary | null) => void;
  onRefreshLibrary: () => Promise<void>;
  onBackToDashboard: () => void;
}

interface UnifiedSyncResult {
  success: boolean;
  rolledBack: boolean;
  message: string;
}

export const MRSyncView: React.FC<MRSyncViewProps> = ({
  session,
  companyName,
  libraryMeta,
  teamManifest,
  cloudUpdateSummary,
  isOnline,
  productCount,
  slideCount,
  onManifestChange,
  onCloudSummaryChange,
  onRefreshLibrary,
  onBackToDashboard,
}) => {
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<CloudSyncProgress | null>(null);
  const [result, setResult] = useState<UnifiedSyncResult | null>(null);

  const latestRemoteVersion =
    cloudUpdateSummary?.latestVersion ||
    (teamManifest?.hasPublishedLibrary ? teamManifest.version : null);
  const remoteProductCount =
    cloudUpdateSummary?.latestVersion
      ? cloudUpdateSummary.productCount
      : (teamManifest?.productCount ?? 0);
  const pendingSlidesCount =
    cloudUpdateSummary?.latestVersion
      ? cloudUpdateSummary.pendingDownloadCount
      : (teamManifest?.pendingDownloadCount ?? 0);

  const handleCheck = async () => {
    setChecking(true);
    setResult(null);
    try {
      const [cloudNext, teamNext] = await Promise.all([
        checkForCloudUpdates().catch(() => null),
        session.token ? checkTeamServerUpdates(session.token).catch(() => null) : Promise.resolve(null),
      ]);
      if (cloudNext) onCloudSummaryChange(cloudNext);
      if (teamNext) onManifestChange(teamNext);
      if (!cloudNext?.latestVersion && !teamNext?.hasPublishedLibrary) {
        setResult({
          success: true,
          rolledBack: false,
          message:
            'Checked Permanent Cloud Database & Team Server. Waiting for Admin to publish the first cloud release.',
        });
      }
    } catch (err) {
      setResult({
        success: false,
        rolledBack: false,
        message: err instanceof Error ? err.message : 'Unable to check for updates.',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSync = async () => {
    setResult(null);
    try {
      // 1. Always check Permanent Cloud Database (Firestore) first — survives all restarts & works on all devices/APK
      const cloudCheck = await checkForCloudUpdates().catch(() => null);
      if (cloudCheck) onCloudSummaryChange(cloudCheck);

      if (cloudCheck?.latestVersion) {
        const res = await syncLibraryFromFirebase((p) => setProgress(p));
        setResult({
          success: res.success,
          rolledBack: res.rolledBack,
          message: res.message,
        });
        await onRefreshLibrary();
        if (res.success) {
          const refreshed = await checkForCloudUpdates().catch(() => null);
          if (refreshed) onCloudSummaryChange(refreshed);
        }
        return;
      }

      // 2. Fallback to Team Server if Firestore has not been published yet
      if (session.token) {
        const res = await syncLibraryFromTeamServer(session.token, (p) => setProgress(p));
        setResult({
          success: res.success,
          rolledBack: res.rolledBack,
          message: res.message,
        });
        await onRefreshLibrary();
        if (res.success) {
          const refreshed = await checkTeamServerUpdates(session.token).catch(() => null);
          if (refreshed) onManifestChange(refreshed);
        }
        return;
      }

      setResult({
        success: false,
        rolledBack: false,
        message: 'Admin has not published a cloud library yet. Ask Admin to publish once from Admin Library.',
      });
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-5">
        <div>
          <p className="text-xs font-semibold text-[#0d9488]">
            Medical Representative Sync · Read-Only Access · Auto-Syncs on Login
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
            Tablet Library Synchronization
          </h1>
          <p className="mt-1 text-sm text-[#404944]">
            Signed in as <strong className="text-[#064e3b]">{session.user.username}</strong> (
            {session.user.displayName} · {session.user.territory})
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex min-h-[46px] items-center rounded-lg border border-[#e2e8f0] bg-white px-4 text-sm font-semibold text-[#0f172a] hover:bg-[#f2f4f6]"
        >
          Back to Specialties
        </button>
      </div>

      {/* Sync Metrics */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748b]">Tablet Version</p>
          <p className="mt-1 font-display text-xl font-extrabold text-[#003527] tabular-nums sm:text-2xl">
            v{libraryMeta.packageVersion}
          </p>
          <p className="mt-1 text-xs text-[#404944]">
            {productCount} products · {slideCount} slides
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748b]">Admin Cloud Release</p>
          <p className="mt-1 font-display text-xl font-extrabold text-[#0f172a] tabular-nums sm:text-2xl">
            {latestRemoteVersion ? `v${latestRemoteVersion}` : 'Local Ready'}
          </p>
          <p className="mt-1 text-xs text-[#404944]">
            {latestRemoteVersion
              ? `${remoteProductCount} products published`
              : 'Waiting for Admin publish'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748b]">Changed Slides</p>
          <p className="mt-1 font-display text-xl font-extrabold text-[#0d9488] tabular-nums sm:text-2xl">
            {pendingSlidesCount}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">Incremental SHA-256 diff</p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748b]">Last Synced</p>
          <p className="mt-1 font-display text-sm font-bold text-[#0f172a] sm:text-base">
            {libraryMeta.lastSyncDate
              ? new Date(libraryMeta.lastSyncDate).toLocaleString()
              : 'Not synced yet'}
          </p>
          <p className="mt-1 truncate text-xs text-[#64748b]">{companyName}</p>
        </div>
      </div>

      {!isOnline && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#c59b27]/40 bg-[#ffdf98]/25 p-4 text-sm text-[#574100]">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-[#c59b27]" />
          <div>
            <p className="font-bold">Tablet is Offline</p>
            <p className="mt-0.5 text-xs">
              Reconnect to Wi-Fi or mobile data to pull new updates from Admin. Your downloaded
              slides continue working offline.
            </p>
          </div>
        </div>
      )}

      {progress && (
        <div className="mt-5 rounded-xl border border-[#0d9488]/40 bg-[#0d9488]/10 p-4">
          <div className="flex items-center justify-between text-xs font-bold text-[#003527]">
            <span>{progress.message}</span>
            <span className="font-mono tabular-nums">
              {progress.current} / {Math.max(1, progress.total)}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
            <div
              className="h-full bg-[#0d9488] transition-all duration-150"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((progress.current / Math.max(1, progress.total)) * 100),
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {result && (
        <div
          className={`mt-5 rounded-xl border p-4 text-sm ${
            result.success
              ? 'border-[#0d9488]/40 bg-[#0d9488]/10 text-[#003527]'
              : 'border-[#ba1a1a]/40 bg-[#ffdad6]/50 text-[#93000a]'
          }`}
        >
          <p className="font-bold">
            {result.success
              ? 'Tablet Library Synchronized'
              : result.rolledBack
                ? 'Sync Interrupted — Previous Offline Library Preserved'
                : 'Sync Error'}
          </p>
          <p className="mt-1 text-xs leading-relaxed">{result.message}</p>
        </div>
      )}

      <section className="mt-6 rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0d9488]/12 text-[#0d9488]">
            <CloudDownload className="h-6 w-6" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#0f172a]">
              Sync Admin Updates to This Tablet
            </h2>
            <p className="mt-1 text-sm text-[#404944]">
              Automatically checks the Permanent Cloud Database on sign-in. Tap below anytime to
              pull new or modified products, apply Admin deletions, and update Company Name &amp;
              Logo into offline storage — no Admin login needed on this device.
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleSync}
            disabled={!isOnline || Boolean(progress)}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#064e3b] px-6 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-45"
          >
            <CloudDownload className="h-4 w-4" />
            {progress ? 'Synchronizing…' : 'Sync Latest Library & Branding'}
          </button>

          <button
            type="button"
            onClick={handleCheck}
            disabled={!isOnline || checking || Boolean(progress)}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-5 text-sm font-semibold text-[#0f172a] hover:bg-[#f2f4f6] disabled:opacity-45"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            Check for Updates
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 border-t border-[#e2e8f0] pt-5 text-xs text-[#404944] sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0d9488]" />
            <span>SHA-256 integrity check &amp; automatic rollback on interrupted connection</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0d9488]" />
            <span>Plays 100% offline in Airplane Mode once synchronized</span>
          </div>
        </div>
      </section>
    </div>
  );
};
