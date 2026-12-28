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
import { createRateLimiter } from '../lib/rateLimit.js';

const loginIpLimiter = createRateLimiter({
  name: 'auth-login-ip',
  max: 40,
  windowMs: 60_000,
  keyFn: (req) => req.ip || 'unknown',
  errorMessage: 'Too many login attempts from this network. Please wait a minute.',
});

const loginAccountLimiter = createRateLimiter({
  name: 'auth-login-acct',
  max: 12,
  windowMs: 60_000,
  keyFn: (req) => {
    const rawId =
      req.body && typeof req.body === 'object' && 'identifier' in req.body
        ? String((req.body as { identifier?: unknown }).identifier || '')
        : '';
    return `${req.ip || 'unknown'}:${rawId.trim().toLowerCase().slice(0, 64)}`;
  },
  errorMessage: 'Too many login attempts for this account. Please wait a minute.',
});

// Precomputed valid bcrypt hash used to equalize timing when user does not exist / is inactive
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8lJ8y1f5fR4Y5J9n5k4V6l3G1c7K0i';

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
  app.post('/api/v1/auth/login', { preHandler: [loginIpLimiter, loginAccountLimiter] }, async (request, reply) => {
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
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return reply.status(401).send({ error: 'Invalid credentials' });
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

  // Team Directory visible to all authenticated staff; masks contact/personal PII for TIER_3 operators
  app.get('/api/v1/team', { preHandler: [app.authenticate] }, async (request, reply) => {
    const canViewPii = request.user.tier === 'TIER_1' || request.user.tier === 'TIER_2';
    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: { department: { select: { code: true, name: true } } },
      orderBy: [{ tier: 'asc' }, { name: 'asc' }],
    });
    return reply.send({
      members: users.map((u) => {
        const showFull = canViewPii || u.id === request.user.userId;
        return {
          id: u.id,
          empCode: u.empCode,
          name: u.name,
          phone: showFull ? u.phone : null,
          email: showFull ? u.email : null,
          tier: u.tier,
          departmentCode: u.department.code,
          departmentName: u.department.name,
          designation: u.designation,
          bio: showFull ? u.bio : null,
          bloodGroup: showFull ? u.bloodGroup : null,
          joiningDate: u.joiningDate,
          avatarUrl: u.avatarUrl,
        };
      }),
    });
  });
}
