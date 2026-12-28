import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { voiceAssistantQuerySchema, voiceAssistantSpeakSchema } from '@jps/shared';
import { buildApp } from '../app.js';
import {
  extractTranscribePlainText,
  formatTextForHumanSpeech,
  getUserFirstName,
  isCasualGreetingOrSmallTalk,
  normalizeDomainTranscript,
  parseAssistantJsonReply,
  parseTranscriptionJson,
  pickHumanPersonaCue,
  wrapPcmAsWav,
} from '../lib/erpAssistantEngine.js';
import { prisma } from '../lib/prisma.js';

describe('AI Voice & ERP Copilot Assistant Guardrails & RBAC', () => {
  it('validates voiceAssistantQuerySchema and enforces auth on assistant routes', async () => {
    const emptyParsed = voiceAssistantQuerySchema.safeParse({});
    assert.equal(emptyParsed.success, false);

    const textParsed = voiceAssistantQuerySchema.safeParse({ queryText: 'Stock summary batao' });
    assert.equal(textParsed.success, true);

    const audioParsed = voiceAssistantQuerySchema.safeParse({
      audioBase64: 'UklGRiQAAABXQVZF',
      audioMimeType: 'audio/webm;codecs=opus',
    });
    assert.equal(audioParsed.success, true);

    const app = await buildApp();
    try {
      const unauth = await app.inject({ method: 'GET', url: '/api/v1/assistant/status' });
      assert.equal(unauth.statusCode, 401);

      const unauthPost = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        payload: { queryText: 'test' },
      });
      assert.equal(unauthPost.statusCode, 401);

      const ownerToken = app.jwt.sign({
        userId: 'u1',
        empCode: 'OWN001',
        name: 'Owner',
        tier: 'TIER_1',
        departmentId: 'd1',
        departmentCode: 'ACCOUNTS_ADMIN',
        canViewRates: true,
      });

      const badPayload = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { queryText: '' },
      });
      assert.equal(badPayload.statusCode, 400);

      // Speak schema + PCM->WAV conversion + auth & validation guards
      const unauthSpeak = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/speak',
        payload: { text: 'Hello' },
      });
      assert.equal(unauthSpeak.statusCode, 401);

      const badSpeak = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/speak',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { text: '' },
      });
      assert.equal(badSpeak.statusCode, 400);

      assert.equal(voiceAssistantSpeakSchema.safeParse({ text: 'Hello ERP', voiceName: 'Aoede' }).success, true);
      assert.equal(voiceAssistantSpeakSchema.safeParse({ text: 'Hello', voiceName: 'InvalidVoice' }).success, false);

      const wav = wrapPcmAsWav(Buffer.alloc(4800), 24000, 1, 16);
      assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
      assert.equal(wav.readUInt32LE(24), 24000);
      assert.equal(wav.length, 44 + 4800);

      const spoken = formatTextForHumanSpeech(
        "#### Adani ka PO-WIP-FORTUNE-26 28-Dec-2026 tak 3,09,090 PCS ready hoga. Check 'wipPlanner'."
      );
      assert.doesNotMatch(spoken, /###|wipPlanner|PO-WIP/);
      assert.match(spoken, /28 December 2026/);
      assert.match(spoken, /pieces/);

      // Anti-hallucination transcription JSON parsing
      assert.deepEqual(
        parseTranscriptionJson('{"audible": true, "transcript": "Humare paas total kitne vendors onboard hain?"}'),
        { audible: true, transcript: 'Humare paas total kitne vendors onboard hain?' }
      );
      assert.deepEqual(parseTranscriptionJson('{"audible": false, "transcript": "Adani"}'), {
        audible: false,
        transcript: '',
      });
      assert.deepEqual(parseTranscriptionJson('not json'), { audible: false, transcript: '' });

      // gemini-3.5-transcribe plain/audioTranscription extraction + domain phonetic cleanup
      assert.deepEqual(
        extractTranscribePlainText({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Ramesh, store manager, aur Sakata inc ka current stock aur rate batao.',
                    audioTranscription: {
                      text: 'Ramesh, store manager, aur Sakata inc ka current stock aur rate batao.',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { audible: true, transcript: 'Ramesh, store manager, aur Sakata ink ka current stock aur rate batao.' }
      );
      assert.deepEqual(extractTranscribePlainText({ candidates: [{ finishReason: 'STOP' }] }), {
        audible: false,
        transcript: '',
      });
      assert.equal(normalizeDomainTranscript('bop bags ke total kitne vender on board hain'), 'BOPP bags ke total kitne vendor onboard hain');
      assert.match(formatTextForHumanSpeech('BOPP WIP GSM PO GRN ₹500'), /B O P P.*W I P.*G S M.*P O.*G R N.*rupees 500/);

      // Unclosed / truncated JSON fence salvage (prevents raw JSON ever leaking into UI or TTS)
      const brokenJson = [
        '```json',
        '{',
        '  "transcript": "Black ink ka kitna stock hai hamare pass?",',
        '  "answer": "Hamare store mein total **121 Kg** black ink ka stock available hai.\\n1. **BLACK 1000**: 60 Kg",',
        '  "speechSummary": "Boss, black ink ka total 121 kilo stock pada hai store mein.",',
        '  "highlights": [',
        '    { "label": "Total Black Ink", "value": "121 Kg" }',
        '  ],',
        '  "suggestedTab": "inventory"',
      ].join('\n');
      const salvaged = parseAssistantJsonReply(brokenJson);
      assert.doesNotMatch(salvaged.answer, /"transcript"|"speechSummary"/);
      assert.match(salvaged.answer, /121 Kg/);
      assert.match(salvaged.answer, /\n1\. \*\*BLACK 1000\*\*/);
      assert.equal(salvaged.speechSummary, 'Boss, black ink ka total 121 kilo stock pada hai store mein.');
      assert.deepEqual(salvaged.highlights, [{ label: 'Total Black Ink', value: '121 Kg' }]);
      assert.equal(salvaged.suggestedTab, 'inventory');

      // Human conversational variety helpers (small-talk detection, first-name extraction, anti-repetition cues)
      assert.equal(isCasualGreetingOrSmallTalk('Hey, how are you?'), true);
      assert.equal(isCasualGreetingOrSmallTalk('Kaise ho bhai?'), true);
      assert.equal(isCasualGreetingOrSmallTalk('Thanks a lot!'), true);
      assert.equal(isCasualGreetingOrSmallTalk('Hey how are you, black ink stock batao'), false);
      assert.equal(getUserFirstName('Manoj Admin (Owner)'), 'Manoj');
      const cue = pickHumanPersonaCue(['I am doing great! Everything is running smoothly.'], 'Manoj');
      assert.equal(cue.hinglishPhrases.length, 4);
      assert.equal(cue.englishPhrases.length, 4);
      assert.ok(cue.recentOpeners.some((o) => o.includes('I am doing great')));
    } finally {
      await app.close();
    }
  });

  it('scopes rates strictly by RBAC and answers stock, rate, and period averages accurately via ERP query engine', async () => {
    const origEnvKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = '';

    const origProfileUpsert = prisma.companyProfile.upsert.bind(prisma.companyProfile);
    const origRateFindMany = prisma.itemVendorRate.findMany.bind(prisma.itemVendorRate);
    const origPoItemFindMany = prisma.purchaseOrderItem.findMany.bind(prisma.purchaseOrderItem);
    const origStockFindMany = prisma.stockUnit.findMany.bind(prisma.stockUnit);
    const origLedgerFindMany = prisma.stockLedger.findMany.bind(prisma.stockLedger);
    const origDispatchAgg = prisma.dispatchChallan.aggregate.bind(prisma.dispatchChallan);
    const origProdAgg = prisma.productionJob.aggregate.bind(prisma.productionJob);
    const origPartyFindMany = prisma.party.findMany.bind(prisma.party);
    const origPartyCount = prisma.party.count.bind(prisma.party);
    const origTicketFindMany = prisma.supportTicket.findMany.bind(prisma.supportTicket);
    const origUserFindMany = prisma.user.findMany.bind(prisma.user);
    const origUserGroupBy = prisma.user.groupBy.bind(prisma.user);

    const app = await buildApp();
    try {
      (prisma.companyProfile as unknown as Record<string, unknown>).upsert = async () => ({
        id: 'cp-1',
        code: 'DEFAULT',
        geminiApiKey: null,
      });
      (prisma.itemVendorRate as unknown as Record<string, unknown>).findMany = async () => [
        {
          ratePerUnit: 329,
          uom: 'KG',
          updatedAt: new Date('2026-12-20T00:00:00Z'),
          party: { name: 'SAKATA', partyCode: 'VND-SAKATA' },
          item: {
            skuCode: 'INK-YEL-260',
            displayName: 'LAMITOP YELLOW 260',
            category: { code: 'INK', name: 'Ink' },
          },
        },
      ];
      (prisma.purchaseOrderItem as unknown as Record<string, unknown>).findMany = async () => [];
      (prisma.stockUnit as unknown as Record<string, unknown>).findMany = async () => [
        {
          remainingNetKg: 280,
          remainingMtr: 0,
          remainingNos: 14,
          ratePerKg: 329,
          inwardDate: new Date('2026-12-20T00:00:00Z'),
          companyName: 'SAKATA',
          vendor: { name: 'SAKATA' },
          item: {
            id: 'it-1',
            skuCode: 'INK-YEL-260',
            displayName: 'LAMITOP YELLOW 260',
            attributes: { manufacturer: 'SAKATA' },
            category: { keyNumber: 2, code: 'INK', name: 'Ink', group: 'RM' },
          },
        },
      ];
      (prisma.stockLedger as unknown as Record<string, unknown>).findMany = async () => [
        {
          movementType: 'INWARD',
          deltaNetKg: 600,
          deltaMtr: 0,
          deltaNos: 30,
          departmentCode: null,
          item: { category: { code: 'INK', name: 'Ink' } },
        },
        {
          movementType: 'OUTWARD_ISSUE',
          deltaNetKg: -300,
          deltaMtr: 0,
          deltaNos: -15,
          departmentCode: 'LAMINATION_PRINTING',
          item: { category: { code: 'INK', name: 'Ink' } },
        },
      ];
      (prisma.dispatchChallan as unknown as Record<string, unknown>).aggregate = async () => ({
        _sum: { totalPcs: 15000, totalBales: 30, totalNetKg: 1200 },
        _count: { _all: 3 },
      });
      (prisma.productionJob as unknown as Record<string, unknown>).aggregate = async () => ({
        _sum: { totalInputKg: 1000, totalOutputKg: 950, totalWastageKg: 50 },
        _count: { _all: 2 },
      });
      (prisma.party as unknown as Record<string, unknown>).findMany = async () => [
        { partyCode: 'VND-SAKATA', name: 'SAKATA', roles: ['VENDOR', 'MANUFACTURER'], suppliedCategories: ['INK'], city: 'Bhiwadi', state: 'Rajasthan' },
      ];
      (prisma.party as unknown as Record<string, unknown>).count = async (args?: { where?: { roles?: { has?: string } } }) => {
        const role = args?.where?.roles?.has;
        if (role === 'VENDOR') return 42;
        if (role === 'MANUFACTURER') return 18;
        if (role === 'CUSTOMER') return 35;
        if (role === 'JOBWORKER') return 4;
        if (role === 'TRANSPORTER') return 6;
        return 90;
      };
      (prisma.supportTicket as unknown as Record<string, unknown>).findMany = async () => [];
      (prisma.user as unknown as Record<string, unknown>).findMany = async () => [
        {
          empCode: 'MGR001',
          name: 'Ramesh Store Manager',
          phone: '9999000002',
          email: 'store@jpserp.local',
          tier: 'TIER_2',
          canViewRates: false,
          allowedModules: ['STORE'],
          isActive: true,
          designation: 'Store Manager',
          joiningDate: '2025-04-01',
          department: { code: 'STORE', name: 'Raw Material & General Store' },
        },
      ];
      (prisma.user as unknown as Record<string, unknown>).groupBy = async () => [
        { tier: 'TIER_1', isActive: true, _count: { _all: 1 } },
        { tier: 'TIER_2', isActive: true, _count: { _all: 4 } },
        { tier: 'TIER_3', isActive: true, _count: { _all: 3 } },
      ];

      // 1. Non-rate Store operator asking for price MUST NOT see ₹ rates
      const storeToken = app.jwt.sign({
        userId: 'u-store',
        empCode: 'OPR001',
        name: 'Store Operator',
        tier: 'TIER_3',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
      });

      const storeRateAsk = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${storeToken}` },
        payload: { queryText: 'Sakata ink ka price rate kya hai?' },
      });
      assert.equal(storeRateAsk.statusCode, 200);
      assert.doesNotMatch(storeRateAsk.json().answer, /329/);
      assert.match(storeRateAsk.json().answer, /restricted/i);

      // 2. Owner asking for rates + 30-day average report gets exact INR rates & period averages
      const ownerToken = app.jwt.sign({
        userId: 'u1',
        empCode: 'OWN001',
        name: 'Owner',
        tier: 'TIER_1',
        departmentId: 'd1',
        departmentCode: 'ACCOUNTS_ADMIN',
        canViewRates: true,
      });

      const ownerRateAsk = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { queryText: 'Material ka price rate aur pichle 30 din ki inward average report do' },
      });
      assert.equal(ownerRateAsk.statusCode, 200);
      const j = ownerRateAsk.json();
      assert.equal(j.mode, 'DETERMINISTIC_FALLBACK');
      assert.match(j.answer, /329/);
      assert.match(j.answer, /600/);
      assert.ok(j.toolsUsed.includes('get_material_rates'));
      assert.ok(j.toolsUsed.includes('get_period_report_and_averages'));

      // 3. Exact total onboarded vendor count query (must NOT cap at 15/25)
      const vendorCountAsk = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { queryText: 'Humare pass total kitne vender onboard hain?' },
      });
      assert.equal(vendorCountAsk.statusCode, 200);
      const vj = vendorCountAsk.json();
      assert.ok(vj.toolsUsed.includes('get_parties_and_tickets'));
      assert.match(vj.answer, /42/);
      assert.match(vj.answer, /90/);

      // 4. Staff & RBAC permissions lookup (e.g. "Ramesh ko kis module ka access hai?")
      const staffAsk = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { queryText: 'Ramesh Store Manager ko kis module ka access hai?', currentTab: 'staff' },
      });
      assert.equal(staffAsk.statusCode, 200);
      const sj = staffAsk.json();
      assert.ok(sj.toolsUsed.includes('get_staff_and_rbac'));
      assert.match(sj.answer, /Ramesh Store Manager/);
      assert.match(sj.answer, /STORE/);
      assert.match(sj.answer, /Masked/);

      // 5. Pure casual small-talk must NOT dump stock data
      const hiAsk = await app.inject({
        method: 'POST',
        url: '/api/v1/assistant/query',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { queryText: 'Hey, how are you?' },
      });
      assert.equal(hiAsk.statusCode, 200);
      const hj = hiAsk.json();
      assert.deepEqual(hj.toolsUsed, []);
      assert.doesNotMatch(hj.answer, /Store Stock Summary/i);
      assert.ok(hj.answer.length > 10);
    } finally {
      process.env.GEMINI_API_KEY = origEnvKey;
      (prisma.companyProfile as unknown as Record<string, unknown>).upsert = origProfileUpsert;
      (prisma.itemVendorRate as unknown as Record<string, unknown>).findMany = origRateFindMany;
      (prisma.purchaseOrderItem as unknown as Record<string, unknown>).findMany = origPoItemFindMany;
      (prisma.stockUnit as unknown as Record<string, unknown>).findMany = origStockFindMany;
      (prisma.stockLedger as unknown as Record<string, unknown>).findMany = origLedgerFindMany;
      (prisma.dispatchChallan as unknown as Record<string, unknown>).aggregate = origDispatchAgg;
      (prisma.productionJob as unknown as Record<string, unknown>).aggregate = origProdAgg;
      (prisma.party as unknown as Record<string, unknown>).findMany = origPartyFindMany;
      (prisma.party as unknown as Record<string, unknown>).count = origPartyCount;
      (prisma.supportTicket as unknown as Record<string, unknown>).findMany = origTicketFindMany;
      (prisma.user as unknown as Record<string, unknown>).findMany = origUserFindMany;
      (prisma.user as unknown as Record<string, unknown>).groupBy = origUserGroupBy;
      await app.close();
    }
  });
});
