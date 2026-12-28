import {
  GEMINI_2_5_FLASH_PRICING,
  canUserViewRates,
  computeBoppScheduleMetrics,
  computeGeminiCostEstimate,
  formatRoleTier,
  getEffectiveModules,
  hasModuleAccess,
  hasPermission,
  round2,
  sanitizeRates,
  type VoiceAssistantVoice,
} from '@jps/shared';
import type { PrismaClient } from '@prisma/client';
import type { AuthUser } from '../plugins/auth.js';
import { GEMINI_STRUCTURED_MODELS } from './customerPoExtractor.js';
import { buildWipPlannerSnapshot } from './wipEngine.js';

export interface ErpAssistantResponse {
  mode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK' | 'AUDIO_UNCLEAR';
  modelUsed: string;
  transcript: string | null;
  answer: string;
  speechSummary: string;
  highlights: Array<{ label: string; value: string }>;
  toolsUsed: string[];
  suggestedTab: string | null;
  latencyMs: number;
  usage: {
    promptTokens: number;
    candidatesTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
    estimatedCostInr: number;
  } | null;
}

function roundN(n: number, d = 2): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

function sanitizeAudioMimeType(raw?: string | null): string {
  const clean = String(raw || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (
    ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/aac', 'audio/x-m4a'].includes(
      clean
    )
  ) {
    return clean === 'audio/x-m4a' ? 'audio/mp4' : clean;
  }
  return 'audio/webm';
}

function stripBase64Prefix(b64: string): string {
  const idx = b64.indexOf('base64,');
  return idx >= 0 ? b64.slice(idx + 7) : b64;
}

export interface ErpSpeechSynthesisResult {
  audioBase64: string;
  mimeType: string;
  voiceName: VoiceAssistantVoice;
  modelUsed: string;
  latencyMs: number;
}

const GEMINI_TTS_MODELS = [
  { model: 'gemini-3.8-flash-tts', timeoutMs: 14000 },
  { model: 'gemini-3.8-flash-lite-tts', timeoutMs: 14000 },
  { model: 'gemini-3.1-flash-tts-preview', timeoutMs: 16000 },
  { model: 'gemini-2.5-flash-preview-tts', timeoutMs: 18000 },
] as const;

const MONTH_EXPANSIONS: Record<string, string> = {
  jan: 'January',
  feb: 'February',
  mar: 'March',
  apr: 'April',
  may: 'May',
  jun: 'June',
  jul: 'July',
  aug: 'August',
  sep: 'September',
  oct: 'October',
  nov: 'November',
  dec: 'December',
};

const TAB_SPOKEN_NAMES: Record<string, string> = {
  wipPlanner: 'WIP and FG Planner',
  customerOrders: 'Customer Orders',
  inventory: 'Inward Outward Store',
  reports: 'Stock Reports',
  purchaseOrders: 'Purchase Orders',
  po: 'Purchase Orders',
  production: 'Looms and Lamination',
  dispatch: 'Bags and Dispatch',
  masters: 'Master Products',
  parties: 'Vendors and Parties',
  tickets: 'Tickets and Alerts',
  staff: 'Staff and Role Permissions',
  profile: 'My Profile and Team',
  settings: 'Company Profile',
  dashboard: 'Overview Dashboard',
};

const TAB_CONTEXT_LABELS: Record<string, string> = {
  dashboard: 'Overview Dashboard (/overview)',
  masters: 'Master Products Catalog (/master-products)',
  parties: 'Vendors & Parties Directory (/vendors-parties)',
  po: 'Purchase Orders (/purchase-orders)',
  customerOrders: 'Customer Orders AI PO (/customer-orders)',
  inventory: 'Inward / Outward Store (/inward-outward)',
  reports: 'Stock Reports (/stock-reports)',
  wipPlanner: 'WIP & FG Material Planner (/wip-planner)',
  production: 'Looms & Lamination (/production)',
  dispatch: 'Bags & Dispatch (/dispatch)',
  tickets: 'Tickets & Alerts (/tickets)',
  profile: 'My Profile & Team Directory (/profile)',
  staff: 'Staff & Role Permissions RBAC (/staff)',
  settings: 'Company Profile Settings (/settings)',
};

const GEMINI_ASR_PRIMARY_MODEL = 'gemini-3.5-transcribe';

let vocabCache: { expiresAt: number; terms: string[] } | null = null;

async function getCachedErpVocabulary(prisma: PrismaClient): Promise<string[]> {
  if (vocabCache && vocabCache.expiresAt > Date.now()) {
    return vocabCache.terms;
  }
  try {
    const [staff, parties, categories] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true }, select: { name: true }, take: 20 }),
      prisma.party.findMany({ where: { isActive: true }, select: { name: true }, orderBy: { name: 'asc' }, take: 35 }),
      prisma.category.findMany({ select: { name: true }, take: 25 }),
    ]);
    const uniq = new Set<string>();
    for (const s of staff || []) {
      const first = String(s.name || '').split(/\s+/)[0];
      if (first.length >= 3) uniq.add(first);
    }
    for (const p of parties || []) {
      const cleaned = String(p.name || '').replace(/\b(PVT|LTD|PRIVATE|LIMITED|INDIA|ENTERPRISES|INC|LLP)\b\.?/gi, '').trim();
      if (cleaned.length >= 2 && cleaned.length <= 28) uniq.add(cleaned);
    }
    for (const c of categories || []) {
      const cleaned = String(c.name || '').trim();
      if (cleaned.length >= 3 && cleaned.length <= 28) uniq.add(cleaned);
    }
    const terms = Array.from(uniq).slice(0, 60);
    vocabCache = { expiresAt: Date.now() + 5 * 60_000, terms };
    return terms;
  } catch {
    return [];
  }
}

export function normalizeDomainTranscript(raw: string): string {
  return raw
    .replace(/\b(sakata|toyo|hti|uflex|huber|flint)\s+inc\b/gi, '$1 ink')
    .replace(/\binc\s+(ka|ke|ki|stock|rate|price|type|drum|company)\b/gi, 'ink $1')
    .replace(/\bbop\s+bags?\b/gi, (m) => (m.toLowerCase().endsWith('s') ? 'BOPP bags' : 'BOPP bag'))
    .replace(/\bvenders\b/gi, 'vendors')
    .replace(/\bvender\b/gi, 'vendor')
    .replace(/\bon\s+board\b/gi, 'onboard')
    .replace(/\braw\s+meterial\b/gi, 'raw material')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractTranscribePlainText(payload: unknown): { audible: boolean; transcript: string } {
  const obj = payload as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; audioTranscription?: { text?: string } }>;
      };
    }>;
  };
  const parts = obj?.candidates?.[0]?.content?.parts || [];
  const raw = parts
    .map((p) => (typeof p.audioTranscription?.text === 'string' ? p.audioTranscription.text : typeof p.text === 'string' ? p.text : ''))
    .join(' ')
    .trim();
  const normalized = normalizeDomainTranscript(raw);
  if (normalized.length < 2 || /^\[(silent|silence|inaudible|noise)\]$/i.test(normalized)) {
    return { audible: false, transcript: '' };
  }
  return { audible: true, transcript: normalized };
}

