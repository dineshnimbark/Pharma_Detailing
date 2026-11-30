import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { auth } from '../firebase';
import { publishLibraryToFirebase } from '../lib/firebaseSync';
import {
  fetchTeamAccounts,
  publishLibraryToTeamServer,
  updateTeamAccount,
} from '../lib/teamSync';
import type { TeamPublishResult } from '../lib/teamSync';
import type {
  CloudSyncProgress,
  LibraryMetadata,
  TeamAccount,
  TeamSession,
  TeamSyncManifest,
} from '../types/pharma';

interface TeamAccountsPanelProps {
  session: TeamSession;
  libraryMeta: LibraryMetadata;
  teamManifest: TeamSyncManifest | null;
  productCount: number;
  slideCount: number;
  isOnline: boolean;
  onRefreshLibrary: () => Promise<void>;
  onManifestRefresh: () => Promise<void>;
}

export const TeamAccountsPanel: React.FC<TeamAccountsPanelProps> = ({
  session,
  libraryMeta,
  teamManifest,
  productCount,
  slideCount,
  isOnline,
  onRefreshLibrary,
  onManifestRefresh,
}) => {
  const [accounts, setAccounts] = useState<TeamAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editTerritory, setEditTerritory] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountNotice, setAccountNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [releaseVersion, setReleaseVersion] = useState(() => {
    const base = teamManifest?.version || libraryMeta.packageVersion || '1.0.0';
    const parts = base.split('.').map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    }
    return '1.0.1';
  });
  const [releaseNotes, setReleaseNotes] = useState(
    'Synced updated products, slide sequences, deletions, and company branding.',
  );
  const [publishProgress, setPublishProgress] = useState<CloudSyncProgress | null>(null);
  const [publishResult, setPublishResult] = useState<TeamPublishResult | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!session.token) return;
    setLoadingAccounts(true);
    try {
      const list = await fetchTeamAccounts(session.token);
      setAccounts(list);
    } catch (err) {
      setAccountNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load team accounts.',
      });
    } finally {
      setLoadingAccounts(false);
    }
  }, [session.token]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const startEdit = (acc: TeamAccount) => {
    setEditingUser(acc.username);
    setEditDisplayName(acc.displayName);
    setEditTerritory(acc.territory);
    setEditPassword('');
    setAccountNotice(null);
  };

  const handleSaveAccount = async (username: string) => {
    if (!session.token) return;
    setSavingAccount(true);
    setAccountNotice(null);
    try {
      const updated = await updateTeamAccount(session.token, username, {
        displayName: editDisplayName.trim(),
        territory: editTerritory.trim(),
        password: editPassword.trim() || undefined,
      });
      setAccounts((prev) => prev.map((a) => (a.username === username ? updated : a)));
      setEditingUser(null);
      setEditPassword('');
      setAccountNotice({
        type: 'success',
        text: `Updated ${username}${editPassword.trim() ? ' (password securely updated)' : ''}.`,
      });
    } catch (err) {
      setAccountNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update account.',
      });
    } finally {
      setSavingAccount(false);
    }
  };

  const handleToggleActive = async (acc: TeamAccount) => {
    if (!session.token || acc.role === 'admin') return;
    setAccountNotice(null);
    try {
      const updated = await updateTeamAccount(session.token, acc.username, {
        active: !acc.active,
      });
      setAccounts((prev) => prev.map((a) => (a.username === acc.username ? updated : a)));
      setAccountNotice({
        type: 'success',
        text: `${acc.username} is now ${updated.active ? 'active' : 'deactivated'}.`,
      });
    } catch (err) {
      setAccountNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update account status.',
      });
    }
  };

  const handlePublishTeamLibrary = async () => {
    if (!session.token) return;
    setPublishResult(null);
    try {
      let cloudPublished = false;
      if (auth.currentUser?.emailVerified) {
        try {
          const fsRes = await publishLibraryToFirebase(releaseVersion, releaseNotes, (p) =>
            setPublishProgress(p),
          );
          cloudPublished = fsRes.success;
        } catch {
          // Continue publishing to Team Server even if Firestore admin role isn't linked yet
        }
      }

      const res = await publishLibraryToTeamServer(
        session.token,
        releaseVersion,
        releaseNotes,
        (p) => setPublishProgress(p),
      );
      setPublishResult({
        ...res,
        message: cloudPublished
          ? `${res.message} Saved permanently to Cloud Firestore — MR1–MR9 tablets auto-sync on login.`
          : `${res.message} Tip: Connect Permanent Cloud (Admin Google) in the top bar for permanent multi-device backup.`,
      });
      await onRefreshLibrary();
      await onManifestRefresh();
      const parts = res.version.split('.').map(Number);
      if (parts.length === 3 && !parts.some(Number.isNaN)) {
        setReleaseVersion(`${parts[0]}.${parts[1]}.${parts[2] + 1}`);
      }
    } catch (err) {
      setPublishResult({
        success: false,
        version: releaseVersion,
        productsPublished: 0,
        slidesUploaded: 0,
        slidesSkippedUnchanged: 0,
        removedProducts: 0,
        removedSlides: 0,
        message: err instanceof Error ? err.message : 'Publishing to Team Sync Server failed.',
      });
    } finally {
      setPublishProgress(null);
    }
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Publish Library + Deletions + Branding to MR1–MR9 */}
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e2e8f0] pb-4">
          <div>
            <p className="text-xs font-semibold text-[#0d9488]">
              Direct Admin → MR1–MR9 Sync (No Google Sign-In Needed for MRs)
            </p>
            <h2 className="mt-1 font-display text-lg font-bold text-[#0f172a]">
              Publish Products, Deletions &amp; Company Branding to MR Tablets
            </h2>
            <p className="mt-1 text-xs text-[#404944]">
              Publishes your current {productCount} products, {slideCount} slides, any deletions
              you made, and your custom App Name &amp; Logo so MR1–MR9 tablets sync with one tap.
            </p>
          </div>
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 py-2.5 text-right">
            <p className="text-[11px] font-semibold text-[#64748b]">Published Team Version</p>
            <p className="font-mono text-base font-bold text-[#003527] tabular-nums">
              {teamManifest?.hasPublishedLibrary ? `v${teamManifest.version}` : 'Not published yet'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-[#404944]">Release Version</label>
            <input
              type="text"
              value={releaseVersion}
              onChange={(e) => setReleaseVersion(e.target.value)}
              placeholder="1.0.1"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3 font-mono text-sm text-[#0f172a]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-[#404944]">Update Notes</label>
            <input
              type="text"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3 text-sm text-[#0f172a]"
            />
          </div>
        </div>

        {publishProgress && (
          <div className="mt-4 rounded-xl border border-[#0d9488]/40 bg-[#0d9488]/10 p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#003527]">
              <span>{publishProgress.message}</span>
              <span className="font-mono tabular-nums">
                {publishProgress.current} / {Math.max(1, publishProgress.total)}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
              <div
                className="h-full bg-[#0d9488] transition-all duration-150"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((publishProgress.current / Math.max(1, publishProgress.total)) * 100),
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {publishResult && (
          <div
            className={`mt-4 rounded-xl border p-4 text-xs ${
              publishResult.success
                ? 'border-[#0d9488]/40 bg-[#0d9488]/10 text-[#003527]'
                : 'border-[#ba1a1a]/40 bg-[#ffdad6]/50 text-[#93000a]'
            }`}
          >
            <p className="font-bold">
              {publishResult.success ? 'Published Successfully to Team Sync' : 'Publish Failed'}
            </p>
            <p className="mt-1">{publishResult.message}</p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handlePublishTeamLibrary}
            disabled={!isOnline || !session.token || Boolean(publishProgress)}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-45"
          >
            <CloudUpload className="h-4 w-4" />
            {publishProgress ? 'Publishing…' : `Publish & Sync v${releaseVersion} to MR1–MR9`}
          </button>
          <span className="text-xs text-[#64748b]">
            Deletions &amp; custom Company Logo are automatically synced to MR tablets.
          </span>
        </div>
      </section>

      {/* 1 Admin + 9 MR Accounts Directory */}
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-[#0d9488]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f172a]">
                Team Accounts Directory (1 Admin + 9 MRs)
              </h2>
              <p className="text-xs text-[#64748b]">
                Manage MR1–MR9 credentials, rep territories, and active status. All passwords are
                salted &amp; scrypt-hashed on the server.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAccounts()}
            disabled={loadingAccounts}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] px-3.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f2f4f6]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingAccounts ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {accountNotice && (
          <div
            className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              accountNotice.type === 'success'
                ? 'border-[#0d9488]/30 bg-[#0d9488]/10 text-[#003527]'
                : 'border-[#ba1a1a]/30 bg-[#ffdad6]/50 text-[#93000a]'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{accountNotice.text}</span>
          </div>
        )}

        {loadingAccounts ? (
          <p className="mt-4 text-sm text-[#64748b]">Loading accounts…</p>
        ) : (
          <div className="mt-4 divide-y divide-[#e2e8f0] rounded-xl border border-[#e2e8f0]">
            {accounts.map((acc) => {
              const isEditing = editingUser === acc.username;
              const isAdminAcc = acc.role === 'admin';
              return (
                <div key={acc.username} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#003527]">
                          {acc.username}
                        </span>
                        <span className="text-sm font-semibold text-[#0f172a]">
                          {acc.displayName}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            isAdminAcc ? 'text-[#064e3b]' : 'text-[#0d9488]'
                          }`}
                        >
                          · {isAdminAcc ? 'Administrator (Upload / Delete / Sync)' : 'MR (Read-Only Sync)'}
                        </span>
                        {!acc.active && (
                          <span className="text-xs font-bold text-[#ba1a1a]">· Deactivated</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#64748b]">
                        {acc.territory} ·{' '}
                        {acc.lastLoginAt
                          ? `Last sign-in: ${new Date(acc.lastLoginAt).toLocaleString()}`
                          : 'Never signed in yet'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingUser(null) : startEdit(acc))}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs font-semibold text-[#064e3b] hover:bg-[#f2f4f6]"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {isEditing ? 'Cancel' : 'Edit / Reset Password'}
                      </button>

                      {!isAdminAcc && (
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(acc)}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                            acc.active
                              ? 'border-[#e2e8f0] text-[#ba1a1a] hover:bg-[#ffdad6]/40'
                              : 'border-[#0d9488] text-[#0d9488] hover:bg-[#0d9488]/10'
                          }`}
                        >
                          {acc.active ? (
                            <>
                              <UserX className="h-3.5 w-3.5" />
                              Disable
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              Enable
                            </>
                          )}
                        </button>
                      )}
                      {isAdminAcc && (
                        <span className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-[#064e3b]">
                          <ShieldCheck className="h-4 w-4 text-[#0d9488]" />
                          Primary Admin
                        </span>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4 md:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#404944]">
                          Display Name
                        </label>
                        <input
                          type="text"
                          value={editDisplayName}
                          onChange={(e) => setEditDisplayName(e.target.value)}
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs text-[#0f172a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#404944]">
                          Territory / Division
                        </label>
                        <input
                          type="text"
                          value={editTerritory}
                          onChange={(e) => setEditTerritory(e.target.value)}
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs text-[#0f172a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#404944]">
                          New Password (optional)
                        </label>
                        <input
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder="Leave blank to keep current"
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs text-[#0f172a]"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => void handleSaveAccount(acc.username)}
                          disabled={savingAccount}
                          className="min-h-[42px] w-full rounded-lg bg-[#064e3b] px-4 text-xs font-semibold text-white hover:bg-[#003527] disabled:opacity-50"
                        >
                          {savingAccount ? 'Saving…' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
