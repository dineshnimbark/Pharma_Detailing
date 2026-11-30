import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { bootstrapTeamAccounts, loginTeamAccount } from '../lib/teamSync';
import type { TeamSession } from '../types/pharma';

interface LoginViewProps {
  companyName: string;
  customLogoBlob: Blob | null;
  remoteLogoDataUrl?: string;
  needsBootstrap: boolean;
  usernames: string[];
  isOnline: boolean;
  hasLocalLibrary: boolean;
  onAuthenticated: (session: TeamSession) => void;
  onOfflineDetailing: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  companyName,
  customLogoBlob,
  remoteLogoDataUrl,
  needsBootstrap,
  usernames,
  isOnline,
  hasLocalLibrary,
  onAuthenticated,
  onOfflineDetailing,
}) => {
  const localLogoUrl = useBlobUrl(customLogoBlob);
  // Prefer freshly fetched remote logo (from Admin cloud/server upload) so all MRs & Admin see updates immediately
  const displayLogoUrl = (remoteLogoDataUrl && remoteLogoDataUrl.trim()) || localLogoUrl || null;

  // Login form state
  const [username, setUsername] = useState('Admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run bootstrap state
  const [adminPass, setAdminPass] = useState('');
  const [mrPass, setMrPass] = useState('');
  const [showSetupPasswords, setShowSetupPasswords] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanCompanyName = companyName.trim() || 'Pharma Detailing';
  const hasCustomCompanyName =
    cleanCompanyName.toLowerCase() !== 'pharma detailing';
  const brandInitial = (cleanCompanyName[0] || 'P').toUpperCase();

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPass.trim().length < 4) {
      setError('Admin password must be at least 4 characters.');
      return;
    }
    if (mrPass.trim().length < 4) {
      setError('MR1–MR9 password must be at least 4 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await bootstrapTeamAccounts(adminPass.trim(), mrPass.trim());
      setAdminPass('');
      setMrPass('');
      onAuthenticated({ token: res.token, user: res.user });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize team accounts.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await loginTeamAccount(trimmedUser, password);
      setPassword('');
      onAuthenticated({ token: res.token, user: res.user });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col justify-center bg-[#f7f9fb] px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-sm md:grid md:grid-cols-12">
        {/* Left Brand & Tablet Info Panel */}
        <div className="flex flex-col justify-between bg-[#064e3b] p-6 text-white sm:p-8 md:col-span-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#86f2e4]">
              Pharma Detailing
            </p>

            <div className="mt-4 flex items-center gap-3">
              {displayLogoUrl ? (
                <div className="flex h-16 max-w-[220px] items-center justify-center rounded-xl bg-white px-3.5 py-2 shadow-xs">
                  <img
                    src={displayLogoUrl}
                    alt={cleanCompanyName}
                    referrerPolicy="no-referrer"
                    className="h-12 max-w-[192px] object-contain"
                  />
                </div>
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/15 font-display text-2xl font-extrabold text-white">
                  {brandInitial}
                </span>
              )}
            </div>

            <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-white">
              {cleanCompanyName}
            </h1>
            {hasCustomCompanyName && (
              <p className="mt-1 text-xs font-semibold text-[#86f2e4]">
                Official Pharma Detailing Portal
              </p>
            )}
            <p className="mt-2.5 text-sm leading-relaxed text-white/80">
              Tablet-ready pharmaceutical e-detailing suite with Admin upload, delete &amp; sync
              controls and dedicated Medical Representative accounts.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 border-t border-white/15 pt-5 text-xs text-white/85">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#86f2e4]" />
              <span>1 Administrator account (`Admin`) — Upload, Delete, Branding &amp; Sync</span>
            </div>
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 shrink-0 text-[#86f2e4]" />
              <span>9 Field Rep accounts (`MR1`–`MR9`) — Present &amp; Sync Offline</span>
            </div>
            {!isOnline && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-white/12 px-3 py-2 text-xs text-[#ffdf98]">
                <WifiOff className="h-4 w-4 shrink-0" />
                <span>Device offline — offline detailing mode available</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="p-6 sm:p-8 md:col-span-7">
          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} noValidate className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-[#0d9488]">One-Time Team Activation</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
                  Activate Admin &amp; MR1–MR9 Accounts
                </h2>
                <p className="mt-1.5 text-sm text-[#404944]">
                  Set the initial passwords for your 1 Admin account and 9 Medical Representative
                  accounts. Passwords are stored securely hashed on the server and can be updated
                  anytime by Admin.
                </p>
              </div>

              <div className="rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-3.5 text-xs text-[#404944]">
                <p className="font-bold text-[#0f172a]">Pre-configured Usernames (10 Accounts):</p>
                <p className="mt-1 font-mono text-[11px] leading-relaxed text-[#064e3b]">
                  {usernames.join(' · ')}
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="setup-admin-password"
                    className="block text-xs font-semibold text-[#404944]"
                  >
                    Admin Password (for username <span className="font-mono text-[#064e3b]">Admin</span>) *
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="setup-admin-password"
                      type={showSetupPasswords ? 'text' : 'password'}
                      value={adminPass}
                      onChange={(e) => setAdminPass(e.target.value)}
                      placeholder="Set Admin password (min 4 characters)"
                      autoComplete="new-password"
                      className="min-h-[48px] w-full rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 pr-12 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPasswords((v) => !v)}
                      aria-label={showSetupPasswords ? 'Hide passwords' : 'Show passwords'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#e2e8f0]/60"
                    >
                      {showSetupPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-mr-password"
                    className="block text-xs font-semibold text-[#404944]"
                  >
                    MR Team Password (for <span className="font-mono text-[#064e3b]">MR1</span> through{' '}
                    <span className="font-mono text-[#064e3b]">MR9</span>) *
                  </label>
                  <input
                    id="setup-mr-password"
                    type={showSetupPasswords ? 'text' : 'password'}
                    value={mrPass}
                    onChange={(e) => setMrPass(e.target.value)}
                    placeholder="Set MR1–MR9 initial password (min 4 characters)"
                    autoComplete="new-password"
                    className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#ba1a1a]/30 bg-[#ffdad6]/50 px-4 py-3 text-xs font-semibold text-[#93000a]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#064e3b] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#003527] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Activating Accounts…' : 'Activate 10 Accounts & Sign In as Admin'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} noValidate className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-[#0d9488]">Team Sign In</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
                  Sign In to Detailing Workspace
                </h2>
                <p className="mt-1 text-sm text-[#404944]">
                  Select or type your assigned username (<span className="font-mono">Admin</span> or{' '}
                  <span className="font-mono">MR1</span>–<span className="font-mono">MR9</span>).
                </p>
              </div>

              {/* Quick-Tap Account Selector for Tablet Touchscreens */}
              <div>
                <span className="block text-xs font-semibold text-[#404944]">Quick Account Select</span>
                <div className="mt-2 grid grid-cols-5 gap-1.5">
                  {usernames.map((u) => {
                    const selected = username.toLowerCase() === u.toLowerCase();
                    return (
                      <button
                        key={u}
                        type="button"
                        onClick={() => {
                          setUsername(u);
                          setError(null);
                        }}
                        className={`min-h-[40px] rounded-lg border text-xs font-bold transition-colors ${
                          selected
                            ? u === 'Admin'
                              ? 'border-[#064e3b] bg-[#064e3b] text-white'
                              : 'border-[#0d9488] bg-[#0d9488] text-white'
                            : 'border-[#e2e8f0] bg-[#f7f9fb] text-[#191c1e] hover:border-[#0d9488]'
                        }`}
                      >
                        {u}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-semibold text-[#404944]">
                    User Name
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Admin or MR1"
                    autoComplete="username"
                    className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 text-sm font-semibold text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-[#404944]">
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      className="min-h-[48px] w-full rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] px-4 pr-11 text-sm text-[#0f172a] focus:border-[#0d9488] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#e2e8f0]/60"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#ba1a1a]/30 bg-[#ffdad6]/50 px-4 py-3 text-xs font-semibold text-[#93000a]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#064e3b] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#003527] disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {submitting ? 'Signing In…' : `Sign In as ${username.trim() || 'User'}`}
              </button>
            </form>
          )}

          {/* Offline Fallback for Tablets in Airplane Mode */}
          {!isOnline && hasLocalLibrary && (
            <div className="mt-5 border-t border-[#e2e8f0] pt-5">
              <button
                type="button"
                onClick={onOfflineDetailing}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#0d9488] bg-white px-4 text-sm font-semibold text-[#0d9488] hover:bg-[#0d9488]/8"
              >
                <WifiOff className="h-4 w-4" />
                Continue in Offline MR Detailing Mode (Read-Only)
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-[#64748b]">
        {hasCustomCompanyName ? `${cleanCompanyName} · Pharma Detailing` : 'Pharma Detailing'} ·
        Designed by MARVYN Media
      </p>
    </div>
  );
};