export function formatTextForHumanSpeech(rawText: string): string {
  let out = rawText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');

  for (const [key, label] of Object.entries(TAB_SPOKEN_NAMES)) {
    out = out.replace(new RegExp(`\\b${key}\\b`, 'g'), label);
  }

  out = out
    .replace(/\b(\d{1,2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{4})\b/gi, (_, d, m, y) => {
      const fullMonth = MONTH_EXPANSIONS[String(m).toLowerCase()] || m;
      return `${Number(d)} ${fullMonth} ${y}`;
    })
    .replace(/₹\s*/g, 'rupees ')
    .replace(/\bGSTIN\b/g, 'G S T number')
    .replace(/\bBOPP\b/gi, 'B O P P')
    .replace(/\bWIP\b/g, 'W I P')
    .replace(/\bGRN\b/g, 'G R N')
    .replace(/\bGSM\b/gi, 'G S M')
    .replace(/\bSKU\b/gi, 'S K U')
    .replace(/\bRBAC\b/gi, 'role access')
    .replace(/\bETA\b/g, 'estimated time')
    .replace(/\bFG\b/g, 'finished goods')
    .replace(/\bPOs\b/g, 'P Os')
    .replace(/\bPO\b/g, 'P O')
    .replace(/\bPCS\b/gi, 'pieces')
    .replace(/\bmtr\b/gi, 'meters')
    .replace(/\bkg\b/gi, 'kilo')
    .replace(/([A-Za-z0-9]+)-([A-Za-z0-9]+)/g, '$1 $2')
    .replace(/([A-Za-z0-9]+)-([A-Za-z0-9]+)/g, '$1 $2')
    .replace(/\s*\/\s*/g, ' and ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  return out.slice(0, 700);
}

export function wrapPcmAsWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBuffer.length;

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM format chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function stripMarkdownForSpeech(txt: string): string {
  return formatTextForHumanSpeech(txt).slice(0, 420);
}

// ---- RBAC-SCOPED ERP TOOL EXECUTORS ----

async function execStockSummary(
  prisma: PrismaClient,
  user: AuthUser,
  args: { categoryCode?: string; search?: string; manufacturer?: string }
) {
  if (!hasModuleAccess(user, 'STORE') && !hasModuleAccess(user, 'OVERVIEW') && !hasModuleAccess(user, 'PRODUCTION')) {
    return { restricted: true, error: 'Store/Overview access required for live stock lookup' };
  }

  const units = await prisma.stockUnit.findMany({
    where: {
      status: { in: ['IN_STOCK', 'PARTIAL'] },
      remainingNetKg: { gt: 0 },
      item: {
        isActive: true,
        ...(args.categoryCode && args.categoryCode !== 'ALL'
          ? { category: { code: args.categoryCode.toUpperCase() } }
          : {}),
        ...(args.search?.trim()
          ? {
            OR: [
              { displayName: { contains: args.search.trim(), mode: 'insensitive' } },
              { skuCode: { contains: args.search.trim(), mode: 'insensitive' } },
            ],
          }
          : {}),
      },
    },
    select: {
      remainingNetKg: true,
      remainingMtr: true,
      remainingNos: true,
      item: {
        select: {
          id: true,
          skuCode: true,
          displayName: true,
          attributes: true,
          category: { select: { keyNumber: true, code: true, name: true, group: true } },
        },
      },
    },
  });

  const mfdFilter = args.manufacturer?.trim().toUpperCase();
  const filtered = mfdFilter
    ? units.filter((u) => {
      const a = (u.item.attributes || {}) as Record<string, unknown>;
      return String(a.manufacturer || '').toUpperCase().includes(mfdFilter);
    })
    : units;

  const byCat = new Map<string, { code: string; name: string; group: string; netKg: number; mtr: number; nos: number; rolls: number }>();
  const byItem = new Map<string, { skuCode: string; name: string; category: string; netKg: number; mtr: number; nos: number; rolls: number }>();

  let totalNetKg = 0;
  let totalMtr = 0;
  let totalNos = 0;

  for (const u of filtered) {
    const kg = Number(u.remainingNetKg) || 0;
    const mtr = Number(u.remainingMtr) || 0;
    const nos = Number(u.remainingNos) || 0;
    totalNetKg += kg;
    totalMtr += mtr;
    totalNos += nos;

    const c = u.item.category;
    const cp = byCat.get(c.code) ?? { code: c.code, name: c.name, group: c.group, netKg: 0, mtr: 0, nos: 0, rolls: 0 };
    cp.netKg += kg;
    cp.mtr += mtr;
    cp.nos += nos;
    cp.rolls += 1;
    byCat.set(c.code, cp);

    const ip = byItem.get(u.item.id) ?? {
      skuCode: u.item.skuCode,
      name: u.item.displayName,
      category: c.name,
      netKg: 0,
      mtr: 0,
      nos: 0,
      rolls: 0,
    };
    ip.netKg += kg;
    ip.mtr += mtr;
    ip.nos += nos;
    ip.rolls += 1;
    byItem.set(u.item.id, ip);
  }

  return {
    totalActiveUnits: filtered.length,
    totalNetKg: roundN(totalNetKg, 2),
    totalMtr: roundN(totalMtr, 0),
    totalNos,
    byCategory: Array.from(byCat.values())
      .map((x) => ({ ...x, netKg: roundN(x.netKg, 2), mtr: roundN(x.mtr, 0) }))
      .sort((a, b) => b.netKg - a.netKg),
    topItems: Array.from(byItem.values())
      .map((x) => ({ ...x, netKg: roundN(x.netKg, 2), mtr: roundN(x.mtr, 0) }))
      .sort((a, b) => b.netKg - a.netKg)
      .slice(0, 15),
  };
}

async function execMaterialRates(
  prisma: PrismaClient,
  user: AuthUser,
  args: { search?: string; categoryCode?: string; partyName?: string }
) {
  if (!canUserViewRates(user)) {
    return {
      restricted: true,
      message: 'Price / commercial rates are restricted for your role tier. Only authorized rate viewers (Tier 1 / Accounts) can view rates.',
    };
  }

  const q = args.search?.trim();
  const [vendorRates, recentPoItems, recentUnits] = await Promise.all([
    prisma.itemVendorRate.findMany({
      where: {
        item: {
          isActive: true,
          ...(args.categoryCode && args.categoryCode !== 'ALL'
            ? { category: { code: args.categoryCode.toUpperCase() } }
            : {}),
          ...(q
            ? {
              OR: [
                { displayName: { contains: q, mode: 'insensitive' } },
                { skuCode: { contains: q, mode: 'insensitive' } },
              ],
            }
            : {}),
        },
        ...(args.partyName?.trim()
          ? { party: { name: { contains: args.partyName.trim(), mode: 'insensitive' } } }
          : {}),
      },
      include: {
        party: { select: { name: true, partyCode: true } },
        item: { select: { skuCode: true, displayName: true, category: { select: { code: true, name: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        ...(args.categoryCode && args.categoryCode !== 'ALL'
          ? { item: { category: { code: args.categoryCode.toUpperCase() } } }
          : {}),
        ...(q
          ? {
            OR: [
              { item: { displayName: { contains: q, mode: 'insensitive' } } },
              { descriptionOverride: { contains: q, mode: 'insensitive' } },
            ],
          }
          : {}),
      },
      include: {
        po: { select: { poNumber: true, poDate: true, status: true, supplier: { select: { name: true } } } },
        item: { select: { skuCode: true, displayName: true, category: { select: { name: true } } } },
      },
      orderBy: { po: { poDate: 'desc' } },
      take: 15,
    }),
    prisma.stockUnit.findMany({
      where: {
        ratePerKg: { gt: 0 },
        item: {
          isActive: true,
          ...(args.categoryCode && args.categoryCode !== 'ALL'
            ? { category: { code: args.categoryCode.toUpperCase() } }
            : {}),
          ...(q
            ? {
              OR: [
                { displayName: { contains: q, mode: 'insensitive' } },
                { skuCode: { contains: q, mode: 'insensitive' } },
              ],
            }
            : {}),
        },
      },
      include: {
        vendor: { select: { name: true } },
        item: { select: { skuCode: true, displayName: true, category: { select: { name: true } } } },
      },
      orderBy: { inwardDate: 'desc' },
      take: 15,
    }),
  ]);

  return {
    vendorRates: vendorRates.map((r) => ({
      item: r.item.displayName,
      skuCode: r.item.skuCode,
      category: r.item.category.name,
      vendor: r.party.name,
      ratePerUnitInr: Number(r.ratePerUnit),
      uom: r.uom,
      updatedAt: r.updatedAt.toISOString().slice(0, 10),
    })),
    latestPoRates: recentPoItems.map((pi) => ({
      item: pi.descriptionOverride || pi.item?.displayName || 'PO Item',
      category: pi.item?.category.name ?? 'Material',
      poNumber: pi.po.poNumber,
      poDate: pi.po.poDate.toISOString().slice(0, 10),
      vendor: pi.po.supplier.name,
      unitPriceInr: pi.unitPrice != null ? Number(pi.unitPrice) : null,
      pricingMode: pi.pricingMode,
      uom: pi.uom,
      status: pi.po.status,
    })),
    latestInwardRates: recentUnits.map((u) => ({
      item: u.item.displayName,
      category: u.item.category.name,
      vendor: u.vendor?.name ?? u.companyName ?? 'Store Inward',
      ratePerKgInr: u.ratePerKg != null ? Number(u.ratePerKg) : null,
      inwardDate: u.inwardDate.toISOString().slice(0, 10),
    })),
  };
}

async function execCustomerOrderAndWipStatus(
  prisma: PrismaClient,
  user: AuthUser,
  args: { customerName?: string; poNumber?: string; bagSearch?: string }
) {
  if (
    !hasModuleAccess(user, 'OVERVIEW') &&
    !hasModuleAccess(user, 'DISPATCH') &&
    !hasModuleAccess(user, 'PRODUCTION') &&
    !hasPermission(user, 'CUSTOMER_PO_READ')
  ) {
    return { restricted: true, error: 'Order / WIP view permission required' };
  }

  const [orders, snap, scheduleEntries] = await Promise.all([
    prisma.customerOrder.findMany({
      where: {
        status: { not: 'CANCELLED' },
        ...(args.poNumber?.trim() ? { poNumber: { contains: args.poNumber.trim(), mode: 'insensitive' } } : {}),
        ...(args.customerName?.trim()
          ? {
            OR: [
              { customer: { name: { contains: args.customerName.trim(), mode: 'insensitive' } } },
              { buyerNameRaw: { contains: args.customerName.trim(), mode: 'insensitive' } },
            ],
          }
          : {}),
      },
      include: {
        customer: { select: { name: true, partyCode: true } },
        items: {
          include: { item: { select: { id: true, skuCode: true, displayName: true } } },
        },
        dispatches: {
          select: { challanNumber: true, dispatchDate: true, totalPcs: true, totalNetKg: true },
          orderBy: { dispatchDate: 'desc' },
          take: 3,
        },
      },
      orderBy: { poDate: 'desc' },
      take: 25,
    }),
    buildWipPlannerSnapshot(prisma),
    prisma.boppScheduleEntry.findMany({
      orderBy: [{ priority: 'asc' }, { orderDate: 'asc' }, { serialNo: 'asc' }],
      include: { bagItem: { select: { id: true, displayName: true } } },
    }),
  ]);

  let cursorMs = Date.now();
  const scheduleByBagId = new Map<
    string,
    { rotoFinishAt: string; fabLamFinishAt: string; numBags: number; jobName: string }
  >();
  for (const e of scheduleEntries) {
    const m = computeBoppScheduleMetrics({
      filmSizeMm: Number(e.filmSizeMm),
      circumMm: Number(e.circumMm),
      numBags: e.numBags,
      bufferPercent: Number(e.bufferPercent),
      rotoSpeedMpm: Number(e.rotoSpeedMpm),
      rotoShiftMtr: Number(e.rotoShiftMtr),
      fabLamShiftMtr: Number(e.fabLamShiftMtr),
    });
    const rotoFinish = new Date(cursorMs + (m.rotoHours + 1) * 3600 * 1000);
    const fabLamStart = new Date(rotoFinish.getTime() + 24 * 3600 * 1000);
    const fabLamFinish = new Date(fabLamStart.getTime() + m.fabLamHours * 3600 * 1000);
    cursorMs = rotoFinish.getTime();
    if (e.bagItemId && !scheduleByBagId.has(e.bagItemId)) {
      scheduleByBagId.set(e.bagItemId, {
        rotoFinishAt: rotoFinish.toISOString(),
        fabLamFinishAt: fabLamFinish.toISOString(),
        numBags: e.numBags,
        jobName: e.jobName,
      });
    }
  }

  const wipByItem = new Map(snap.bagRows.map((r) => [r.itemId, r]));

  const bagFilter = args.bagSearch?.trim().toLowerCase();
  const orderSummaries = orders.map((o) => {
    const lines = o.items
      .filter((it) => !bagFilter || it.itemDescription.toLowerCase().includes(bagFilter))
      .map((it) => {
        const wip = it.itemId ? wipByItem.get(it.itemId) : undefined;
        const sched = it.itemId ? scheduleByBagId.get(it.itemId) : undefined;
        const bal = Math.max(0, it.totalPcs - it.dispatchedPcs);
        return {
          item: it.item?.displayName || it.itemDescription,
          orderedPcs: it.totalPcs,
          dispatchedPcs: it.dispatchedPcs,
          balancePcs: bal,
          ...(wip
            ? {
              stageBreakdown: {
                readyFgPcs: wip.wipRaw.readyFgPcs,
                centreSealPcs: wip.wipRaw.wipCsPcs,
                pinchBottomPcs: wip.wipRaw.wipPbPcs,
                laminatedMtr: wip.wipRaw.wipLamMtr,
                printedFilmKg: wip.wipRaw.wipPntKg,
                totalCoveredWipAndReadyPcs: wip.cascade.totalWipAndReadyNos,
                pendingPrintFilmKg: wip.cascade.makePetKg,
                pendingMetFilmKg: wip.cascade.makeMpetKg,
                pendingFabricMtr: wip.cascade.makeFabMtr,
                isManualOverride: wip.override.isManualOverride,
              },
            }
            : {}),
          ...(sched
            ? {
              estimatedSchedule: {
                rotoPrintFinishAt: sched.rotoFinishAt,
                fabLaminationFinishAt: sched.fabLamFinishAt,
              },
            }
            : {}),
        };
      });

    const totalOrderedPcs = o.items.reduce((s, it) => s + it.totalPcs, 0);
    const totalDispatchedPcs = o.items.reduce((s, it) => s + it.dispatchedPcs, 0);
    return {
      poNumber: o.poNumber,
      poDate: o.poDate.toISOString().slice(0, 10),
      deliveryDate: o.deliveryDate ? o.deliveryDate.toISOString().slice(0, 10) : null,
      customer: o.customer?.name || o.buyerNameRaw,
      status: o.status,
      totalOrderedPcs,
      totalDispatchedPcs,
      balancePcs: Math.max(0, totalOrderedPcs - totalDispatchedPcs),
      recentDispatches: o.dispatches.map((d) => ({
        challanNumber: d.challanNumber,
        date: d.dispatchDate.toISOString().slice(0, 10),
        pcs: d.totalPcs,
      })),
      lines: lines.slice(0, 8),
    };
  });

  return {
    matchedOrdersCount: orderSummaries.length,
    plantWipTotals: {
      totalOrderBalPcs: snap.bagRows.reduce((s, r) => s + r.cascade.effectiveTargetPcs, 0),
      totalWipAndReadyPcs: snap.bagRows.reduce((s, r) => s + r.cascade.totalWipAndReadyNos, 0),
      pendingPrintFilmKg: roundN(snap.bagRows.reduce((s, r) => s + r.cascade.makePetKg, 0), 2),
      pendingFabricMtr: roundN(snap.bagRows.reduce((s, r) => s + r.cascade.makeFabMtr, 0), 1),
      boppScheduledJobs: scheduleEntries.length,
    },
    orders: orderSummaries.slice(0, 12),
  };
}

async function execPeriodReportAndAverages(
  prisma: PrismaClient,
  user: AuthUser,
  args: { fromDate?: string; toDate?: string; periodDays?: number; categoryCode?: string; departmentCode?: string }
) {
  if (!hasModuleAccess(user, 'STORE') && !hasModuleAccess(user, 'OVERVIEW')) {
    return { restricted: true, error: 'Store/Overview permission required for period reports' };
  }

  const now = new Date();
  const toDt = args.toDate ? new Date(`${args.toDate}T23:59:59.999Z`) : now;
  const days = Math.max(1, Math.min(366, Math.round(Number(args.periodDays) || 30)));
  const fromDt = args.fromDate
    ? new Date(`${args.fromDate}T00:00:00.000Z`)
    : new Date(toDt.getTime() - (days - 1) * 24 * 3600 * 1000);
  const actualDays = Math.max(1, Math.ceil((toDt.getTime() - fromDt.getTime()) / (24 * 3600 * 1000)));

  const [ledgerRows, dispatchAgg, prodAgg] = await Promise.all([
    prisma.stockLedger.findMany({
      where: {
        entryDate: { gte: fromDt, lte: toDt },
        ...(args.categoryCode && args.categoryCode !== 'ALL'
          ? { item: { category: { code: args.categoryCode.toUpperCase() } } }
          : {}),
        ...(args.departmentCode && args.departmentCode !== 'ALL'
          ? { departmentCode: args.departmentCode as never }
          : {}),
      },
      select: {
        movementType: true,
        deltaNetKg: true,
        deltaMtr: true,
        deltaNos: true,
        departmentCode: true,
        item: { select: { category: { select: { code: true, name: true } } } },
      },
    }),
    prisma.dispatchChallan.aggregate({
      where: { dispatchDate: { gte: fromDt, lte: toDt } },
      _sum: { totalPcs: true, totalBales: true, totalNetKg: true },
      _count: { _all: true },
    }),
    prisma.productionJob.aggregate({
      where: { jobDate: { gte: fromDt, lte: toDt } },
      _sum: { totalInputKg: true, totalOutputKg: true, totalWastageKg: true },
      _count: { _all: true },
    }),
  ]);

  let inwardKg = 0;
  let outwardKg = 0;
  let returnKg = 0;
  let prodConsumeKg = 0;
  let prodOutputKg = 0;
  let wastageLedgerKg = 0;
  const byCategory = new Map<string, { name: string; inwardKg: number; outwardKg: number }>();

  for (const r of ledgerRows) {
    const kg = Math.abs(Number(r.deltaNetKg) || 0);
    const c = r.item.category;
    const prev = byCategory.get(c.code) ?? { name: c.name, inwardKg: 0, outwardKg: 0 };

    if (r.movementType === 'INWARD' || r.movementType === 'OPENING') {
      inwardKg += kg;
      prev.inwardKg += kg;
    } else if (r.movementType === 'OUTWARD_ISSUE') {
      outwardKg += kg;
      prev.outwardKg += kg;
    } else if (r.movementType === 'RETURN') {
      returnKg += kg;
    } else if (r.movementType === 'PRODUCTION_CONSUME') {
      prodConsumeKg += kg;
      prev.outwardKg += kg;
    } else if (r.movementType === 'PRODUCTION_OUTPUT') {
      prodOutputKg += kg;
    } else if (r.movementType === 'WASTAGE') {
      wastageLedgerKg += kg;
    }
    byCategory.set(c.code, prev);
  }

  const dispPcs = Number(dispatchAgg._sum.totalPcs ?? 0);
  const dispKg = Number(dispatchAgg._sum.totalNetKg ?? 0);
  const jobIn = Number(prodAgg._sum.totalInputKg ?? 0);
  const jobOut = Number(prodAgg._sum.totalOutputKg ?? 0);
  const jobWaste = Number(prodAgg._sum.totalWastageKg ?? 0);

  return {
    period: {
      fromDate: fromDt.toISOString().slice(0, 10),
      toDate: toDt.toISOString().slice(0, 10),
      daysCount: actualDays,
    },
    totals: {
      inwardKg: roundN(inwardKg, 2),
      outwardIssueKg: roundN(outwardKg, 2),
      returnKg: roundN(returnKg, 2),
      productionConsumeKg: roundN(prodConsumeKg, 2),
      productionOutputKg: roundN(prodOutputKg, 2),
      wastageKg: roundN(wastageLedgerKg + jobWaste, 2),
      dispatchedChallans: dispatchAgg._count._all,
      dispatchedPcs: dispPcs,
      dispatchedNetKg: roundN(dispKg, 2),
      productionJobsCount: prodAgg._count._all,
      productionYieldPct: jobIn > 0 ? roundN((jobOut / jobIn) * 100, 1) : null,
    },
    dailyAverages: {
      avgInwardKgPerDay: roundN(inwardKg / actualDays, 2),
      avgOutwardKgPerDay: roundN(outwardKg / actualDays, 2),
      avgProductionOutKgPerDay: roundN(prodOutputKg / actualDays, 2),
      avgDispatchedPcsPerDay: Math.round(dispPcs / actualDays),
      avgDispatchedKgPerDay: roundN(dispKg / actualDays, 2),
    },
    categoryBreakdown: Array.from(byCategory.values())
      .map((x) => ({ name: x.name, inwardKg: roundN(x.inwardKg, 2), outwardKg: roundN(x.outwardKg, 2) }))
      .sort((a, b) => b.inwardKg + b.outwardKg - (a.inwardKg + a.outwardKg))
      .slice(0, 10),
  };
}

async function execPurchaseOrders(
  prisma: PrismaClient,
  user: AuthUser,
  args: { status?: string; vendorName?: string; poNumber?: string }
) {
  if (!hasModuleAccess(user, 'PROCUREMENT') && !hasModuleAccess(user, 'OVERVIEW')) {
    return { restricted: true, error: 'Procurement permission required for Purchase Orders' };
  }
  const allowRates = canUserViewRates(user);
  const pos = await prisma.purchaseOrder.findMany({
    where: {
      ...(args.status && args.status !== 'ALL' ? { status: args.status.toUpperCase() as never } : {}),
      ...(args.poNumber?.trim() ? { poNumber: { contains: args.poNumber.trim(), mode: 'insensitive' } } : {}),
      ...(args.vendorName?.trim()
        ? { supplier: { name: { contains: args.vendorName.trim(), mode: 'insensitive' } } }
        : {}),
    },
    include: {
      supplier: { select: { name: true, partyCode: true } },
      items: {
        include: { item: { select: { displayName: true, skuCode: true } } },
      },
    },
    orderBy: { poDate: 'desc' },
    take: 15,
  });

  const payload = pos.map((p) => {
    const estSubtotal = allowRates
      ? roundN(
        p.items.reduce(
          (s, it) => s + Number(it.orderedQty || 0) * (it.unitPrice != null ? Number(it.unitPrice) : 0),
          0
        ) + Number(p.freightCharges || 0),
        2
      )
      : null;
    return {
      poNumber: p.poNumber,
      poDate: p.poDate.toISOString().slice(0, 10),
      vendor: p.supplier.name,
      status: p.status,
      department: p.concernedDepartment,
      itemsCount: p.items.length,
      estimatedSubtotal: estSubtotal,
      items: p.items.slice(0, 5).map((it) => ({
        item: it.descriptionOverride || it.item?.displayName || 'Item',
        orderedQty: Number(it.orderedQty),
        receivedQty: Number(it.receivedQty),
        pendingQty: Number(it.pendingQty),
        uom: it.uom,
        unitPrice: allowRates && it.unitPrice != null ? Number(it.unitPrice) : null,
      })),
    };
  });

  return { count: payload.length, purchaseOrders: sanitizeRates(payload, allowRates) };
}

async function execProductionAndFabricPlan(
  prisma: PrismaClient,
  user: AuthUser,
  args: { fabricSearch?: string }
) {
  if (!hasModuleAccess(user, 'PRODUCTION') && !hasModuleAccess(user, 'OVERVIEW')) {
    return { restricted: true, error: 'Production/Overview permission required' };
  }

  const [snap, recentJobs, conversionRuns] = await Promise.all([
    buildWipPlannerSnapshot(prisma),
    prisma.productionJob.findMany({
      orderBy: { jobDate: 'desc' },
      take: 10,
      select: {
        jobCode: true,
        jobType: true,
        jobDate: true,
        shift: true,
        machineNo: true,
        jobName: true,
        totalInputKg: true,
        totalOutputKg: true,
        totalWastageKg: true,
        yieldPercent: true,
        status: true,
      },
    }),
    prisma.bagConversionRun.findMany({
      orderBy: { runDate: 'desc' },
      take: 8,
      select: {
        runCode: true,
        stage: true,
        jobName: true,
        runDate: true,
        outputBagPcs: true,
        outputNetKg: true,
        wastageKg: true,
      },
    }),
  ]);

  const q = args.fabricSearch?.trim().toLowerCase();
  const matchingFabrics = snap.fabricRows
    .filter((f) => (!q ? f.computed.effectiveReqMtr > 0 || f.runLooms > 0 : f.displayName.toLowerCase().includes(q)))
    .slice(0, 15);

  return {
    fabricConsolidateSummary: {
      totalToMakeMtr: roundN(snap.fabricRows.reduce((s, r) => s + r.computed.toMakeMtr, 0), 0),
      totalRunningLooms: snap.fabricRows.reduce((s, r) => s + r.runLooms, 0),
      holdAlarmCount: snap.fabricRows.filter((r) => r.computed.holdAlarm).length,
      granulesStoreKg: snap.rmPools.totalGranulesKg,
      granulesNeededKg: snap.rmPools.granuleNeedTotals.kgMake,
      granulesDeficitKg: snap.rmPools.granuleNeedTotals.deficitKg,
    },
    activeFabrics: matchingFabrics.map((f) => ({
      name: f.displayName,
      presentMtr: f.presentMtr,
      orderReqMtr: f.orderReqMtr,
      toMakeMtr: f.computed.toMakeMtr,
      runLooms: f.runLooms,
      loomDays: f.computed.loomDays,
      holdAlarm: f.computed.holdAlarm,
      isManualOverride: f.override.isManualOverride,
    })),
    recentProductionJobs: recentJobs.map((j) => ({
      jobCode: j.jobCode,
      type: j.jobType,
      date: j.jobDate.toISOString().slice(0, 10),
      jobName: j.jobName,
      inputKg: Number(j.totalInputKg),
      outputKg: Number(j.totalOutputKg),
      wastageKg: Number(j.totalWastageKg),
      yieldPercent: Number(j.yieldPercent),
      status: j.status,
    })),
    recentBagConversionRuns: conversionRuns.map((c) => ({
      runCode: c.runCode,
      stage: c.stage,
      jobName: c.jobName,
      date: c.runDate.toISOString().slice(0, 10),
      outputPcs: c.outputBagPcs,
      outputNetKg: Number(c.outputNetKg),
    })),
  };
}

async function execPartiesAndTickets(
  prisma: PrismaClient,
  user: AuthUser,
  args: { search?: string; role?: string }
) {
  const q = args.search?.trim();
  const roleFilter = args.role?.trim().toUpperCase();
  const canPartyRead = hasPermission(user, 'PARTY_READ');
  const partyWhere = {
    isActive: true,
    ...(roleFilter ? { roles: { has: roleFilter as never } } : {}),
    ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
  };

  const [
    parties,
    matchedCount,
    totalActiveParties,
    vendorsCount,
    manufacturersCount,
    customersCount,
    jobworkersCount,
    transportersCount,
    openTickets,
  ] = await Promise.all([
    canPartyRead
      ? prisma.party.findMany({
        where: partyWhere,
        select: {
          partyCode: true,
          name: true,
          roles: true,
          suppliedCategories: true,
          city: true,
          state: true,
        },
        orderBy: { name: 'asc' },
        take: 25,
      })
      : Promise.resolve([]),
    canPartyRead ? prisma.party.count({ where: partyWhere }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true } }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true, roles: { has: 'VENDOR' } } }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true, roles: { has: 'MANUFACTURER' } } }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true, roles: { has: 'CUSTOMER' } } }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true, roles: { has: 'JOBWORKER' } } }) : Promise.resolve(0),
    canPartyRead ? prisma.party.count({ where: { isActive: true, roles: { has: 'TRANSPORTER' } } }) : Promise.resolve(0),
    prisma.supportTicket.findMany({
      where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
      select: {
        ticketNumber: true,
        title: true,
        category: true,
        priority: true,
        status: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  return {
    restrictedParties: !canPartyRead,
    totalActiveParties,
    matchedCount,
    countsByRole: {
      VENDOR: vendorsCount,
      MANUFACTURER: manufacturersCount,
      CUSTOMER: customersCount,
      JOBWORKER: jobworkersCount,
      TRANSPORTER: transportersCount,
    },
    note: 'A single party can have multiple roles (e.g. VENDOR + MANUFACTURER). Use countsByRole.VENDOR for total onboarded vendors and totalActiveParties for all unique parties.',
    parties,
    openTicketsCount: openTickets.length,
    openTickets: openTickets.map((t) => ({
      ...t,
      createdAt: t.createdAt.toISOString().slice(0, 10),
    })),
  };
}

async function execStaffAndRbac(
  prisma: PrismaClient,
  user: AuthUser,
  args: { search?: string; departmentCode?: string; tier?: string }
) {
  const isAdmin = user.tier === 'TIER_1' || hasPermission(user, 'STAFF_MANAGE');
  const q = args.search?.trim();
  const users = await prisma.user.findMany({
    where: {
      ...(args.tier ? { tier: args.tier.toUpperCase() as never } : {}),
      ...(args.departmentCode ? { department: { code: args.departmentCode.toUpperCase() as never } } : {}),
      ...(q
        ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { empCode: { contains: q, mode: 'insensitive' } },
            { designation: { contains: q, mode: 'insensitive' } },
            ...(isAdmin ? [{ phone: { contains: q } }, { email: { contains: q, mode: 'insensitive' as const } }] : []),
          ],
        }
        : {}),
    },
    select: {
      empCode: true,
      name: true,
      phone: true,
      email: true,
      tier: true,
      canViewRates: true,
      allowedModules: true,
      isActive: true,
      designation: true,
      joiningDate: true,
      department: { select: { code: true, name: true } },
    },
    orderBy: [{ tier: 'asc' }, { empCode: 'asc' }],
    take: 30,
  });

  const allCounts = await prisma.user.groupBy({
    by: ['tier', 'isActive'],
    _count: { _all: true },
  });
  let totalStaff = 0;
  let activeStaff = 0;
  const byTier: Record<string, number> = { TIER_1: 0, TIER_2: 0, TIER_3: 0 };
  for (const row of allCounts) {
    totalStaff += row._count._all;
    if (row.isActive) activeStaff += row._count._all;
    byTier[row.tier] = (byTier[row.tier] || 0) + row._count._all;
  }

  return {
    totalStaff,
    activeStaff,
    suspendedStaff: totalStaff - activeStaff,
    countsByTier: {
      ownerAdmin: byTier.TIER_1 || 0,
      deptManager: byTier.TIER_2 || 0,
      operator: byTier.TIER_3 || 0,
    },
    accessModelNote:
      'In JPS Cloud ERP, staff permissions are granted by DEPARTMENT & MODULE (STORE, PRODUCTION, DISPATCH, OVERVIEW, MASTERS, PO, ACCOUNTS_ADMIN, Full Suite) and Rate Visibility (Allowed vs Masked) — NOT restricted per individual party/vendor. For example, a STORE manager sees Store module records across all suppliers/parties.',
    matchedStaff: users.map((u) => {
      const subj = {
        tier: u.tier,
        departmentCode: u.department.code,
        canViewRates: u.canViewRates,
        allowedModules: u.allowedModules,
      };
      return {
        empCode: u.empCode,
        name: u.name,
        roleLabel: formatRoleTier(u.tier),
        tier: u.tier,
        departmentCode: u.department.code,
        departmentName: u.department.name,
        designation: u.designation,
        status: u.isActive ? 'Active' : 'Suspended',
        effectiveModules: getEffectiveModules(subj),
        rateAccess: canUserViewRates(subj) ? 'Allowed' : 'Masked',
        joiningDate: u.joiningDate,
        ...(isAdmin ? { phone: u.phone, email: u.email } : {}),
      };
    }),
  };
}

