import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Loader2,
  Mic,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VoiceAssistantVoice } from '@jps/shared';
import { apiFetch, type SessionUser } from '../../lib/api';
import { SiriOrbIcon } from './SiriOrbIcon';

type VoicePersonaOption = VoiceAssistantVoice | 'browser';

const VOICE_PERSONAS: Array<{ id: VoicePersonaOption; label: string; shortLabel: string }> = [
  { id: 'Aoede', label: 'Human Female · Warm (Aoede)', shortLabel: 'Aoede (Female)' },
  { id: 'Charon', label: 'Human Male · Calm Deep (Charon)', shortLabel: 'Charon (Male)' },
  { id: 'Puck', label: 'Human Male · Friendly (Puck)', shortLabel: 'Puck (Friendly)' },
  { id: 'Kore', label: 'Human Female · Crisp (Kore)', shortLabel: 'Kore (Crisp)' },
  { id: 'browser', label: 'Device Voice · Instant', shortLabel: 'Device Voice' },
];

const VOICE_STORAGE_KEY = 'jps_ai_voice_persona';
const AUTO_STOP_STORAGE_KEY = 'jps_ai_auto_stop';
const PREVIEW_MSG_ID = '__voice_preview__';

const WORKLET_PROCESSOR_CODE = `
class JpsPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel || channel.length === 0) return true;
    let srcPos = 0;
    while (srcPos < channel.length) {
      const space = this._buf.length - this._offset;
      const take = Math.min(space, channel.length - srcPos);
      this._buf.set(channel.subarray(srcPos, srcPos + take), this._offset);
      this._offset += take;
      srcPos += take;
      if (this._offset >= this._buf.length) {
        const out = this._buf;
        this.port.postMessage(out, [out.buffer]);
        this._buf = new Float32Array(2048);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('jps-pcm-capture', JpsPcmCaptureProcessor);
`;

export interface AssistantHighlight {
  label: string;
  value: string;
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  transcript?: string | null;
  isVoiceInput?: boolean;
  speechSummary?: string;
  highlights?: AssistantHighlight[];
  toolsUsed?: string[];
  suggestedTab?: string | null;
  mode?: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK' | 'AUDIO_UNCLEAR';
  modelUsed?: string;
  latencyMs?: number;
  estimatedCostInr?: number | null;
}

const SUGGESTED_PROMPTS = [
  'Abhi kitna Raw Material stock mein hai?',
  'Kis material ka kya rate chal raha hai?',
  'Total kitne vendors aur manufacturers onboard hain?',
  'Customer Orders kis stage par hain aur kab tak poore honge?',
  'Pichle 30 din ki inward, consumption aur dispatch average report do',
  'Looms, FABRIC CONSOLIDATE aur HOLD alarms ka status batao',
] as const;

const TAB_LABELS: Record<string, string> = {
  dashboard: 'Overview',
  wipPlanner: 'WIP & FG Planner',
  inventory: 'Inward / Outward',
  reports: 'Stock Reports',
  customerOrders: 'Customer Orders (AI PO)',
  po: 'Purchase Orders',
  production: 'Looms & Lamination',
  dispatch: 'Bags & Dispatch',
  masters: 'Master Products',
  parties: 'Vendors & Parties',
  tickets: 'Tickets & Alerts',
  profile: 'My Profile & Team',
  staff: 'Staff & RBAC',
  settings: 'Company Profile',
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf('base64,');
      resolve(idx >= 0 ? res.slice(idx + 7) : res);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording'));
    reader.readAsDataURL(blob);
  });
}

function renderFormattedInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-950">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] text-indigo-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function encodeMonoWavFromFloat32(
  chunks: Float32Array[],
  inputSampleRate: number,
  targetRate = 16000
): { blob: Blob; durationSec: number; rms: number; peak: number } {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const rawMerged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    rawMerged.set(c, offset);
    offset += c.length;
  }

  // 1. Measure raw peak & RMS before trimming
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < rawMerged.length; i++) {
    const s = rawMerged[i];
    sumSq += s * s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
  }
  const rms = rawMerged.length > 0 ? Math.sqrt(sumSq / rawMerged.length) : 0;

  // 2. Leading/trailing silence trimming (20ms frames, keep 120ms padding so edges stay crisp)
  const frameSize = Math.max(1, Math.round(inputSampleRate * 0.02));
  const padSamples = Math.round(inputSampleRate * 0.12);
  const silenceThr = Math.max(0.008, peak * 0.06);
  let firstActive = 0;
  let lastActive = rawMerged.length;

  if (peak >= 0.015) {
    for (let pos = 0; pos < rawMerged.length; pos += frameSize) {
      const end = Math.min(rawMerged.length, pos + frameSize);
      let frameSumSq = 0;
      for (let j = pos; j < end; j++) frameSumSq += rawMerged[j] * rawMerged[j];
      if (Math.sqrt(frameSumSq / (end - pos)) >= silenceThr) {
        firstActive = Math.max(0, pos - padSamples);
        break;
      }
    }
    for (let pos = rawMerged.length; pos > firstActive; pos -= frameSize) {
      const start = Math.max(firstActive, pos - frameSize);
      let frameSumSq = 0;
      for (let j = start; j < pos; j++) frameSumSq += rawMerged[j] * rawMerged[j];
      if (Math.sqrt(frameSumSq / (pos - start)) >= silenceThr) {
        lastActive = Math.min(rawMerged.length, pos + padSamples);
        break;
      }
    }
  }

  const trimmed = lastActive > firstActive ? rawMerged.subarray(firstActive, lastActive) : rawMerged;

  // 3. Soft gain normalization for quiet speakers (up to 4x gain, prevents clipping)
  let trimmedPeak = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const abs = Math.abs(trimmed[i]);
    if (abs > trimmedPeak) trimmedPeak = abs;
  }
  const gain = trimmedPeak > 0.02 ? Math.min(4.0, Math.max(1.0, 0.78 / trimmedPeak)) : 1.0;

  // 4. Anti-aliased block-average downsample to clean 16kHz mono 16-bit PCM for Gemini ASR
  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(trimmed.length / ratio));
  const pcm16 = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(trimmed.length, Math.floor((i + 1) * ratio));
    let acc = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      acc += trimmed[j];
      count++;
    }
    const sample = Math.max(-1, Math.min(1, (count > 0 ? acc / count : 0) * gain));
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + pcm16.byteLength);
  const view = new DataView(buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm16.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm16.byteLength, true);
  new Int16Array(buffer, 44).set(pcm16);

  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    durationSec: trimmed.length / inputSampleRate,
    rms,
    peak,
  };
}

function base64ToAudioBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

function normalizeTextForSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/₹\s*/g, 'rupees ')
    .replace(/\bPCS\b/gi, 'pieces')
    .replace(/\bmtr\b/gi, 'meters')
    .replace(/\bkg\b/gi, 'kilo')
    .replace(/([A-Za-z0-9]+)-([A-Za-z0-9]+)/g, '$1 $2')
    .replace(/\s*\/\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestHumanBrowserVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const badNames = ['espeak', 'fred', 'junior', 'albert', 'zarvox', 'whisper', 'bubbles', 'trinoids', 'bahh', 'cellos'];

  let best: SpeechSynthesisVoice | undefined;
  let bestScore = -999;

  for (const v of voices) {
    const name = v.name.toLowerCase();
    const lang = v.lang.toLowerCase();
    if (badNames.some((b) => name.includes(b))) continue;

    let score = 0;
    if (lang.includes('en-in')) score += 45;
    else if (lang.includes('hi-in')) score += 40;
    else if (lang.startsWith('en-gb') || lang.startsWith('en-au') || lang.startsWith('en-us')) score += 20;
    else if (lang.startsWith('en')) score += 10;

    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 60;
    if (name.includes('enhanced') || name.includes('premium') || name.includes('siri')) score += 45;
    if (name.includes('google')) score += 35;
    if (name.includes('veena') || name.includes('rishi') || name.includes('samantha') || name.includes('ava') || name.includes('daniel')) {
      score += 25;
    }
    if (v.localService) score += 5;

    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

function renderSafeMarkdown(text: string) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-1 text-xs sm:text-[13px] leading-relaxed text-slate-700">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          return (
            <div
              key={i}
              className={`font-bold text-slate-900 pt-1 ${level <= 2 ? 'text-sm' : 'text-xs sm:text-[13px]'
                }`}
            >
              {renderFormattedInline(headingMatch[2])}
            </div>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
              <div className="min-w-0 flex-1">{renderFormattedInline(trimmed.replace(/^[-*•]\s+/, ''))}</div>
            </div>
          );
        }
        return <div key={i}>{renderFormattedInline(trimmed)}</div>;
      })}
    </div>
  );
}

