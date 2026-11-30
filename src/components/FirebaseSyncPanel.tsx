import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  FIREBASE_CONFIG_META,
  googleProvider,
} from '../firebase';
import type { ConnectionCheckStatus } from '../firebase';
import {
  checkForCloudUpdates,
  listTeamMembers,
  publishLibraryToFirebase,
  setTeamMemberRole,
  syncLibraryFromFirebase,
} from '../lib/firebaseSync';
import type {
  CloudPublishResult,
  CloudUpdateSummary,
  TabletSyncResult,
} from '../lib/firebaseSync';
import type {
  CloudSyncProgress,
  FirebaseUserProfile,
  LibraryMetadata,
} from '../types/pharma';

interface FirebaseSyncPanelProps {
  userProfile: FirebaseUserProfile | null;
  authLoading: boolean;
  externalAuthError?: string | null;
  connectionStatus: ConnectionCheckStatus;
  isOnline: boolean;
  libraryMeta: LibraryMetadata;
  updateSummary: CloudUpdateSummary | null;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  onUpdateSummaryChange: (summary: CloudUpdateSummary | null) => void;
  onRefreshLibrary: () => Promise<void>;
  onReloadUserProfile?: () => Promise<void>;
}

export const FirebaseSyncPanel: React.FC<FirebaseSyncPanelProps> = ({
  userProfile,
  authLoading,
  externalAuthError = null,
  connectionStatus,
  isOnline,
  libraryMeta,
  updateSummary,
  autoSyncEnabled,
  onToggleAutoSync,
  onUpdateSummaryChange,
  onRefreshLibrary,
  onReloadUserProfile,
}) => {
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [emailMode, setEmailMode] = useState<'signin' | 'register'>('signin');

  // Email/password login form state (requires Email/Password provider enabled in Firebase Console)
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  const isInsideIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const displayedAuthError = authError ?? externalAuthError;

  // Admin publish state
  const [releaseVersion, setReleaseVersion] = useState(() => {
    const parts = libraryMeta.packageVersion.split('.').map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    }
    return '1.0.1';
  });
  const [releaseNotes, setReleaseNotes] = useState(
    'Updated pharmaceutical product decks and clinical slide sequence.',
  );
  const [syncProgress, setSyncProgress] = useState<CloudSyncProgress | null>(null);
  const [publishResult, setPublishResult] = useState<CloudPublishResult | null>(null);
  const [syncResult, setSyncResult] = useState<TabletSyncResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [teamMembers, setTeamMembers] = useState<FirebaseUserProfile[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);

  const isAdmin = userProfile?.role === 'admin';

  useEffect(() => {
    if (!isAdmin || !isOnline) return;
    let mounted = true;
    setLoadingTeam(true);
    listTeamMembers()
      .then((rows) => {
        if (mounted) setTeamMembers(rows);
      })
      .catch(() => {
        // Non-bootstrap admins may not have list permission on /users
      })
      .finally(() => {
        if (mounted) setLoadingTeam(false);
      });
    return () => {
      mounted = false;
    };
  }, [isAdmin, isOnline]);

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    const msg = err instanceof Error ? err.message : String(err);
    const combined = `${code} ${msg}`;

    if (combined.includes('unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `[auth/unauthorized-domain] Domain "${host}" is not yet authorized in Firebase Authentication. Open Firebase Console → Authentication → Settings → Authorized domains and add "${host}".`;
    }
    if (combined.includes('operation-not-allowed') || combined.includes('configuration-not-found')) {
      return `[${code || 'auth/operation-not-allowed'}] This sign-in provider is not enabled in Firebase Console. Enable it under Firebase Console → Authentication → Sign-in method.`;
    }
    if (combined.includes('popup-blocked')) {
      return isInsideIframe
        ? '[auth/popup-blocked] Your browser blocked the Google Sign-In popup. Allow popups for this site or open the Shared App URL in a regular Chrome tab.'
        : '[auth/popup-blocked] Your tablet browser blocked the Google Sign-In popup. Tap "Use Redirect Sign-In (Tablets)" below instead.';
    }
    if (combined.includes('popup-closed-by-user')) {
      return '[auth/popup-closed-by-user] The Google Sign-In window closed before completing login. Please try again and select the MR Google account.';
    }
    if (combined.includes('invalid-credential') || combined.includes('wrong-password') || combined.includes('user-not-found')) {
      return '[auth/invalid-credential] Invalid email or password. Check the MR credentials or switch to "Register New MR" if the account has not been created yet.';
    }
    if (combined.includes('email-already-in-use')) {
      return '[auth/email-already-in-use] An account with this email already exists. Switch to "Sign In" and enter the password.';
    }
    if (combined.includes('weak-password')) {
      return '[auth/weak-password] Password must be at least 6 characters long.';
    }
    if (combined.includes('network-request-failed')) {
      return '[auth/network-request-failed] Could not reach Google Authentication servers. Check internet connectivity on this device.';
    }
    return code ? `[${code}] ${msg}` : msg;
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthInfo(null);
    setSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (onReloadUserProfile) {
        await onReloadUserProfile();
      }
      setAuthInfo(`Signed in successfully as ${cred.user.email ?? 'team member'}.`);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const msg = err instanceof Error ? err.message : String(err);
      const isPopupUnsupported =
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('popup-blocked') ||
        msg.includes('operation-not-supported-in-this-environment');

      // Only attempt redirect fallback when running top-level (Google blocks redirects inside iframes)
      if (isPopupUnsupported && !isInsideIframe) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatAuthError(redirectErr));
        }
      } else {
        setAuthError(formatAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setAuthError(null);
    setAuthInfo(null);
    if (isInsideIframe) {
      setAuthError(
        'Redirect Sign-In cannot run inside an embedded preview frame. Open the Shared App URL directly in a browser tab (or on your Android tablet Chrome) and tap Sign In with Google.',
      );
      return;
    }
    setSigningIn(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      setAuthError(formatAuthError(err));
      setSigningIn(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !passwordInput) {
      setAuthError('Enter both email address and password.');
      return;
    }
    if (emailMode === 'register' && passwordInput.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    setSigningIn(true);
    try {
      if (emailMode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, passwordInput);
        try {
          await sendEmailVerification(cred.user);
          setAuthInfo(
            `MR account created for ${trimmedEmail}. A verification email has been sent — open the link in your inbox, then tap "Refresh Verification Status".`,
          );
        } catch {
          setAuthInfo(
            `MR account created for ${trimmedEmail}. Tap "Send Verification Email" to verify your account before syncing.`,
          );
        }
      } else {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, passwordInput);
        setAuthInfo(`Signed in as ${cred.user.email ?? trimmedEmail}.`);
      }
      if (onReloadUserProfile) {
        await onReloadUserProfile();
      }
      setPasswordInput('');
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setSendingVerification(true);
    setAuthError(null);
    setAuthInfo(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthInfo(
        `Verification email sent to ${auth.currentUser.email}. Open the link in your inbox, then tap "Refresh Verification Status".`,
      );
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSendingVerification(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    setAuthInfo(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (onReloadUserProfile) {
        await onReloadUserProfile();
      }
      if (auth.currentUser.emailVerified) {
        setAuthInfo('Email verified! You can now sync published presentations.');
        await onRefreshLibrary();
      } else {
        setAuthError(
          'Email is still not verified yet. Please click the verification link sent to your inbox.',
        );
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    onUpdateSummaryChange(null);
    setPublishResult(null);
    setSyncResult(null);
    setAuthError(null);
    setAuthInfo(null);
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setSyncResult(null);
    try {
      const summary = await checkForCloudUpdates();
      onUpdateSummaryChange(summary);
      await onRefreshLibrary();
    } catch (err) {
      setSyncResult({
        success: false,
        rolledBack: false,
        version: libraryMeta.packageVersion,
        productsSynced: 0,
        slidesDownloaded: 0,
        slidesReusedLocal: 0,
        message: err instanceof Error ? err.message : 'Unable to check Firebase versions.',
      });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncResult(null);
    setPublishResult(null);
    try {
      const res = await syncLibraryFromFirebase((prog) => setSyncProgress(prog));
      setSyncResult(res);
      await onRefreshLibrary();
      if (res.success) {
        const refreshed = await checkForCloudUpdates().catch(() => null);
        if (refreshed) onUpdateSummaryChange(refreshed);
      }
    } finally {
      setSyncProgress(null);
    }
  };

  const handlePublish = async () => {
    setPublishResult(null);
    setSyncResult(null);
    try {
      const res = await publishLibraryToFirebase(releaseVersion, releaseNotes, (prog) =>
        setSyncProgress(prog),
      );
      setPublishResult(res);
      await onRefreshLibrary();
      const refreshed = await checkForCloudUpdates().catch(() => null);
      if (refreshed) onUpdateSummaryChange(refreshed);
    } catch (err) {
      setPublishResult({
        success: false,
        version: releaseVersion,
        productsPublished: 0,
        slidesUploaded: 0,
        slidesSkippedUnchanged: 0,
        message: err instanceof Error ? err.message : 'Publishing to Firebase failed.',
      });
    } finally {
      setSyncProgress(null);
    }
  };

  const handleToggleRole = async (member: FirebaseUserProfile) => {
    const nextRole = member.role === 'admin' ? 'rep' : 'admin';
    try {
      await setTeamMemberRole(member, nextRole);
      setTeamMembers((prev) =>
        prev.map((m) => (m.uid === member.uid ? { ...m, role: nextRole } : m)),
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Top Row: Version Control & Sync Readiness Metrics */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <p className="text-xs font-semibold text-[#64748b]">Installed Offline Version</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-[#003527] tabular-nums">
            v{libraryMeta.packageVersion}
          </p>
          <p className="mt-1 text-xs text-[#404944]">Stored in local device database</p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <p className="text-xs font-semibold text-[#64748b]">Latest Cloud Version</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-[#0f172a] tabular-nums">
            {updateSummary?.latestVersion
              ? `v${updateSummary.latestVersion}`
              : libraryMeta.latestCloudVersion
                ? `v${libraryMeta.latestCloudVersion}`
                : 'Not published'}
          </p>
          <p className="mt-1 text-xs text-[#404944]">
            {connectionStatus === 'connected'
              ? 'Firestore reachable'
              : connectionStatus === 'offline'
                ? 'Offline — detailing unaffected'
                : connectionStatus === 'config-error'
                  ? 'Check Firebase configuration'
                  : 'Checking connection…'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <p className="text-xs font-semibold text-[#64748b]">Last Successful Sync</p>
          <p className="mt-1 font-display text-lg font-bold text-[#0f172a]">
            {libraryMeta.lastSyncDate
              ? new Date(libraryMeta.lastSyncDate).toLocaleString()
              : 'Not synced yet'}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">Atomic rollback protection enabled</p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <p className="text-xs font-semibold text-[#64748b]">Pending Changed Slides</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-[#0d9488] tabular-nums">
            {updateSummary ? updateSummary.pendingDownloadCount : 0}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">SHA-256 incremental diff</p>
        </div>
      </div>

      {/* Offline Guarantee Notice */}
      {!isOnline && (
        <div className="flex items-start gap-3 rounded-xl border border-[#c59b27]/40 bg-[#ffdf98]/25 p-4 text-sm text-[#574100]">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-[#c59b27]" />
          <div>
            <p className="font-bold">Device is Offline — Detailing Library Remains 100% Active</p>
            <p className="mt-0.5 text-xs">
              Firebase is only required when publishing or downloading updates. All downloaded
              presentations run locally from device storage without internet.
            </p>
          </div>
        </div>
      )}

      {/* Authentication & Role Gate */}
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0f172a]">
              Firebase Authentication & Role Access
            </h2>
            <p className="text-xs text-[#64748b]">
              Verified Administrators can publish product updates; Medical Representatives receive
              read-only sync access to published products.
            </p>
          </div>

          {userProfile && (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e2e8f0] px-4 text-xs font-semibold text-[#404944] hover:bg-[#f2f4f6]"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          )}
        </div>

        {authLoading ? (
          <p className="mt-4 text-sm text-[#64748b]">Checking Firebase authentication state…</p>
        ) : userProfile ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4">
              <div>
                <p className="text-sm font-bold text-[#0f172a]">{userProfile.displayName}</p>
                <p className="text-xs text-[#404944]">
                  {userProfile.email} ·{' '}
                  <strong className={isAdmin ? 'text-[#064e3b]' : 'text-[#0d9488]'}>
                    {isAdmin
                      ? 'Administrator (Read & Publish)'
                      : 'Medical Representative (Read-Only Sync)'}
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#064e3b]">
                <ShieldCheck className="h-4 w-4 text-[#0d9488]" />
                {auth.currentUser?.emailVerified
                  ? 'Verified Firebase Session'
                  : 'Email Verification Required'}
              </div>
            </div>

            {auth.currentUser && !auth.currentUser.emailVerified && (
              <div className="rounded-xl border border-[#c59b27]/50 bg-[#ffdf98]/25 p-4 text-xs text-[#574100]">
                <p className="font-bold">Verify your email to enable cloud sync</p>
                <p className="mt-1">
                  Email/Password accounts must verify their email address before downloading
                  published presentations. (Google Sign-In accounts are verified automatically.)
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSendVerificationEmail}
                    disabled={sendingVerification}
                    className="min-h-[40px] rounded-lg bg-[#064e3b] px-4 text-xs font-semibold text-white hover:bg-[#003527] disabled:opacity-50"
                  >
                    {sendingVerification ? 'Sending…' : 'Send Verification Email'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRefreshVerification}
                    className="min-h-[40px] rounded-lg border border-[#574100]/30 bg-white px-4 text-xs font-semibold text-[#574100] hover:bg-[#ffdf98]/30"
                  >
                    Refresh Verification Status
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Google Sign-In (Ready immediately via ProvisionFirebase) */}
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-5">
              <h3 className="font-display text-sm font-bold text-[#003527]">
                Sign In with Google (Recommended for Tablets & MRs)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#404944]">
                Sign in with <span className="font-mono">{BOOTSTRAP_ADMIN_EMAIL}</span> for
                Administrator publishing privileges, or any MR&apos;s Google account for automatic
                read-only Medical Representative tablet sync.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn || !isOnline}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-45"
                >
                  <Cloud className="h-4 w-4" />
                  {signingIn ? 'Signing in…' : 'Sign In with Google'}
                </button>
                {!isInsideIframe && (
                  <button
                    type="button"
                    onClick={handleGoogleRedirectSignIn}
                    disabled={signingIn || !isOnline}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#064e3b] bg-white px-4 text-xs font-semibold text-[#064e3b] hover:bg-[#064e3b]/5 disabled:opacity-45"
                  >
                    Use Redirect Sign-In (Tablets)
                  </button>
                )}
              </div>
              {typeof window !== 'undefined' && (
                <p className="mt-3 text-[11px] text-[#64748b]">
                  Current origin: <code className="font-mono">{window.location.hostname}</code>
                  {isInsideIframe ? ' (embedded preview — popups required)' : ''}
                </p>
              )}
            </div>

            {/* Email / Password Sign-In & MR Registration */}
            <form
              onSubmit={handleEmailSignIn}
              noValidate
              className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#0f172a]">
                  Admin / MR Email & Password
                </h3>
                <div className="inline-flex rounded-lg border border-[#e2e8f0] bg-white p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setAuthError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 ${
                      emailMode === 'signin'
                        ? 'bg-[#064e3b] text-white'
                        : 'text-[#404944] hover:text-[#0f172a]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('register');
                      setAuthError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 ${
                      emailMode === 'register'
                        ? 'bg-[#064e3b] text-white'
                        : 'text-[#404944] hover:text-[#0f172a]'
                    }`}
                  >
                    Register MR
                  </button>
                </div>
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                Requires Email/Password enabled in Firebase Console → Authentication → Sign-in
                method.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="rep@nysuspharma.com"
                  className="min-h-[44px] rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs text-[#0f172a]"
                />
                <input
                  type="password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder={emailMode === 'register' ? 'Create password (6+ chars)' : 'Password'}
                  className="min-h-[44px] rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs text-[#0f172a]"
                />
              </div>
              <button
                type="submit"
                disabled={signingIn || !isOnline}
                className="mt-3 min-h-[44px] rounded-lg border border-[#064e3b] px-4 text-xs font-semibold text-[#064e3b] hover:bg-[#064e3b]/5 disabled:opacity-45"
              >
                {signingIn
                  ? 'Please wait…'
                  : emailMode === 'register'
                    ? 'Create MR Account'
                    : 'Sign In with Email'}
              </button>
            </form>
          </div>
        )}

        {authInfo && (
          <div className="mt-4 rounded-xl border border-[#0d9488]/30 bg-[#0d9488]/10 p-3.5 text-xs font-medium text-[#003527]">
            {authInfo}
          </div>
        )}

        {displayedAuthError && (
          <div className="mt-4 rounded-xl border border-[#ba1a1a]/30 bg-[#ffdad6]/50 p-3.5 text-xs font-medium text-[#93000a]">
            <p>{displayedAuthError}</p>
            {displayedAuthError.includes('unauthorized-domain') && (
              <p className="mt-2 text-[11px]">
                Firebase Console Authorized Domains URL:{' '}
                <code className="font-mono break-all">
                  https://console.firebase.google.com/project/{FIREBASE_CONFIG_META.projectId}
                  /authentication/settings
                </code>
              </p>
            )}
          </div>
        )}
      </section>

      {/* Active Sync / Publish Progress Indicator */}
      {syncProgress && (
        <div className="rounded-xl border border-[#0d9488]/40 bg-[#0d9488]/10 p-4">
          <div className="flex items-center justify-between text-xs font-bold text-[#003527]">
            <span>{syncProgress.message}</span>
            <span className="font-mono tabular-nums">
              {syncProgress.current} / {Math.max(1, syncProgress.total)}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
            <div
              className="h-full bg-[#0d9488] transition-all duration-150"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((syncProgress.current / Math.max(1, syncProgress.total)) * 100),
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Result Alerts */}
      {publishResult && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            publishResult.success
              ? publishResult.storageWarning
                ? 'border-[#c59b27]/50 bg-[#ffdf98]/25 text-[#574100]'
                : 'border-[#0d9488]/40 bg-[#0d9488]/10 text-[#003527]'
              : 'border-[#ba1a1a]/40 bg-[#ffdad6]/50 text-[#93000a]'
          }`}
        >
          <p className="font-bold">
            {publishResult.success ? 'Cloud Publish Result' : 'Publish Failed'}
          </p>
          <p className="mt-1 text-xs leading-relaxed">{publishResult.message}</p>
        </div>
      )}

      {syncResult && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            syncResult.success
              ? 'border-[#0d9488]/40 bg-[#0d9488]/10 text-[#003527]'
              : 'border-[#ba1a1a]/40 bg-[#ffdad6]/50 text-[#93000a]'
          }`}
        >
          <p className="font-bold">
            {syncResult.success
              ? 'Offline Library Synchronized'
              : syncResult.rolledBack
                ? 'Sync Interrupted — Previous Offline Library Retained'
                : 'Sync Notice'}
          </p>
          <p className="mt-1 text-xs leading-relaxed">{syncResult.message}</p>
        </div>
      )}

      {/* Dual Action Grid: Tablet Sync + Admin Cloud Publish */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Tablet Incremental Sync Card (Admin & Reps) */}
        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <CloudDownload className="h-6 w-6 text-[#0d9488]" />
          <h2 className="mt-3 font-display text-lg font-bold text-[#0f172a]">
            Tablet Incremental Sync (Offline-First)
          </h2>
          <p className="mt-1 text-sm text-[#404944]">
            Downloads only changed slides using SHA-256 checksum verification into local device
            storage. Presentations always play from local storage and never interrupt an active
            detailing call.
          </p>

          <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium text-[#191c1e]">
            <input
              type="checkbox"
              checked={autoSyncEnabled}
              onChange={(e) => onToggleAutoSync(e.target.checked)}
              className="h-4 w-4 accent-[#064e3b]"
            />
            Automatically check & download updates when online (paused during presentations)
          </label>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleCheckUpdates}
              disabled={!userProfile || !isOnline || checkingUpdates || Boolean(syncProgress)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#e2e8f0] bg-white px-4 text-sm font-semibold text-[#0f172a] hover:bg-[#f2f4f6] disabled:opacity-45"
            >
              <RefreshCw className={`h-4 w-4 ${checkingUpdates ? 'animate-spin' : ''}`} />
              Check Version
            </button>
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={!userProfile || !isOnline || Boolean(syncProgress)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#0d9488] px-5 text-sm font-semibold text-white hover:bg-[#006a61] disabled:opacity-45"
            >
              <CloudDownload className="h-4 w-4" />
              Sync Changed Files Now
            </button>
          </div>
        </section>

        {/* Admin Cloud Publish Card (Strictly Admin Only) */}
        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <CloudUpload className="h-6 w-6 text-[#064e3b]" />
          <h2 className="mt-3 font-display text-lg font-bold text-[#0f172a]">
            Publish Product Updates to Team Tablets
          </h2>
          <p className="mt-1 text-sm text-[#404944]">
            Uploads changed high-resolution slides to Firebase Cloud Storage, updates Firestore
            metadata with exact slide order and SHA-256 hashes, and publishes a new library version.
          </p>

          {!isAdmin ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4 text-xs text-[#404944]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c59b27]" />
              <span>
                Administrator sign-in required. Medical Representatives have read-only access and
                cannot modify or publish cloud product data.
              </span>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-[#404944]">
                    Release Version
                  </label>
                  <input
                    type="text"
                    value={releaseVersion}
                    onChange={(e) => setReleaseVersion(e.target.value)}
                    placeholder="1.0.1"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3 font-mono text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#404944]">
                    Release Notes
                  </label>
                  <input
                    type="text"
                    value={releaseNotes}
                    onChange={(e) => setReleaseNotes(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-[#e2e8f0] bg-[#f7f9fb] px-3 text-sm"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handlePublish}
                disabled={!isOnline || Boolean(syncProgress)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527] disabled:opacity-45"
              >
                <CloudUpload className="h-4 w-4" />
                Publish Library v{releaseVersion} to Firebase
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Admin Team Roles Management */}
      {isAdmin && teamMembers.length > 0 && (
        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
            <Users className="h-5 w-5 text-[#0d9488]" />
            <h3 className="font-display text-base font-bold text-[#0f172a]">
              Team Access & Roles ({teamMembers.length})
            </h3>
          </div>
          {loadingTeam ? (
            <p className="mt-3 text-xs text-[#64748b]">Loading team directory…</p>
          ) : (
            <div className="mt-3 divide-y divide-[#e2e8f0]">
              {teamMembers.map((member) => (
                <div
                  key={member.uid}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-[#0f172a]">{member.displayName}</p>
                    <p className="text-xs text-[#64748b]">
                      {member.email} · {member.role === 'admin' ? 'Administrator' : 'Medical Representative'}
                    </p>
                  </div>
                  {member.email.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase() && (
                    <button
                      type="button"
                      onClick={() => handleToggleRole(member)}
                      className="min-h-[40px] rounded-lg border border-[#e2e8f0] px-3.5 text-xs font-semibold text-[#064e3b] hover:bg-[#f2f4f6]"
                    >
                      {member.role === 'admin' ? 'Revoke Admin' : 'Grant Admin'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Firebase Provisioned Configuration & Manual Console Steps */}
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <div className="flex items-center gap-2 border-b border-[#e2e8f0] pb-3">
          <CheckCircle2 className="h-5 w-5 text-[#0d9488]" />
          <h3 className="font-display text-base font-bold text-[#0f172a]">
            Provisioned Firebase Project & Manual Console Checklist
          </h3>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 text-xs text-[#404944] md:grid-cols-2">
          <div className="space-y-1.5">
            <p>
              <strong>Firebase Project ID:</strong>{' '}
              <span className="font-mono text-[#064e3b]">{FIREBASE_CONFIG_META.projectId}</span>
            </p>
            <p>
              <strong>Firestore Database ID:</strong>{' '}
              <span className="font-mono text-[#064e3b]">
                {FIREBASE_CONFIG_META.firestoreDatabaseId}
              </span>
            </p>
            <p>
              <strong>Storage Bucket:</strong>{' '}
              <span className="font-mono text-[#064e3b]">{FIREBASE_CONFIG_META.storageBucket}</span>
            </p>
            <p>
              <strong>Firestore Security Rules:</strong> Hardened & deployed via AI Studio RPC
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-bold text-[#0f172a]">
              Opening on Android Tablets & Assigning MR Logins:
            </p>
            <p>
              1. <strong>Direct Firestore Sync Enabled:</strong> Slide payloads sync directly via
              Firestore with SHA-256 verification — no Firebase Storage setup required.
            </p>
            <p>
              2. <strong>Assign MR Logins (Zero Setup):</strong> Open the Shared App URL in Chrome
              on each MR&apos;s Android tablet (Android 8.0+ / Chrome 100+), tap Chrome Menu →{' '}
              <strong>Install App</strong>, open <strong>Admin → Firebase Sync</strong>, and have
              the MR sign in with their own Google account (automatically assigned read-only{' '}
              <strong>Medical Representative</strong> role).
            </p>
            <p>
              3. <strong>Optional Email/Password MRs:</strong> Enable Email/Password in Firebase
              Console → Authentication → Sign-in method, add MR accounts under Users, and verify
              their email before first sync.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