async function execMasterCatalogAndBoms(
  prisma: PrismaClient,
  user: AuthUser,
  args: { search?: string; categoryCode?: string; group?: string }
) {
  const canRates = canUserViewRates(user);
  const q = args.search?.trim();
  const [totalItems, totalLinerSpecs, categories, matchedItems, linerSamples] = await Promise.all([
    prisma.item.count({ where: { isActive: true } }),
    prisma.linerSpec.count(),
    prisma.category.findMany({
      select: {
        keyNumber: true,
        code: true,
        name: true,
        group: true,
        _count: { select: { items: { where: { isActive: true } } } },
      },
      orderBy: { keyNumber: 'asc' },
    }),
    q || args.categoryCode || args.group
      ? prisma.item.findMany({
        where: {
          isActive: true,
          ...(args.categoryCode ? { category: { code: args.categoryCode.toUpperCase() } } : {}),
          ...(args.group ? { category: { group: args.group.toUpperCase() as never } } : {}),
          ...(q
            ? {
              OR: [
                { displayName: { contains: q, mode: 'insensitive' } },
                { skuCode: { contains: q, mode: 'insensitive' } },
              ],
            }
            : {}),
        },
        select: {
          skuCode: true,
          displayName: true,
          baseUom: true,
          secondaryUom: true,
          attributes: true,
          category: { select: { keyNumber: true, code: true, name: true, group: true } },
        },
        take: 15,
      })
      : Promise.resolve([]),
    prisma.linerSpec.findMany({
      select: {
        sizeLabel: true,
        material: true,
        weightGms: true,
        orderBufferKg: true,
        party: { select: { name: true } },
      },
      take: 10,
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const byGroup = { RM: 0, WIP: 0, FG: 0 };
  for (const c of categories) {
    byGroup[c.group] = (byGroup[c.group] || 0) + c._count.items;
  }

  return {
    totalActiveItems: totalItems,
    totalPartyLinerSpecs: totalLinerSpecs,
    countsByGroup: byGroup,
    categories: categories.map((c) => ({
      code: c.code,
      name: c.name,
      group: c.group,
      itemCount: c._count.items,
    })),
    matchedItems: matchedItems.map((it) => {
      const attrs = (it.attributes && typeof it.attributes === 'object' ? it.attributes : {}) as Record<string, unknown>;
      const safeAttrs = sanitizeRates(attrs, canRates);
      return {
        skuCode: it.skuCode,
        displayName: it.displayName,
        category: it.category.name,
        group: it.category.group,
        uom: it.baseUom,
        attributes: safeAttrs,
      };
    }),
    recentLinerSpecs: linerSamples.map((l) => ({
      party: l.party.name,
      sizeLabel: l.sizeLabel,
      material: l.material,
      weightGms: Number(l.weightGms),
      orderBufferKg: Number(l.orderBufferKg),
    })),
  };
}

async function execDispatchChallans(
  prisma: PrismaClient,
  user: AuthUser,
  args: { customerName?: string; vehicleNo?: string; limit?: number }
) {
  if (!hasModuleAccess(user, 'DISPATCH') && !hasModuleAccess(user, 'OVERVIEW')) {
    return { restricted: true, error: 'Dispatch/Overview access required' };
  }
  const q = args.customerName?.trim();
  const v = args.vehicleNo?.trim();
  const where = {
    ...(q ? { customerName: { contains: q, mode: 'insensitive' as const } } : {}),
    ...(v ? { vehicleNo: { contains: v, mode: 'insensitive' as const } } : {}),
  };

  const [totalCount, challans] = await Promise.all([
    prisma.dispatchChallan.count({ where }),
    prisma.dispatchChallan.findMany({
      where,
      select: {
        challanNumber: true,
        dispatchDate: true,
        customerName: true,
        transporterName: true,
        vehicleNo: true,
        lrNo: true,
        totalPcs: true,
        totalBales: true,
        totalNetKg: true,
        customerOrder: { select: { poNumber: true } },
      },
      orderBy: { dispatchDate: 'desc' },
      take: Math.min(20, Math.max(5, Number(args.limit) || 10)),
    }),
  ]);

  return {
    totalDispatches: totalCount,
    recentChallans: challans.map((c) => ({
      challanNumber: c.challanNumber,
      date: c.dispatchDate.toISOString().slice(0, 10),
      customer: c.customerName,
      linkedPoNumber: c.customerOrder?.poNumber || null,
      transporter: c.transporterName,
      vehicleNo: c.vehicleNo,
      totalPcs: c.totalPcs,
      totalBales: c.totalBales,
      totalNetKg: Number(c.totalNetKg),
    })),
  };
}

async function execCompanyAndAuditLogs(
  prisma: PrismaClient,
  user: AuthUser,
  args: { includeAuditLogs?: boolean }
) {
  const isAdmin = user.tier === 'TIER_1';
  const profile = await prisma.companyProfile.findUnique({
    where: { code: 'DEFAULT' },
    select: {
      legalName: true,
      tradeName: true,
      addressLine: true,
      city: true,
      state: true,
      pincode: true,
      gstin: true,
      pan: true,
      phone: true,
      email: true,
      website: true,
      shipToName: true,
      shipToAddress: true,
      defaultPaymentTerms: true,
      defaultFreightTerms: true,
    },
  });

  const logs =
    isAdmin && args.includeAuditLogs !== false
      ? await prisma.auditLog.findMany({
        select: {
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          user: { select: { name: true, empCode: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      })
      : [];

  return {
    companyProfile: profile,
    recentAuditLogsRestricted: !isAdmin,
    recentAuditLogs: logs.map((l) => ({
      action: l.action,
      entityType: l.entityType,
      byUser: l.user ? `${l.user.name} (${l.user.empCode})` : 'System',
      at: l.createdAt.toISOString(),
    })),
  };
}

const TOOL_DECLARATIONS = [
  {
    name: 'get_stock_summary',
    description:
      'Get current live store stock quantities (Net KG, Meters, Rolls/Drums/PCS) for Raw Materials (Plastic Film, Ink, Solvent, Plastic Granules, Thread, Nivad, Liner, Paper), WIP Fabrics, or Finished Bags.',
    parameters: {
      type: 'OBJECT',
      properties: {
        categoryCode: { type: 'STRING', description: 'Optional category code like PLASTIC_FILM, INK, PLASTIC_GRANULES, UNLAM_FABRIC, FILM_BAGS, PAPER' },
        search: { type: 'STRING', description: 'Optional material/SKU search keyword' },
        manufacturer: { type: 'STRING', description: 'Optional manufacturer filter like SAKATA, HTI' },
      },
    },
  },
  {
    name: 'get_material_rates',
    description:
      'Get current vendor/PO/inward rates (₹ price per Kg/Unit) for raw materials or bags. Automatically masked if user lacks rate permission.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Material or SKU keyword' },
        categoryCode: { type: 'STRING', description: 'Optional category code' },
        partyName: { type: 'STRING', description: 'Optional supplier/vendor name' },
      },
    },
  },
  {
    name: 'get_customer_order_and_wip_status',
    description:
      'Get Customer Orders status, ordered vs dispatched vs balance PCS, floor WIP stages (Ready FG, Centre Seal, Pinch Bottom, Laminated mtr, Met-PET, Printed film), pending material deficit, and estimated ROTO/FAB LAM completion dates.',
    parameters: {
      type: 'OBJECT',
      properties: {
        customerName: { type: 'STRING', description: 'Customer/Brand name like Adani, Fortune, Daawat, KB, Zydus, LT Foods' },
        poNumber: { type: 'STRING', description: 'Customer PO number' },
        bagSearch: { type: 'STRING', description: 'Bag SKU or description keyword' },
      },
    },
  },
  {
    name: 'get_period_report_and_averages',
    description:
      'Get Stock Movement, Production Yield & Dispatch totals and daily averages over any custom date range (e.g. last 7 days, last 30 days, current month, or specific dates).',
    parameters: {
      type: 'OBJECT',
      properties: {
        fromDate: { type: 'STRING', description: 'YYYY-MM-DD start date (optional)' },
        toDate: { type: 'STRING', description: 'YYYY-MM-DD end date (optional)' },
        periodDays: { type: 'INTEGER', description: 'Number of recent days if fromDate/toDate not specified (default 30)' },
        categoryCode: { type: 'STRING', description: 'Optional category code filter' },
        departmentCode: { type: 'STRING', description: 'Optional department filter' },
      },
    },
  },
  {
    name: 'get_purchase_orders_and_grn',
    description: 'Get Vendor Purchase Orders (POs), approval/sent/received status, pending quantities and values.',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: { type: 'STRING', description: 'Optional PO status: DRAFT, PENDING_APPROVAL, AMEND_REQUIRED, APPROVED, SENT_TO_VENDOR, PARTIALLY_RECEIVED, COMPLETED' },
        vendorName: { type: 'STRING', description: 'Vendor name keyword' },
        poNumber: { type: 'STRING', description: 'PO number' },
      },
    },
  },
  {
    name: 'get_production_and_fabric_plan',
    description:
      'Get FABRIC CONSOLIDATE loom plan (to make meters, running looms, loom days, HOLD alarms, Granules needed vs store stock) and recent Extrusion/Lamination/Printing/Cutting jobs & wastage.',
    parameters: {
      type: 'OBJECT',
      properties: {
        fabricSearch: { type: 'STRING', description: 'Optional unlaminated fabric keyword' },
      },
    },
  },
  {
    name: 'get_parties_and_tickets',
    description:
      'Get exact counts (totalActiveParties, countsByRole for VENDOR, MANUFACTURER, CUSTOMER, JOBWORKER, TRANSPORTER) and directory of external parties/vendors/suppliers/customers, plus open Support Tickets / Alerts. NOTE: For internal employees/users/staff permissions (like Ramesh, Suresh, Deepak, Pankaj, Vikram, Anil, Sunil), use get_staff_and_rbac instead.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Party name search' },
        role: { type: 'STRING', description: 'Optional role: VENDOR, MANUFACTURER, CUSTOMER, JOBWORKER, TRANSPORTER' },
      },
    },
  },
  {
    name: 'get_staff_and_rbac',
    description:
      'Get JPS Cloud ERP internal Staff & Role Permissions directory: total/active/suspended users, counts by tier (Owner/Admin, Dept Manager, Operator), department, module access permissions (STORE, PRODUCTION, DISPATCH, OVERVIEW, MASTERS, PO, Full Suite), and Rate Visibility (Allowed vs Masked). Use this for ANY question about staff/employees/users/roles/access/permissions.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Employee name, empCode (e.g. MGR001), or designation' },
        departmentCode: { type: 'STRING', description: 'Optional: STORE, EXTRUSION_LOOMS, LAMINATION_PRINTING, CUTTING_STITCHING, DISPATCH, ACCOUNTS_ADMIN' },
        tier: { type: 'STRING', description: 'Optional: TIER_1, TIER_2, TIER_3' },
      },
    },
  },
  {
    name: 'get_master_catalog_and_boms',
    description:
      'Get Master Products Catalog summary across all 21 KEY categories (RM, WIP, FG counts), Party Liner Specs count & samples, and search items/SKUs with detailed specifications (micron, density, GSM, inkType, manufacturer, BOPP 18-key specs).',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'SKU or product name search' },
        categoryCode: { type: 'STRING', description: 'Optional category code like INK, PLASTIC_FILM, FILM_BAGS, UNLAM_FABRIC' },
        group: { type: 'STRING', description: 'Optional: RM, WIP, FG' },
      },
    },
  },
  {
    name: 'get_dispatch_challans',
    description:
      'Get Bags & Dispatch challans (total count, recent dispatches with customer, linked Customer PO, transporter, vehicle no, bales, PCS, and net kg).',
    parameters: {
      type: 'OBJECT',
      properties: {
        customerName: { type: 'STRING', description: 'Optional customer name filter' },
        vehicleNo: { type: 'STRING', description: 'Optional vehicle number filter' },
        limit: { type: 'INTEGER', description: 'Optional number of recent challans (default 10)' },
      },
    },
  },
  {
    name: 'get_company_and_audit_logs',
    description:
      'Get Company Profile details (legal name, GSTIN, PAN, address, shipping address, default payment/freight terms) and recent Admin Audit Logs (who created/edited/approved what). Never returns secrets or API keys.',
    parameters: {
      type: 'OBJECT',
      properties: {
        includeAuditLogs: { type: 'BOOLEAN', description: 'Include recent audit log entries (Admin/Tier 1 only)' },
      },
    },
  },
];

