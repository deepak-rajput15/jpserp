import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  RotateCcw,
  Search,
} from 'lucide-react';

export const ERP_CONTROL_BASE_CLS =
  'rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 shadow-2xs transition-all hover:border-slate-300 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500';

export const ERP_CONTROL_CLS = `w-full h-10 px-3 text-sm ${ERP_CONTROL_BASE_CLS}`;

export function erpControlClass(uiSize: 'md' | 'sm' | 'xs' = 'md'): string {
  if (uiSize === 'xs') return `h-7 px-2 text-xs font-medium ${ERP_CONTROL_BASE_CLS}`;
  if (uiSize === 'sm') return `h-8 px-2.5 text-xs font-medium ${ERP_CONTROL_BASE_CLS}`;
  return ERP_CONTROL_CLS;
}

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
      className={`shrink-0 px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm font-medium ${
        banner.type === 'ok'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : 'bg-red-50 border-red-200 text-red-800'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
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
  rightAction,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  rightAction?: React.ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">{title}</h2>
            {badge && (
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-700">
                {badge}
              </span>
            )}
          </div>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {rightAction}
      </div>
      <form onSubmit={onSubmit} className="divide-y divide-slate-100">
        {children}
      </form>
    </div>
  );
}

export function ErpFormSection({
  step,
  title,
  subtitle,
  rightSlot,
  tinted = false,
  children,
}: {
  step: number | string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  tinted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`p-5 sm:p-6 space-y-4 ${tinted ? 'bg-slate-50/50' : 'bg-white'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
            {step}
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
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
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
        {hint && <span className="text-[11px] text-slate-400 truncate max-w-[180px]">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function ErpInput({
  unit,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { unit?: string }) {
  return (
    <div className="relative">
      <input
        {...props}
        className={`${ERP_CONTROL_CLS} ${unit ? 'pr-14' : ''} ${className}`}
      />
      {unit && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-500">
          {unit}
        </span>
      )}
    </div>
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
}: {
  options: SearchOption[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  required?: boolean;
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
      {/* Hidden native input for HTML required form validation */}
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
        className={`${ERP_CONTROL_CLS} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${selected ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[260px] rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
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
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs hover:bg-indigo-50/70 ${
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
}: {
  onReset?: () => void;
  submitLabel: string;
  submitting?: boolean;
  submitColor?: 'indigo' | 'emerald' | 'amber' | 'sky';
  leftNote?: string;
}) {
  const btnCls =
    submitColor === 'emerald'
      ? 'bg-emerald-600 hover:bg-emerald-700'
      : submitColor === 'amber'
        ? 'bg-amber-600 hover:bg-amber-700'
        : submitColor === 'sky'
          ? 'bg-sky-600 hover:bg-sky-700'
          : 'bg-indigo-600 hover:bg-indigo-700';

  return (
    <div className="px-6 py-4 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
        {leftNote && <span className="text-xs text-slate-500">{leftNote}</span>}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className={`h-10 px-6 rounded-lg text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 ${btnCls}`}
      >
        {submitting ? 'Processing...' : submitLabel}
      </button>
    </div>
  );
}
