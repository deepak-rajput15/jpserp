import crypto from 'node:crypto';

const ENC_PREFIX = 'enc:v1:';
const DEV_FALLBACK_SECRET = 'jps-erp-dev-secret-change-in-prod';

function deriveKey(): Buffer {
  const raw =
    process.env.SECRETS_ENCRYPTION_KEY?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    DEV_FALLBACK_SECRET;
  return crypto.createHash('sha256').update(`jps-erp-secrets:${raw}`).digest();
}

export function isEncryptedSecret(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

export function encryptSecret(plaintext?: string | null): string | null {
  const clean = (plaintext || '').trim();
  if (!clean) return null;
  if (isEncryptedSecret(clean)) return clean;

  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptSecret(stored?: string | null): string {
  const raw = (stored || '').trim();
  if (!raw) return '';
  if (!isEncryptedSecret(raw)) {
    // Backward compatibility for legacy plaintext DB rows until migrated
    return raw;
  }
  const parts = raw.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) {
    return '';
  }
  try {
    const [ivB64, tagB64, ctB64] = parts;
    const key = deriveKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8').trim();
  } catch {
    return '';
  }
}