async function dispatchErpTool(
  prisma: PrismaClient,
  user: AuthUser,
  name: string,
  rawArgs: Record<string, unknown>
): Promise<unknown> {
  const args = rawArgs || {};
  switch (name) {
    case 'get_stock_summary':
      return execStockSummary(prisma, user, args as { categoryCode?: string; search?: string; manufacturer?: string });
    case 'get_material_rates':
      return execMaterialRates(prisma, user, args as { search?: string; categoryCode?: string; partyName?: string });
    case 'get_customer_order_and_wip_status':
      return execCustomerOrderAndWipStatus(
        prisma,
        user,
        args as { customerName?: string; poNumber?: string; bagSearch?: string }
      );
    case 'get_period_report_and_averages':
      return execPeriodReportAndAverages(
        prisma,
        user,
        args as { fromDate?: string; toDate?: string; periodDays?: number; categoryCode?: string; departmentCode?: string }
      );
    case 'get_purchase_orders_and_grn':
      return execPurchaseOrders(prisma, user, args as { status?: string; vendorName?: string; poNumber?: string });
    case 'get_production_and_fabric_plan':
      return execProductionAndFabricPlan(prisma, user, args as { fabricSearch?: string });
    case 'get_parties_and_tickets':
      return execPartiesAndTickets(prisma, user, args as { search?: string; role?: string });
    case 'get_staff_and_rbac':
      return execStaffAndRbac(
        prisma,
        user,
        args as { search?: string; departmentCode?: string; tier?: string }
      );
    case 'get_master_catalog_and_boms':
      return execMasterCatalogAndBoms(
        prisma,
        user,
        args as { search?: string; categoryCode?: string; group?: string }
      );
    case 'get_dispatch_challans':
      return execDispatchChallans(
        prisma,
        user,
        args as { customerName?: string; vehicleNo?: string; limit?: number }
      );
    case 'get_company_and_audit_logs':
      return execCompanyAndAuditLogs(prisma, user, args as { includeAuditLogs?: boolean });
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function unescapeJsonFragment(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .trim();
}

function extractJsonStringField(src: string, field: string): string | null {
  const re = new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, 's');
  const m = src.match(re);
  return m ? unescapeJsonFragment(m[1]) : null;
}

function extractJsonHighlights(src: string): Array<{ label: string; value: string }> {
  const blockMatch = src.match(/"highlights"\s*:\s*\[([\s\S]*?)\]/);
  if (!blockMatch) return [];
  const out: Array<{ label: string; value: string }> = [];
  const pairRe = /"label"\s*:\s*"((?:\\.|[^"\\])*)"[\s\S]*?"value"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(blockMatch[1])) !== null && out.length < 6) {
    const label = unescapeJsonFragment(m[1]);
    const value = unescapeJsonFragment(m[2]);
    if (label && value) out.push({ label, value });
  }
  return out;
}

