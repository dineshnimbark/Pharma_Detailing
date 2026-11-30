import React from 'react';
import { CloudDownload, Download, LogOut } from 'lucide-react';
import { useBlobUrl } from '../hooks/useBlobUrl';
import type { TeamAccount } from '../types/pharma';

export type ActiveRoute = 'dashboard' | 'product' | 'admin' | 'sync' | 'about';

interface TopBarProps {
  companyName: string;
  customLogoBlob: Blob | null;
  activeRoute: ActiveRoute;
  currentUser: TeamAccount;
  pendingUpdateCount?: number;
  onNavigate: (route: ActiveRoute) => void;
  canInstallPWA: boolean;
  onInstallPWA: () => void;
  onLogout: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  companyName,
  customLogoBlob,
  activeRoute,
  currentUser,
  pendingUpdateCount = 0,
  onNavigate,
  canInstallPWA,
  onInstallPWA,
  onLogout,
}) => {
  const logoUrl = useBlobUrl(customLogoBlob);
  const isAdmin = currentUser.role === 'admin';
  const brandInitial = (companyName.trim()[0] || 'P').toUpperCase();

  const navItems: { id: ActiveRoute; label: string; badge?: number }[] = isAdmin
    ? [
        { id: 'dashboard', label: 'Specialties' },
        { id: 'admin', label: 'Admin Library' },
        { id: 'about', label: 'Offline & About' },
      ]
    : [
        { id: 'dashboard', label: 'Specialties' },
        {
          id: 'sync',
          label: 'Sync Library',
          badge: pendingUpdateCount > 0 ? pendingUpdateCount : undefined,
        },
        { id: 'about', label: 'Offline & About' },
      ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#e2e8f0] bg-white pt-[env(safe-area-inset-top)]">
      {/* Primary Row */}
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5 lg:px-8">
        {/* Zone 1: Customizable Company Logo & App Name */}
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d9488]"
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={companyName}
              referrerPolicy="no-referrer"
              className="h-9 max-w-[120px] shrink-0 object-contain sm:max-w-[150px]"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#064e3b] font-display text-base font-extrabold text-white">
              {brandInitial}
            </span>
          )}
          <span className="truncate font-display text-sm font-bold tracking-tight text-[#003527] sm:text-base lg:text-lg">
            {companyName}
          </span>
        </button>

        {/* Zone 2: Desktop & Tablet Landscape Navigation (md+) */}
        <nav aria-label="Primary Navigation" className="hidden items-center gap-5 md:flex lg:gap-7">
          {navItems.map((item) => {
            const active =
              item.id === 'dashboard'
                ? activeRoute === 'dashboard' || activeRoute === 'product'
                : activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#064e3b] text-[#064e3b]'
                    : 'border-transparent text-[#404944] hover:text-[#064e3b]'
                }`}
              >
                {item.id === 'sync' && <CloudDownload className="h-4 w-4 text-[#0d9488]" />}
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="font-mono text-xs font-bold text-[#0d9488] tabular-nums">
                    ({item.badge})
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Account Identity, Install PWA (if available), & Sign Out */}
        <div className="flex shrink-0 items-center gap-2">
          {canInstallPWA && (
            <button
              type="button"
              onClick={onInstallPWA}
              className="hidden min-h-[40px] items-center gap-1.5 rounded-lg bg-[#064e3b] px-3 text-xs font-semibold text-white hover:bg-[#003527] lg:inline-flex whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Install App
            </button>
          )}

          <div className="hidden text-right sm:block">
            <p className="font-mono text-xs font-bold text-[#003527] leading-tight">
              {currentUser.username}
            </p>
            <p className="text-[11px] text-[#64748b] leading-tight">
              {isAdmin ? 'Admin' : 'Field MR'}
            </p>
          </div>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 text-xs font-semibold text-[#404944] hover:bg-[#f2f4f6] whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>

      {/* Tablet Portrait / Compact Navigation Row (< 768px) — zero overflow or clipping */}
      <nav
        aria-label="Tablet Navigation"
        className="flex items-center justify-around border-t border-[#e2e8f0] bg-[#f7f9fb] px-2 md:hidden"
      >
        {navItems.map((item) => {
          const active =
            item.id === 'dashboard'
              ? activeRoute === 'dashboard' || activeRoute === 'product'
              : activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-semibold whitespace-nowrap ${
                active
                  ? 'border-[#064e3b] text-[#064e3b] bg-white'
                  : 'border-transparent text-[#404944]'
              }`}
            >
              {item.id === 'sync' && <CloudDownload className="h-3.5 w-3.5 text-[#0d9488]" />}
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span className="font-mono text-[11px] font-bold text-[#0d9488] tabular-nums">
                  ({item.badge})
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
