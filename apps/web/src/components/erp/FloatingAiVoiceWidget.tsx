import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import type { SessionUser } from '../../lib/api';
import { ErpVoiceAssistantPanel } from './ErpVoiceAssistantPanel';
import { SiriOrbIcon } from './SiriOrbIcon';

interface OrbOffset {
  right: number;
  bottom: number;
}

const DEFAULT_OFFSET: OrbOffset = { right: 24, bottom: 24 };
const ORB_SIZE = 66;
const POS_STORAGE_KEY = 'jps_ai_orb_pos';

function clampOffset(offset: OrbOffset): OrbOffset {
  if (typeof window === 'undefined') return offset;
  const maxRight = Math.max(12, window.innerWidth - ORB_SIZE - 12);
  const maxBottom = Math.max(12, window.innerHeight - ORB_SIZE - 12);
  return {
    right: Math.min(maxRight, Math.max(12, Math.round(offset.right))),
    bottom: Math.min(maxBottom, Math.max(12, Math.round(offset.bottom))),
  };
}

export function FloatingAiVoiceWidget({
  user,
  open,
  onOpenChange,
  onNavigateTab,
  currentTab,
}: {
  user: SessionUser;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onNavigateTab: (tab: string) => void;
  currentTab?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [voiceState, setVoiceState] = useState({ recording: false, loading: false, speaking: false });
  const [offset, setOffset] = useState<OrbOffset>(() => {
    if (typeof window === 'undefined') return DEFAULT_OFFSET;
    try {
      const saved = JSON.parse(window.localStorage.getItem(POS_STORAGE_KEY) || 'null') as OrbOffset | null;
      if (saved && Number.isFinite(saved.right) && Number.isFinite(saved.bottom)) {
        return clampOffset(saved);
      }
    } catch {
      // ignore invalid saved state
    }
    return DEFAULT_OFFSET;
  });
  const [isDragging, setIsDragging] = useState(false);
  const latestOffsetRef = useRef<OrbOffset>(offset);
  latestOffsetRef.current = offset;

  const dragRef = useRef<{
    startX: number;
    startY: number;
    startRight: number;
    startBottom: number;
    moved: boolean;
  } | null>(null);

  // Re-clamp on viewport resize so orb never disappears off-screen
  useEffect(() => {
    const handleResize = () => setOffset((cur) => clampOffset(cur));
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Esc minimizes the popup cleanly without discarding conversation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startRight: offset.right,
      startBottom: offset.bottom,
      moved: false,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = d.startX - e.clientX;
    const dy = d.startY - e.clientY;
    if (!d.moved && Math.hypot(dx, dy) > 6) {
      d.moved = true;
      setIsDragging(true);
    }
    if (d.moved) {
      const next = clampOffset({ right: d.startRight + dx, bottom: d.startBottom + dy });
      latestOffsetRef.current = next;
      setOffset(next);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);

    if (d.moved) {
      try {
        window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(latestOffsetRef.current));
      } catch {
        // ignore storage errors
      }
    } else {
      onOpenChange(!open);
    }
  }

  function resetToCorner() {
    setOffset(DEFAULT_OFFSET);
    try {
      window.localStorage.removeItem(POS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  const isMovedFromCorner =
    Math.abs(offset.right - DEFAULT_OFFSET.right) > 4 || Math.abs(offset.bottom - DEFAULT_OFFSET.bottom) > 4;

  // Smart anchor flipping: keep popup fully visible even if user drags orb to left or top half
  const placeOnLeft = typeof window === 'undefined' ? true : offset.right < window.innerWidth / 2;
  const openUpward = typeof window === 'undefined' ? true : offset.bottom < window.innerHeight * 0.62;

  const tooltipLabel = voiceState.recording
    ? 'Listening live... Click to open'
    : voiceState.loading
    ? 'Thinking & fetching live ERP...'
    : voiceState.speaking
    ? 'Speaking reply... Click to open'
    : 'Ask JPS AI · Voice & ERP Copilot';

  return (
    <div
      className="fixed z-50 select-none"
      style={{
        right: `${offset.right}px`,
        bottom: `${offset.bottom}px`,
      }}
    >
      {/* Floating Popup Window (kept mounted so conversation & audio stay live across tabs) */}
      <div
        className={`${open ? 'block jps-popup-in' : 'hidden'} fixed sm:absolute ${
          openUpward ? 'bottom-[74px]' : 'top-[74px]'
        } ${placeOnLeft ? 'right-0' : 'left-0'} ${
          expanded
            ? 'w-[min(740px,calc(100vw-24px))]'
            : 'w-[min(450px,calc(100vw-24px))]'
        } max-sm:fixed max-sm:left-3 max-sm:right-3 max-sm:bottom-[86px] max-sm:top-auto max-sm:w-auto`}
      >
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Close AI Assistant"
          title="Close AI Assistant (Esc)"
          className="absolute -top-3 -right-3 z-20 w-7 h-7 rounded-full bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-600 border border-slate-200 shadow-[0_4px_14px_rgba(15,23,42,0.2)] flex items-center justify-center transition-all hover:scale-105 cursor-pointer"
        >
          <X className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>

        <div className="rounded-2xl shadow-[0_24px_70px_-14px_rgba(30,27,75,0.45)] ring-1 ring-indigo-200/80 bg-white overflow-hidden">
          <ErpVoiceAssistantPanel
            user={user}
            compact={!expanded}
            expanded={expanded}
            currentTab={currentTab}
            onVoiceStateChange={setVoiceState}
            onNavigateTab={(next) => {
              onNavigateTab(next);
              onOpenChange(false);
            }}
            headerActions={
              <div className="flex items-center gap-1 ml-0.5 pl-1 border-l border-white/25">
                {isMovedFromCorner && (
                  <button
                    type="button"
                    onClick={resetToCorner}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/25 text-white cursor-pointer"
                    title="Snap popup back to bottom-right"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded((e) => !e)}
                  className="hidden sm:inline-flex p-1.5 rounded-lg bg-white/10 hover:bg-white/25 text-white cursor-pointer"
                  title={expanded ? 'Compact popup size' : 'Expand popup window'}
                >
                  {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            }
          />
        </div>
      </div>

      {/* Innovative Floating Neural Voice Orb Launcher */}
      <div className="group relative flex items-center justify-end">
        {/* Hover Glass Pill Tooltip (smart side based on orb location) */}
        {!open && !isDragging && (
          <div
            className={`pointer-events-none absolute whitespace-nowrap transition-all duration-200 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/90 backdrop-blur-md text-white text-xs font-semibold shadow-xl ring-1 ring-white/15 ${
              placeOnLeft ? 'right-[72px]' : 'left-[72px]'
            } ${
              voiceState.recording || voiceState.loading || voiceState.speaking
                ? 'opacity-100 translate-x-0'
                : 'opacity-0 translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                voiceState.recording
                  ? 'bg-rose-400 animate-ping'
                  : voiceState.loading
                  ? 'bg-amber-300 animate-pulse'
                  : 'bg-emerald-400'
              }`}
            />
            <span>{tooltipLabel}</span>
          </div>
        )}

        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={resetToCorner}
          aria-label={open ? 'Minimize JPS AI Voice Assistant' : 'Open JPS AI Voice Assistant'}
          title={
            open
              ? 'Minimize AI Assistant (drag to move)'
              : 'Click to open AI Voice Assistant · Drag to reposition'
          }
          className={`relative w-[66px] h-[66px] rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/50 touch-none ${
            !open && !isDragging ? 'jps-orb-float' : ''
          }`}
        >
          {/* Soft ambient Siri chromatic bloom behind the orb */}
          <span
            className={`absolute -inset-2 rounded-full pointer-events-none blur-xl transition-all duration-300 ${
              voiceState.recording
                ? 'opacity-80 scale-110'
                : voiceState.loading || voiceState.speaking
                ? 'opacity-75 scale-105'
                : 'opacity-55 group-hover:opacity-85 group-hover:scale-110'
            }`}
            style={{
              background: voiceState.recording
                ? 'radial-gradient(circle, rgba(244,63,94,0.8) 0%, rgba(251,146,60,0.45) 48%, rgba(0,0,0,0) 75%)'
                : 'radial-gradient(circle, rgba(56,189,248,0.65) 0%, rgba(168,85,247,0.5) 42%, rgba(236,72,153,0.35) 62%, rgba(0,0,0,0) 78%)',
            }}
          />

          {/* Subtle sonar halo ripple when listening / active */}
          {!open && (
            <span
              className={`absolute inset-0 rounded-full pointer-events-none ${
                voiceState.recording
                  ? 'bg-rose-500/35 jps-orb-ripple-fast'
                  : voiceState.loading || voiceState.speaking
                  ? 'bg-cyan-400/30 jps-orb-ripple-fast'
                  : 'bg-sky-400/20 jps-orb-ripple'
              }`}
            />
          )}

          {/* Apple Siri-inspired fluid glass sphere */}
          <span className="relative rounded-full flex items-center justify-center transition-transform duration-200 group-hover:scale-[1.06] shadow-[0_14px_34px_-6px_rgba(15,23,42,0.75)]">
            <SiriOrbIcon
              size={64}
              recording={voiceState.recording}
              loading={voiceState.loading}
              speaking={voiceState.speaking}
            />
            {open && (
              <span className="absolute inset-0 rounded-full bg-slate-950/35 backdrop-blur-[1px] flex items-center justify-center">
                <ChevronDown className="w-6 h-6 text-white drop-shadow-md" />
              </span>
            )}
          </span>

          {/* Minimal live status indicator */}
          {!open && (voiceState.recording || voiceState.loading) && (
            <span
              className={`absolute top-1 right-1 w-3 h-3 rounded-full ring-2 ring-white shadow-sm ${
                voiceState.recording ? 'bg-rose-500 animate-ping' : 'bg-cyan-400 animate-pulse'
              }`}
              aria-hidden="true"
            />
          )}
        </button>
      </div>
    </div>
  );
}
