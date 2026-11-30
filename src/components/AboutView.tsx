import React, { useState } from 'react';
import { CheckCircle2, Download, HardDrive, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import type { LibraryMetadata } from '../types/pharma';

interface AboutViewProps {
  isAdmin: boolean;
  companyName: string;
  libraryMeta: LibraryMetadata;
  productCount: number;
  slideCount: number;
  storageBytes: number;
  isOnline: boolean;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPWA: () => Promise<boolean>;
  onOpenAdminBlueprint: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AboutView: React.FC<AboutViewProps> = ({
  isAdmin,
  companyName,
  libraryMeta,
  productCount,
  slideCount,
  storageBytes,
  isOnline,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPWA,
  onOpenAdminBlueprint,
}) => {
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <div className="mx-auto w-full max-w-[1200px] flex-1 px-6 py-8 lg:px-8">
      <div className="border-b border-[#e2e8f0] pb-6">
        <p className="text-xs font-semibold text-[#0d9488]">
          Offline Architecture & Application Information
        </p>
        <h1 className="mt-1.5 font-display text-3xl font-extrabold tracking-tight text-[#0f172a]">
          {companyName}
        </h1>
        <p className="mt-2 max-w-2xl text-base text-[#404944]">
          100% offline pharmaceutical e-detailing platform engineered for landscape Android tablets
          (10.1-inch and 11-inch). Operates with zero network calls, zero user accounts, and zero
          cloud dependencies.
        </p>
      </div>

      {/* Offline Status & Local Storage Summary */}
      <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <HardDrive className="h-6 w-6 text-[#0d9488]" />
          <p className="mt-4 text-xs font-semibold text-[#64748b]">Local Offline Library</p>
          <p className="mt-1 font-display text-3xl font-extrabold text-[#003527] tabular-nums">
            {productCount} Products
          </p>
          <p className="mt-1 text-sm text-[#404944] tabular-nums">
            {slideCount} stored slides · {formatBytes(storageBytes)} on device
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <WifiOff className="h-6 w-6 text-[#0d9488]" />
          <p className="mt-4 text-xs font-semibold text-[#64748b]">Offline Readiness</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0f172a]">
            {isOnline ? 'Ready for Airplane Mode' : 'Running Fully Offline'}
          </p>
          <p className="mt-1 text-sm text-[#404944]">
            All decks, thumbnails, and metadata reside in local IndexedDB & Service Worker cache.
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <ShieldCheck className="h-6 w-6 text-[#c59b27]" />
          <p className="mt-4 text-xs font-semibold text-[#64748b]">Package Integrity</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0f172a] tabular-nums">
            v{libraryMeta.packageVersion}
          </p>
          <p className="mt-1 text-sm text-[#404944]">
            {libraryMeta.lastImportDate
              ? `Last import: ${new Date(libraryMeta.lastImportDate).toLocaleDateString()}`
              : 'Initial pre-loaded clinical catalog'}
          </p>
        </div>
      </div>

      {/* Tablet Installation & Native Android APK Distribution */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#0f172a]">
            Install on Tablet (Offline Standalone Mode)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#404944]">
            Install this application directly to your tablet home screen for full-screen landscape
            presentation without browser chrome—even with Wi-Fi and mobile data turned off.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {isInstalled ? (
              <div className="inline-flex min-h-[48px] items-center gap-2 text-sm font-semibold text-[#064e3b]">
                <CheckCircle2 className="h-5 w-5 text-[#0d9488]" />
                Running in Installed Standalone Mode
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={onInstallPWA}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527]"
              >
                <Download className="h-4 w-4" />
                Install to Tablet Home Screen
              </button>
            ) : isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[#0d9488] px-5 text-sm font-semibold text-[#0d9488] hover:bg-[#0d9488]/10"
              >
                <Smartphone className="h-4 w-4" />
                iPad / iOS Install Steps
              </button>
            ) : (
              <p className="text-xs text-[#64748b]">
                Open in Chrome on an Android tablet and select “Install app” or “Add to Home screen”
                to enable full standalone offline launch.
              </p>
            )}
          </div>

          {showIOSGuide && (
            <div className="mt-4 rounded-xl border border-[#e2e8f0] bg-[#f7f9fb] p-4 text-sm text-[#404944]">
              1. Tap the <strong>Share</strong> icon in Safari. <br />
              2. Select <strong>Add to Home Screen</strong>. <br />
              3. Launch from your home screen in landscape mode.
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#0f172a]">
            Native Android APK Source Project
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#404944]">
            Need a privately distributed native Kotlin + Jetpack Compose + Room +{' '}
            <code className="font-mono text-xs">PdfRenderer</code> APK with zero{' '}
            <code className="font-mono text-xs">INTERNET</code> permission in{' '}
            <code className="font-mono text-xs">AndroidManifest.xml</code>? Inspect and download the
            complete Android Studio project bundle directly inside Admin.
          </p>
          {isAdmin && (
            <div className="mt-5">
              <button
                type="button"
                onClick={onOpenAdminBlueprint}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border-[1.5px] border-[#064e3b] px-5 text-sm font-semibold text-[#064e3b] hover:bg-[#064e3b]/5"
              >
                Open Android Studio Blueprint & APK Guide
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Supported Formats & Capabilities Table */}
      <section className="mt-8 rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <h2 className="font-display text-lg font-bold text-[#0f172a]">
          Supported Offline Formats & Presentation Guarantees
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <h3 className="text-sm font-bold text-[#064e3b]">Images (JPG, JPEG, PNG, WEBP)</h3>
            <p className="mt-1 text-sm text-[#404944]">
              Stored locally in full resolution with aspect-ratio-locked letterboxing, zero cropping,
              and pinch-to-zoom up to 400%.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#064e3b]">Multi-Page PDF Documents</h3>
            <p className="mt-1 text-sm text-[#404944]">
              Rasterized sequentially offline using bundled local PDF rendering—preventing RAM spikes
              on large clinical monographs.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#064e3b]">PowerPoint (.PPTX) Decks</h3>
            <p className="mt-1 text-sm text-[#404944]">
              Parsed completely offline from OpenXML slide order into sharp high-resolution slides
              with explicit warnings for unsupported animations, videos, or custom fonts.
            </p>
          </div>
        </div>
      </section>

      <footer className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-[#e2e8f0] pt-5 text-xs text-[#64748b] sm:flex-row">
        <span>{companyName} · Offline Tablet Edition</span>
        <span className="font-semibold text-[#003527]">Designed by MARVYN Media</span>
      </footer>
    </div>
  );
};
