import { hasModuleAccess, type DepartmentCode, type RoleTier } from '@jps/shared';
import { prisma } from './prisma.js';

export type NotificationTypeCode =
  | 'PO_APPROVAL_NEEDED'
  | 'PO_APPROVED_TO_SEND'
  | 'PO_RELEASED'
  | 'PRODUCTION_STOCK_UPDATED'
  | 'BAG_STOCK_UPDATED'
  | 'TICKET_CREATED'
  | 'TICKET_UPDATED';

interface RoutableUser {
  id: string;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  canViewRates: boolean;
  allowedModules: string[];
}

async function loadActiveUsersForRouting(): Promise<RoutableUser[]> {
  const rows = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      tier: true,
      canViewRates: true,
      allowedModules: true,
      department: { select: { code: true } },
    },
  });
  return rows.map((u) => ({
    id: u.id,
    tier: u.tier as RoleTier,
    departmentCode: u.department.code as DepartmentCode,
    canViewRates: u.canViewRates,
    allowedModules: u.allowedModules,
  }));
}

export async function createNotificationsForUsers(params: {
  userIds: string[];
  type: NotificationTypeCode;
  title: string;
  message: string;
  targetTab: string;
  entityType?: string;
  entityId?: string;
  refCode?: string;
  createdById?: string | null;
}) {
  const uniqueIds = Array.from(new Set(params.userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  await prisma.notification.createMany({
    data: uniqueIds.map((userId) => ({
      userId,
      type: params.type,
      title: params.title,
      message: params.message,
      targetTab: params.targetTab,
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
      refCode: params.refCode ?? null,
      createdById: params.createdById ?? null,
    })),
  });
}

export async function notifyTier1ForPoApproval(params: {
  poId: string;
  poNumber: string;
  supplierName: string;
  deptLabel: string;
  itemCount: number;
  actorUserId?: string;
}) {
  const users = await loadActiveUsersForRouting();
  const tier1Ids = users.filter((u) => u.tier === 'TIER_1').map((u) => u.id);

  await createNotificationsForUsers({
    userIds: tier1Ids,
    type: 'PO_APPROVAL_NEEDED',
    title: `PO ${params.poNumber} Approval Required`,
    message: `${params.deptLabel} raised ${params.poNumber} for ${params.supplierName} (${params.itemCount} item${
      params.itemCount === 1 ? '' : 's'
    }). Admin Check & Approval required.`,
    targetTab: 'po',
    entityType: 'PURCHASE_ORDER',
    entityId: params.poId,
    refCode: params.poNumber,
    createdById: params.actorUserId ?? null,
  });
}

export async function notifyTier2ForPoSend(params: {
  poId: string;
  poNumber: string;
  supplierName: string;
  amendmentNote?: string | null;
  requestedById?: string | null;
  actorUserId?: string;
}) {
  const users = await loadActiveUsersForRouting();
  const recipientIds = users
    .filter((u) => {
      if (u.tier === 'TIER_2' && hasModuleAccess(u, 'PROCUREMENT')) return true;
      if (params.requestedById && u.id === params.requestedById && hasModuleAccess(u, 'PROCUREMENT')) return true;
      return false;
    })
    .map((u) => u.id);

  const noteText = params.amendmentNote ? ` (${params.amendmentNote})` : '';
  await createNotificationsForUsers({
    userIds: recipientIds,
    type: 'PO_APPROVED_TO_SEND',
    title: `PO ${params.poNumber} Approved — Ready to Send`,
    message: `Admin OK completed for ${params.poNumber} (${params.supplierName})${noteText}. PO can now be sent to vendor.`,
    targetTab: 'po',
    entityType: 'PURCHASE_ORDER',
    entityId: params.poId,
    refCode: params.poNumber,
    createdById: params.actorUserId ?? null,
  });
}

export async function notifyManagersStockUpdate(params: {
  kind: 'PRODUCTION' | 'BAG';
  entityId: string;
  refCode: string;
  title: string;
  message: string;
  actorUserId?: string;
}) {
  const users = await loadActiveUsersForRouting();
  const managerIds = users
    .filter(
      (u) =>
        u.tier === 'TIER_1' ||
        (u.tier === 'TIER_2' &&
          (hasModuleAccess(u, 'STORE') ||
            hasModuleAccess(u, 'PRODUCTION') ||
            hasModuleAccess(u, 'DISPATCH') ||
            hasModuleAccess(u, 'OVERVIEW')))
    )
    .map((u) => u.id);

  await createNotificationsForUsers({
    userIds: managerIds,
    type: params.kind === 'PRODUCTION' ? 'PRODUCTION_STOCK_UPDATED' : 'BAG_STOCK_UPDATED',
    title: params.title,
    message: params.message,
    targetTab: params.kind === 'PRODUCTION' ? 'production' : 'dispatch',
    entityType: params.kind === 'PRODUCTION' ? 'PRODUCTION_JOB' : 'BAG_CONVERSION_RUN',
    entityId: params.entityId,
    refCode: params.refCode,
    createdById: params.actorUserId ?? null,
  });
}

export async function notifyDepartmentForTicket(params: {
  ticketId: string;
  ticketNumber: string;
  title: string;
  priority: string;
  targetDepartment?: DepartmentCode | null;
  assignedToId?: string | null;
  creatorId: string;
}) {
  const users = await loadActiveUsersForRouting();
  const recipients = new Set<string>();
  if (params.assignedToId) recipients.add(params.assignedToId);

  for (const u of users) {
    if (u.tier === 'TIER_1') {
      recipients.add(u.id);
    } else if (
      u.tier === 'TIER_2' &&
      (!params.targetDepartment || u.departmentCode === params.targetDepartment || u.departmentCode === 'ACCOUNTS_ADMIN')
    ) {
      recipients.add(u.id);
    }
  }

  recipients.delete(params.creatorId);
  if (recipients.size === 0) {
    recipients.add(params.creatorId);
  }

  await createNotificationsForUsers({
    userIds: Array.from(recipients),
    type: 'TICKET_CREATED',
    title: `[${params.priority}] Ticket ${params.ticketNumber}: ${params.title}`,
    message: `New support / action ticket ${params.ticketNumber} assigned for review.`,
    targetTab: 'tickets',
    entityType: 'TICKET',
    entityId: params.ticketId,
    refCode: params.ticketNumber,
    createdById: params.creatorId,
  });
}
