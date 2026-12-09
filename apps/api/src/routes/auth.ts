import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import {
  loginSchema,
  canUserViewRates,
  getEffectiveModules,
  updateMyAvatarSchema,
  updateMyProfileSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';

function serializeSessionUser(user: {
  id: string;
  empCode: string;
  name: string;
  phone: string;
  email: string | null;
  tier: 'TIER_1' | 'TIER_2' | 'TIER_3';
  departmentId: string;
  canViewRates: boolean;
  allowedModules: string[];
  designation: string | null;
  bio: string | null;
  emergencyContact: string | null;
  address: string | null;
  dob: string | null;
  bloodGroup: string | null;
  joiningDate: string | null;
  avatarUrl: string | null;
  department: { code: 'STORE' | 'EXTRUSION_LOOMS' | 'LAMINATION_PRINTING' | 'CUTTING_STITCHING' | 'DISPATCH' | 'ACCOUNTS_ADMIN'; name: string };
}) {
  const subject = {
    tier: user.tier,
    departmentCode: user.department.code,
    canViewRates: user.canViewRates,
    allowedModules: user.allowedModules,
  };
  return {
    userId: user.id,
    empCode: user.empCode,
    name: user.name,
    phone: user.phone,
    email: user.email,
    tier: user.tier,
    departmentId: user.departmentId,
    departmentCode: user.department.code,
    departmentName: user.department.name,
    canViewRates: user.canViewRates,
    effectiveCanViewRates: canUserViewRates(subject),
    allowedModules: user.allowedModules,
    effectiveModules: getEffectiveModules(subject),
    designation: user.designation,
    bio: user.bio,
    emergencyContact: user.emergencyContact,
    address: user.address,
    dob: user.dob,
    bloodGroup: user.bloodGroup,
    joiningDate: user.joiningDate,
    avatarUrl: user.avatarUrl,
  };
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid input', details: parsed.error.flatten() });
    }

    const { identifier, password } = parsed.data;
    const cleanId = identifier.trim();

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { phone: cleanId },
          { empCode: cleanId.toUpperCase() },
          { email: cleanId.toLowerCase() },
        ],
      },
      include: { department: true },
    });

    if (!user || !user.isActive) {
      return reply.status(401).send({ error: 'Invalid credentials or inactive account' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const payload = {
      userId: user.id,
      empCode: user.empCode,
      name: user.name,
      tier: user.tier,
      departmentId: user.departmentId,
      departmentCode: user.department.code,
      canViewRates: user.canViewRates,
      allowedModules: user.allowedModules,
    };

    const token = app.jwt.sign(payload, { expiresIn: '12h' });
    return reply.send({
      token,
      user: serializeSessionUser(user),
    });
  });

  app.get('/api/v1/auth/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.userId },
      include: { department: true },
    });
    if (!user || !user.isActive) {
      return reply.status(401).send({ error: 'Account not found or inactive' });
    }

    return reply.send(serializeSessionUser(user));
  });

  // Update logged-in user's own profile & avatar photo
  app.patch('/api/v1/auth/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = updateMyProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const cleanEmail = d.email ? d.email.toLowerCase().trim() : null;

    if (cleanEmail) {
      const clash = await prisma.user.findFirst({
        where: { email: cleanEmail, NOT: { id: request.user.userId } },
        select: { id: true },
      });
      if (clash) {
        return reply.status(409).send({ error: 'Email already used by another team member' });
      }
    }

    const updated = await prisma.user.update({
      where: { id: request.user.userId },
      data: {
        name: d.name,
        email: cleanEmail,
        designation: d.designation || null,
        bio: d.bio || null,
        emergencyContact: d.emergencyContact || null,
        address: d.address || null,
        dob: d.dob || null,
        bloodGroup: d.bloodGroup || null,
        joiningDate: d.joiningDate || null,
        ...(d.avatarUrl !== undefined ? { avatarUrl: d.avatarUrl || null } : {}),
      },
      include: { department: true },
    });

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'USER_PROFILE_UPDATE',
      entityType: 'USER',
      entityId: updated.id,
      after: { name: updated.name, designation: updated.designation, hasAvatar: Boolean(updated.avatarUrl) },
    });

    return reply.send({ user: serializeSessionUser(updated) });
  });

  // Dedicated instant avatar upload / remove endpoint (does not overwrite unsaved form text)
  app.patch('/api/v1/auth/me/avatar', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = updateMyAvatarSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const updated = await prisma.user.update({
      where: { id: request.user.userId },
      data: {
        avatarUrl: parsed.data.avatarUrl || null,
      },
      include: { department: true },
    });

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'USER_AVATAR_UPDATE',
      entityType: 'USER',
      entityId: updated.id,
      after: { hasAvatar: Boolean(updated.avatarUrl) },
    });

    return reply.send({ user: serializeSessionUser(updated) });
  });

  // Team Directory visible to all authenticated staff so uploaded profile photos & info are visible across ERP
  app.get('/api/v1/team', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: { department: { select: { code: true, name: true } } },
      orderBy: [{ tier: 'asc' }, { name: 'asc' }],
    });
    return reply.send({
      members: users.map((u) => ({
        id: u.id,
        empCode: u.empCode,
        name: u.name,
        phone: u.phone,
        email: u.email,
        tier: u.tier,
        departmentCode: u.department.code,
        departmentName: u.department.name,
        designation: u.designation,
        bio: u.bio,
        bloodGroup: u.bloodGroup,
        joiningDate: u.joiningDate,
        avatarUrl: u.avatarUrl,
      })),
    });
  });
}
