import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  canUserViewRates,
  hasPermission,
  sanitizeRates,
  type DepartmentCode,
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
