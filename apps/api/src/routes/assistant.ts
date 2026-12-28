import type { FastifyInstance } from 'fastify';
import { GEMINI_2_5_FLASH_PRICING, voiceAssistantQuerySchema, voiceAssistantSpeakSchema } from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { runErpVoiceAssistant, synthesizeErpSpeech } from '../lib/erpAssistantEngine.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { decryptSecret } from '../lib/secretCrypto.js';
import { getOrSeedCompanyProfile } from './company.js';

const assistantQueryLimiter = createRateLimiter({
  name: 'assistant-query',
  max: 20,
  windowMs: 60_000,
  errorMessage: 'AI Assistant rate limit reached (20 requests/min). Please wait briefly.',
});

const assistantSpeakLimiter = createRateLimiter({
  name: 'assistant-speak',
  max: 20,
  windowMs: 60_000,
  errorMessage: 'AI Voice playback limit reached (20 requests/min). Please wait briefly.',
});

function resolveAssistantGeminiKey(profileKey?: string | null) {
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const dbKey = decryptSecret(profileKey);
  const activeKey = envKey || dbKey;
  const envUsdInr = Number(process.env.AI_USD_INR_RATE);
  return {
    activeKey,
    aiConfigured: Boolean(activeKey),
    usdToInr:
      Number.isFinite(envUsdInr) && envUsdInr > 0
        ? envUsdInr
        : GEMINI_2_5_FLASH_PRICING.defaultUsdToInr,
  };
}

export async function assistantRoutes(app: FastifyInstance) {
  app.get('/api/v1/assistant/status', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const profile = await getOrSeedCompanyProfile();
    const cfg = resolveAssistantGeminiKey(profile.geminiApiKey);
    return reply.send({
      aiConfigured: cfg.aiConfigured,
      engineLabel: cfg.aiConfigured ? 'Gemini 2.5 Flash Voice Copilot' : 'Local ERP Query Copilot',
    });
  });

  app.post('/api/v1/assistant/query', { preHandler: [app.authenticate, assistantQueryLimiter] }, async (request, reply) => {
    const parsed = voiceAssistantQuerySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const profile = await getOrSeedCompanyProfile();
    const cfg = resolveAssistantGeminiKey(profile.geminiApiKey);

    try {
      const result = await runErpVoiceAssistant({
        prisma,
        user: request.user,
        apiKey: cfg.activeKey,
        usdToInr: cfg.usdToInr,
        queryText: d.queryText,
        audioBase64: d.audioBase64,
        audioMimeType: d.audioMimeType,
        currentTab: d.currentTab,
        history: d.history,
      });
      return reply.send(result);
    } catch (err) {
      return reply.status(502).send({
        error: err instanceof Error ? err.message : 'AI Voice Assistant request failed',
      });
    }
  });

  app.post('/api/v1/assistant/speak', { preHandler: [app.authenticate, assistantSpeakLimiter] }, async (request, reply) => {
    const parsed = voiceAssistantSpeakSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const profile = await getOrSeedCompanyProfile();
    const cfg = resolveAssistantGeminiKey(profile.geminiApiKey);
    if (!cfg.activeKey) {
      return reply.status(503).send({
        error: 'Gemini Voice TTS not configured; using browser voice fallback',
        fallbackToBrowser: true,
      });
    }

    try {
      const audioRes = await synthesizeErpSpeech({
        apiKey: cfg.activeKey,
        text: parsed.data.text,
        voiceName: parsed.data.voiceName,
      });
      return reply.send(audioRes);
    } catch (err) {
      return reply.status(502).send({
        error: err instanceof Error ? err.message : 'Human voice synthesis failed',
        fallbackToBrowser: true,
      });
    }
  });
}
