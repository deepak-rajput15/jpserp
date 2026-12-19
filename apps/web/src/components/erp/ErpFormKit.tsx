import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';

export const ERP_CONTROL_BASE_CLS =
  'rounded-xl border border-slate-200/90 bg-slate-50/40 text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:border-slate-300 hover:bg-white focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/12 focus:outline-none disabled:bg-slate-100/80 disabled:text-slate-500 disabled:hover:border-slate-200/90 read-only:bg-slate-100/70 read-only:text-slate-600';

export const ERP_CONTROL_CLS = `w-full h-10 px-3.5 text-sm ${ERP_CONTROL_BASE_CLS}`;

export function erpControlClass(uiSize: 'md' | 'sm' | 'xs' = 'md'): string {
  if (uiSize === 'xs') return `h-7 px-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 shadow-2xs transition-all hover:border-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none`;
  if (uiSize === 'sm') return `h-8 px-2.5 text-xs font-medium ${ERP_CONTROL_BASE_CLS}`;
  return ERP_CONTROL_CLS;
}

const SUBMIT_BTN_CLS: Record<'indigo' | 'emerald' | 'amber' | 'sky', string> = {
  indigo:
    'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 shadow-sm shadow-indigo-500/20',
  emerald:
    'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-500/20',
  amber:
    'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 shadow-sm shadow-amber-500/20',
  sky: 'bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-700 hover:to-blue-700 shadow-sm shadow-sky-500/20',
};

const MODAL_MAX_WIDTH: Record<'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl', string> = {
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
};

