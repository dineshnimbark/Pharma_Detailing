import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Home,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useBlobUrl } from '../hooks/useBlobUrl';
import type { ProductRecord, SlideRecord } from '../types/pharma';
import { PrescribingInfoDrawer } from './PrescribingInfoDrawer';

interface PresentationViewerProps {
  product: ProductRecord;
  slides: SlideRecord[];
  initialSlideIndex?: number;
  onExit: () => void;
  onHome: () => void;
}

const SOURCE_LABELS: Record<SlideRecord['sourceType'], string> = {
  image: 'Image',
  'pdf-page': 'PDF Page',
  'pptx-slide': 'PPTX Slide',
  'clinical-deck': 'Visual Aid',
};

export const PresentationViewer: React.FC<PresentationViewerProps> = ({
  product,
  slides,
  initialSlideIndex = 0,
  onExit,
  onHome,
}) => {
  const orderedSlides = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
  const [currentIndex, setCurrentIndex] = useState(
    Math.min(Math.max(0, initialSlideIndex), Math.max(0, orderedSlides.length - 1)),
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [piOpen, setPiOpen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const hideTimerRef = useRef<number | null>(null);

  // Touch & pointer gesture refs
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);
  const didGestureMoveRef = useRef(false);

  const currentSlide = orderedSlides[currentIndex] ?? null;
  const slideUrl = useBlobUrl(currentSlide?.imageBlob);

  // Preload immediate next slide for zero-lag tablet transitions (keeps memory footprint minimal)
  const nextSlide = orderedSlides[currentIndex + 1] ?? null;
  const nextSlideUrl = useBlobUrl(nextSlide?.imageBlob);

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const goNext = useCallback(() => {
    setCurrentIndex((idx) => {
      if (idx < orderedSlides.length - 1) {
        resetZoom();
        return idx + 1;
      }
      return idx;
    });
  }, [orderedSlides.length, resetZoom]);

  const goPrev = useCallback(() => {
    setCurrentIndex((idx) => {
      if (idx > 0) {
        resetZoom();
        return idx - 1;
      }
      return idx;
    });
  }, [resetZoom]);

  const jumpTo = useCallback(
    (idx: number) => {
      if (idx >= 0 && idx < orderedSlides.length) {
        setCurrentIndex(idx);
        resetZoom();
      }
    },
    [orderedSlides.length, resetZoom],
  );

  // Auto-hide controls after 3.5 seconds of inactivity when unzoomed
  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3500);
  }, []);

  useEffect(() => {
    scheduleAutoHide();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [scheduleAutoHide]);

  // Attempt native fullscreen entry where allowed by browser policy
  useEffect(() => {
    const el = stageRef.current;
    if (el && el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {
        // Fallback gracefully to fixed full-viewport mode inside embedded iframes
      });
    }
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Track subtle elapsed presentation time (in seconds) for call duration awareness
  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formatElapsed = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (piOpen) {
        if (e.key === 'Escape') setPiOpen(false);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'Home') {
        e.preventDefault();
        jumpTo(0);
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))));
      } else if (e.key === '-') {
        setScale((s) => {
          const next = Math.max(1, Number((s - 0.5).toFixed(2)));
          if (next === 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        resetZoom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, jumpTo, onExit, piOpen, resetZoom]);

  const toggleNativeFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  // Handle single-tap (toggle HUD) vs double-tap (reset zoom or toggle 2x zoom)
  const handleStageTap = () => {
    const now = Date.now();
    if (now - lastTapTimeRef.current < 300) {
      lastTapTimeRef.current = 0;
      if (scale > 1.05) {
        resetZoom();
      } else {
        setScale(2);
        setOffset({ x: 0, y: 0 });
      }
      return;
    }
    lastTapTimeRef.current = now;
    setControlsVisible((prev) => {
      const next = !prev;
      if (next) scheduleAutoHide();
      return next;
    });
  };

  const getTouchDistance = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    didGestureMoveRef.current = false;
    if (e.touches.length === 2) {
      pinchRef.current = {
        startDist: getTouchDistance(e.touches[0], e.touches[1]),
        startScale: scale,
      };
      touchStartRef.current = null;
      panStartRef.current = null;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      if (scale > 1.05) {
        panStartRef.current = {
          x: t.clientX,
          y: t.clientY,
          origX: offset.x,
          origY: offset.y,
        };
      } else {
        touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      didGestureMoveRef.current = true;
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / Math.max(10, pinchRef.current.startDist);
      const nextScale = Math.min(4, Math.max(1, pinchRef.current.startScale * ratio));
      setScale(nextScale);
      if (nextScale <= 1.02) {
        setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (e.touches.length === 1 && panStartRef.current && scale > 1.05) {
      const t = e.touches[0];
      const dx = t.clientX - panStartRef.current.x;
      const dy = t.clientY - panStartRef.current.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        didGestureMoveRef.current = true;
      }
      setOffset({
        x: panStartRef.current.origX + dx,
        y: panStartRef.current.origY + dy,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pinchRef.current && e.touches.length < 2) {
      pinchRef.current = null;
      return;
    }
    if (panStartRef.current) {
      panStartRef.current = null;
      return;
    }
    if (touchStartRef.current && e.changedTouches.length === 1) {
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartRef.current.x;
      const dy = t.clientY - touchStartRef.current.y;
      touchStartRef.current = null;

      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        didGestureMoveRef.current = true;
        if (dx < 0) goNext();
        else goPrev();
      }
    }
  };

  // Mouse drag pan when zoomed, or horizontal drag swipe on desktop/tablet mouse
  const mouseDownRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    didGestureMoveRef.current = false;
    mouseDownRef.current = { x: e.clientX, y: e.clientY, origX: offset.x, origY: offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!mouseDownRef.current) return;
    const dx = e.clientX - mouseDownRef.current.x;
    const dy = e.clientY - mouseDownRef.current.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      didGestureMoveRef.current = true;
    }
    if (scale > 1.05) {
      setOffset({
        x: mouseDownRef.current.origX + dx,
        y: mouseDownRef.current.origY + dy,
      });
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (!mouseDownRef.current) return;
    const dx = e.clientX - mouseDownRef.current.x;
    const dy = e.clientY - mouseDownRef.current.y;
    mouseDownRef.current = null;

    if (scale <= 1.05 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setScale((prev) => {
        const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
        if (next === 1) setOffset({ x: 0, y: 0 });
        return next;
      });
    }
  };

  if (!currentSlide) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b1215] p-8 text-white">
        <p className="font-display text-xl font-bold">No slides assigned to {product.name}</p>
        <p className="mt-2 text-sm text-slate-300">
          Open Admin Library to import JPG, PNG, WEBP, PDF, or PPTX files for this product.
        </p>
        <button
          type="button"
          onClick={onExit}
          className="mt-6 min-h-[48px] rounded-lg bg-[#0d9488] px-6 text-sm font-semibold text-white hover:bg-[#006a61]"
        >
          Return to Product
        </button>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col bg-[#0b1215] select-none overflow-hidden"
      onWheel={handleWheel}
    >
      {/* Subtle Elapsed Time Tracker — persists quietly in full-screen mode even when HUD hides */}
      {isFullscreen && !controlsVisible && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setElapsedSeconds(0);
          }}
          title="Elapsed presentation duration (tap to reset)"
          aria-label={`Elapsed presentation time ${formatElapsed(elapsedSeconds)}. Tap to reset timer.`}
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-20 inline-flex items-center gap-1.5 rounded-lg bg-black/45 px-2.5 py-1.5 font-mono text-xs font-medium text-white/75 backdrop-blur-sm border border-white/10 transition-opacity hover:text-white hover:bg-black/65 tabular-nums"
        >
          <Clock className="h-3 w-3 text-[#86f2e4]/80" aria-hidden="true" />
          <span>{formatElapsed(elapsedSeconds)}</span>
        </button>
      )}
      {/* Hidden preloader for next slide */}
      {nextSlideUrl && (
        <img
          src={nextSlideUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none fixed h-0 w-0 opacity-0"
        />
      )}

      {/* Presentation Canvas — Perfect Aspect Ratio Fit with Letterboxing (NEVER stretches or crops) */}
      <div
        className={`relative flex flex-1 items-center justify-center overflow-hidden touch-none ${
          scale > 1.05 ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onClick={() => {
          if (!didGestureMoveRef.current) {
            handleStageTap();
          }
        }}
      >
        {slideUrl ? (
          <img
            src={slideUrl}
            alt={`${product.name} — ${currentSlide.title}`}
            draggable={false}
            referrerPolicy="no-referrer"
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
              transition: pinchRef.current || panStartRef.current || mouseDownRef.current
                ? 'none'
                : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="h-full w-full object-contain will-change-transform"
          />
        ) : (
          <div className="text-sm text-slate-400">Loading local slide…</div>
        )}

        {/* Quiet Edge Touch Arrows (only visible when HUD is revealed) */}
        {controlsVisible && currentIndex > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
              scheduleAutoHide();
            }}
            aria-label="Previous slide"
            className="absolute left-4 top-1/2 -translate-y-1/2 flex h-14 w-14 items-center justify-center rounded-xl bg-[#003527]/80 text-white border border-white/15 transition-colors hover:bg-[#064e3b]"
          >
            <ChevronLeft className="h-7 w-7" />
          </button>
        )}

        {controlsVisible && currentIndex < orderedSlides.length - 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
              scheduleAutoHide();
            }}
            aria-label="Next slide"
            className="absolute right-4 top-1/2 -translate-y-1/2 flex h-14 w-14 items-center justify-center rounded-xl bg-[#003527]/80 text-white border border-white/15 transition-colors hover:bg-[#064e3b]"
          >
            <ChevronRight className="h-7 w-7" />
          </button>
        )}
      </div>

      {/* Top Auto-Hiding Presentation Header */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className={`mx-auto flex max-w-[1600px] items-center justify-between gap-2 sm:gap-4 ${
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-1.5 sm:gap-2 rounded-lg bg-white/12 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white border border-white/15 hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              Exit
            </button>
            <div className="min-w-0">
              <p className="truncate font-display text-sm sm:text-base font-bold text-white">
                {product.name}
              </p>
              <p className="truncate text-[11px] sm:text-xs text-slate-300">
                {currentSlide.title} · {SOURCE_LABELS[currentSlide.sourceType]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setElapsedSeconds(0);
                scheduleAutoHide();
              }}
              title="Elapsed presentation duration (tap to reset)"
              aria-label={`Elapsed time ${formatElapsed(elapsedSeconds)}. Tap to reset.`}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-white/10 px-2.5 font-mono text-xs text-slate-200 border border-white/10 hover:bg-white/20 tabular-nums"
            >
              <Clock className="h-3.5 w-3.5 text-[#86f2e4]" aria-hidden="true" />
              <span>{formatElapsed(elapsedSeconds)}</span>
            </button>
            <span className="hidden sm:inline font-mono text-xs text-slate-200 tabular-nums px-1.5">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                setScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))));
                if (scale - 0.5 <= 1) setOffset({ x: 0, y: 0 });
                scheduleAutoHide();
              }}
              disabled={scale <= 1}
              aria-label="Zoom out"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/12 text-white border border-white/15 hover:bg-white/20 disabled:opacity-40"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))));
                scheduleAutoHide();
              }}
              disabled={scale >= 4}
              aria-label="Zoom in"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/12 text-white border border-white/15 hover:bg-white/20 disabled:opacity-40"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {scale > 1.02 && (
              <button
                type="button"
                onClick={() => {
                  resetZoom();
                  scheduleAutoHide();
                }}
                aria-label="Reset zoom"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#c59b27] px-3 text-xs font-bold text-[#191c1e] hover:bg-[#d8ac38]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={toggleNativeFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/12 text-white border border-white/15 hover:bg-white/20"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Thumb-Zone Presentation Controls (Tablet Portrait & Landscape Optimized) */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 sm:px-6 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className={`mx-auto flex max-w-[1600px] items-center justify-between gap-2 sm:gap-4 ${
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {/* Left Thumb Zone: Home & Prescribing Info */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onHome}
              aria-label="Return home"
              className="inline-flex min-h-[46px] items-center gap-1.5 rounded-lg bg-white/12 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white border border-white/15 hover:bg-white/20 whitespace-nowrap"
            >
              <Home className="h-4 w-4" />
              <span className="hidden md:inline">Home</span>
            </button>
            <button
              type="button"
              onClick={() => setPiOpen(true)}
              aria-label="Open Prescribing Info"
              className="inline-flex min-h-[46px] items-center gap-1.5 rounded-lg border border-[#0d9488] bg-[#003527]/90 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white hover:bg-[#064e3b] whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-[#86f2e4]" />
              <span className="hidden sm:inline">PI</span>
              <span className="hidden lg:inline">· Prescribing Info</span>
            </button>
          </div>

          {/* Center Sequence Progress & Direct Slide Scrubber */}
          <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 max-w-xl">
            <div className="flex items-center gap-2 text-xs text-slate-200 tabular-nums">
              <span className="font-mono font-semibold">
                {String(currentIndex + 1).padStart(2, '0')} / {String(orderedSlides.length).padStart(2, '0')}
              </span>
              <span className="hidden lg:inline" aria-hidden="true">·</span>
              <span className="hidden lg:inline truncate max-w-[260px] text-slate-300">
                Swipe to navigate · Pinch to zoom · Double-tap to reset
              </span>
            </div>
            <div className="flex w-full items-center gap-1">
              {orderedSlides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    jumpTo(idx);
                    scheduleAutoHide();
                  }}
                  title={`${idx + 1}. ${s.title}`}
                  aria-label={`Go to slide ${idx + 1}: ${s.title}`}
                  className={`h-2.5 flex-1 rounded-full transition-colors ${
                    idx === currentIndex
                      ? 'bg-[#0d9488]'
                      : idx < currentIndex
                        ? 'bg-white/55 hover:bg-white/80'
                        : 'bg-white/25 hover:bg-white/45'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Right Thumb Zone: Previous & Next */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                goPrev();
                scheduleAutoHide();
              }}
              disabled={currentIndex === 0}
              aria-label="Previous slide"
              className="inline-flex min-h-[46px] items-center gap-1 rounded-lg bg-white/15 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white border border-white/15 hover:bg-white/25 disabled:opacity-35 whitespace-nowrap"
            >
              <ChevronLeft className="h-5 w-5" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <button
              type="button"
              onClick={() => {
                goNext();
                scheduleAutoHide();
              }}
              disabled={currentIndex >= orderedSlides.length - 1}
              aria-label="Next slide"
              className="inline-flex min-h-[46px] items-center gap-1 rounded-lg bg-[#0d9488] px-3.5 sm:px-5 text-xs sm:text-sm font-semibold text-white hover:bg-[#006a61] disabled:opacity-35 whitespace-nowrap"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Prescribing Information Bottom Drawer */}
      <PrescribingInfoDrawer
        product={product}
        isOpen={piOpen}
        onClose={() => setPiOpen(false)}
      />
    </div>
  );
};
