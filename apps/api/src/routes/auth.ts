import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { loginSchema, canUserViewRates } from '@jps/shared';
import { prisma } from '../lib/prisma.js';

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
    };

    const token = app.jwt.sign(payload, { expiresIn: '12h' });
    return reply.send({
      token,
      user: {
        ...payload,
        phone: user.phone,
        email: user.email,
        departmentName: user.department.name,
        effectiveCanViewRates: canUserViewRates(payload),
      },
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

    const subject = {
      tier: user.tier,
      departmentCode: user.department.code,
      canViewRates: user.canViewRates,
    };

    return reply.send({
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
    });
  });
}