export function ErpBanner({
  banner,
  action,
}: {
  banner: { type: 'ok' | 'err'; text: string } | null;
  action?: React.ReactNode;
}) {
  if (!banner) return null;
  return (
    <div
      className={`shrink-0 px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm font-medium shadow-2xs ${
        banner.type === 'ok'
          ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
          : 'bg-red-50/90 border-red-200 text-red-800'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {banner.type === 'ok' ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
        )}
        <span className="truncate">{banner.text}</span>
      </div>
      {action}
    </div>
  );
}

export function ErpFormShell({
  title,
  subtitle,
  badge,
  icon,
  rightAction,
  compact = false,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: React.ReactNode;
  rightAction?: React.ReactNode;
  compact?: boolean;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 ring-1 ring-slate-900/5 shadow-[0_12px_36px_-14px_rgba(15,23,42,0.12)] overflow-hidden">
      <div className="h-1 bg-gradient-to-r from-indigo-600 via-violet-500 to-sky-500" />
      <div
        className={`${
          compact ? 'px-4 sm:px-5 py-2' : 'px-6 py-4'
        } bg-gradient-to-r from-slate-50/95 via-white to-indigo-50/35 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shrink-0">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">{title}</h2>
              {badge && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-[11px] font-semibold text-indigo-700">
                  {badge}
                </span>
              )}
            </div>
            {subtitle && !compact && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {rightAction || (compact && subtitle ? <span className="text-[11px] text-slate-500 hidden md:inline">{subtitle}</span> : null)}
      </div>
      <form onSubmit={onSubmit} className="divide-y divide-slate-100">
        {children}
      </form>
    </div>
  );
}

export function ErpFormModal({
  title,
  subtitle,
  badge,
  icon,
  maxWidth = '2xl',
  error,
  onClose,
  onSubmit,
  submitLabel,
  submitColor = 'indigo',
  submitting,
  cancelLabel = 'Cancel',
  footerNote,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: React.ReactNode;
  maxWidth?: 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
  error?: string | null;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  submitLabel: string;
  submitColor?: 'indigo' | 'emerald' | 'amber' | 'sky';
  submitting?: boolean;
  cancelLabel?: string;
  footerNote?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[3px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-2xl ${MODAL_MAX_WIDTH[maxWidth]} w-full max-h-[92vh] border border-slate-200/80 ring-1 ring-slate-900/5 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.3)] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-1 shrink-0 bg-gradient-to-r from-indigo-600 via-violet-500 to-sky-500" />
        <div className="px-6 py-4 bg-gradient-to-r from-slate-50/95 via-white to-indigo-50/35 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 tracking-tight">{title}</h3>
                {badge && (
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-[11px] font-semibold text-indigo-700">
                    {badge}
                  </span>
                )}
              </div>
              {subtitle && <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
            {error && (
              <div className="p-4 sm:px-6 bg-white">
                <ErpBanner banner={{ type: 'err', text: error }} />
              </div>
            )}
            {children}
          </div>

          <div className="shrink-0 px-6 py-3.5 bg-gradient-to-r from-slate-50 to-slate-100/60 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">{footerNote || ''}</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
              >
                {cancelLabel}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`h-10 px-5 rounded-xl text-white text-xs sm:text-sm font-semibold transition-all disabled:opacity-50 cursor-pointer ${SUBMIT_BTN_CLS[submitColor]}`}
              >
                {submitting ? 'Saving...' : submitLabel}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ErpFormSection({
  step,
  title,
  subtitle,
  rightSlot,
  tinted = false,
  compact = false,
  children,
}: {
  step: number | string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  tinted?: boolean;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`${compact ? 'px-4 sm:px-5 py-2 space-y-1.5' : 'p-5 sm:p-6 space-y-4'} ${tinted ? 'bg-slate-50/55' : 'bg-white'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`${
              compact ? 'w-5 h-5 text-[11px]' : 'w-6 h-6 text-xs'
            } rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center shrink-0 shadow-xs ring-2 ring-indigo-100`}
          >
            {step}
          </span>
          <div>
            <h3 className={`${compact ? 'text-[13px]' : 'text-sm'} font-bold text-slate-900 tracking-tight`}>{title}</h3>
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {rightSlot}
      </div>
      {children}
    </div>
  );
}

export function ErpField({
  label,
  required,
  hint,
  className = '',
  children,
}: {
  label: string;
  required?: boolean;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        {hint && <span className="text-[11px] text-slate-400 truncate max-w-[200px]">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function ErpInput({
  unit,
  icon,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  unit?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="relative">
      {icon && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 flex items-center">
          {icon}
        </span>
      )}
      <input
        {...props}
        className={`${ERP_CONTROL_CLS} ${icon ? 'pl-9' : ''} ${unit ? 'pr-14' : ''} ${className}`}
      />
      {unit && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-lg bg-slate-100/90 border border-slate-200/80 text-[11px] font-semibold text-slate-600">
          {unit}
        </span>
      )}
    </div>
  );
}

export function ErpTextarea({
  className = '',
  rows = 3,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      {...props}
      className={`w-full px-3.5 py-2.5 text-sm leading-relaxed resize-y ${ERP_CONTROL_BASE_CLS} ${className}`}
    />
  );
}

export function ErpSelect({
  uiSize = 'md',
  wrapperClassName = '',
  className = '',
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  uiSize?: 'md' | 'sm' | 'xs';
  wrapperClassName?: string;
}) {
  const sizeCls =
    uiSize === 'xs'
      ? `${erpControlClass('xs')} pr-7`
      : uiSize === 'sm'
        ? `${erpControlClass('sm')} pr-8`
        : `${ERP_CONTROL_CLS} pr-9`;

  const arrowCls =
    uiSize === 'xs'
      ? 'w-3.5 h-3.5 right-2'
      : uiSize === 'sm'
        ? 'w-3.5 h-3.5 right-2.5'
        : 'w-4 h-4 right-3';

  return (
    <div className={`relative ${uiSize === 'md' ? 'w-full' : 'inline-block'} ${wrapperClassName}`}>
      <select
        {...props}
        className={`${sizeCls} ${uiSize !== 'md' ? 'w-full' : ''} appearance-none cursor-pointer ${className}`}
      >
        {children}
      </select>
      <ChevronDown
        className={`pointer-events-none text-slate-400 absolute top-1/2 -translate-y-1/2 ${arrowCls}`}
      />
    </div>
  );
}

export interface SearchOption {
  value: string;
  label: string;
  sublabel?: string;
}

export function ErpSearchSelect({
  options,
  value,
  onChange,
  placeholder = 'Search & select...',
  required,
  className = '',
}: {
  options: SearchOption[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selected = options.find((o) => o.value === value);
  const qLower = query.trim().toLowerCase();
  const filtered = qLower
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(qLower) ||
          (o.sublabel && o.sublabel.toLowerCase().includes(qLower))
      )
    : options;

  return (
    <div ref={wrapRef} className="relative">
      {required && (
        <input
          tabIndex={-1}
          autoComplete="off"
          value={value}
          onChange={() => {}}
          required
          className="sr-only"
        />
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`${ERP_CONTROL_CLS} flex items-center justify-between gap-2 text-left cursor-pointer ${
          open ? '!bg-white !border-indigo-500 ring-4 ring-indigo-500/12' : ''
        } ${className}`}
      >
        <span className={`truncate ${selected ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-indigo-600' : 'text-slate-400'
          }`}
        />
      </button>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[260px] rounded-xl border border-slate-200/90 bg-white shadow-2xl ring-1 ring-slate-900/5 overflow-hidden">
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/90 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to search..."
              className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <div className="p-3 text-center text-xs text-slate-400">No matches found</div>
            ) : (
              filtered.slice(0, 80).map((opt) => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs hover:bg-indigo-50/70 transition-colors cursor-pointer ${
                      active ? 'bg-indigo-50 text-indigo-900 font-semibold' : 'text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && <div className="text-[11px] text-slate-400 truncate">{opt.sublabel}</div>}
                    </div>
                    {active && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ErpFormFooter({
  onReset,
  submitLabel,
  submitting,
  submitColor = 'indigo',
  leftNote,
  compact = false,
}: {
  onReset?: () => void;
  submitLabel: string;
  submitting?: boolean;
  submitColor?: 'indigo' | 'emerald' | 'amber' | 'sky';
  leftNote?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`${
        compact ? 'px-4 sm:px-5 py-2' : 'px-6 py-4'
      } bg-gradient-to-r from-slate-50 to-slate-100/60 flex flex-wrap items-center justify-between gap-3`}
    >
      <div className="flex items-center gap-3">
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className={`inline-flex items-center gap-1.5 ${
              compact ? 'h-9 px-3.5' : 'h-10 px-4'
            } rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600 shadow-2xs transition-colors cursor-pointer`}
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
        {leftNote && <span className="text-xs text-slate-500">{leftNote}</span>}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className={`${
          compact ? 'h-9 px-5' : 'h-10 px-6'
        } rounded-xl text-white text-sm font-semibold transition-all disabled:opacity-50 cursor-pointer ${SUBMIT_BTN_CLS[submitColor]}`}
      >
        {submitting ? 'Processing...' : submitLabel}
      </button>
    </div>
  );
}
