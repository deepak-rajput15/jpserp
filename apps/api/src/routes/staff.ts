import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { createStaffSchema, getEffectiveModules, updateStaffSchema } from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { requirePermission } from '../plugins/auth.js';

export async function staffRoutes(app: FastifyInstance) {
  app.get('/api/v1/departments', { preHandler: [app.authenticate] }, async (_req, reply) => {
    const depts = await prisma.department.findMany({ orderBy: { code: 'asc' } });
    return reply.send({ departments: depts });
  });

  // Tier 1 sees all staff; Tier 2 sees own department; Tier 3 forbidden
  app.get(
    '/api/v1/staff',
    { preHandler: [app.authenticate, requirePermission('STAFF_VIEW_DEPT')] },
    async (request, reply) => {
      const where =
        request.user.tier === 'TIER_1'
          ? {}
          : { departmentId: request.user.departmentId };

      const staff = await prisma.user.findMany({
        where,
        include: { department: true },
        orderBy: [{ tier: 'asc' }, { empCode: 'asc' }],
      });

      return reply.send({
        staff: staff.map((u) => ({
          id: u.id,
          empCode: u.empCode,
          name: u.name,
          phone: u.phone,
          email: u.email,
          designation: u.designation,
          avatarUrl: u.avatarUrl,
          tier: u.tier,
          departmentCode: u.department.code,
          departmentName: u.department.name,
          canViewRates: u.canViewRates,
          allowedModules: u.allowedModules,
          effectiveModules: getEffectiveModules({
            tier: u.tier,
            departmentCode: u.department.code,
            allowedModules: u.allowedModules,
          }),
          isActive: u.isActive,
          createdAt: u.createdAt,
        })),
      });
    }
  );

  // Tier 1 only: Onboard new staff member
  app.post(
    '/api/v1/staff',
    { preHandler: [app.authenticate, requirePermission('STAFF_MANAGE')] },
    async (request, reply) => {
      const parsed = createStaffSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const data = parsed.data;

      const dept = await prisma.department.findUnique({ where: { code: data.departmentCode } });
      if (!dept) {
        return reply.status(400).send({ error: 'Department not found' });
      }

      const existing = await prisma.user.findFirst({
        where: { OR: [{ empCode: data.empCode }, { phone: data.phone }] },
      });
      if (existing) {
        return reply.status(409).send({ error: 'Employee code or phone already registered' });
      }

      const passwordHash = await bcrypt.hash(data.password, 10);
      const created = await prisma.user.create({
        data: {
          empCode: data.empCode,
          name: data.name,
          phone: data.phone,
          email: data.email || null,
          passwordHash,
          tier: data.tier,
          departmentId: dept.id,
          canViewRates: data.tier === 'TIER_1' ? true : data.canViewRates,
          allowedModules: data.allowedModules,
        },
        include: { department: true },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'STAFF_CREATE',
        entityType: 'USER',
        entityId: created.id,
        after: { empCode: created.empCode, tier: created.tier, department: dept.code },
      });

      return reply.status(201).send({
        staff: {
          id: created.id,
          empCode: created.empCode,
          name: created.name,
          phone: created.phone,
          email: created.email,
          tier: created.tier,
          departmentCode: created.department.code,
          departmentName: created.department.name,
          canViewRates: created.canViewRates,
          allowedModules: created.allowedModules,
          effectiveModules: getEffectiveModules({
            tier: created.tier,
            departmentCode: created.department.code,
            allowedModules: created.allowedModules,
          }),
          isActive: created.isActive,
        },
      });
    }
  );

  // Tier 1 only: Update staff tier, dept, active status, rate visibility
  app.patch(
    '/api/v1/staff/:id',
    { preHandler: [app.authenticate, requirePermission('STAFF_MANAGE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updateStaffSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const before = await prisma.user.findUnique({ where: { id }, include: { department: true } });
      if (!before) {
        return reply.status(404).send({ error: 'Staff member not found' });
      }

      const d = parsed.data;
      const nextTier = d.tier ?? before.tier;
      const nextActive = d.isActive ?? before.isActive;
      // L-1: Prevent deactivating or demoting the last active TIER_1 Owner account
      if (before.tier === 'TIER_1' && before.isActive && (nextTier !== 'TIER_1' || !nextActive)) {
        const otherActiveOwners = await prisma.user.count({
          where: { tier: 'TIER_1', isActive: true, id: { not: id } },
        });
        if (otherActiveOwners === 0) {
          return reply.status(409).send({
            error: 'Cannot suspend or demote the last active Owner / Admin (TIER_1) account.',
          });
        }
      }

      let departmentId = before.departmentId;
      if (d.departmentCode) {
        const dept = await prisma.department.findUnique({ where: { code: d.departmentCode } });
        if (!dept) return reply.status(400).send({ error: 'Invalid departmentCode' });
        departmentId = dept.id;
      }

      const passwordHash = d.resetPassword ? await bcrypt.hash(d.resetPassword, 10) : undefined;

      const updated = await prisma.user.update({
        where: { id },
        data: {
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.phone !== undefined ? { phone: d.phone } : {}),
          ...(d.email !== undefined ? { email: d.email || null } : {}),
          ...(d.tier !== undefined ? { tier: d.tier } : {}),
          departmentId,
          ...(d.canViewRates !== undefined ? { canViewRates: d.canViewRates } : {}),
          ...(d.allowedModules !== undefined ? { allowedModules: d.allowedModules } : {}),
          ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
          ...(passwordHash ? { passwordHash } : {}),
        },
        include: { department: true },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'STAFF_UPDATE',
        entityType: 'USER',
        entityId: updated.id,
        before: { tier: before.tier, isActive: before.isActive, canViewRates: before.canViewRates },
        after: { tier: updated.tier, isActive: updated.isActive, canViewRates: updated.canViewRates },
      });

      return reply.send({
        staff: {
          id: updated.id,
          empCode: updated.empCode,
          name: updated.name,
          phone: updated.phone,
          email: updated.email,
          tier: updated.tier,
          departmentCode: updated.department.code,
          departmentName: updated.department.name,
          canViewRates: updated.canViewRates,
          allowedModules: updated.allowedModules,
          effectiveModules: getEffectiveModules({
            tier: updated.tier,
            departmentCode: updated.department.code,
            allowedModules: updated.allowedModules,
          }),
          isActive: updated.isActive,
        },
      });
    }
  );

  // Audit logs (Tier 1 all, Tier 2 own department)
  app.get(
    '/api/v1/audit-logs',
    { preHandler: [app.authenticate, requirePermission('AUDIT_VIEW_DEPT')] },
    async (request, reply) => {
      const where =
        request.user.tier === 'TIER_1'
          ? {}
          : { user: { departmentId: request.user.departmentId } };

      const logs = await prisma.auditLog.findMany({
        where,
        include: { user: { select: { empCode: true, name: true, tier: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return reply.send({ logs });
    }
  );
}