export function ErpVoiceAssistantPanel({
  user,
  onNavigateTab,
  compact = false,
  headerActions,
  expanded = false,
  currentTab,
  onVoiceStateChange,
}: {
  user: SessionUser;
  onNavigateTab?: (tab: string) => void;
  compact?: boolean;
  headerActions?: React.ReactNode;
  expanded?: boolean;
  currentTab?: string;
  onVoiceStateChange?: (state: { recording: boolean; loading: boolean; speaking: boolean }) => void;
}) {
  const [aiStatus, setAiStatus] = useState<{ aiConfigured: boolean; engineLabel: string } | null>(null);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<'query' | 'voice'>('query');
  const [error, setError] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [autoStop, setAutoStop] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(AUTO_STOP_STORAGE_KEY) !== 'false';
  });
  const [autoStopRemainingSec, setAutoStopRemainingSec] = useState<number | null>(null);
  const [voicePersona, setVoicePersona] = useState<VoicePersonaOption>(() => {
    if (typeof window === 'undefined') return 'Aoede';
    const saved = window.localStorage.getItem(VOICE_STORAGE_KEY) as VoicePersonaOption | null;
    return saved && VOICE_PERSONAS.some((p) => p.id === saved) ? saved : 'Aoede';
  });
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingAudioMsgId, setLoadingAudioMsgId] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const workletReadyRef = useRef(false);
  const silentGainRef = useRef<GainNode | null>(null);
  const micSessionIdRef = useRef(0);
  const lastAutoStopShownRef = useRef<number | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(16000);
  const timerRef = useRef<number | null>(null);
  const threadBottomRef = useRef<HTMLDivElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const speechSeqRef = useRef(0);
  const autoStopRef = useRef(autoStop);
  autoStopRef.current = autoStop;
  const vadStateRef = useRef({
    speechStartedAt: 0,
    speechActiveMs: 0,
    lastLoudAt: 0,
    stopping: false,
  });
  const lastUiMeterUpdateRef = useRef(0);

  function revokeAllCachedAudio() {
    for (const url of audioCacheRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    audioCacheRef.current.clear();
  }

  useEffect(() => {
    apiFetch<{ aiConfigured: boolean; engineLabel: string }>('/api/v1/assistant/status')
      .then(setAiStatus)
      .catch(() => null);

    // Warm up browser speech synthesis voices list early
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }

    return () => {
      stopSpeech();
      cleanupRecordingRefs();
      revokeAllCachedAudio();
      if (workletUrlRef.current) {
        URL.revokeObjectURL(workletUrlRef.current);
        workletUrlRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => null);
        audioCtxRef.current = null;
      }
      workletReadyRef.current = false;
    };
  }, []);

  useEffect(() => {
    threadBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, loading]);

  useEffect(() => {
    onVoiceStateChange?.({
      recording,
      loading: loading || Boolean(loadingAudioMsgId),
      speaking: Boolean(speakingMsgId),
    });
  }, [recording, loading, loadingAudioMsgId, speakingMsgId, onVoiceStateChange]);

  function stopSpeech() {
    speechSeqRef.current += 1;
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setLoadingAudioMsgId(null);
    setSpeakingMsgId(null);
  }

  function speakWithBrowserVoice(msgId: string, textToSpeak: string, seqId: number) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !textToSpeak.trim()) {
      setSpeakingMsgId(null);
      return;
    }
    if (speechSeqRef.current !== seqId) return;
    window.speechSynthesis.cancel();

    const cleaned = normalizeTextForSpeech(textToSpeak);
    const utter = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices();
    const preferred = pickBestHumanBrowserVoice(voices);
    if (preferred) utter.voice = preferred;
    utter.lang = preferred?.lang || 'en-IN';
    // Warmer, calm human conversational pitch and steady pace (avoids robotic 1.02+/high pitch)
    utter.pitch = 0.94;
    utter.rate = 0.93;
    utter.onstart = () => {
      if (speechSeqRef.current === seqId) setSpeakingMsgId(msgId);
    };
    utter.onend = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    utter.onerror = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    window.speechSynthesis.speak(utter);
  }

  function playAudioUrl(msgId: string, url: string, seqId: number) {
    if (speechSeqRef.current !== seqId) return;
    const audio = new Audio(url);
    audioElRef.current = audio;
    audio.onplay = () => {
      if (speechSeqRef.current === seqId) setSpeakingMsgId(msgId);
    };
    audio.onended = () => {
      setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
      if (audioElRef.current === audio) audioElRef.current = null;
    };
    audio.onerror = () => {
      setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
      if (audioElRef.current === audio) audioElRef.current = null;
    };
    audio.play().catch(() => {
      setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    });
  }

  async function speakText(msgId: string, textToSpeak: string, personaOverride?: VoicePersonaOption) {
    if (!textToSpeak.trim()) return;
    stopSpeech();
    const seqId = speechSeqRef.current;
    const chosen = personaOverride || voicePersona;

    if (chosen === 'browser') {
      speakWithBrowserVoice(msgId, textToSpeak, seqId);
      return;
    }

    const cacheKey = `${msgId}:${chosen}`;
    const cachedUrl = audioCacheRef.current.get(cacheKey);
    if (cachedUrl) {
      playAudioUrl(msgId, cachedUrl, seqId);
      return;
    }

    setLoadingAudioMsgId(msgId);
    try {
      const res = await apiFetch<{
        audioBase64: string;
        mimeType: string;
        voiceName: VoiceAssistantVoice;
      }>('/api/v1/assistant/speak', {
        method: 'POST',
        body: JSON.stringify({
          text: textToSpeak,
          voiceName: chosen,
        }),
      });

      if (speechSeqRef.current !== seqId) return;
      const url = base64ToAudioBlobUrl(res.audioBase64, res.mimeType);
      audioCacheRef.current.set(cacheKey, url);
      setLoadingAudioMsgId((cur) => (cur === msgId ? null : cur));
      playAudioUrl(msgId, url, seqId);
    } catch {
      if (speechSeqRef.current !== seqId) return;
      setLoadingAudioMsgId((cur) => (cur === msgId ? null : cur));
      speakWithBrowserVoice(msgId, textToSpeak, seqId);
    }
  }

  function cleanupRecordingRefs() {
    micSessionIdRef.current += 1;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      if (workletNodeRef.current) {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      }
    } catch {
      // ignore
    }
    workletNodeRef.current = null;
    try {
      processorNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      silentGainRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorNodeRef.current = null;
    sourceNodeRef.current = null;
    silentGainRef.current = null;
    // Keep AudioContext + compiled AudioWorklet cached/suspended for instant next click
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      audioCtxRef.current.suspend().catch(() => null);
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    lastAutoStopShownRef.current = null;
    setMicReady(false);
    setMicLevel(0);
    setAutoStopRemainingSec(null);
  }

  async function sendAssistantQuery(opts: {
    text?: string;
    audioBase64?: string;
    audioMimeType?: string;
    isVoice?: boolean;
  }) {
    const text = (opts.text || '').trim();
    if (!text && !opts.audioBase64) return;

    setError(null);
    stopSpeech();

    const tempUserId = `u-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        role: 'user',
        text: opts.isVoice ? 'Voice message recorded — transcribing accurately...' : text,
        isVoiceInput: Boolean(opts.isVoice),
      },
    ]);
    if (!opts.isVoice) setInputText('');
    setLoadingPhase('query');
    setLoading(true);
    const reqSeqId = speechSeqRef.current;

    try {
      // Do NOT leak old chat turns into voice audio requests; only pass recent context cleanly for text follow-ups
      const historyPayload = messages
        .filter((m) => m.mode !== 'AUDIO_UNCLEAR')
        .slice(-6)
        .map((m) => ({
          role: m.role,
          text: m.role === 'user' ? m.transcript || m.text : m.speechSummary || m.text.slice(0, 450),
        }));

      const res = await apiFetch<{
        mode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK' | 'AUDIO_UNCLEAR';
        modelUsed: string;
        transcript: string | null;
        answer: string;
        speechSummary: string;
        highlights: Array<{ label: string; value: string }>;
        toolsUsed: string[];
        suggestedTab: string | null;
        latencyMs: number;
        usage: { totalTokens: number; estimatedCostInr: number } | null;
      }>('/api/v1/assistant/query', {
        method: 'POST',
        body: JSON.stringify({
          queryText: opts.isVoice ? '' : text,
          audioBase64: opts.audioBase64 || '',
          audioMimeType: opts.audioMimeType || '',
          currentTab: currentTab || '',
          history: historyPayload,
        }),
      });

      if (speechSeqRef.current !== reqSeqId) return;

      // Update the user's bubble with verified transcript immediately, while holding text answer until voice is ready
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== tempUserId) return m;
          if (res.mode === 'AUDIO_UNCLEAR') {
            return { ...m, text: '(Awaaz saaf capture nahi hui — retry karein)' };
          }
          if (res.transcript) {
            return { ...m, text: res.transcript, transcript: res.transcript };
          }
          return m;
        })
      );

      const assistantId = `a-${Date.now()}`;
      const shouldWaitForNeuralVoice =
        autoSpeak &&
        Boolean(res.speechSummary) &&
        res.mode !== 'AUDIO_UNCLEAR' &&
        voicePersona !== 'browser';

      let preparedAudioUrl: string | null = null;
      let fallbackToBrowser = false;

      if (shouldWaitForNeuralVoice) {
        setLoadingPhase('voice');
        try {
          const audioRes = await apiFetch<{
            audioBase64: string;
            mimeType: string;
            voiceName: VoiceAssistantVoice;
          }>('/api/v1/assistant/speak', {
            method: 'POST',
            body: JSON.stringify({
              text: res.speechSummary,
              voiceName: voicePersona,
            }),
          });
          if (speechSeqRef.current !== reqSeqId) return;
          preparedAudioUrl = base64ToAudioBlobUrl(audioRes.audioBase64, audioRes.mimeType);
          audioCacheRef.current.set(`${assistantId}:${voicePersona}`, preparedAudioUrl);
        } catch {
          if (speechSeqRef.current !== reqSeqId) return;
          fallbackToBrowser = true;
        }
      }

      if (speechSeqRef.current !== reqSeqId) return;

      // Reveal text answer AND start audio playback at the exact same moment
      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: 'assistant',
          text: res.answer,
          speechSummary: res.speechSummary,
          highlights: res.highlights,
          toolsUsed: res.toolsUsed,
          suggestedTab: res.suggestedTab,
          mode: res.mode,
          modelUsed: res.modelUsed,
          latencyMs: res.latencyMs,
          estimatedCostInr: res.usage?.estimatedCostInr ?? null,
        },
      ]);

      if (preparedAudioUrl) {
        playAudioUrl(assistantId, preparedAudioUrl, reqSeqId);
      } else if (
        autoSpeak &&
        res.speechSummary &&
        res.mode !== 'AUDIO_UNCLEAR' &&
        (voicePersona === 'browser' || fallbackToBrowser)
      ) {
        speakWithBrowserVoice(assistantId, res.speechSummary, reqSeqId);
      }
    } catch (err) {
      if (speechSeqRef.current !== reqSeqId) return;
      setError(err instanceof Error ? err.message : 'Assistant failed to answer');
    } finally {
      if (speechSeqRef.current === reqSeqId) {
        setLoading(false);
        setLoadingPhase('query');
      }
    }
  }

  async function ensureAudioEngine(): Promise<AudioContext> {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioCtx({ latencyHint: 'interactive' });
      audioCtxRef.current = ctx;
      workletReadyRef.current = false;
    }
    sampleRateRef.current = ctx.sampleRate || 48000;

    if (!workletReadyRef.current && typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
      try {
        if (!workletUrlRef.current) {
          const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
          workletUrlRef.current = URL.createObjectURL(blob);
        }
        await ctx.audioWorklet.addModule(workletUrlRef.current);
        workletReadyRef.current = true;
      } catch {
        workletReadyRef.current = false;
      }
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx;
  }

  async function startVoiceRecording() {
    setError(null);
    stopSpeech();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser. Please type your question below.');
      return;
    }

    const sessionId = micSessionIdRef.current + 1;
    micSessionIdRef.current = sessionId;
    pcmChunksRef.current = [];
    lastAutoStopShownRef.current = null;
    vadStateRef.current = {
      speechStartedAt: 0,
      speechActiveMs: 0,
      lastLoudAt: 0,
      stopping: false,
    };

    // Show listening banner immediately on click frame (zero perceived lag)
    setRecording(true);
    setMicReady(false);
    setRecordSeconds(0);
    setAutoStopRemainingSec(null);

    try {
      // Parallelize hardware mic acquisition + AudioContext/Worklet warmup
      const [stream, ctx] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }),
        ensureAudioEngine(),
      ]);

      // User cancelled while mic was still opening
      if (micSessionIdRef.current !== sessionId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      mediaStreamRef.current = stream;
      sampleRateRef.current = ctx.sampleRate || 48000;

      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const handlePcmBlock = (samples: Float32Array) => {
        if (vadStateRef.current.stopping || micSessionIdRef.current !== sessionId) return;
        pcmChunksRef.current.push(samples);

        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) sumSq += samples[i] * samples[i];
        const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
        const now = performance.now();

        if (now - lastUiMeterUpdateRef.current >= 70) {
          lastUiMeterUpdateRef.current = now;
          setMicLevel(Math.min(100, Math.round(rms * 380)));
        }

        // Hands-free VAD: trigger auto-stop after 1.6s of silence once real speech (>=180ms) occurred
        const frameMs = (samples.length / Math.max(1, sampleRateRef.current)) * 1000;
        const vad = vadStateRef.current;
        if (rms >= 0.025) {
          vad.speechActiveMs += frameMs;
          vad.lastLoudAt = now;
          if (!vad.speechStartedAt && vad.speechActiveMs >= 180) {
            vad.speechStartedAt = now;
          }
          if (lastAutoStopShownRef.current !== null) {
            lastAutoStopShownRef.current = null;
            setAutoStopRemainingSec(null);
          }
        } else if (autoStopRef.current && vad.speechStartedAt > 0 && vad.lastLoudAt > 0) {
          const silentMs = now - vad.lastLoudAt;
          if (silentMs >= 1600) {
            vad.stopping = true;
            void stopAndSendVoice();
          } else if (silentMs >= 350) {
            const rem = Math.max(0.1, Number(((1600 - silentMs) / 1000).toFixed(1)));
            if (lastAutoStopShownRef.current !== rem) {
              lastAutoStopShownRef.current = rem;
              setAutoStopRemainingSec(rem);
            }
          }
        }
      };

      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      silentGainRef.current = silentGain;

      if (workletReadyRef.current && typeof AudioWorkletNode !== 'undefined') {
        const node = new AudioWorkletNode(ctx, 'jps-pcm-capture');
        node.port.onmessage = (ev) => {
          if (ev.data instanceof Float32Array) {
            handlePcmBlock(ev.data);
          }
        };
        workletNodeRef.current = node;
        source.connect(node);
        node.connect(silentGain);
        silentGain.connect(ctx.destination);
      } else {
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        processorNodeRef.current = processor;
        processor.onaudioprocess = (ev) => {
          const input = ev.inputBuffer.getChannelData(0);
          const copy = new Float32Array(input.length);
          copy.set(input);
          handlePcmBlock(copy);
        };
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
      }

      setMicReady(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupRecordingRefs();
      setRecording(false);
      setError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow mic access in Chrome site settings.'
          : 'Could not start microphone recording.'
      );
    }
  }

  async function stopAndSendVoice() {
    const chunks = pcmChunksRef.current.slice();
    const rate = sampleRateRef.current || 48000;
    pcmChunksRef.current = [];
    cleanupRecordingRefs();
    setRecording(false);
    setRecordSeconds(0);

    if (chunks.length === 0) {
      setError('Awaaz record nahi hui. Kripya dubara Voice Ask dabayein.');
      return;
    }

    const encoded = encodeMonoWavFromFloat32(chunks, rate, 16000);
    if (encoded.durationSec < 0.45) {
      setError('Recording bahut chhoti thi (< 0.5 sec). Kripya poora sawaal bol kar Stop & Ask AI dabayein.');
      return;
    }
    if (encoded.peak < 0.015) {
      setError('Microphone se awaaz nahi aayi (volume zero/low tha). Kripya mic check karke thoda paas se bolein.');
      return;
    }

    try {
      const b64 = await blobToBase64(encoded.blob);
      await sendAssistantQuery({
        audioBase64: b64,
        audioMimeType: 'audio/wav',
        isVoice: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process recorded voice clip');
    }
  }

  function cancelVoice() {
    pcmChunksRef.current = [];
    cleanupRecordingRefs();
    setRecording(false);
    setRecordSeconds(0);
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || recording || !inputText.trim()) return;
    sendAssistantQuery({ text: inputText.trim(), isVoice: false });
  }

  const fmtTimer = `${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(recordSeconds % 60).padStart(
    2,
    '0'
  )}`;

  return (
    <div className="bg-white rounded-2xl border border-indigo-200/90 shadow-sm overflow-hidden">
      {/* Copilot Header */}
      <div className="px-3.5 py-2.5 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SiriOrbIcon
            size={32}
            recording={recording}
            loading={loading || Boolean(loadingAudioMsgId)}
            speaking={Boolean(speakingMsgId)}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-[13px] font-bold tracking-tight">JPS AI Voice Copilot</h2>
              <span className="px-1.5 py-0.5 rounded-full bg-white/15 border border-white/25 text-[9px] font-semibold">
                {aiStatus?.aiConfigured ? 'Live' : 'Local'}
              </span>
            </div>
            <p className="text-[10px] text-indigo-100 truncate">
              Stock, Rates, Vendors, Orders, ETA &amp; Averages
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <select
            value={voicePersona}
            onChange={(e) => {
              const next = e.target.value as VoicePersonaOption;
              setVoicePersona(next);
              if (typeof window !== 'undefined') {
                window.localStorage.setItem(VOICE_STORAGE_KEY, next);
              }
              stopSpeech();
            }}
            aria-label="Assistant Voice Tone"
            title="Choose natural human voice tone"
            className="h-7 px-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/25 text-[10px] font-semibold focus:outline-none cursor-pointer [&>option]:text-slate-900"
          >
            {VOICE_PERSONAS.map((vp) => (
              <option key={vp.id} value={vp.id}>
                {vp.shortLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              if (speakingMsgId === PREVIEW_MSG_ID || loadingAudioMsgId === PREVIEW_MSG_ID) {
                stopSpeech();
              } else {
                void speakText(
                  PREVIEW_MSG_ID,
                  'Namaste! Main aapka JPS ERP voice assistant hoon. Stock, rate, order ya report kuch bhi pooch sakte hain.'
                );
              }
            }}
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/25 cursor-pointer"
            title="Preview selected voice"
            aria-label="Preview selected voice"
          >
            {loadingAudioMsgId === PREVIEW_MSG_ID ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : speakingMsgId === PREVIEW_MSG_ID ? (
              <Square className="w-2.5 h-2.5 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopSpeech();
              setAutoSpeak((v) => !v);
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
              autoSpeak
                ? 'bg-white text-indigo-900 border-white'
                : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
            }`}
            title={autoSpeak ? 'Voice readback enabled' : 'Voice readback muted'}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {!compact && <span className="hidden sm:inline">{autoSpeak ? 'Voice ON' : 'Muted'}</span>}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                revokeAllCachedAudio();
                setMessages([]);
                setError(null);
              }}
              className="inline-flex items-center justify-center p-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white cursor-pointer"
              title="Clear conversation"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {headerActions}
        </div>
      </div>

      {/* Body: Suggested Prompts + Chat Thread */}
      <div className="p-3.5 sm:p-4 space-y-3 bg-gradient-to-b from-slate-50/70 to-white">
        {messages.length === 0 ? (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Admin Quick Questions (Click or Speak via Mic):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading || recording}
                  onClick={() => sendAssistantQuery({ text: q, isVoice: false })}
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-medium text-slate-700 hover:text-indigo-800 transition-colors cursor-pointer text-left"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div
            className={`space-y-2.5 overflow-y-auto pr-1 ${
              expanded ? 'max-h-[58vh]' : compact ? 'max-h-[370px]' : 'max-h-[340px]'
            }`}
          >
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl p-3 border ${m.role === 'user'
                  ? 'bg-indigo-50/75 border-indigo-200 ml-4 sm:ml-10'
                  : 'bg-white border-slate-200 shadow-2xs mr-2 sm:mr-6 space-y-2'
                  }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  <span className="flex items-center gap-1.5">
                    {m.role === 'user' ? (
                      <>
                        {m.isVoiceInput && <Mic className="w-3 h-3 text-rose-600" />}
                        <span>{user.name} {m.isVoiceInput ? '(Voice)' : ''}</span>
                      </>
                    ) : (
                      <>
                        <Bot className="w-3.5 h-3.5 text-indigo-600" />
                        <span className="text-indigo-700">JPS AI Assistant</span>
                        {m.latencyMs != null && (
                          <span className="font-normal text-slate-400">
                            · {(m.latencyMs / 1000).toFixed(1)}s
                          </span>
                        )}
                      </>
                    )}
                  </span>

                  {m.role === 'assistant' && m.speechSummary && (
                    <button
                      type="button"
                      onClick={() =>
                        speakingMsgId === m.id || loadingAudioMsgId === m.id
                          ? stopSpeech()
                          : speakText(m.id, m.speechSummary!)
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-semibold normal-case cursor-pointer transition-colors ${speakingMsgId === m.id
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : loadingAudioMsgId === m.id
                          ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          : 'bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800'
                        }`}
                    >
                      {loadingAudioMsgId === m.id ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" /> Preparing Voice...
                        </>
                      ) : speakingMsgId === m.id ? (
                        <>
                          <Square className="w-2.5 h-2.5 fill-current text-rose-600" /> Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3" /> Listen
                        </>
                      )}
                    </button>
                  )}
                </div>

                {m.role === 'user' ? (
                  <div className="text-xs sm:text-sm font-medium text-indigo-950">{m.text}</div>
                ) : (
                  <>
                    {m.highlights && m.highlights.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pb-1">
                        {m.highlights.map((h, hi) => (
                          <div
                            key={`${h.label}-${hi}`}
                            className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                          >
                            <span className="text-slate-500 mr-1">{h.label}:</span>
                            <b className="text-slate-900">{h.value}</b>
                          </div>
                        ))}
                      </div>
                    )}

                    {renderSafeMarkdown(m.text)}

                    {(m.suggestedTab || (m.toolsUsed && m.toolsUsed.length > 0)) && (
                      <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <span className="text-slate-400">
                          Sources: {m.toolsUsed?.join(', ') || 'live ERP'}
                          {m.estimatedCostInr != null && m.estimatedCostInr > 0
                            ? ` · ₹${m.estimatedCostInr.toFixed(3)}`
                            : ''}
                        </span>
                        {m.suggestedTab && onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab(m.suggestedTab!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold cursor-pointer"
                          >
                            Open {TAB_LABELS[m.suggestedTab] || m.suggestedTab}
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}

            {loading && (
              <div className="rounded-xl p-3 bg-white border border-indigo-200 flex items-center gap-2 text-xs text-indigo-700 font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                {loadingPhase === 'voice'
                  ? 'Preparing natural voice & answer...'
                  : 'Querying live ERP stock, orders, rates & reports...'}
              </div>
            )}
            <div ref={threadBottomRef} />
          </div>
        )}

        {error && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        {/* Voice Recording Active Banner OR Input Bar */}
        {recording ? (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-3 h-3 rounded-full shrink-0 ${
                  micReady ? 'bg-rose-600 animate-ping' : 'bg-amber-500 animate-pulse'
                }`}
              />
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-bold text-rose-900">
                  {micReady
                    ? `Listening... ${fmtTimer} — Speak now!`
                    : 'Starting mic... hold on'}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-end gap-0.5 h-3.5 w-24">
                    {[15, 30, 50, 70, 85, 65, 45, 25, 40, 60, 35, 20].map((thr, idx) => {
                      const active = micLevel >= thr * 0.65;
                      return (
                        <span
                          key={idx}
                          className={`w-1.5 rounded-full transition-all duration-75 ${active ? 'bg-rose-600' : 'bg-rose-200'
                            }`}
                          style={{
                            height: active ? `${Math.min(100, Math.max(30, micLevel + (idx % 3) * 12))}%` : '25%',
                          }}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-medium text-rose-700">
                    {autoStopRemainingSec != null
                      ? `Auto-sending in ${autoStopRemainingSec.toFixed(1)}s...`
                      : micLevel > 12
                      ? 'Voice detected (HD trimmed WAV)'
                      : 'Waiting for voice...'}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !autoStop;
                  setAutoStop(next);
                  setAutoStopRemainingSec(null);
                  if (typeof window !== 'undefined') {
                    window.localStorage.setItem(AUTO_STOP_STORAGE_KEY, String(next));
                  }
                }}
                className={`px-2 py-1.5 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                  autoStop
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-slate-300 text-slate-500'
                }`}
                title="Automatically send when you finish speaking"
              >
                Auto {autoStop ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={cancelVoice}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={stopAndSendVoice}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop &amp; Ask AI
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              disabled={loading}
              placeholder="Type or tap mic to ask about stock, rates, orders, staff..."
              className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
            />

            {inputText.trim() ? (
              <button
                type="submit"
                disabled={loading}
                className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                title="Send question to JPS AI"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Ask AI</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={startVoiceRecording}
                className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-700 hover:to-orange-600 disabled:opacity-50 text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                title="Tap to speak in Hindi, Hinglish, or English"
              >
                <Mic className="w-4 h-4" />
                <span>Voice Ask</span>
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
