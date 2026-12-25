import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileSearch,
  GitMerge,
  Loader2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';

export type AiPipelineStageKey = 'UPLOAD' | 'NORMALIZE' | 'AI_VISION' | 'MATCHING' | 'AUDIT';

export interface AiPipelineStepState {
  status: 'pending' | 'active' | 'done';
  detail: string;
  durationMs?: number;
}

export const AI_VENDOR_PIPELINE_STAGES: ReadonlyArray<{
  id: AiPipelineStageKey;
  title: string;
  defaultDetail: string;
}> = [
  {
    id: 'UPLOAD',
    title: '1. File Upload & Payload Check',
    defaultDetail: 'Encoding invoice PDF / photo & sending to JPS ERP',
  },
  {
    id: 'NORMALIZE',
    title: '2. Image / PDF Preparation',
    defaultDetail: 'Converting HEIC -> JPEG or triaging PDF core pages',
  },
  {
    id: 'AI_VISION',
    title: '3. Gemini 2.5 Flash AI Reading',
    defaultDetail: 'Reading Seller GSTIN, Mfd Brand, Gate Stamp & line items',
  },
  {
    id: 'MATCHING',
    title: '4. Vendor, Alias & Open PO Match',
    defaultDetail: 'Matching RM aliases, PO items & checking duplicate bills',
  },
  {
    id: 'AUDIT',
    title: '5. GST Math Audit & Form Sync',
    defaultDetail: 'Auditing taxable/GST/freight totals & logging AI usage',
  },
];

function StageIcon({ id, status }: { id: AiPipelineStageKey; status: AiPipelineStepState['status'] }) {
  if (status === 'done') {
    return (
      <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" />
      </div>
    );
  }
  if (status === 'active') {
    return (
      <div className="w-6 h-6 rounded-full bg-indigo-600 text-white shadow-xs flex items-center justify-center shrink-0">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      </div>
    );
  }
  const Icon =
    id === 'UPLOAD'
      ? UploadCloud
      : id === 'NORMALIZE'
        ? FileSearch
        : id === 'AI_VISION'
          ? Cpu
          : id === 'MATCHING'
            ? GitMerge
            : ShieldCheck;
  return (
    <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-400 border border-slate-200 flex items-center justify-center shrink-0">
      <Icon className="w-3.5 h-3.5" />
    </div>
  );
}

export function AiExtractionProgressStepper({
  fileName,
  fileSizeBytes,
  startedAtMs,
  activeStage,
  steps,
}: {
  fileName: string;
  fileSizeBytes: number;
  startedAtMs: number;
  activeStage: AiPipelineStageKey;
  steps: Record<AiPipelineStageKey, AiPipelineStepState>;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const update = () => setElapsedSec(Math.max(0, (Date.now() - startedAtMs) / 1000));
    update();
    const t = setInterval(update, 200);
    return () => clearInterval(t);
  }, [startedAtMs]);

  const doneCount = AI_VENDOR_PIPELINE_STAGES.filter((s) => steps[s.id]?.status === 'done').length;
  const activeIdx = AI_VENDOR_PIPELINE_STAGES.findIndex((s) => s.id === activeStage);
  const progressPct = Math.min(96, Math.max(8, Math.round(((doneCount + (activeIdx >= 0 ? 0.55 : 0)) / AI_VENDOR_PIPELINE_STAGES.length) * 100)));
  const activeMeta = AI_VENDOR_PIPELINE_STAGES.find((s) => s.id === activeStage);

  return (
    <div className="bg-white rounded-2xl border border-emerald-200/90 p-4 sm:p-5 w-full max-w-md shadow-lg space-y-3.5 text-left">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Sparkles className="w-4 h-4 animate-pulse" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
              AI Agent Processing Bill...
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {fileName || 'Document'} {fileSizeBytes > 0 ? `• ${(fileSizeBytes / 1024).toFixed(0)} KB` : ''}
            </div>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono text-[11px] font-bold shrink-0">
          {elapsedSec.toFixed(1)}s
        </span>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10.5px] font-semibold">
          <span className="text-indigo-700 truncate pr-2">
            Current: {activeMeta?.title.replace(/^\d+\.\s*/, '') || 'Working'}
          </span>
          <span className="text-slate-500 font-mono">{progressPct}%</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200/70">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Step-by-Step Pipeline */}
      <div className="space-y-1.5">
        {AI_VENDOR_PIPELINE_STAGES.map((stage) => {
          const st = steps[stage.id] || { status: 'pending', detail: stage.defaultDetail };
          const rowCls =
            st.status === 'active'
              ? 'bg-indigo-50/80 border-indigo-200 ring-1 ring-indigo-500/10'
              : st.status === 'done'
                ? 'bg-emerald-50/50 border-emerald-200/70'
                : 'bg-slate-50/60 border-slate-200/60 opacity-65';

          return (
            <div key={stage.id} className={`rounded-xl border px-2.5 py-2 flex items-start gap-2.5 transition-all ${rowCls}`}>
              <StageIcon id={stage.id} status={st.status} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold truncate ${
                      st.status === 'active'
                        ? 'text-indigo-950'
                        : st.status === 'done'
                          ? 'text-emerald-900'
                          : 'text-slate-600'
                    }`}
                  >
                    {stage.title}
                  </span>
                  {st.durationMs != null && st.status === 'done' && (
                    <span className="text-[10px] font-mono text-emerald-700 shrink-0">
                      {(st.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  {st.status === 'active' && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 shrink-0">
                      Running
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug break-words mt-0.5">
                  {st.detail || stage.defaultDetail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
