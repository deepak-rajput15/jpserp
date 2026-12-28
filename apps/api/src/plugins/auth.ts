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

export const authPlugin = fp(async function (app: FastifyInstance) {
  const secret = process.env.JWT_SECRET || 'jps-erp-dev-secret-change-in-prod';
  await app.register(fastifyJwt, { secret });

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.status(401).send({ error: 'Invalid or expired token' });
    }
  });
});

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}
