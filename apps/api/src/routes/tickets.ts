import type { FastifyInstance } from 'fastify';
import {
  createTicketCommentSchema,
  createTicketSchema,
  updateTicketSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { createNotificationsForUsers, notifyDepartmentForTicket } from '../lib/notifications.js';

const TICKET_DEPT_USER_SELECT = {
  id: true,
  empCode: true,
  name: true,
  tier: true,
  avatarUrl: true,
  designation: true,
  department: { select: { code: true } },
} as const;

const TICKET_ACTOR_SELECT = {
  id: true,
  empCode: true,
  name: true,
  tier: true,
  avatarUrl: true,
} as const;

export async function ticketRoutes(app: FastifyInstance) {
  // 1. User Notifications Feed + Unread Counter
  app.get('/api/v1/notifications', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { unreadOnly, limit } = request.query as { unreadOnly?: string; limit?: string };
    const take = Math.min(Number(limit ?? 50) || 50, 200);

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: {
          userId: request.user.userId,
          ...(unreadOnly === 'true' ? { isRead: false } : {}),
        },
        include: {
          createdBy: { select: { empCode: true, name: true, tier: true, avatarUrl: true } },
        },
        orderBy: [{ isRead: 'asc' }, { createdAt: 'desc' }],
        take,
      }),
      prisma.notification.count({
        where: { userId: request.user.userId, isRead: false },
      }),
    ]);

    return reply.send({ notifications, unreadCount });
  });

  // 2. Mark single notification read
  app.post('/api/v1/notifications/:id/read', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.notification.findFirst({
      where: { id, userId: request.user.userId },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Notification not found' });
    }
    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: existing.readAt ?? new Date() },
    });
    return reply.send({ notification: updated });
  });

  // 3. Mark all notifications read for current user
  app.post('/api/v1/notifications/read-all', { preHandler: [app.authenticate] }, async (request, reply) => {
    const res = await prisma.notification.updateMany({
      where: { userId: request.user.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return reply.send({ markedCount: res.count });
  });

  // 4. Lightweight active assignees dropdown for raising tickets (accessible to all staff)
  app.get('/api/v1/tickets/assignees', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const staff = await prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        empCode: true,
        name: true,
        tier: true,
        avatarUrl: true,
        designation: true,
        department: { select: { code: true, name: true } },
      },
      orderBy: [{ tier: 'asc' }, { name: 'asc' }],
    });
    return reply.send({
      assignees: staff.map((s) => ({
        id: s.id,
        empCode: s.empCode,
        name: s.name,
        tier: s.tier,
        avatarUrl: s.avatarUrl,
        designation: s.designation,
        departmentCode: s.department.code,
        departmentName: s.department.name,
      })),
    });
  });

  // 5. List Support / Action Tickets scoped by RBAC tier & department
  app.get('/api/v1/tickets', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { status, priority, category, q } = request.query as {
      status?: string;
      priority?: string;
      category?: string;
      q?: string;
    };
    const u = request.user;
    const isAdminOrAccounts = u.tier === 'TIER_1' || u.departmentCode === 'ACCOUNTS_ADMIN';

    const scopeWhere = isAdminOrAccounts
      ? {}
      : u.tier === 'TIER_2'
        ? {
            OR: [
              { createdById: u.userId },
              { assignedToId: u.userId },
              { targetDepartment: u.departmentCode as never },
              { targetDepartment: null },
            ],
          }
        : {
            OR: [{ createdById: u.userId }, { assignedToId: u.userId }],
          };

    const search = q?.trim();
    const tickets = await prisma.supportTicket.findMany({
      where: {
        ...scopeWhere,
        ...(status && status !== 'ALL' ? { status: status as never } : {}),
        ...(priority && priority !== 'ALL' ? { priority: priority as never } : {}),
        ...(category && category !== 'ALL' ? { category: category as never } : {}),
        ...(search
          ? {
              OR: [
                { ticketNumber: { contains: search, mode: 'insensitive' } },
                { title: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
                { relatedRefCode: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        createdBy: { select: TICKET_DEPT_USER_SELECT },
        assignedTo: { select: TICKET_DEPT_USER_SELECT },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: {
            author: { select: TICKET_ACTOR_SELECT },
          },
        },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const stats = {
      total: tickets.length,
      open: tickets.filter((t) => t.status === 'OPEN').length,
      inProgress: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
      resolved: tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length,
      critical: tickets.filter((t) => (t.priority === 'CRITICAL' || t.priority === 'HIGH') && t.status !== 'CLOSED' && t.status !== 'RESOLVED').length,
    };

    return reply.send({ tickets, stats });
  });

  // 6. Raise a New Support / Action Ticket (All authenticated staff)
  app.post('/api/v1/tickets', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = createTicketSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const tag = new Date().toISOString().slice(2, 7).replace('-', '');
    const ticketNumber = `TKT-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;

    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber,
        title: d.title,
        description: d.description,
        category: d.category,
        priority: d.priority,
        targetDepartment: d.targetDepartment ?? null,
        assignedToId: d.assignedToId ?? null,
        relatedRefCode: d.relatedRefCode?.trim() || null,
        createdById: request.user.userId,
      },
      include: {
        createdBy: { select: TICKET_DEPT_USER_SELECT },
        assignedTo: { select: TICKET_DEPT_USER_SELECT },
        comments: true,
      },
    });

    await notifyDepartmentForTicket({
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      title: ticket.title,
      priority: ticket.priority,
      targetDepartment: d.targetDepartment ?? null,
      assignedToId: d.assignedToId ?? null,
      creatorId: request.user.userId,
    });

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'TICKET_CREATE',
      entityType: 'TICKET',
      entityId: ticket.id,
      after: { ticketNumber: ticket.ticketNumber, priority: ticket.priority, category: ticket.category },
    });

    return reply.status(201).send({ ticket });
  });

  // 7. Update Ticket Status / Assignment / Resolution
  app.patch('/api/v1/tickets/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateTicketSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) return reply.status(404).send({ error: 'Ticket not found' });

    const u = request.user;
    const isAdminOrAccounts = u.tier === 'TIER_1' || u.departmentCode === 'ACCOUNTS_ADMIN';
    const isDeptManagerAllowed =
      u.tier === 'TIER_2' && (!existing.targetDepartment || existing.targetDepartment === u.departmentCode);
    const isOwnerOfTicket = existing.createdById === u.userId || existing.assignedToId === u.userId;
    if (!isAdminOrAccounts && !isDeptManagerAllowed && !isOwnerOfTicket) {
      return reply.status(403).send({ error: 'Not authorized to update this ticket' });
    }

    const d = parsed.data;
    const resolving = d.status === 'RESOLVED' || d.status === 'CLOSED';
    const updated = await prisma.supportTicket.update({
      where: { id },
      data: {
        ...(d.status !== undefined ? { status: d.status } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
        ...(d.assignedToId !== undefined ? { assignedToId: d.assignedToId } : {}),
        ...(d.resolutionNote !== undefined ? { resolutionNote: d.resolutionNote || null } : {}),
        ...(resolving ? { resolvedAt: new Date() } : d.status === 'OPEN' || d.status === 'IN_PROGRESS' ? { resolvedAt: null } : {}),
      },
      include: {
        createdBy: { select: TICKET_DEPT_USER_SELECT },
        assignedTo: { select: TICKET_DEPT_USER_SELECT },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: TICKET_ACTOR_SELECT } },
        },
      },
    });

    const notifyIds = [existing.createdById, updated.assignedToId ?? ''].filter((idVal) => idVal && idVal !== u.userId);
    if (notifyIds.length > 0) {
      await createNotificationsForUsers({
        userIds: notifyIds,
        type: 'TICKET_UPDATED',
        title: `Ticket ${updated.ticketNumber} Updated (${updated.status})`,
        message: `${u.name} updated "${updated.title}" to ${updated.status}${updated.resolutionNote ? `: ${updated.resolutionNote}` : ''}.`,
        targetTab: 'tickets',
        entityType: 'TICKET',
        entityId: updated.id,
        refCode: updated.ticketNumber,
        createdById: u.userId,
      });
    }

    return reply.send({ ticket: updated });
  });

  // 8. Add Comment to Ticket Thread
  app.post('/api/v1/tickets/:id/comments', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = createTicketCommentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) return reply.status(404).send({ error: 'Ticket not found' });

    const u = request.user;
    const canReply =
      u.tier === 'TIER_1' ||
      u.departmentCode === 'ACCOUNTS_ADMIN' ||
      (u.tier === 'TIER_2' && (!existing.targetDepartment || existing.targetDepartment === u.departmentCode)) ||
      existing.createdById === u.userId ||
      existing.assignedToId === u.userId;

    if (!canReply) {
      return reply.status(403).send({ error: 'Not authorized to reply on this ticket' });
    }

    const comment = await prisma.ticketComment.create({
      data: {
        ticketId: id,
        authorId: u.userId,
        message: parsed.data.message,
      },
      include: {
        author: { select: TICKET_ACTOR_SELECT },
      },
    });

    await prisma.supportTicket.update({ where: { id }, data: { updatedAt: new Date() } });

    const notifyIds = [existing.createdById, existing.assignedToId ?? ''].filter((x) => x && x !== u.userId);
    if (notifyIds.length > 0) {
      await createNotificationsForUsers({
        userIds: notifyIds,
        type: 'TICKET_UPDATED',
        title: `New Reply on ${existing.ticketNumber}`,
        message: `${u.name}: "${parsed.data.message.slice(0, 120)}"`,
        targetTab: 'tickets',
        entityType: 'TICKET',
        entityId: existing.id,
        refCode: existing.ticketNumber,
        createdById: u.userId,
      });
    }

    return reply.status(201).send({ comment });
  });
}
