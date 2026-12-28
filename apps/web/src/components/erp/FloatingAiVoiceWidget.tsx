import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import type { SessionUser } from '../../lib/api';
import { ErpVoiceAssistantPanel } from './ErpVoiceAssistantPanel';

interface OrbOffset {
  right: number;
  bottom: number;
}

const DEFAULT_OFFSET: OrbOffset = { right: 24, bottom: 24 };
const ORB_SIZE = 62;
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

function NeuralVoiceOrbIcon({
  recording,
  loading,
  speaking,
  open,
}: {
  recording: boolean;
  loading: boolean;
  speaking: boolean;
  open: boolean;
}) {
  if (open) {
    return <ChevronDown className="w-6 h-6 text-white drop-shadow-sm transition-transform duration-200" />;
  }

  return (
    <div className="relative flex items-center justify-center w-8 h-8">
      {/* Live voice equalizer bars inside the orb */}
      <div className="flex items-center justify-center gap-[3px] h-6">
        {[
          { h: 10, delay: '0ms', dur: recording ? '0.45s' : speaking ? '0.6s' : '1.35s' },
          { h: 18, delay: '140ms', dur: recording ? '0.38s' : speaking ? '0.52s' : '1.15s' },
          { h: 24, delay: '260ms', dur: recording ? '0.42s' : speaking ? '0.55s' : '1.05s' },
          { h: 16, delay: '120ms', dur: recording ? '0.36s' : speaking ? '0.58s' : '1.25s' },
          { h: 10, delay: '220ms', dur: recording ? '0.48s' : speaking ? '0.64s' : '1.4s' },
        ].map((bar, idx) => (
          <span
            key={idx}
            className={`w-[3px] rounded-full jps-orb-bar transition-colors ${
              recording
                ? 'bg-gradient-to-t from-amber-200 via-white to-rose-100'
                : loading
                ? 'bg-gradient-to-t from-cyan-200 via-white to-indigo-100'
                : 'bg-gradient-to-t from-cyan-300 via-white to-fuchsia-200'
            }`}
            style={{
              height: `${bar.h}px`,
              animationDelay: bar.delay,
              animationDuration: bar.dur,
            }}
          />
        ))}
      </div>

      {/* Tiny sparkling neural star crest */}
      <svg
        viewBox="0 0 16 16"
        className="w-3.5 h-3.5 absolute -top-1.5 -right-2 text-amber-200 drop-shadow-[0_0_6px_rgba(253,230,138,0.9)]"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M8 0.5L9.55 6.45L15.5 8L9.55 9.55L8 15.5L6.45 9.55L0.5 8L6.45 6.45L8 0.5Z" />
      </svg>
    </div>
  );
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
        } max-sm:fixed max-sm:left-3 max-sm:right-3 max-sm:bottom-[86px] max-sm:top-auto max-sm:w-auto rounded-2xl shadow-[0_24px_70px_-14px_rgba(30,27,75,0.45)] ring-1 ring-indigo-200/80 bg-white overflow-hidden`}
      >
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
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/25 text-white cursor-pointer"
                title="Minimize AI Assistant (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          }
        />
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
          className={`relative w-[62px] h-[62px] rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-400/50 touch-none ${
            !open && !isDragging ? 'jps-orb-float' : ''
          }`}
        >
          {/* Outer breathing sonar aura ring */}
          {!open && (
            <>
              <span
                className={`absolute inset-0 rounded-full pointer-events-none ${
                  voiceState.recording
                    ? 'bg-rose-500/40 jps-orb-ripple-fast'
                    : voiceState.loading || voiceState.speaking
                    ? 'bg-cyan-400/40 jps-orb-ripple-fast'
                    : 'bg-indigo-500/35 jps-orb-ripple'
                }`}
              />
              <span
                className="absolute inset-0 rounded-full pointer-events-none bg-violet-500/25 jps-orb-ripple"
                style={{ animationDelay: '1.2s' }}
              />
            </>
          )}

          {/* Rotating luminous conic aurora ring */}
          <span
            className={`absolute -inset-[2px] rounded-full p-[2.5px] pointer-events-none shadow-[0_10px_30px_-4px_rgba(79,70,229,0.65)] ${
              voiceState.recording
                ? 'jps-orb-spin-fast'
                : voiceState.loading || voiceState.speaking
                ? 'jps-orb-spin-fast'
                : 'jps-orb-spin'
            }`}
            style={{
              background: voiceState.recording
                ? 'conic-gradient(from 0deg, #f43f5e, #fb923c, #fde047, #ec4899, #f43f5e)'
                : 'conic-gradient(from 0deg, #6366f1, #a855f7, #06b6d4, #38bdf8, #ec4899, #6366f1)',
            }}
          />

          {/* Obsidian-Sapphire Glass Core */}
          <span
            className={`relative w-[56px] h-[56px] rounded-full flex items-center justify-center shadow-inner overflow-hidden transition-transform duration-200 group-hover:scale-[1.04] ${
              voiceState.recording
                ? 'bg-gradient-to-br from-rose-600 via-orange-600 to-amber-500'
                : open
                ? 'bg-gradient-to-br from-slate-900 via-indigo-900 to-violet-900'
                : 'bg-[radial-gradient(circle_at_30%_25%,rgba(129,140,248,0.95),rgba(79,70,229,0.96)_38%,rgba(15,23,42,0.98)_100%)]'
            }`}
          >
            {/* Top glass specular highlight */}
            <span className="pointer-events-none absolute -top-2 left-2 w-10 h-6 rounded-full bg-white/25 blur-[6px]" />

            <NeuralVoiceOrbIcon
              recording={voiceState.recording}
              loading={voiceState.loading}
              speaking={voiceState.speaking}
              open={open}
            />
          </span>

          {/* Orbiting neural satellite node */}
          {!open && (
            <span
              className="pointer-events-none absolute w-2.5 h-2.5 rounded-full bg-cyan-300 shadow-[0_0_10px_2px_rgba(34,211,238,0.95)] ring-1 ring-white/80 jps-orb-orbit"
              aria-hidden="true"
            />
          )}

          {/* Tiny live online status dot */}
          {!open && (
            <span
              className={`absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-white shadow-sm ${
                voiceState.recording
                  ? 'bg-rose-500'
                  : voiceState.loading
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
              aria-hidden="true"
            />
          )}
        </button>
      </div>
    </div>
  );
}
