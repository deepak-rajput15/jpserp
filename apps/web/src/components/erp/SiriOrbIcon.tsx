import { useId } from 'react';

export interface SiriOrbIconProps {
  size?: number;
  recording?: boolean;
  loading?: boolean;
  speaking?: boolean;
  className?: string;
}

/**
 * Clean, minimal smoked-glass AI orb inspired by the modern macOS Siri horizon glow
 * (single silky luminous light band with soft sky-blue/violet top aura and warm peach/amber bottom bloom).
 * No tangled lines — crisp, calm, and legible from 20px up to 64px.
 */
export function SiriOrbIcon({
  size = 60,
  recording = false,
  loading = false,
  speaking = false,
  className = '',
}: SiriOrbIconProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `siri-clip-${uid}`;
  const blurLgId = `siri-blur-lg-${uid}`;
  const blurMdId = `siri-blur-md-${uid}`;
  const blurSmId = `siri-blur-sm-${uid}`;
  const baseId = `siri-base-${uid}`;
  const topAuraId = `siri-top-${uid}`;
  const botAuraId = `siri-bot-${uid}`;
  const beamId = `siri-beam-${uid}`;
  const sheenId = `siri-sheen-${uid}`;
  const rimId = `siri-rim-${uid}`;

  const active = recording || loading || speaking;
  const speedClass = recording ? 'jps-siri-fast' : active ? 'jps-siri-active' : '';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="60" cy="60" r="55" />
        </clipPath>

        <filter id={blurLgId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="11" />
        </filter>

        <filter id={blurMdId} x="-45%" y="-45%" width="190%" height="190%">
          <feGaussianBlur stdDeviation="5.5" />
        </filter>

        <filter id={blurSmId} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>

        {/* Deep smoked-slate crystal sphere body */}
        <radialGradient id={baseId} cx="50%" cy="50%" r="54%">
          <stop offset="0%" stopColor={recording ? '#281320' : '#1b2233'} />
          <stop offset="56%" stopColor={recording ? '#1b0d17' : '#111622'} />
          <stop offset="86%" stopColor="#090c14" />
          <stop offset="100%" stopColor="#273146" />
        </radialGradient>

        {/* Upper cool ice-blue / Gemini periwinkle aura */}
        <radialGradient id={topAuraId} cx="50%" cy="42%" r="50%">
          <stop offset="0%" stopColor={recording ? '#fb7185' : '#93c5fd'} stopOpacity="0.92" />
          <stop offset="48%" stopColor={recording ? '#f43f5e' : '#3b82f6'} stopOpacity="0.45" />
          <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
        </radialGradient>

        {/* Lower warm peach-gold / coral glow */}
        <radialGradient id={botAuraId} cx="50%" cy="58%" r="50%">
          <stop offset="0%" stopColor={recording ? '#fde047' : '#fdba74'} stopOpacity="0.72" />
          <stop offset="50%" stopColor={recording ? '#fb923c' : '#c084fc'} stopOpacity="0.32" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>

        {/* Single sleek glowing equatorial light band */}
        <linearGradient id={beamId} x1="4%" y1="50%" x2="96%" y2="50%">
          <stop offset="0%" stopColor={recording ? '#f43f5e' : '#60a5fa'} stopOpacity="0" />
          <stop offset="18%" stopColor={recording ? '#fb923c' : '#60a5fa'} stopOpacity="0.65" />
          <stop offset="42%" stopColor={recording ? '#fef08a' : '#e0f2fe'} stopOpacity="0.95" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="58%" stopColor={recording ? '#fed7aa' : '#fef3c7'} stopOpacity="0.95" />
          <stop offset="82%" stopColor={recording ? '#f43f5e' : '#38bdf8'} stopOpacity="0.65" />
          <stop offset="100%" stopColor={recording ? '#f43f5e' : '#818cf8'} stopOpacity="0" />
        </linearGradient>

        {/* Subtle curved top glass dome reflection */}
        <linearGradient id={sheenId} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.42" />
          <stop offset="48%" stopColor="#ffffff" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        {/* Crisp silver-chrome frosted edge rim */}
        <linearGradient id={rimId} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.72" />
          <stop offset="30%" stopColor="#64748b" stopOpacity="0.28" />
          <stop offset="70%" stopColor="#475569" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#e2e8f0" stopOpacity="0.62" />
        </linearGradient>
      </defs>

      {/* Main smoked glass sphere */}
      <circle cx="60" cy="60" r="55" fill={`url(#${baseId})`} />

      <g clipPath={`url(#${clipId})`}>
        {/* Soft upper sky-blue glow hemisphere */}
        <ellipse
          cx="60"
          cy="48"
          rx="42"
          ry="20"
          fill={`url(#${topAuraId})`}
          filter={`url(#${blurLgId})`}
          className={`jps-siri-breath ${speedClass}`}
        />

        {/* Soft lower warm horizon bounce */}
        <ellipse
          cx="60"
          cy="68"
          rx="38"
          ry="16"
          fill={`url(#${botAuraId})`}
          filter={`url(#${blurLgId})`}
          className={`jps-siri-breath-alt ${speedClass}`}
        />

        {/* Soft wide equatorial aurora ribbon (no sharp lines) */}
        <g className={`jps-siri-beam ${speedClass}`} style={{ mixBlendMode: 'screen' }}>
          <ellipse
            cx="60"
            cy="59"
            rx="56"
            ry="7.5"
            fill={`url(#${beamId})`}
            opacity="0.82"
            filter={`url(#${blurMdId})`}
          />
          <ellipse
            cx="60"
            cy="59"
            rx="46"
            ry="2.6"
            fill={`url(#${beamId})`}
            opacity="0.96"
            filter={`url(#${blurSmId})`}
          />
          {/* Tiny radiant pure-white center gleam */}
          <ellipse
            cx="60"
            cy="59"
            rx="16"
            ry="2"
            fill="#ffffff"
            opacity="0.95"
            filter={`url(#${blurSmId})`}
          />
        </g>

        {/* Soft inner top & bottom glass reflections */}
        <ellipse cx="60" cy="21" rx="34" ry="14" fill={`url(#${sheenId})`} />
        <ellipse cx="60" cy="109" rx="30" ry="7" fill="#e2e8f0" opacity="0.22" filter={`url(#${blurMdId})`} />
      </g>

      {/* Polished subtle metallic glass rim */}
      <circle cx="60" cy="60" r="54.2" stroke={`url(#${rimId})`} strokeWidth="1.6" fill="none" />
    </svg>
  );
}
