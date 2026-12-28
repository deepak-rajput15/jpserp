import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works whether launched from repo root, apps/api, or apps/api/dist
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';

async function start() {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in production');
    }
    if (
      !process.env.JWT_SECRET ||
      process.env.JWT_SECRET === 'jps-erp-dev-secret-change-in-prod' ||
      process.env.JWT_SECRET.length < 16
    ) {
      throw new Error('Strong JWT_SECRET (>= 16 chars) is required in production');
    }
  }

  const app = await buildApp({ verifyUserInDb: true });
  try {
    await app.listen({ port: PORT, host: HOST });
    console.log(`JPS ERP API running at http://${HOST}:${PORT}`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

start();
