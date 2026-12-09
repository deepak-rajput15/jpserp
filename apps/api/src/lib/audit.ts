import type { PrismaClient } from '@prisma/client';

export interface AuditEntryInput {
  userId?: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

export async function recordAuditLog(db: PrismaClient, entry: AuditEntryInput): Promise<void> {
  await db.auditLog.create({
    data: {
      userId: entry.userId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeJson: entry.before ? (entry.before as object) : undefined,
      afterJson: entry.after ? (entry.after as object) : undefined,
    },
  });
}
