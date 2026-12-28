import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  canUserViewRates,
  hasModuleAccess,
  hasPermission,
  sanitizeRates,
  type DepartmentCode,
  type ErpModuleCode,
  type Permission,
  type RoleTier,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';

export interface AuthUser {
  userId: string;
  empCode: string;
  name: string;
  tier: RoleTier;
  departmentId: string;
  departmentCode: DepartmentCode;
  canViewRates: boolean;
  allowedModules?: string[];
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

export function replyWithRateMask(reply: FastifyReply, user: AuthUser, data: unknown) {
  const allowRates = canUserViewRates(user);
  return reply.send(sanitizeRates(data, allowRates));
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.user;
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required' });
    }
    if (!hasPermission(user, permission)) {
      return reply.status(403).send({
        error: 'Forbidden: insufficient tier permissions',
        requiredPermission: permission,
        yourTier: user.tier,
      });
    }
  };
}

export function requireAnyPermission(...permissions: Permission[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.user;
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required' });
    }
    if (!permissions.some((p) => hasPermission(user, p))) {
      return reply.status(403).send({
        error: 'Forbidden: insufficient tier permissions',
        requiredPermissions: permissions,
        yourTier: user.tier,
      });
    }
  };
}

export function requireModule(required: ErpModuleCode | ErpModuleCode[]) {
  const mods = Array.isArray(required) ? required : [required];
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.user;
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required' });
    }
    const ok = mods.some((m) => hasModuleAccess(user, m));
    if (!ok) {
      return reply.status(403).send({
        error: 'Forbidden: module access restricted for your department/role',
        requiredModules: mods,
        yourDepartment: user.departmentCode,
      });
    }
  };
}

export interface AuthPluginOptions {
  /**
   * When true (always enabled in server.ts), re-checks user `isActive`, role tier,
   * department, rate access, and allowedModules directly from PostgreSQL on every request
   * so suspended or demoted accounts lose privileges immediately.
   */
  verifyUserInDb?: boolean;
}

export const authPlugin = fp(async function (app: FastifyInstance, opts: AuthPluginOptions = {}) {
  const secret = process.env.JWT_SECRET || 'jps-erp-dev-secret-change-in-prod';
  const verifyInDb = opts.verifyUserInDb ?? false;
  await app.register(fastifyJwt, { secret });

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.status(401).send({ error: 'Invalid or expired token' });
    }

    if (verifyInDb) {
      const liveUser = await prisma.user.findUnique({
        where: { id: request.user.userId },
        select: {
          id: true,
          empCode: true,
          name: true,
          tier: true,
          departmentId: true,
          canViewRates: true,
          allowedModules: true,
          isActive: true,
          department: { select: { code: true } },
        },
      });
      if (!liveUser || !liveUser.isActive) {
        return reply.status(401).send({ error: 'Account inactive or revoked' });
      }
      request.user = {
        userId: liveUser.id,
        empCode: liveUser.empCode,
        name: liveUser.name,
        tier: liveUser.tier,
        departmentId: liveUser.departmentId,
        departmentCode: liveUser.department.code,
        canViewRates: liveUser.canViewRates,
        allowedModules: liveUser.allowedModules,
      };
    }
  });
});

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}
