import Fastify from 'fastify';
import cors from '@fastify/cors';
import { gzipSync } from 'node:zlib';
import { authPlugin } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { staffRoutes } from './routes/staff.js';
import { masterRoutes } from './routes/masters.js';
import { partyRoutes } from './routes/parties.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { inventoryRoutes } from './routes/inventory.js';
import { productionRoutes } from './routes/production.js';
import { purchaseOrderRoutes } from './routes/purchaseOrders.js';
import { companyRoutes } from './routes/company.js';
import { dispatchRoutes } from './routes/dispatch.js';
import { ticketRoutes } from './routes/tickets.js';
import { customerOrderRoutes } from './routes/customerOrders.js';
import { vendorInwardRoutes } from './routes/vendorInward.js';
import { wipPlanningRoutes } from './routes/wipPlanning.js';
import { assistantRoutes } from './routes/assistant.js';
import { valuationRoutes } from './routes/valuations.js';

export interface BuildAppOptions {
  verifyUserInDb?: boolean;
}

export async function buildApp(opts: BuildAppOptions = {}) {
  const app = Fastify({
    logger: false,
    bodyLimit: 25 * 1024 * 1024, // Supports base64 customer PO PDFs/images, avatar portraits & batch payloads
  });

  const rawOrigins = process.env.CORS_ORIGIN?.trim();
  const allowedOrigins = rawOrigins
    ? rawOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const isProd = process.env.NODE_ENV === 'production';

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow same-origin / server-to-server / CLI requests with no Origin header
      if (!origin) {
        cb(null, true);
        return;
      }
      if (allowedOrigins.length > 0) {
        cb(null, allowedOrigins.includes(origin));
        return;
      }
      if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        cb(null, true);
        return;
      }
      // Never reflect arbitrary attacker origins with credentials: true
      cb(null, false);
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (!reply.hasHeader('X-Content-Type-Options')) {
      reply.header('X-Content-Type-Options', 'nosniff');
    }
    if (!reply.hasHeader('X-Frame-Options')) {
      reply.header('X-Frame-Options', 'DENY');
    }
    if (!reply.hasHeader('Referrer-Policy')) {
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
    if (process.env.NODE_ENV === 'production' && !reply.hasHeader('Strict-Transport-Security')) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Built-in gzip compression for large JSON/text payloads (no extra npm dependency)
    if (
      payload !== null &&
      payload !== undefined &&
      !reply.hasHeader('Content-Encoding') &&
      reply.statusCode >= 200 &&
      reply.statusCode < 300
    ) {
      const accept = String(request.headers['accept-encoding'] || '');
      const ctype = String(reply.getHeader('content-type') || '');
      if (
        accept.includes('gzip') &&
        (ctype.includes('application/json') || ctype.includes('text/'))
      ) {
        const buf =
          typeof payload === 'string'
            ? Buffer.from(payload)
            : Buffer.isBuffer(payload)
              ? payload
              : null;
        if (buf && buf.length >= 1024) {
          const gz = gzipSync(buf);
          reply.header('Content-Encoding', 'gzip');
          reply.header('Vary', 'Accept-Encoding');
          reply.removeHeader('content-length');
          return gz;
        }
      }
    }
    return payload;
  });

  await app.register(authPlugin, { verifyUserInDb: opts.verifyUserInDb ?? isProd });

  app.get('/health', async () => ({ status: 'ok', service: 'jps-erp-api' }));

  await app.register(authRoutes);
  await app.register(staffRoutes);
  await app.register(masterRoutes);
  await app.register(partyRoutes);
  await app.register(dashboardRoutes);
  await app.register(inventoryRoutes);
  await app.register(productionRoutes);
  await app.register(purchaseOrderRoutes);
  await app.register(companyRoutes);
  await app.register(dispatchRoutes);
  await app.register(ticketRoutes);
  await app.register(customerOrderRoutes);
  await app.register(vendorInwardRoutes);
  await app.register(wipPlanningRoutes);
  await app.register(assistantRoutes);
  await app.register(valuationRoutes);

  return app;
}
