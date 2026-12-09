import React, { useEffect, useState } from 'react';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-5 h-5 text-[9px]',
  sm: 'w-7 h-7 text-[10px]',
  md: 'w-9 h-9 text-xs',
  lg: 'w-12 h-12 text-sm',
  xl: 'w-24 h-24 text-2xl',
};

const PALETTES = [
  'from-indigo-500 to-violet-600 text-white',
  'from-sky-500 to-blue-600 text-white',
  'from-emerald-500 to-teal-600 text-white',
  'from-amber-500 to-orange-600 text-white',
  'from-rose-500 to-pink-600 text-white',
  'from-purple-500 to-fuchsia-600 text-white',
];

function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getPalette(name?: string | null): string {
  const clean = (name || 'User').trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export interface UserAvatarProps {
  name?: string | null;
  avatarUrl?: string | null;
  size?: AvatarSize;
  className?: string;
  title?: string;
  onClick?: () => void;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  avatarUrl,
  size = 'sm',
  className = '',
  title,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const trimmedUrl = avatarUrl?.trim() || '';
  const showImage = Boolean(trimmedUrl) && !imgFailed;
  const sizeCls = SIZE_CLASSES[size];
  const paletteCls = getPalette(name);
  const label = title || name || 'Staff Member';

  const content = showImage ? (
    <img
      src={trimmedUrl}
      alt={label}
      onError={() => setImgFailed(true)}
      className="w-full h-full object-cover"
    />
  ) : (
    <span className="font-bold tracking-tight select-none leading-none">
      {getInitials(name)}
    </span>
  );

  const baseCls = `shrink-0 inline-flex items-center justify-center rounded-full overflow-hidden ring-1 ring-black/10 ${sizeCls} ${
    showImage ? 'bg-slate-100' : `bg-gradient-to-br ${paletteCls}`
  } ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={label}
        className={`${baseCls} hover:ring-2 hover:ring-indigo-400 transition-all cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <span title={label} className={baseCls}>
      {content}
    </span>
  );
};
