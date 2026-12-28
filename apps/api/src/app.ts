import Fastify from 'fastify';
import cors from '@fastify/cors';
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

export async function buildApp() {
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
    : null;

  await app.register(cors, {
    origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  });
  await app.register(authPlugin);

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

  return app;
}