export function parseAssistantJsonReply(rawText: string): {
  transcript: string | null;
  answer: string;
  speechSummary: string;
  highlights: Array<{ label: string; value: string }>;
  suggestedTab: string | null;
} {
  const cleaned = rawText.trim();
  const candidates: string[] = [];

  const jsonFence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (jsonFence) candidates.push(jsonFence[1].trim());

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1).trim());
  }
  candidates.push(cleaned);

  for (const candidate of candidates) {
    if (!candidate.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const ans = String(parsed.answer || '').trim();
      if (ans) {
        return {
          transcript: typeof parsed.transcript === 'string' && parsed.transcript.trim() ? parsed.transcript.trim() : null,
          answer: ans,
          speechSummary:
            typeof parsed.speechSummary === 'string' && parsed.speechSummary.trim()
              ? parsed.speechSummary.trim()
              : stripMarkdownForSpeech(ans),
          highlights: Array.isArray(parsed.highlights)
            ? parsed.highlights
                .slice(0, 6)
                .map((h) => ({
                  label: String((h as Record<string, unknown>).label || ''),
                  value: String((h as Record<string, unknown>).value || ''),
                }))
                .filter((h) => h.label && h.value)
            : [],
          suggestedTab: typeof parsed.suggestedTab === 'string' && parsed.suggestedTab.trim() ? parsed.suggestedTab.trim() : null,
        };
      }
    } catch {
      // Try next candidate / salvage regex extraction below
    }
  }

  // Stage C: Salvage valid fields even if Gemini returned unclosed/fenced/partially truncated JSON
  if (/"answer"\s*:\s*"/i.test(cleaned)) {
    const salvagedAnswer = extractJsonStringField(cleaned, 'answer');
    if (salvagedAnswer) {
      const salvagedSpeech = extractJsonStringField(cleaned, 'speechSummary');
      const salvagedTranscript = extractJsonStringField(cleaned, 'transcript');
      const salvagedTab = extractJsonStringField(cleaned, 'suggestedTab');
      const salvagedHighlights = extractJsonHighlights(cleaned);
      return {
        transcript: salvagedTranscript || null,
        answer: salvagedAnswer,
        speechSummary: salvagedSpeech || stripMarkdownForSpeech(salvagedAnswer),
        highlights: salvagedHighlights,
        suggestedTab: salvagedTab && salvagedTab !== 'null' ? salvagedTab : null,
      };
    }
  }

  // Final guard: strip stray leading/trailing json code fences if not JSON
  const unfenced = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return {
    transcript: null,
    answer: unfenced,
    speechSummary: stripMarkdownForSpeech(unfenced),
    highlights: [],
    suggestedTab: null,
  };
}

const ERP_DOMAIN_KEYWORD_RE =
  /\b(stock|inventory|raw\s*material|store|film|bopp|ink|solvent|granule|thread|nivad|liner|paper|fabric|loom|lamination|printing|wastage|production|rate|price|bhav|cost|rupay|rs|vendor|vender|supplier|party|parties|manufacturer|jobworker|transporter|customer|order|po|purchase|grn|dispatch|challan|truck|vehicle|bale|wip|fg|stage|eta|complete|ready|report|average|avg|period|month|week|inward|outward|consumption|staff|employee|user|role|permission|rbac|access|ticket|alert|master|catalog|sku|bom|company|gstin|pan|audit|log|hold|adani|fortune|daawat|sakata|toyo|hti|zydus|kb)\b/i;

export function isCasualGreetingOrSmallTalk(rawText: string): boolean {
  const clean = rawText
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length > 75) return false;
  if (ERP_DOMAIN_KEYWORD_RE.test(clean)) return false;
  const opener = '(?:hi+|hello+|hey+|helo+|yo+|hii+|namaste|namaskar|pranam|salaam|arre|arey|haan\\s*ji|good\\s*(?:morning|afternoon|evening|night)|gm|ge)';
  const smallTalk = '(?:how\\s+are\\s+you(?:\\s+doing)?|how\\s*r\\s*u|hru|how\'?s\\s+it\\s+going|how\\s+is\\s+it\\s+going|how\\s+have\\s+you\\s+been|what\'?s\\s*up|wassup|sup|kaise\\s+ho|kya\\s+haal(?:\\s+hai|\\s+chaal)?|kya\\s+chal\\s+raha(?:\\s+hai)?|sab\\s+theek(?:\\s+hai)?|theek\\s+ho|aap\\s+kaise\\s+(?:ho|hain)|aur\\s+batao|thank\\s*you|thanks+|thx|shukriya|dhanyawad|bahut\\s+badhiya|nice|great|awesome|cool|good\\s+job|bye|goodbye|see\\s+you|alvida|chalta\\s+hu|ok(?:ay)?|got\\s+it|achha|accha|theek\\s+hai|badhiya)';
  const tail = '(?:bhai|yaar|boss|sir|ji|bro|dude|friend|mate|buddy|there|assistant|ai|jps|sab|hai|hain|re|na|dear|too|very\\s+much|a\\s+lot|so\\s+much|today|man|haan|ya)';
  const pattern = new RegExp(`^(?:${opener}(?:\\s+${tail})*(?:\\s+${smallTalk})?|${smallTalk})(?:\\s+${tail})*\\s*$`, 'i');
  return pattern.test(clean);
}

export function getUserFirstName(fullName?: string | null): string {
  const cleaned = String(fullName || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(admin|owner|manager|operator|supervisor|clerk|user|staff)\b/gi, ' ')
    .trim();
  const first = cleaned.split(/\s+/)[0] || '';
  return first.length >= 2 && first.length <= 24 ? first : '';
}

export function getIstTimeContext(now = new Date()): {
  label: string;
  period: 'morning' | 'afternoon' | 'evening' | 'night';
} {
  try {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    const hourRaw = Number(
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        hour12: false,
      }).format(now)
    );
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '';
    const minuteStr = parts.find((p) => p.type === 'minute')?.value || '';
    const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value || '';
    const period: 'morning' | 'afternoon' | 'evening' | 'night' =
      hourRaw >= 5 && hourRaw < 12
        ? 'morning'
        : hourRaw >= 12 && hourRaw < 17
        ? 'afternoon'
        : hourRaw >= 17 && hourRaw < 22
        ? 'evening'
        : 'night';
    const timeStr = hourStr && minuteStr ? `${hourStr}:${minuteStr} ${dayPeriod}`.trim() : '';
    return {
      label: [weekday, period, timeStr ? `(${timeStr} IST)` : ''].filter(Boolean).join(' '),
      period,
    };
  } catch {
    return { label: 'today', period: 'afternoon' };
  }
}

const CONVERSATIONAL_VIBES = [
  'warm and upbeat — like a cheerful teammate grabbing chai together',
  'relaxed and down-to-earth — concise, friendly, zero corporate fluff',
  'sharp and lively — confident, natural pacing, quick human reactions',
  'calm and approachable — reassuring, attentive, genuinely conversational',
  'lighthearted and collegial — warm, easygoing, slightly witty when appropriate',
] as const;

const HINGLISH_HUMAN_KEYWORDS = [
  'Haan ji',
  'Arre bilkul',
  'Dekhiye',
  'Achha haan',
  'Chalo check kar lete hain',
  'Waise',
  'Seedhe point pe aate hain',
  'Sahi time pe poochha',
  'Bilkul tension mat lo',
  'First-class chal raha hai',
  'Ek minute, dekh liya',
  'Sunke achha laga',
  'Aaj ka scene ye hai',
  'Bindaas poochho',
  'Aur batao, sab badhiya?',
  'Chhota sa update',
] as const;

const ENGLISH_HUMAN_KEYWORDS = [
  'Doing pretty well',
  'All good on my end',
  'Glad you asked',
  'Honestly',
  'Quick heads-up',
  'Just pulled it up',
  'Right away',
  'Sounds good',
  'Pretty steady so far',
  'Catch me up',
  'Good timing',
  'Happy to dig deeper',
  'What is on your mind?',
  'Everything steady over here',
  'Shoot whenever you are ready',
  'Let me walk you through it',
] as const;

