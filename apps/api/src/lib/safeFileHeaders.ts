import type { FastifyReply } from 'fastify';

const SAFE_INLINE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function sanitizeDownloadFilename(rawName: string, fallback = 'document'): string {
  const cleaned = String(rawName || fallback)
    .replace(/[/\\]/g, '_')
    .replace(/["'\r\n\0]/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function applySafeFileHeaders(
  reply: FastifyReply,
  rawFileName: string,
  rawMimeType?: string | null,
  preferInline = true
) {
  const cleanMime = String(rawMimeType || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const isSafeInline = preferInline && SAFE_INLINE_MIMES.has(cleanMime);
  const finalMime = isSafeInline ? (cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime) : 'application/octet-stream';
  const disposition = isSafeInline ? 'inline' : 'attachment';
  const safeName = sanitizeDownloadFilename(rawFileName);

  reply.header('Content-Type', finalMime);
  reply.header('Content-Disposition', `${disposition}; filename="${safeName}"`);
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; object-src 'self'");
}
