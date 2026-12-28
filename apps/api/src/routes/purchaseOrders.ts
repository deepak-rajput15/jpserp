import type { FastifyInstance } from 'fastify';
import {
  DEPARTMENT_LABELS,
  approveAmendPoSchema,
  canUserViewRates,
  createPoSchema,
  emailPoSchema,
  receivePoSchema,
  poLineInputSchema,
} from '@jps/shared';
import type { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { getMailStatus, getSmtpConfig, sendPurchaseOrderEmail } from '../lib/mailer.js';
import { notifyTier1ForPoApproval, notifyTier2ForPoSend } from '../lib/notifications.js';
import { generatePurchaseOrderPdf } from '../lib/poPdf.js';
import { replyWithRateMask, requirePermission } from '../plugins/auth.js';
import { getOrSeedCompanyProfile } from './company.js';

type PoLineInput = z.infer<typeof poLineInputSchema>;

export async function resolvePricingForLine(
  itemId: string,
  supplierId: string,
  pricingMode: 'LAST_PURCHASE' | 'JPS_DECIDED' | 'BLANK',
  manualUnitPrice: number | null | undefined,
  allowManualOverride: boolean
): Promise<{ unitPrice: number | null; priceSourceNote: string }> {
  if (pricingMode === 'BLANK') {
    return { unitPrice: null, priceSourceNote: 'Blank (Open Rate)' };
  }

  if (pricingMode === 'LAST_PURCHASE') {
    // 1. Check latest inward StockUnit rate for same item + supplier, then any supplier
    const lastUnitSameVendor = await prisma.stockUnit.findFirst({
      where: { itemId, vendorId: supplierId, ratePerKg: { not: null } },
      orderBy: [{ inwardDate: 'desc' }, { createdAt: 'desc' }],
    });
    if (lastUnitSameVendor?.ratePerKg) {
      return {
        unitPrice: Number(lastUnitSameVendor.ratePerKg),
        priceSourceNote: `Last Purchase (${lastUnitSameVendor.inwardDate.toISOString().slice(0, 10)})`,
      };
    }

    const lastUnitAny = await prisma.stockUnit.findFirst({
      where: { itemId, ratePerKg: { not: null } },
      orderBy: [{ inwardDate: 'desc' }, { createdAt: 'desc' }],
    });
    if (lastUnitAny?.ratePerKg) {
      return {
        unitPrice: Number(lastUnitAny.ratePerKg),
        priceSourceNote: `Last Purchase (${lastUnitAny.inwardDate.toISOString().slice(0, 10)})`,
      };
    }

    // 2. Fallback to latest released PO item price
    const lastPoItem = await prisma.purchaseOrderItem.findFirst({
      where: {
        itemId,
        unitPrice: { not: null },
        po: { status: { in: ['RELEASED', 'PARTIAL_RECEIVED', 'COMPLETED'] } },
      },
      include: { po: { select: { poNumber: true } } },
      orderBy: { po: { poDate: 'desc' } },
    });
    if (lastPoItem?.unitPrice) {
      return {
        unitPrice: Number(lastPoItem.unitPrice),
        priceSourceNote: `Last PO (${lastPoItem.po.poNumber})`,
      };
    }

    // 3. Fallback to vendor rate card if available
    const vr = await prisma.itemVendorRate.findUnique({
      where: { partyId_itemId: { partyId: supplierId, itemId } },
    });
    if (vr) {
      return {
        unitPrice: Number(vr.ratePerUnit),
        priceSourceNote: 'Vendor Rate Card (Last Ref)',
      };
    }

    return { unitPrice: null, priceSourceNote: 'As per Last Purchase (No prior rate found)' };
  }

  // JPS_DECIDED
  if (allowManualOverride && manualUnitPrice != null) {
    return { unitPrice: manualUnitPrice, priceSourceNote: 'JPS Decided Price' };
  }
  const vr = await prisma.itemVendorRate.findUnique({
    where: { partyId_itemId: { partyId: supplierId, itemId } },
  });
  if (vr) {
    return { unitPrice: Number(vr.ratePerUnit), priceSourceNote: 'JPS Decided (Master Rate)' };
  }
  const item = await prisma.item.findUnique({ where: { id: itemId } });
  const attrPrice = Number(((item?.attributes ?? {}) as Record<string, unknown>).presentPrice || 0);
  if (attrPrice > 0) {
    return { unitPrice: attrPrice, priceSourceNote: 'JPS Decided (Present Price)' };
  }
  return { unitPrice: null, priceSourceNote: 'JPS Decided (Pending Tier 1 Rate)' };
}

export async function purchaseOrderRoutes(app: FastifyInstance) {
  // 1. Helper: Lookup Last Purchase & JPS Decided rate for an Item + Supplier
  app.get(
    '/api/v1/purchase-orders/last-rate',
    { preHandler: [app.authenticate, requirePermission('PO_READ')] },
    async (request, reply) => {
      const { itemId, supplierId } = request.query as { itemId?: string; supplierId?: string };
      if (!itemId || !supplierId) {
        return reply.status(400).send({ error: 'itemId and supplierId are required' });
      }
      const [lastPurchase, jpsDecided] = await Promise.all([
        resolvePricingForLine(itemId, supplierId, 'LAST_PURCHASE', null, false),
        resolvePricingForLine(itemId, supplierId, 'JPS_DECIDED', null, false),
      ]);

      return replyWithRateMask(reply, request.user, {
        lastPurchaseRate: lastPurchase.unitPrice,
        lastPurchaseNote: lastPurchase.priceSourceNote,
        jpsDecidedRate: jpsDecided.unitPrice,
        jpsDecidedNote: jpsDecided.priceSourceNote,
      });
    }
  );

  // 1b. Mail / SMTP configuration status for Vendor Email UI
  app.get(
    '/api/v1/purchase-orders/mail-status',
    { preHandler: [app.authenticate, requirePermission('PO_READ')] },
    async (_request, reply) => {
      return reply.send(getMailStatus());
    }
  );

  // 2. List POs
  app.get(
    '/api/v1/purchase-orders',
    { preHandler: [app.authenticate, requirePermission('PO_READ')] },
    async (request, reply) => {
      const { status, concernedDepartment, q, limit } = request.query as {
        status?: string;
        concernedDepartment?: string;
        q?: string;
        limit?: string;
      };
      const take = Math.min(Number(limit ?? 100) || 100, 300);
      const search = q?.trim();

      const orders = await prisma.purchaseOrder.findMany({
        where: {
          ...(status && status !== 'ALL' ? { status: status as never } : {}),
          ...(concernedDepartment && concernedDepartment !== 'ALL'
            ? { concernedDepartment: concernedDepartment as never }
            : {}),
          ...(search
            ? {
                OR: [
                  { poNumber: { contains: search, mode: 'insensitive' } },
                  { supplier: { name: { contains: search, mode: 'insensitive' } } },
                  { supplierContactName: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          supplier: {
            select: {
              id: true,
              name: true,
              partyCode: true,
              email: true,
              address: true,
              city: true,
              state: true,
              pincode: true,
              gstin: true,
              contacts: { select: { name: true, phone: true, email: true } },
            },
          },
          requestedBy: { select: { empCode: true, name: true, tier: true, avatarUrl: true } },
          approvedBy: { select: { empCode: true, name: true, avatarUrl: true } },
          sentBy: { select: { empCode: true, name: true, avatarUrl: true } },
          items: {
            orderBy: { sNo: 'asc' },
            include: { item: { select: { id: true, skuCode: true, displayName: true } } },
          },
          receipts: {
            orderBy: { receivedDate: 'desc' },
            include: {
              poItem: { select: { sNo: true, descriptionOverride: true, item: { select: { displayName: true } } } },
              stockUnit: { select: { rollNo: true, remainingNetKg: true } },
              receivedBy: { select: { empCode: true, name: true, avatarUrl: true } },
            },
          },
        },
        orderBy: [{ poDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      return replyWithRateMask(reply, request.user, { purchaseOrders: orders });
    }
  );

  // 3. Create PO Request (Concerned Department -> enters PENDING_APPROVAL for Tier 1 OK/Amend)
  app.post(
    '/api/v1/purchase-orders',
    { preHandler: [app.authenticate, requirePermission('PO_CREATE')] },
    async (request, reply) => {
      const parsed = createPoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const supplier = await prisma.party.findUnique({
        where: { id: d.supplierId },
        include: { contacts: true },
      });
      if (!supplier) {
        return reply.status(404).send({ error: 'Supplier party not found' });
      }

      const poDate = d.poDate ? new Date(d.poDate) : new Date();
      const prefix = supplier.name.replace(/[^A-Z0-9]+/g, '').slice(0, 6) || 'PO';
      const poNumber =
        d.poNumber?.trim().toUpperCase() ||
        `${prefix}-${poDate.toISOString().slice(2, 7).replace('-', '')}-${Math.floor(100 + Math.random() * 900)}`;

      const existing = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
      if (existing) {
        return reply.status(409).send({ error: `PO Number already exists: ${poNumber}` });
      }

      const allowRates = canUserViewRates(request.user);
      const resolvedItems: Array<{
        sNo: number;
        itemId: string;
        descriptionOverride: string | null;
        hsnCode: string | null;
        pricingMode: 'LAST_PURCHASE' | 'JPS_DECIDED' | 'BLANK';
        unitPrice: number | null;
        gstRate: number;
        priceSourceNote: string;
        orderedQty: number;
        uom: string;
        pendingQty: number;
        tolerance: string | null;
      }> = [];

      for (let idx = 0; idx < d.items.length; idx++) {
        const line = d.items[idx];
        const itemExists = await prisma.item.findUnique({ where: { id: line.itemId } });
        if (!itemExists) {
          return reply.status(404).send({ error: `Item not found on line ${idx + 1}` });
        }
        const resolved = await resolvePricingForLine(
          line.itemId,
          d.supplierId,
          line.pricingMode,
          line.unitPrice,
          allowRates
        );
        resolvedItems.push({
          sNo: idx + 1,
          itemId: line.itemId,
          descriptionOverride: line.descriptionOverride || null,
          hsnCode: line.hsnCode || null,
          pricingMode: line.pricingMode,
          unitPrice: resolved.unitPrice,
          gstRate: line.gstRate ?? 18,
          priceSourceNote: resolved.priceSourceNote,
          orderedQty: line.orderedQty,
          uom: line.uom,
          pendingQty: line.orderedQty,
          tolerance: line.tolerance || null,
        });
      }

      const primaryContact = supplier.contacts[0];
      const formattedSupplierAddress = [
        supplier.address,
        supplier.city,
        supplier.state,
        supplier.pincode ? `PIN ${supplier.pincode}` : null,
      ]
        .filter(Boolean)
        .join(', ');

      const po = await prisma.purchaseOrder.create({
        data: {
          poNumber,
          poDate,
          expectedDeliveryDate: d.expectedDeliveryDate ? new Date(d.expectedDeliveryDate) : null,
          concernedDepartment: d.concernedDepartment,
          supplierId: supplier.id,
          supplierContactName: d.supplierContactName || primaryContact?.name || null,
          supplierPhone: d.supplierPhone || primaryContact?.phone || null,
          supplierEmail: d.supplierEmail || primaryContact?.email || supplier.email || null,
          supplierGstin: d.supplierGstin || supplier.gstin || null,
          supplierAddress: d.supplierAddress || formattedSupplierAddress || null,
          paymentTerms: d.paymentTerms || null,
          freightTerms: d.freightTerms || null,
          deliveryAddress: d.deliveryAddress || null,
          referenceNo: d.referenceNo || null,
          gstType: d.gstType || 'INTRA',
          freightCharges: d.freightCharges ?? 0,
          termsAndConditions: d.termsAndConditions || null,
          queryContactName: d.queryContactName || request.user.name,
          queryContactPhone: d.queryContactPhone || null,
          status: 'PENDING_APPROVAL',
          remarks: d.remarks || null,
          requestedById: request.user.userId,
          items: { create: resolvedItems },
        },
        include: {
          supplier: true,
          items: { include: { item: true } },
          receipts: true,
        },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PO_CREATE',
        entityType: 'PURCHASE_ORDER',
        entityId: po.id,
        after: { poNumber: po.poNumber, dept: po.concernedDepartment, status: po.status },
      });

      await notifyTier1ForPoApproval({
        poId: po.id,
        poNumber: po.poNumber,
        supplierName: po.supplier.name,
        deptLabel: DEPARTMENT_LABELS[po.concernedDepartment],
        itemCount: po.items.length,
        actorUserId: request.user.userId,
      });

      return replyWithRateMask(reply, request.user, { purchaseOrder: po });
    }
  );

  // 4. Tier 1 ONLY: OK / Amend PO -> transitions to APPROVED_TO_SEND
  app.post(
    '/api/v1/purchase-orders/:id/approve',
    { preHandler: [app.authenticate, requirePermission('PO_APPROVE_AMEND')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = approveAmendPoSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const existing = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!existing) return reply.status(404).send({ error: 'Purchase Order not found' });
      if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
        return reply.status(409).send({ error: `Cannot approve/amend PO in ${existing.status} state` });
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (d.items && d.items.length > 0) {
          const hasReceipts = existing.items.some((it) => Number(it.receivedQty) > 0);
          if (hasReceipts) {
            throw new Error('Cannot replace PO lines after partial material has already been received');
          }
          await tx.purchaseOrderItem.deleteMany({ where: { poId: id } });
          const newLines = [];
          for (let idx = 0; idx < d.items.length; idx++) {
            const line = d.items[idx] as PoLineInput;
            const resolved = await resolvePricingForLine(
              line.itemId,
              existing.supplierId,
              line.pricingMode,
              line.unitPrice,
              true
            );
            newLines.push({
              poId: id,
              sNo: idx + 1,
              itemId: line.itemId,
              descriptionOverride: line.descriptionOverride || null,
              hsnCode: line.hsnCode || null,
              pricingMode: line.pricingMode,
              unitPrice: resolved.unitPrice,
              gstRate: line.gstRate ?? 18,
              priceSourceNote: resolved.priceSourceNote,
              orderedQty: line.orderedQty,
              uom: line.uom,
              pendingQty: line.orderedQty,
              tolerance: line.tolerance || null,
            });
          }
          await tx.purchaseOrderItem.createMany({ data: newLines });
        }

        return tx.purchaseOrder.update({
          where: { id },
          data: {
            status: existing.status === 'PENDING_APPROVAL' ? 'APPROVED_TO_SEND' : existing.status,
            approvedById: request.user.userId,
            approvedAt: new Date(),
            ...(d.amendmentNote !== undefined ? { amendmentNote: d.amendmentNote } : {}),
            ...(d.expectedDeliveryDate !== undefined
              ? { expectedDeliveryDate: d.expectedDeliveryDate ? new Date(d.expectedDeliveryDate) : null }
              : {}),
            ...(d.supplierContactName !== undefined ? { supplierContactName: d.supplierContactName } : {}),
            ...(d.supplierPhone !== undefined ? { supplierPhone: d.supplierPhone } : {}),
            ...(d.supplierEmail !== undefined ? { supplierEmail: d.supplierEmail } : {}),
            ...(d.supplierGstin !== undefined ? { supplierGstin: d.supplierGstin } : {}),
            ...(d.supplierAddress !== undefined ? { supplierAddress: d.supplierAddress } : {}),
            ...(d.paymentTerms !== undefined ? { paymentTerms: d.paymentTerms } : {}),
            ...(d.freightTerms !== undefined ? { freightTerms: d.freightTerms } : {}),
            ...(d.deliveryAddress !== undefined ? { deliveryAddress: d.deliveryAddress } : {}),
            ...(d.referenceNo !== undefined ? { referenceNo: d.referenceNo } : {}),
            ...(d.gstType !== undefined ? { gstType: d.gstType } : {}),
            ...(d.freightCharges !== undefined ? { freightCharges: d.freightCharges } : {}),
            ...(d.termsAndConditions !== undefined ? { termsAndConditions: d.termsAndConditions } : {}),
          },
          include: {
            supplier: true,
            approvedBy: { select: { empCode: true, name: true } },
            items: { orderBy: { sNo: 'asc' }, include: { item: true } },
            receipts: true,
          },
        });
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: d.items ? 'PO_AMEND_AND_OK' : 'PO_OK_APPROVE',
        entityType: 'PURCHASE_ORDER',
        entityId: id,
        before: { status: existing.status },
        after: { status: updated.status, amendmentNote: updated.amendmentNote },
      });

      await notifyTier2ForPoSend({
        poId: updated.id,
        poNumber: updated.poNumber,
        supplierName: updated.supplier.name,
        amendmentNote: updated.amendmentNote,
        requestedById: existing.requestedById,
        actorUserId: request.user.userId,
      });

      return reply.send({ purchaseOrder: updated });
    }
  );

  // 5. Tier 2 (or Tier 1): Send / Release Approved PO -> transitions APPROVED_TO_SEND -> RELEASED
  app.post(
    '/api/v1/purchase-orders/:id/send',
    { preHandler: [app.authenticate, requirePermission('PO_SEND')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prisma.purchaseOrder.findUnique({ where: { id } });
      if (!existing) return reply.status(404).send({ error: 'Purchase Order not found' });

      if (existing.status === 'PENDING_APPROVAL') {
        return reply.status(409).send({
          error: 'Tier 1 OK / Amendment approval is required before Tier 2 can send this PO.',
        });
      }
      if (existing.status !== 'APPROVED_TO_SEND') {
        return reply.status(409).send({
          error: `PO cannot be sent in ${existing.status} state.`,
        });
      }

      const updated = await prisma.purchaseOrder.update({
        where: { id },
        data: {
          status: 'RELEASED',
          sentById: request.user.userId,
          sentAt: new Date(),
        },
        include: {
          supplier: true,
          sentBy: { select: { empCode: true, name: true } },
          items: { orderBy: { sNo: 'asc' }, include: { item: true } },
        },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PO_SEND_RELEASE',
        entityType: 'PURCHASE_ORDER',
        entityId: id,
        before: { status: existing.status },
        after: { status: 'RELEASED' },
      });

      return replyWithRateMask(reply, request.user, { purchaseOrder: updated });
    }
  );

  // 5b. Download generated A4 Official PO PDF (respects rate visibility RBAC)
  app.get(
    '/api/v1/purchase-orders/:id/pdf',
    { preHandler: [app.authenticate, requirePermission('PO_READ')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { inline } = request.query as { inline?: string };
      const po = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: {
          supplier: { include: { contacts: true } },
          requestedBy: { select: { empCode: true, name: true } },
          approvedBy: { select: { empCode: true, name: true } },
          sentBy: { select: { empCode: true, name: true } },
          items: { orderBy: { sNo: 'asc' }, include: { item: true } },
          receipts: {
            orderBy: { receivedDate: 'desc' },
            include: { poItem: { include: { item: true } } },
          },
        },
      });
      if (!po) return reply.status(404).send({ error: 'Purchase Order not found' });

      const company = await getOrSeedCompanyProfile();
      const includeRates = canUserViewRates({
        tier: request.user.tier,
        departmentCode: request.user.departmentCode,
        canViewRates: request.user.canViewRates,
      });

      const { buffer, filename } = await generatePurchaseOrderPdf(po, company, { includeRates });
      const disposition = inline === '1' || inline === 'true' ? 'inline' : 'attachment';

      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `${disposition}; filename="${filename.replace(/["'\r\n/\\]/g, '')}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "sandbox; default-src 'none'; object-src 'self'")
        .header('Content-Length', buffer.length)
        .send(buffer);
    }
  );

  // 5c. Email PO to Vendor with Official PDF Attached (optionally auto-releases APPROVED_TO_SEND PO)
  app.post(
    '/api/v1/purchase-orders/:id/email',
    { preHandler: [app.authenticate, requirePermission('PO_SEND')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = emailPoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      if (!getSmtpConfig()) {
        return reply.status(422).send({
          error:
            'Direct Email SMTP is not configured on the server yet. Please use "Open in Mail App" or download PDF to attach manually.',
          code: 'SMTP_NOT_CONFIGURED',
        });
      }

      const po = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: {
          supplier: { include: { contacts: true } },
          requestedBy: { select: { empCode: true, name: true } },
          approvedBy: { select: { empCode: true, name: true } },
          sentBy: { select: { empCode: true, name: true } },
          items: { orderBy: { sNo: 'asc' }, include: { item: true } },
        },
      });
      if (!po) return reply.status(404).send({ error: 'Purchase Order not found' });

      if (po.status === 'PENDING_APPROVAL') {
        return reply.status(409).send({
          error: 'Approve PO (OK / Amend) before emailing it to the supplier.',
        });
      }
      if (po.status === 'CANCELLED') {
        return reply.status(409).send({ error: 'Cannot email a cancelled Purchase Order.' });
      }
      if (po.status === 'APPROVED_TO_SEND' && !d.autoRelease) {
        return reply.status(409).send({
          error: 'Release the PO first or enable autoRelease when dispatching to supplier.',
        });
      }

      const company = await getOrSeedCompanyProfile();
      const includeRates = canUserViewRates({
        tier: request.user.tier,
        departmentCode: request.user.departmentCode,
        canViewRates: request.user.canViewRates,
      });

      const poForPdf =
        po.status === 'APPROVED_TO_SEND' && d.autoRelease
          ? { ...po, status: 'RELEASED', sentBy: { name: request.user.name } }
          : po;
      const { buffer, filename } = await generatePurchaseOrderPdf(poForPdf, company, { includeRates });

      const mailInfo = await sendPurchaseOrderEmail({
        to: d.to,
        cc: d.cc,
        subject: d.subject,
        message: d.message,
        replyTo: company.email,
        po: poForPdf,
        company,
        pdfBuffer: buffer,
        pdfFilename: filename,
        includeRates,
      });

      let updatedPo = po;
      if (po.status === 'APPROVED_TO_SEND' && d.autoRelease) {
        updatedPo = await prisma.purchaseOrder.update({
          where: { id },
          data: {
            status: 'RELEASED',
            sentById: request.user.userId,
            sentAt: new Date(),
          },
          include: {
            supplier: { include: { contacts: true } },
            requestedBy: { select: { empCode: true, name: true } },
            approvedBy: { select: { empCode: true, name: true } },
            sentBy: { select: { empCode: true, name: true } },
            items: { orderBy: { sNo: 'asc' }, include: { item: true } },
          },
        });
        await recordAuditLog(prisma, {
          userId: request.user.userId,
          action: 'PO_SEND_RELEASE',
          entityType: 'PURCHASE_ORDER',
          entityId: id,
          before: { status: po.status },
          after: { status: 'RELEASED', via: 'EMAIL_DISPATCH' },
        });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PO_EMAIL_SENT',
        entityType: 'PURCHASE_ORDER',
        entityId: id,
        after: {
          to: d.to,
          cc: d.cc || [],
          subject: d.subject || `Purchase Order ${po.poNumber}`,
          messageId: mailInfo.messageId,
        },
      });

      return replyWithRateMask(reply, request.user, {
        ok: true,
        messageId: mailInfo.messageId,
        accepted: mailInfo.accepted,
        purchaseOrder: updatedPo,
      });
    }
  );

  // 6. Tier 1 ONLY: Cancel PO
  app.post(
    '/api/v1/purchase-orders/:id/cancel',
    { preHandler: [app.authenticate, requirePermission('PO_APPROVE_AMEND')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!existing) return reply.status(404).send({ error: 'Purchase Order not found' });
      if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
        return reply.status(409).send({ error: `Purchase Order is already ${existing.status}` });
      }
      if (existing.items.some((i) => Number(i.receivedQty) > 0)) {
        return reply.status(409).send({ error: 'Cannot cancel PO after receipts have been logged' });
      }

      const updated = await prisma.purchaseOrder.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PO_CANCEL',
        entityType: 'PURCHASE_ORDER',
        entityId: id,
        before: { status: existing.status, poNumber: existing.poNumber },
        after: { status: 'CANCELLED' },
      });
      return reply.send({ purchaseOrder: updated });
    }
  );

  // 7. Receive Material (Single or Multi-Item Batch GRN against Released PO -> syncs Module 2 StockUnit + StockLedger + PO Internal Table)
  app.post(
    '/api/v1/purchase-orders/:id/receive',
    { preHandler: [app.authenticate, requirePermission('PO_RECEIVE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = receivePoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const linesToReceive =
        d.items && d.items.length > 0
          ? d.items
          : [
              {
                poItemId: d.poItemId!,
                qtyReceived: d.qtyReceived!,
                grossKg: d.grossKg!,
                coreKg: d.coreKg ?? 0,
                rollNo: d.rollNo ?? '',
                remark: d.remark,
              },
            ];

      for (const entry of linesToReceive) {
        if (entry.grossKg <= (entry.coreKg ?? 0)) {
          return reply.status(400).send({ error: 'Gross Kg must be greater than Core Kg for every item' });
        }
      }

      const receivedDate = d.receivedDate ? new Date(d.receivedDate) : new Date();
      const dateTag = receivedDate.toISOString().slice(0, 10).replace(/-/g, '');

      const txResult = await prisma.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findUnique({
          where: { id },
          include: { supplier: true },
        });
        if (!po) return { errorStatus: 404, errorMsg: 'Purchase Order not found' };
        if (po.status !== 'RELEASED' && po.status !== 'PARTIAL_RECEIVED') {
          return {
            errorStatus: 409,
            errorMsg: `PO must be RELEASED before receiving material (current: ${po.status})`,
          };
        }

        const lockedLines = await tx.$queryRaw<
          Array<{
            id: string;
            po_id: string;
            s_no: number;
            item_id: string;
            ordered_qty: string;
            received_qty: string;
            unit_price: string | null;
          }>
        >`
          SELECT id, po_id, s_no, item_id, ordered_qty::text, received_qty::text, unit_price::text
          FROM purchase_order_items
          WHERE po_id = ${id}
          ORDER BY s_no ASC
          FOR UPDATE
        `;

        const lineStateMap = new Map(
          lockedLines.map((l) => [
            l.id,
            {
              ...l,
              orderedQtyNum: Number(l.ordered_qty),
              receivedQtyNum: Number(l.received_qty),
            },
          ])
        );

        for (const entry of linesToReceive) {
          const line = lineStateMap.get(entry.poItemId);
          if (!line) {
            return { errorStatus: 404, errorMsg: `PO line item not found: ${entry.poItemId}` };
          }
          const openQty = Math.max(0, Number((line.orderedQtyNum - line.receivedQtyNum).toFixed(3)));
          if (entry.qtyReceived > openQty + 0.0001) {
            return {
              errorStatus: 409,
              errorMsg: `Over-receipt blocked on PO line #${line.s_no}: requested ${entry.qtyReceived}, pending balance is ${openQty}.`,
            };
          }
        }

        const poClean = po.poNumber.replace(/[^A-Z0-9]+/g, '');
        const usedRollNos = new Set<string>();
        const receipts: any[] = [];
        const stockUnits: any[] = [];
        const touchedLineIds = new Set<string>();

        for (let idx = 0; idx < linesToReceive.length; idx++) {
          const entry = linesToReceive[idx];
          const line = lineStateMap.get(entry.poItemId)!;
          const coreKg = entry.coreKg ?? 0;
          const netKg = Number((entry.grossKg - coreKg).toFixed(3));
          const effectiveRemark = entry.remark?.trim() || d.remark?.trim() || null;

          let rollNo = entry.rollNo?.trim().toUpperCase() || '';
          if (rollNo) {
            if (usedRollNos.has(rollNo)) {
              return { errorStatus: 400, errorMsg: `Duplicate Roll / Lot No in GRN batch: ${rollNo}` };
            }
          } else {
            do {
              const rand = Math.floor(100 + Math.random() * 900);
              const suffix = linesToReceive.length > 1 ? `-${line.s_no}-${rand}` : `-${rand}`;
              rollNo = `PO-${poClean}-${dateTag}${suffix}`.slice(0, 75);
            } while (usedRollNos.has(rollNo));
          }
          usedRollNos.add(rollNo);

          // Create Module 2 StockUnit + StockLedger INWARD
          const unit = await tx.stockUnit.create({
            data: {
              rollNo,
              itemId: line.item_id,
              vendorId: po.supplierId,
              companyName: po.supplier.name,
              challanNo: d.invoiceDetail,
              inwardDate: receivedDate,
              grossKg: entry.grossKg,
              coreKg,
              initialNetKg: netKg,
              remainingNetKg: netKg,
              initialNos: Math.max(1, Math.round(entry.qtyReceived)),
              remainingNos: Math.max(1, Math.round(entry.qtyReceived)),
              ratePerKg: line.unit_price ? Number(line.unit_price) : null,
              status: 'IN_STOCK',
              isOpening: false,
            },
          });

          const itemAgg = await tx.stockUnit.aggregate({
            where: { itemId: line.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
            _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
          });

          await tx.stockLedger.create({
            data: {
              movementType: 'INWARD',
              entryDate: receivedDate,
              itemId: line.item_id,
              stockUnitId: unit.id,
              vendorId: po.supplierId,
              departmentCode: po.concernedDepartment,
              jobName: `PO: ${po.poNumber}`,
              challanNo: d.invoiceDetail,
              grossKg: entry.grossKg,
              coreKg,
              deltaNetKg: netKg,
              closingNetKg: Number(itemAgg._sum.remainingNetKg ?? netKg),
              deltaNos: Math.max(1, Math.round(entry.qtyReceived)),
              closingNos: Number(itemAgg._sum.remainingNos ?? 1),
              ratePerKg: line.unit_price ? Number(line.unit_price) : null,
              remarks: effectiveRemark || `Received against PO ${po.poNumber}`,
              createdById: request.user.userId,
            },
          });

          line.receivedQtyNum = Number((line.receivedQtyNum + entry.qtyReceived).toFixed(3));
          const newPending = Math.max(0, Number((line.orderedQtyNum - line.receivedQtyNum).toFixed(3)));
          touchedLineIds.add(line.id);

          const receipt = await tx.purchaseOrderReceipt.create({
            data: {
              poId: id,
              poItemId: line.id,
              stockUnitId: unit.id,
              invoiceDetail: d.invoiceDetail,
              qtyReceived: entry.qtyReceived,
              qtyPendingAfter: newPending,
              receivedDate,
              remark: effectiveRemark,
              receivedById: request.user.userId,
            },
          });

          receipts.push(receipt);
          stockUnits.push(unit);
        }

        for (const lineId of touchedLineIds) {
          const line = lineStateMap.get(lineId)!;
          const pendingQty = Math.max(0, Number((line.orderedQtyNum - line.receivedQtyNum).toFixed(3)));
          await tx.purchaseOrderItem.update({
            where: { id: lineId },
            data: { receivedQty: line.receivedQtyNum, pendingQty },
          });
        }

        // Recompute overall PO status
        const allLines = await tx.purchaseOrderItem.findMany({ where: { poId: id } });
        const allComplete = allLines.every((li) => Number(li.pendingQty) <= 0.0001);
        const updatedPo = await tx.purchaseOrder.update({
          where: { id },
          data: { status: allComplete ? 'COMPLETED' : 'PARTIAL_RECEIVED' },
          include: {
            supplier: true,
            items: { orderBy: { sNo: 'asc' }, include: { item: true } },
            receipts: {
              orderBy: { receivedDate: 'desc' },
              include: {
                poItem: { select: { sNo: true, descriptionOverride: true, item: { select: { displayName: true } } } },
                stockUnit: true,
              },
            },
          },
        });

        return {
          purchaseOrder: updatedPo,
          receipts,
          stockUnits,
          receipt: receipts[0],
          stockUnit: stockUnits[0],
        };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PO_GRN_RECEIVE',
        entityType: 'PURCHASE_ORDER',
        entityId: id,
        after: {
          invoiceDetail: d.invoiceDetail,
          itemsCount: txResult.receipts.length,
          totalQtyReceived: txResult.receipts.reduce((s, r) => s + Number(r.qtyReceived), 0),
          totalNetKg: Number(
            txResult.stockUnits.reduce((s, u) => s + Number(u.initialNetKg ?? 0), 0).toFixed(3)
          ),
          rollNos: txResult.stockUnits.map((u) => u.rollNo),
        },
      });

      return replyWithRateMask(reply, request.user, txResult);
    }
  );
}