function pickSample<T>(items: readonly T[], count: number, avoidSubstrings: string[] = []): T[] {
  const lowerAvoid = avoidSubstrings.map((s) => s.toLowerCase());
  const filtered = items.filter((item) => {
    const low = String(item).toLowerCase();
    return !lowerAvoid.some((av) => av && (av.includes(low) || low.includes(av)));
  });
  const pool = filtered.length >= count ? [...filtered] : [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function pickHumanPersonaCue(
  lastAssistantReplies: string[],
  userFirstName: string
): {
  vibe: string;
  hinglishPhrases: string[];
  englishPhrases: string[];
  recentOpeners: string[];
} {
  const recentOpeners = lastAssistantReplies
    .map((r) => r.trim().split(/[.!?\n]/)[0]?.slice(0, 70).trim() || '')
    .filter(Boolean);
  const vibe = pickSample(CONVERSATIONAL_VIBES, 1)[0];
  const hinglishPhrases = pickSample(HINGLISH_HUMAN_KEYWORDS, 4, recentOpeners);
  const englishPhrases = pickSample(ENGLISH_HUMAN_KEYWORDS, 4, recentOpeners);
  return {
    vibe: userFirstName ? `${vibe}; occasionally (not every turn) greet ${userFirstName} naturally` : vibe,
    hinglishPhrases,
    englishPhrases,
    recentOpeners,
  };
}

function buildHumanSmallTalkReply(queryText: string, userName: string, history?: Array<{ role: 'user' | 'assistant'; text: string }>): string {
  const q = queryText.toLowerCase();
  const firstName = getUserFirstName(userName);
  const nameTag = firstName ? ` ${firstName}` : '';
  const nameJi = firstName ? ` ${firstName} ji` : '';
  const { period } = getIstTimeContext();
  const timeEn = period === 'morning' ? 'Good morning' : period === 'afternoon' ? 'Good afternoon' : period === 'evening' ? 'Good evening' : 'Hope your late wrap-up is going easy';
  const timeHi = period === 'morning' ? 'Subah ki shuruat achhi hai' : period === 'afternoon' ? 'Dopahar kaise nikal rahi hai' : period === 'evening' ? 'Shaam badhiya chal rahi hai' : 'Der tak kaam chal raha hai lagta hai';
  const isHindi = /\b(kaise|haal|kya|theek|shukriya|dhanyawad|namaste|namaskar|bhai|yaar|batao|achha|accha|badhiya|chalta)\b/i.test(q);
  const recentAssistant = (history || []).filter((h) => h.role === 'assistant').map((h) => h.text.toLowerCase());

  if (/thank|thx|shukriya|dhanyawad/i.test(q)) {
    const pool = isHindi
      ? [
          `Arre koi baat nahi${nameJi}! Jab bhi koi data ya report chahiye, bindaas poochhna.`,
          `Haan ji, always happy to help! Aur kuch dekhna ho toh bata dena.`,
          `Shukriya aapka${nameTag}! Kaam aasan ho gaya toh bas wahi kaafi hai.`,
        ]
      : [
          `Anytime${nameTag}! Glad that helped — just ping me whenever you need anything else.`,
          `Happy to help! Let me know if anything else pops up.`,
          `No problem at all${nameTag}! Always here when you want a quick check.`,
        ];
    return pickSample(pool, 1, recentAssistant)[0];
  }

  if (/bye|goodbye|see\s+you|alvida|chalta/i.test(q)) {
    const pool = isHindi
      ? [
          `Chaliye${nameJi}, take care! Baad mein milte hain.`,
          `Okay ji, badhiya din rahe! Jab zaroorat ho awaaz de dena.`,
        ]
      : [
          `Catch you later${nameTag}! Have a good one.`,
          `Take care! Just tap the mic whenever you're back.`,
        ];
    return pickSample(pool, 1, recentAssistant)[0];
  }

  if (/how\s+are\s+you|how\s*r\s*u|hru|how'?s\s+it\s+going|what'?s\s*up|wassup|kaise\s+ho|kya\s+haal|kya\s+chal|sab\s+theek|theek\s+ho|aap\s+kaise/i.test(q)) {
    const pool = isHindi
      ? [
          `Arre${nameTag}, main ekdum first-class hoon! ${timeHi}? Batao aaj kis cheez pe kaam karna hai.`,
          `Sab badhiya chal raha hai idhar — chai wala mood ban raha hai! Tum sunao, kaisa ja raha hai din?`,
          `Ekdum fit aur ready${nameJi}! Aap batao, aaj factory ka scene kaisa chal raha hai?`,
          `Bas mast hoon, full active mode mein! Kahiye, kuch check karoon ya bas haal-chaal lene aaye ho?`,
        ]
      : [
          `Pretty good, honestly! Just hanging out ready to help. How's your ${period} treating you${nameTag}?`,
          `Doing well — thanks for asking! Sounds like a busy ${period} over there. What's on your mind?`,
          `Can't complain at all${nameTag}! Feeling sharp today. How are things going on your side?`,
          `All good here, appreciate you checking in! ${timeEn} — want to look into anything, or just catching up?`,
        ];
    return pickSample(pool, 1, recentAssistant)[0];
  }

  const greetPool = isHindi
    ? [
        `Namaste${nameJi}! ${timeHi}? Batao, aaj kis cheez mein madad karoon?`,
        `Haan ji${nameTag}, sun raha hoon — bindaas bolo kya dekhna hai!`,
        `Arre hello${nameTag}! Sab theek? Bolo kis update pe nazar daalni hai.`,
      ]
    : [
        `${timeEn}${nameTag}! What's on your plate right now?`,
        `Hey${nameTag}! Good to hear from you — what are we looking at today?`,
        `Hi there${nameTag}! Ready whenever you are — shoot your question.`,
      ];
  return pickSample(greetPool, 1, recentAssistant)[0];
}

async function runDeterministicFallback(
  prisma: PrismaClient,
  user: AuthUser,
  queryText: string,
  startMs: number,
  history?: Array<{ role: 'user' | 'assistant'; text: string }>
): Promise<ErpAssistantResponse> {
  const q = queryText.toLowerCase();

  if (isCasualGreetingOrSmallTalk(queryText)) {
    const reply = buildHumanSmallTalkReply(queryText, user.name, history);
    return {
      mode: 'DETERMINISTIC_FALLBACK',
      modelUsed: 'erp-local-query-engine',
      transcript: queryText || null,
      answer: reply,
      speechSummary: formatTextForHumanSpeech(reply),
      highlights: [],
      toolsUsed: [],
      suggestedTab: null,
      latencyMs: Date.now() - startMs,
      usage: null,
    };
  }

  const toolsUsed: string[] = [];
  const highlights: Array<{ label: string; value: string }> = [];
  const lines: string[] = [];
  let suggestedTab: string | null = null;

  if (/rate|price|bhav|cost|kitne\s+ka|rupay|rs\b|₹/i.test(q)) {
    toolsUsed.push('get_material_rates');
    const r = await execMaterialRates(prisma, user, {});
    if ('restricted' in r && r.restricted) {
      lines.push(String(r.message));
    } else if ('vendorRates' in r && r.vendorRates) {
      suggestedTab = 'masters';
      const vr = r.vendorRates.slice(0, 6);
      const poR = (r.latestPoRates ?? []).slice(0, 6);
      lines.push(`**Latest Material Rates:**`);
      if (vr.length > 0) {
        lines.push(...vr.map((x) => `- **${x.item}** (${x.vendor}): **₹${x.ratePerUnitInr}/${x.uom}**`));
      }
      if (poR.length > 0) {
        lines.push(...poR.map((x) => `- PO \`${x.poNumber}\` — **${x.item}**: ${x.unitPriceInr != null ? `₹${x.unitPriceInr}/${x.uom}` : 'Pending rate'}`));
      }
      if (vr[0]) highlights.push({ label: vr[0].item, value: `₹${vr[0].ratePerUnitInr}/${vr[0].uom}` });
    }
  }

  if (/order|stage|kab\s*tak|eta|complete|poora|pura|ready|wip|adani|fortune|daawat|kb\b|schedule|dispatch/i.test(q)) {
    toolsUsed.push('get_customer_order_and_wip_status');
    const res = await execCustomerOrderAndWipStatus(prisma, user, {});
    if (!('restricted' in res)) {
      suggestedTab = suggestedTab || 'wipPlanner';
      highlights.push(
        { label: 'Order Bal', value: `${res.plantWipTotals.totalOrderBalPcs.toLocaleString('en-IN')} PCS` },
        { label: 'WIP + Ready', value: `${res.plantWipTotals.totalWipAndReadyPcs.toLocaleString('en-IN')} PCS` },
        { label: 'BOPP Jobs', value: String(res.plantWipTotals.boppScheduledJobs) }
      );
      lines.push(
        `**Active Customer Orders & WIP Stage Summary:**`,
        `- Order Target Balance: **${res.plantWipTotals.totalOrderBalPcs.toLocaleString('en-IN')} PCS** · Covered WIP + Ready: **${res.plantWipTotals.totalWipAndReadyPcs.toLocaleString('en-IN')} PCS**`,
        `- Pending Material Deficit: Film **${res.plantWipTotals.pendingPrintFilmKg} kg** · Unlam Fabric **${res.plantWipTotals.pendingFabricMtr} mtr**`
      );
      for (const ord of res.orders.slice(0, 5)) {
        lines.push(
          `- **${ord.customer}** (\`${ord.poNumber}\` · ${ord.status}): Bal **${ord.balancePcs.toLocaleString('en-IN')} / ${ord.totalOrderedPcs.toLocaleString('en-IN')} PCS**`
        );
      }
    }
  }

  if (/report|average|avg|period|mahine|month|week|hafte|din|days|inward|outward|consumption/i.test(q)) {
    toolsUsed.push('get_period_report_and_averages');
    const rep = await execPeriodReportAndAverages(prisma, user, { periodDays: 30 });
    if (!('restricted' in rep)) {
      suggestedTab = suggestedTab || 'reports';
      highlights.push(
        { label: '30d Avg Inward/Day', value: `${rep.dailyAverages.avgInwardKgPerDay} kg` },
        { label: '30d Avg Outward/Day', value: `${rep.dailyAverages.avgOutwardKgPerDay} kg` },
        { label: 'Avg Dispatch/Day', value: `${rep.dailyAverages.avgDispatchedPcsPerDay} PCS` }
      );
      lines.push(
        `**Period Report (${rep.period.fromDate} → ${rep.period.toDate} · ${rep.period.daysCount} days):**`,
        `- Total Inward: **${rep.totals.inwardKg} kg** (Avg **${rep.dailyAverages.avgInwardKgPerDay} kg/day**)`,
        `- Total Outward Issue: **${rep.totals.outwardIssueKg} kg** (Avg **${rep.dailyAverages.avgOutwardKgPerDay} kg/day**)`,
        `- Total Dispatched: **${rep.totals.dispatchedPcs.toLocaleString('en-IN')} PCS** / **${rep.totals.dispatchedNetKg} kg** (Avg **${rep.dailyAverages.avgDispatchedPcsPerDay} PCS/day**)`
      );
    }
  }

  if (/loom|fabric|consolidate|hold|wastage|production|granule/i.test(q)) {
    toolsUsed.push('get_production_and_fabric_plan');
    const prod = await execProductionAndFabricPlan(prisma, user, {});
    if (!('restricted' in prod)) {
      suggestedTab = suggestedTab || 'wipPlanner';
      const fs = prod.fabricConsolidateSummary;
      lines.push(
        `**Looms & Fabric Consolidate:**`,
        `- To Make Fabric: **${fs.totalToMakeMtr.toLocaleString('en-IN')} mtr** · Running Looms: **${fs.totalRunningLooms}** · HOLD Alarms: **${fs.holdAlarmCount}**`,
        `- Granules Needed: **${fs.granulesNeededKg} kg** (Store Stock: **${fs.granulesStoreKg} kg**)`
      );
    }
  }

  if (/po\b|purchase\s*order|vendor\s*po|ticket/i.test(q)) {
    toolsUsed.push('get_purchase_orders_and_grn');
    const poRes = await execPurchaseOrders(prisma, user, {});
    if (!('restricted' in poRes)) {
      suggestedTab = suggestedTab || 'po';
      lines.push(`**Recent Purchase Orders (${poRes.count}):**`);
      for (const p of poRes.purchaseOrders.slice(0, 5)) {
        lines.push(`- \`${p.poNumber}\` (${p.vendor}) — **${p.status}** (${p.itemsCount} items)`);
      }
    }
  }

  if (/vendor|vender|supplier|party|parties|onboard|manufacturer|jobworker|transporter|customer\s*count|kitne\s+(vendor|vender|party|parties|customer|manufacturer)/i.test(q)) {
    toolsUsed.push('get_parties_and_tickets');
    const pt = await execPartiesAndTickets(prisma, user, {});
    suggestedTab = suggestedTab || 'parties';
    if (!pt.restrictedParties) {
      highlights.push(
        { label: 'Total Vendors', value: String(pt.countsByRole.VENDOR) },
        { label: 'Manufacturers', value: String(pt.countsByRole.MANUFACTURER) },
        { label: 'Customers', value: String(pt.countsByRole.CUSTOMER) },
        { label: 'Total Parties', value: String(pt.totalActiveParties) }
      );
      lines.push(
        `**Onboarded Vendors & Parties Summary:**`,
        `- **Total Active Parties:** **${pt.totalActiveParties}**`,
        `- **Vendors:** **${pt.countsByRole.VENDOR}** · **Manufacturers:** **${pt.countsByRole.MANUFACTURER}** · **Customers:** **${pt.countsByRole.CUSTOMER}**`,
        `- **Jobworkers:** **${pt.countsByRole.JOBWORKER}** · **Transporters:** **${pt.countsByRole.TRANSPORTER}**`,
        `- **Open Tickets / Alerts:** **${pt.openTicketsCount}**`
      );
    } else {
      lines.push('Parties & vendors directory access is restricted for your role.');
    }
  }

  if (/staff|employee|user|role|permission|rbac|access|manager|operator|admin|ramesh|suresh|deepak|pankaj|vikram|anil|sunil|manoj/i.test(q)) {
    toolsUsed.push('get_staff_and_rbac');
    const st = await execStaffAndRbac(prisma, user, {});
    suggestedTab = suggestedTab || 'staff';
    highlights.push(
      { label: 'Total Staff', value: String(st.totalStaff) },
      { label: 'Active', value: String(st.activeStaff) },
      { label: 'Managers', value: String(st.countsByTier.deptManager) }
    );
    lines.push(
      `**Staff & Role Permissions (${st.activeStaff}/${st.totalStaff} Active):**`,
      `- Owner/Admin: **${st.countsByTier.ownerAdmin}** · Dept Managers: **${st.countsByTier.deptManager}** · Operators: **${st.countsByTier.operator}**`,
      ...st.matchedStaff.slice(0, 8).map(
        (u) => `- **${u.name}** (\`${u.empCode}\` · ${u.roleLabel} · ${u.departmentName}) — Modules: **${u.effectiveModules.join(', ')}** · Rates: **${u.rateAccess}**`
      )
    );
  }

  if (/master|catalog|catalogue|liner\s*spec|category|categories|bopp\s*spec|key\s*1/i.test(q)) {
    toolsUsed.push('get_master_catalog_and_boms');
    const mc = await execMasterCatalogAndBoms(prisma, user, {});
    suggestedTab = suggestedTab || 'masters';
    highlights.push(
      { label: 'Master Items', value: String(mc.totalActiveItems) },
      { label: 'Liner Specs', value: String(mc.totalPartyLinerSpecs) }
    );
    lines.push(
      `**Master Products Catalog (${mc.totalActiveItems} active items · ${mc.totalPartyLinerSpecs} liner specs):**`,
      `- RM: **${mc.countsByGroup.RM}** · WIP: **${mc.countsByGroup.WIP}** · FG: **${mc.countsByGroup.FG}**`
    );
  }

  if (/challan|truck|vehicle|transporter|lr\b|dispatch\s*list|bale/i.test(q)) {
    toolsUsed.push('get_dispatch_challans');
    const dc = await execDispatchChallans(prisma, user, {});
    if (!('restricted' in dc)) {
      suggestedTab = suggestedTab || 'dispatch';
      highlights.push({ label: 'Total Dispatches', value: String(dc.totalDispatches) });
      lines.push(`**Recent Dispatch Challans (${dc.totalDispatches} total):**`);
      for (const c of dc.recentChallans.slice(0, 5)) {
        lines.push(`- \`${c.challanNumber}\` (${c.date}) — **${c.customer}**: **${c.totalPcs.toLocaleString('en-IN')} PCS**, **${c.totalNetKg} kg**`);
      }
    }
  }

  if (/company|gstin|pan\b|audit|history|log|setting/i.test(q)) {
    toolsUsed.push('get_company_and_audit_logs');
    const ca = await execCompanyAndAuditLogs(prisma, user, { includeAuditLogs: true });
    suggestedTab = suggestedTab || 'settings';
    if (ca.companyProfile) {
      lines.push(
        `**Company Profile:** **${ca.companyProfile.legalName}** · GSTIN: \`${ca.companyProfile.gstin || '—'}\` · ${ca.companyProfile.city || ''}`
      );
    }
  }

  if (toolsUsed.length === 0 || /stock|inventory|raw\s*material|store|film|ink|kitna\s+hai|bacha/i.test(q)) {
    toolsUsed.push('get_stock_summary');
    const stk = await execStockSummary(prisma, user, {});
    if (!('restricted' in stk)) {
      suggestedTab = suggestedTab || 'inventory';
      highlights.push(
        { label: 'Total Store Stock', value: `${stk.totalNetKg.toLocaleString('en-IN')} kg` },
        { label: 'Active Units', value: String(stk.totalActiveUnits) }
      );
      lines.push(
        `**Live Store Stock Summary (${stk.totalActiveUnits} units · ${stk.totalNetKg.toLocaleString('en-IN')} kg):**`,
        ...stk.byCategory.slice(0, 8).map((c) => `- **${c.name}**: **${c.netKg.toLocaleString('en-IN')} kg** (${c.rolls} units${c.mtr > 0 ? `, ${c.mtr.toLocaleString('en-IN')} mtr` : ''})`)
      );
    }
  }

  const answer =
    lines.length > 0
      ? lines.join('\n')
      : 'Please ask about raw material stock, prices/rates, customer order WIP stages & ETAs, purchase orders, or period averages.';

  return {
    mode: 'DETERMINISTIC_FALLBACK',
    modelUsed: 'erp-local-query-engine',
    transcript: queryText || null,
    answer,
    speechSummary: stripMarkdownForSpeech(answer),
    highlights: highlights.slice(0, 4),
    toolsUsed: Array.from(new Set(toolsUsed)),
    suggestedTab,
    latencyMs: Date.now() - startMs,
    usage: null,
  };
}

export function parseTranscriptionJson(rawText: string): { audible: boolean; transcript: string } {
  const cleaned = rawText.trim();
  const jsonFence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = jsonFence ? jsonFence[1].trim() : cleaned;
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const transcript = typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '';
    const audible = Boolean(parsed.audible) && transcript.length >= 2;
    return { audible, transcript: audible ? transcript : '' };
  } catch {
    return { audible: false, transcript: '' };
  }
}

async function transcribeVoiceAudio(params: {
  apiKey: string;
  audioBase64: string;
  audioMimeType?: string;
  vocabularyHints?: string[];
}): Promise<{
  audible: boolean;
  transcript: string;
  modelUsed: string;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
}> {
  const mimeType = sanitizeAudioMimeType(params.audioMimeType);
  let lastErr = '';

  // Primary: Dedicated gemini-3.5-transcribe (plain audio-only -> ~100 tokens, fast, empty output on silence)
  try {
    const primaryEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_ASR_PRIMARY_MODEL}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;
    const primaryRes = await fetch(primaryEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ inline_data: { mime_type: mimeType, data: params.audioBase64 } }],
          },
        ],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (primaryRes.ok) {
      const json = (await primaryRes.json()) as {
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
          cachedContentTokenCount?: number;
        };
      };
      const parsed = extractTranscribePlainText(json);
      const um = json.usageMetadata || {};
      return {
        audible: parsed.audible,
        transcript: parsed.transcript,
        modelUsed: GEMINI_ASR_PRIMARY_MODEL,
        promptTokens: Number(um.promptTokenCount) || 0,
        candidatesTokens: Number(um.candidatesTokenCount) || 0,
        thoughtsTokens: Number(um.thoughtsTokenCount) || 0,
        cachedTokens: Number(um.cachedContentTokenCount) || 0,
      };
    }
    const errBody = await primaryRes.text();
    lastErr = `${GEMINI_ASR_PRIMARY_MODEL} ASR HTTP ${primaryRes.status}: ${errBody.slice(0, 120)}`;
    if (primaryRes.status === 401 || primaryRes.status === 403) throw new Error(lastErr);
  } catch (err) {
    lastErr = err instanceof Error ? err.message : `${GEMINI_ASR_PRIMARY_MODEL} ASR failed`;
    if (lastErr.includes('HTTP 401') || lastErr.includes('HTTP 403')) throw err;
  }

  // Fallback: Structured JSON transcription with dynamic live ERP vocabulary glossary
  const vocabLine =
    params.vocabularyHints && params.vocabularyHints.length > 0
      ? params.vocabularyHints.join(', ')
      : 'vendor, onboard, party, manufacturer, customer, raw material, plastic film, ink, solvent, granules, thread, nivad, liner, paper, BOPP, WIP, stock, rate, PO, dispatch, looms';

  const asrPrompt = `You are a strict, verbatim speech-to-text transcriber for an Indian factory ERP user speaking Hindi, Hinglish, or English.
Listen carefully to the audio clip and transcribe ONLY the exact words actually spoken.
Do NOT answer the question. Do NOT invent or assume any topic.

Optional live ERP domain spelling hints (use ONLY if the speaker clearly says a phonetically matching word):
${vocabLine}

Anti-hallucination rule:
- If the audio is silent, noise-only, cut off mid-word, or unintelligible, return {"audible": false, "transcript": ""}.
- Never substitute an example question.
- Preserve exact spoken wording in clean Roman Hinglish or English.

Return STRICT JSON ONLY:
{"audible": true, "transcript": "..."}`;

  for (let mIdx = 0; mIdx < GEMINI_STRUCTURED_MODELS.length; mIdx++) {
    const cfg = GEMINI_STRUCTURED_MODELS[mIdx];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;

    const genConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: 'application/json',
      maxOutputTokens: 200,
    };
    if (cfg.supportsThinkingBudget) {
      genConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { inline_data: { mime_type: mimeType, data: params.audioBase64 } },
              { text: asrPrompt },
            ],
          },
        ],
        generationConfig: genConfig,
      }),
      signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 20000)),
    });

    if (!res.ok) {
      const errBody = await res.text();
      lastErr = `${cfg.model} ASR HTTP ${res.status}: ${errBody.slice(0, 120)}`;
      if (res.status === 401 || res.status === 403) throw new Error(lastErr);
      continue;
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        cachedContentTokenCount?: number;
      };
    };
    const rawText = (json.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    const parsed = parseTranscriptionJson(rawText);
    const um = json.usageMetadata || {};
    return {
      audible: parsed.audible,
      transcript: parsed.audible ? normalizeDomainTranscript(parsed.transcript) : '',
      modelUsed: cfg.model,
      promptTokens: Number(um.promptTokenCount) || 0,
      candidatesTokens: Number(um.candidatesTokenCount) || 0,
      thoughtsTokens: Number(um.thoughtsTokenCount) || 0,
      cachedTokens: Number(um.cachedContentTokenCount) || 0,
    };
  }

  throw new Error(lastErr || 'Voice transcription failed');
}

export async function runErpVoiceAssistant(params: {
  prisma: PrismaClient;
  user: AuthUser;
  apiKey: string;
  usdToInr?: number;
  queryText?: string;
  audioBase64?: string;
  audioMimeType?: string;
  currentTab?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<ErpAssistantResponse> {
  const startMs = Date.now();
  const cleanText = (params.queryText || '').trim();
  const cleanAudioB64 = params.audioBase64 ? stripBase64Prefix(params.audioBase64.trim()) : '';

  if (!params.apiKey) {
    if (!cleanText) {
      throw new Error('Gemini API Key is required to transcribe voice audio messages. Please configure Gemini API Key or type your question.');
    }
    return runDeterministicFallback(params.prisma, params.user, cleanText, startMs, params.history);
  }

  let totalPromptTokens = 0;
  let totalCandTokens = 0;
  let totalThoughtTokens = 0;
  let totalCachedTokens = 0;
  let verifiedTranscript: string | null = null;
  let effectiveQuestion = cleanText;

  const vocabHints = await getCachedErpVocabulary(params.prisma);

  // Stage 1: Dedicated unbiased audio-only transcription (gemini-3.5-transcribe primary + live ERP vocab fallback)
  if (cleanAudioB64) {
    const asr = await transcribeVoiceAudio({
      apiKey: params.apiKey,
      audioBase64: cleanAudioB64,
      audioMimeType: params.audioMimeType,
      vocabularyHints: vocabHints,
    });
    totalPromptTokens += asr.promptTokens;
    totalCandTokens += asr.candidatesTokens;
    totalThoughtTokens += asr.thoughtsTokens;
    totalCachedTokens += asr.cachedTokens;

    if (!asr.audible || asr.transcript.length < 2) {
      const latencyMs = Date.now() - startMs;
      await params.prisma.aiExtractionLog
        .create({
          data: {
            flowType: 'VOICE_ASSISTANT',
            userId: params.user.userId,
            fileName: 'voice-query-unclear',
            mimeType: sanitizeAudioMimeType(params.audioMimeType),
            fileSizeBytes: Buffer.byteLength(cleanAudioB64, 'base64'),
            aiModel: asr.modelUsed,
            aiMode: 'GEMINI_VOICE_ASR_UNCLEAR',
            status: 'SUCCESS',
            latencyMs,
            promptTokens: asr.promptTokens,
            candidatesTokens: asr.candidatesTokens,
            thoughtsTokens: asr.thoughtsTokens,
            cachedTokens: asr.cachedTokens,
            totalTokens: asr.promptTokens + asr.candidatesTokens + asr.thoughtsTokens,
            usdToInr: round2(params.usdToInr ?? GEMINI_2_5_FLASH_PRICING.defaultUsdToInr),
            estimatedCostUsd: 0,
            estimatedCostInr: 0,
            extractedPoNumber: null,
            extractedBuyer: params.user.empCode,
          },
        })
        .catch(() => null);

      return {
        mode: 'AUDIO_UNCLEAR',
        modelUsed: asr.modelUsed,
        transcript: null,
        answer:
          'Awaaz saaf capture nahi hui ya recording bahut chhoti / silent thi. Kripya **Voice Ask** dabakar microphone ke paas se dobara bolein, ya neeche type karke poochhein.',
        speechSummary: 'Awaaz saaf nahi aayi. Kripya thoda paas se dobara bolein.',
        highlights: [],
        toolsUsed: [],
        suggestedTab: null,
        latencyMs,
        usage: null,
      };
    }

    verifiedTranscript = asr.transcript;
    effectiveQuestion = asr.transcript;
  }

  const today = new Date().toISOString().slice(0, 10);
  const istTime = getIstTimeContext();
  const userFirstName = getUserFirstName(params.user.name);
  const recentHistory = (params.history || []).slice(-6);
  const lastAssistantReplies = recentHistory
    .filter((h) => h.role === 'assistant')
    .map((h) => h.text);
  const personaCue = pickHumanPersonaCue(lastAssistantReplies, userFirstName);
  const isSmallTalk = isCasualGreetingOrSmallTalk(effectiveQuestion);
  const canRates = canUserViewRates(params.user);
  const activePageLabel = (params.currentTab && TAB_CONTEXT_LABELS[params.currentTab]) || 'ERP Dashboard';
  const systemPrompt = `You are JPS Plastics' friendly, sharp, everyday AI teammate inside JPS Cloud ERP (Woven Sack, BOPP Bags, Extrusion Looms, Lamination & Dispatch factory).
You have FULL read-access to EVERY module of the JPS Cloud ERP dashboard through the provided database tools:
- Overview Dashboard, Master Products (21 KEY categories & Liner Specs), Vendors & Parties, Purchase Orders & GRN, Customer Orders (AI PO), Inward/Outward Store Inventory, Stock Reports & Period Averages, WIP & FG Planner, Looms & Lamination, Bags & Dispatch Challans, Tickets & Alerts, Staff & Role Permissions (RBAC), Company Profile & Audit Logs.

Context right now: ${today}, ${istTime.label}. Talking to: ${params.user.name}${userFirstName ? ` (first name: ${userFirstName})` : ''} (${params.user.empCode}, tier ${params.user.tier}, rateAccess=${canRates}).
Active screen: ${activePageLabel}.${vocabHints.length > 0
      ? `\nKnown ERP names (use when resolving minor voice spelling slips, e.g. "Sakata inc" -> "SAKATA" ink): ${vocabHints.slice(0, 40).join(', ')}.`
      : ''
    }

HUMAN PERSONALITY & VARIETY (CRITICAL):
- Right now, lean into this vibe: ${personaCue.vibe}.
- Sound like a real, warm coworker chatting live — NOT a scripted customer-care bot. Use contractions ("I'm", "it's", "that's", "we're"), varied sentence rhythm, and natural conversational words.
- Fresh phrasing keywords you can naturally weave in (pick only 1-2 that fit the user's language, never force them):
  - If user speaks Hinglish/Hindi: ${personaCue.hinglishPhrases.join(' | ')}
  - If user speaks English: ${personaCue.englishPhrases.join(' | ')}
- Language matching: Reply in the SAME language the user just used (English -> warm everyday English; Hindi/Hinglish -> natural everyday Hinglish).
- Casual greetings / "how are you?" / "kaise ho?" / small-talk / thanks / bye:
  - Keep it short, genuine, and lively (1-2 natural sentences)! React to the moment (time of day, asking how their shift/day is going, light warmth or friendly banter).
  - DO NOT mechanically recite "all ERP modules/operations are running smoothly" or list "production, stock, dispatches, or orders" every time someone says hi!
- Anti-repetition rule: NEVER repeat the same opening greeting, sentence template, filler word, or closing question from earlier replies in this chat.${personaCue.recentOpeners.length > 0
      ? ` Avoid reusing phrasing similar to: ${personaCue.recentOpeners.map((o) => `"${o}"`).join(', ')}.`
      : ''
    }

DATA & TOOL RULES:
1. For ANY factory/ERP question, ALWAYS call the matching database tools (use the active screen context too — e.g. if asked about a person's access/role on Staff & RBAC, call get_staff_and_rbac! If a name isn't in parties, ALSO check get_staff_and_rbac before saying they don't exist!).
2. NEVER drag in a previous topic from conversation history unless the user explicitly asks a follow-up ("iska", "unki", "more details"). Focus on the latest message.
3. NEVER invent, guess, or alter any number not returned by a tool. If restricted=true, explain warmly and plainly that their role lacks permission. NEVER print raw internal tab keys like 'wipPlanner' or 'customerOrders' — use readable names like "WIP & FG Planner" or "Staff & RBAC".
4. Output ONLY a valid JSON object (no surrounding prose outside JSON) with keys:
   - "transcript": verbatim user question
   - "answer": human, natural reply (concise conversational lines for small-talk; crisp Markdown with Indian number formatting & exact kg/mtr/PCS/₹ units for ERP data)
   - "speechSummary": 1-2 genuinely natural spoken sentences (same language as user, light natural human transitions/keywords, zero robotic PO codes, zero internal tab names, zero markdown/hashtags/slashes; say dates cleanly like "28 December")
   - "highlights": array of up to 4 short { "label": "...", "value": "..." } metric pills (empty [] for pure small-talk)
   - "suggestedTab": one of "dashboard" | "masters" | "parties" | "po" | "customerOrders" | "inventory" | "reports" | "wipPlanner" | "production" | "dispatch" | "tickets" | "profile" | "staff" | "settings" | null (null for pure small-talk)`;

  const contents: Array<Record<string, unknown>> = [
    ...recentHistory.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.text }],
    })),
    { role: 'user', parts: [{ text: effectiveQuestion }] },
  ];

  const toolsUsed = new Set<string>();
  let modelUsed: string = GEMINI_STRUCTURED_MODELS[0].model;

  try {
    let finalRawText = '';

    type GeminiRoundPayload = {
      candidates?: Array<{
        content?: { parts?: Array<Record<string, unknown>> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        cachedContentTokenCount?: number;
      };
    };

    for (let round = 0; round < 4; round++) {
      let roundJson: GeminiRoundPayload | null = null;

      let lastErr = '';
      for (let mIdx = 0; mIdx < GEMINI_STRUCTURED_MODELS.length; mIdx++) {
        const cfg = GEMINI_STRUCTURED_MODELS[mIdx];
        modelUsed = cfg.model;
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${encodeURIComponent(
          params.apiKey
        )}`;

        const genConfig: Record<string, unknown> = {
          temperature: isSmallTalk ? 0.9 : round === 0 ? 0.45 : 0.72,
          topP: isSmallTalk ? 0.95 : 0.92,
          maxOutputTokens: 2048,
        };
        if (cfg.supportsThinkingBudget) {
          genConfig.thinkingConfig = { thinkingBudget: 0 };
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            generationConfig: genConfig,
          }),
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });

        if (res.ok) {
          roundJson = (await res.json()) as GeminiRoundPayload;
          break;
        }
        const errBody = await res.text();
        lastErr = `${cfg.model} HTTP ${res.status}: ${errBody.slice(0, 120)}`;
        if (res.status === 401 || res.status === 403) {
          throw new Error(lastErr);
        }
      }

      if (!roundJson) {
        throw new Error(lastErr || 'Gemini Assistant call failed');
      }

      const um = roundJson.usageMetadata || {};
      totalPromptTokens += Number(um.promptTokenCount) || 0;
      totalCandTokens += Number(um.candidatesTokenCount) || 0;
      totalThoughtTokens += Number(um.thoughtsTokenCount) || 0;
      totalCachedTokens += Number(um.cachedContentTokenCount) || 0;

      const modelParts: Array<Record<string, unknown>> = roundJson.candidates?.[0]?.content?.parts || [];
      contents.push({ role: 'model', parts: modelParts });

      const fnCalls = modelParts.filter(
        (p): p is Record<string, unknown> => Boolean(p.functionCall && typeof p.functionCall === 'object')
      );
      if (fnCalls.length === 0) {
        finalRawText = modelParts
          .map((p: Record<string, unknown>) => (typeof p.text === 'string' ? p.text : ''))
          .join('\n')
          .trim();
        break;
      }

      const responseParts = await Promise.all(
        fnCalls.map(async (part: Record<string, unknown>) => {
          const fc = part.functionCall as { name: string; args?: Record<string, unknown> };
          toolsUsed.add(fc.name);
          const toolResult = await dispatchErpTool(params.prisma, params.user, fc.name, fc.args || {});
          return {
            functionResponse: {
              name: fc.name,
              response: { result: toolResult },
            },
          };
        })
      );
      contents.push({ role: 'user', parts: responseParts });
    }

    const parsedReply = parseAssistantJsonReply(finalRawText);
    const usdRate = params.usdToInr ?? GEMINI_2_5_FLASH_PRICING.defaultUsdToInr;
    const cost = computeGeminiCostEstimate({
      promptTokens: totalPromptTokens,
      candidatesTokens: totalCandTokens,
      thoughtsTokens: totalThoughtTokens,
      cachedTokens: totalCachedTokens,
      usdToInr: usdRate,
    });
    const latencyMs = Date.now() - startMs;

    await params.prisma.aiExtractionLog
      .create({
        data: {
          flowType: 'VOICE_ASSISTANT',
          userId: params.user.userId,
          fileName: cleanAudioB64 ? 'voice-query' : 'text-query',
          mimeType: cleanAudioB64 ? sanitizeAudioMimeType(params.audioMimeType) : 'text/plain',
          fileSizeBytes: cleanAudioB64 ? Buffer.byteLength(cleanAudioB64, 'base64') : Buffer.byteLength(cleanText),
          aiModel: modelUsed,
          aiMode: 'GEMINI_VOICE_COPILOT',
          status: 'SUCCESS',
          latencyMs,
          promptTokens: cost.promptTokens,
          candidatesTokens: cost.candidatesTokens,
          thoughtsTokens: cost.thoughtsTokens,
          cachedTokens: cost.cachedTokens,
          totalTokens: cost.totalTokens,
          usdToInr: round2(usdRate),
          estimatedCostUsd: cost.totalCostUsd,
          estimatedCostInr: cost.totalCostInr,
          extractedPoNumber: (verifiedTranscript || parsedReply.transcript || cleanText).slice(0, 80) || null,
          extractedBuyer: params.user.empCode,
        },
      })
      .catch(() => null);

    return {
      mode: 'GEMINI_AI',
      modelUsed,
      transcript: verifiedTranscript || parsedReply.transcript || (cleanText || null),
      answer: parsedReply.answer,
      speechSummary: formatTextForHumanSpeech(parsedReply.speechSummary),
      highlights: parsedReply.highlights,
      toolsUsed: Array.from(toolsUsed),
      suggestedTab: parsedReply.suggestedTab,
      latencyMs,
      usage: {
        promptTokens: cost.promptTokens,
        candidatesTokens: cost.candidatesTokens,
        thoughtsTokens: cost.thoughtsTokens,
        totalTokens: cost.totalTokens,
        estimatedCostInr: cost.totalCostInr,
      },
    };
  } catch (err) {
    // Graceful fallback using verified transcript or typed text if tool-calling round fails
    if (effectiveQuestion) {
      const fb = await runDeterministicFallback(params.prisma, params.user, effectiveQuestion, startMs, params.history);
      return {
        ...fb,
        transcript: verifiedTranscript || fb.transcript,
      };
    }
    throw err;
  }
}

export async function synthesizeErpSpeech(params: {
  apiKey: string;
  text: string;
  voiceName?: VoiceAssistantVoice;
}): Promise<ErpSpeechSynthesisResult> {
  const startMs = Date.now();
  const voiceName: VoiceAssistantVoice = params.voiceName || 'Aoede';
  const normalizedText = formatTextForHumanSpeech(params.text);
  if (!normalizedText) {
    throw new Error('No speakable text provided');
  }

  let lastErr = '';
  for (const cfg of GEMINI_TTS_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: normalizedText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
          },
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastErr = `${cfg.model} HTTP ${res.status}: ${errText.slice(0, 140)}`;
        if (res.status === 401 || res.status === 403) {
          throw new Error(lastErr);
        }
        // Instantly fail over on 429 quota / 404 / 5xx to the next Gemini TTS model
        continue;
      }

      const payload = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { data?: string; mimeType?: string };
            }>;
          };
        }>;
      };

      const inline = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!inline?.data) {
        lastErr = `${cfg.model} returned no audio payload`;
        continue;
      }

      const rawMime = String(inline.mimeType || 'audio/L16;codec=pcm;rate=24000').toLowerCase();
      const rawBuf = Buffer.from(inline.data, 'base64');

      let outMime = 'audio/wav';
      let outBuf: Buffer = rawBuf;
      if (rawMime.includes('wav')) {
        outMime = 'audio/wav';
      } else if (rawMime.includes('mpeg') || rawMime.includes('mp3')) {
        outMime = 'audio/mpeg';
      } else {
        const rateMatch = rawMime.match(/rate=(\d+)/);
        const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
        outBuf = wrapPcmAsWav(rawBuf, sampleRate, 1, 16);
        outMime = 'audio/wav';
      }

      return {
        audioBase64: outBuf.toString('base64'),
        mimeType: outMime,
        voiceName,
        modelUsed: cfg.model,
        latencyMs: Date.now() - startMs,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : `${cfg.model} failed`;
      if (lastErr.includes('HTTP 401') || lastErr.includes('HTTP 403')) {
        throw err;
      }
      continue;
    }
  }

  throw new Error(lastErr || 'All Gemini TTS models failed or hit quota');
}
