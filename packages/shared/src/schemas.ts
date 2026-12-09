import { z } from 'zod';

export const roleTierSchema = z.enum(['TIER_1', 'TIER_2', 'TIER_3']);
export const departmentCodeSchema = z.enum([
  'STORE',
  'EXTRUSION_LOOMS',
  'LAMINATION_PRINTING',
  'CUTTING_STITCHING',
  'DISPATCH',
  'ACCOUNTS_ADMIN',
]);

export const loginSchema = z.object({
  identifier: z.string().min(3, 'Phone or employee code required'),
  password: z.string().min(4, 'Password required'),
});

export const createStaffSchema = z.object({
  empCode: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(100).trim(),
  phone: z.string().min(8).max(15).trim(),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(6).max(100),
  tier: roleTierSchema,
  departmentCode: departmentCodeSchema,
  canViewRates: z.boolean().default(false),
  allowedModules: z.array(z.string()).default([]),
});

export const updateStaffSchema = z.object({
  name: z.string().min(2).max(100).trim().optional(),
  phone: z.string().min(8).max(15).trim().optional(),
  email: z.string().email().optional().or(z.literal('')),
  tier: roleTierSchema.optional(),
  departmentCode: departmentCodeSchema.optional(),
  canViewRates: z.boolean().optional(),
  allowedModules: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  resetPassword: z.string().min(6).max(100).optional(),
});

export const partyRoleSchema = z.enum(['VENDOR', 'CUSTOMER', 'JOBWORKER', 'TRANSPORTER']);

export const createPartySchema = z.object({
  partyCode: z.string().min(2).max(24).trim().toUpperCase().optional(),
  name: z.string().min(2).max(150).trim(),
  roles: z.array(partyRoleSchema).min(1),
  email: z.string().email().optional().or(z.literal('')),
  gstin: z.string().max(20).trim().optional().or(z.literal('')),
  pan: z.string().max(15).trim().optional().or(z.literal('')),
  city: z.string().max(80).trim().optional().or(z.literal('')),
  state: z.string().max(80).trim().optional().or(z.literal('')),
  pincode: z.string().max(12).trim().optional().or(z.literal('')),
  address: z.string().max(300).trim().optional().or(z.literal('')),
  creditDays: z.number().int().min(0).max(365).default(0),
  contacts: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        phone: z.string().min(6).max(20),
        email: z.string().email().optional().or(z.literal('')),
        designation: z.string().max(60).optional(),
        isPrimary: z.boolean().default(false),
      })
    )
    .default([]),
});

export const createLinerSpecSchema = z.object({
  sizeLabel: z.string().min(2).max(100).trim(),
  material: z.enum(['LD', 'HM', 'LLDPE']).default('LD'),
  weightGms: z.number().positive().max(5000),
  orderBufferKg: z.number().min(0).default(0),
  notes: z.string().max(200).optional(),
});

export const createItemSchema = z.object({
  categoryCode: z.string().min(2),
  skuCode: z.string().min(2).max(80).trim().toUpperCase().optional(),
  displayName: z.string().min(2).max(200).trim(),
  baseUom: z.string().min(1).max(20).default('KG'),
  secondaryUom: z.string().max(20).optional().nullable(),
  minStockAlert: z.number().min(0).default(0),
  attributes: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
  openingStock: z
    .object({
      grossKg: z.number().min(0).default(0),
      coreKg: z.number().min(0).default(0),
      netKg: z.number().min(0).default(0),
      mtr: z.number().min(0).default(0),
      nosRolls: z.number().int().min(0).default(0),
    })
    .optional(),
});

export const updateItemSchema = createItemSchema.partial().omit({ categoryCode: true });

export const upsertVendorRateSchema = z.object({
  itemId: z.string().uuid(),
  ratePerUnit: z.number().positive(),
  uom: z.string().min(1).max(20).default('KG'),
  remarks: z.string().max(200).optional(),
});

// ---- MODULE 2: INWARD / OUTWARD & ROLL LEDGER ----

export const inwardEntrySchema = z.object({
  entryDate: z.string().optional(),
  itemId: z.string().uuid(),
  vendorId: z.string().uuid().optional().nullable(),
  companyName: z.string().max(120).trim().optional().or(z.literal('')),
  challanNo: z.string().max(60).trim().optional().or(z.literal('')),
  rollNo: z.string().max(80).trim().optional().or(z.literal('')),
  grossKg: z.number().positive('Gross weight must be > 0'),
  coreKg: z.number().min(0).default(0),
  mtrMode: z.enum(['AUTO', 'MANUAL']).default('MANUAL'),
  mtr: z.number().min(0).default(0),
  nosCount: z.number().int().min(0).default(1),
  balanceRoll: z.boolean().default(true),
  ratePerKg: z.number().nonnegative().optional().nullable(),
  remarks: z.string().max(300).optional(),
});

export const outwardEntrySchema = z.object({
  entryDate: z.string().optional(),
  stockUnitId: z.string().uuid(),
  issueKg: z.number().positive('Issue weight must be > 0'),
  issueMtr: z.number().min(0).default(0),
  issueNos: z.number().int().min(0).default(0),
  balanceRoll: z.boolean().default(true),
  departmentCode: departmentCodeSchema,
  jobName: z.string().min(1, 'Job Name is required').max(120).trim(),
  usedIn: z.string().max(120).trim().optional().or(z.literal('')),
  remarks: z.string().max(300).optional(),
});

// ---- MODULE 3: PRODUCTION, LAMINATION, PARTY KP & WASTAGE ----

export const productionJobTypeSchema = z.enum([
  'EXTRUSION_TAPES',
  'LOOM_FABRIC',
  'LAMINATION',
  'FILM_LAMINATION',
  'PAPER_LAMINATION',
  'PARTY_KP_LAMINATION',
  'LAMINATION_ON_KP',
]);

export const wastageTypeSchema = z.enum([
  'FILM_WASTAGE',
  'FABRIC_WASTAGE',
  'PAPER_WASTAGE',
  'PAPER_CUTTING',
]);

export const createProductionJobSchema = z.object({
  jobCode: z.string().max(40).trim().toUpperCase().optional().or(z.literal('')),
  jobType: productionJobTypeSchema,
  jobDate: z.string().optional(),
  shift: z.enum(['DAY', 'NIGHT']).default('DAY'),
  machineNo: z.string().max(40).trim().optional().or(z.literal('')),
  jobName: z.string().min(1, 'Job Name is required').max(120).trim(),
  partyId: z.string().uuid().optional().nullable(),
  inputs: z
    .array(
      z.object({
        stockUnitId: z.string().uuid(),
        consumeKg: z.number().positive('Consume Kg must be > 0'),
        consumeMtr: z.number().min(0).default(0),
        consumeNos: z.number().int().min(0).default(0),
      })
    )
    .min(1, 'At least one input roll/lot is required'),
  outputs: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        rollNo: z.string().max(80).trim().optional().or(z.literal('')),
        grossKg: z.number().positive('Output Gross Kg must be > 0'),
        coreKg: z.number().min(0).default(0),
        mtr: z.number().min(0).default(0),
        nosCount: z.number().int().min(1).default(1),
      })
    )
    .min(1, 'At least one output roll/lot is required'),
  wastages: z
    .array(
      z.object({
        wastageType: wastageTypeSchema,
        wastageItemId: z.string().uuid().optional().nullable(),
        kg: z.number().positive(),
        reprocessable: z.boolean().default(false),
        remarks: z.string().max(200).optional(),
      })
    )
    .default([]),
  remarks: z.string().max(300).optional(),
});

// ---- COMPANY / BUYER PROFILE (PO BILL TO & SHIP TO) ----

export const companyProfileSchema = z.object({
  legalName: z.string().min(2, 'Company Legal Name required').max(150).trim(),
  tradeName: z.string().max(150).trim().optional().or(z.literal('')),
  addressLine: z.string().min(3, 'Address required').max(300).trim(),
  city: z.string().max(80).trim().optional().or(z.literal('')),
  state: z.string().max(80).trim().optional().or(z.literal('')),
  pincode: z.string().max(12).trim().optional().or(z.literal('')),
  gstin: z.string().max(24).trim().optional().or(z.literal('')),
  pan: z.string().max(16).trim().optional().or(z.literal('')),
  phone: z.string().max(30).trim().optional().or(z.literal('')),
  email: z.string().max(120).trim().optional().or(z.literal('')),
  website: z.string().max(120).trim().optional().or(z.literal('')),
  shipToName: z.string().max(150).trim().optional().or(z.literal('')),
  shipToAddress: z.string().max(350).trim().optional().or(z.literal('')),
  defaultPaymentTerms: z.string().max(200).trim().optional().or(z.literal('')),
  defaultFreightTerms: z.string().max(200).trim().optional().or(z.literal('')),
  defaultPoTerms: z.string().max(2000).trim().optional().or(z.literal('')),
});

// ---- MODULE 4: PURCHASE ORDERS (COMPLETE GST PO WORKFLOW) ----

export const poPricingModeSchema = z.enum(['LAST_PURCHASE', 'JPS_DECIDED', 'BLANK']);
export const poGstTypeSchema = z.enum(['INTRA', 'INTER']);

export const poLineInputSchema = z.object({
  itemId: z.string().uuid(),
  descriptionOverride: z.string().max(200).trim().optional().or(z.literal('')),
  hsnCode: z.string().max(20).trim().optional().or(z.literal('')),
  pricingMode: poPricingModeSchema,
  unitPrice: z.number().nonnegative().optional().nullable(),
  gstRate: z.number().min(0).max(28).default(18),
  orderedQty: z.number().positive('Ordered qty must be > 0'),
  uom: z.string().min(1).max(20).default('NOS'),
  tolerance: z.string().max(40).trim().optional().or(z.literal('')),
});

export const createPoSchema = z.object({
  poNumber: z.string().max(40).trim().toUpperCase().optional().or(z.literal('')),
  poDate: z.string().optional(),
  expectedDeliveryDate: z.string().optional().nullable().or(z.literal('')),
  concernedDepartment: departmentCodeSchema,
  supplierId: z.string().uuid(),
  supplierContactName: z.string().max(100).trim().optional().or(z.literal('')),
  supplierPhone: z.string().max(30).trim().optional().or(z.literal('')),
  supplierEmail: z.string().max(120).trim().optional().or(z.literal('')),
  supplierGstin: z.string().max(24).trim().optional().or(z.literal('')),
  supplierAddress: z.string().max(350).trim().optional().or(z.literal('')),
  paymentTerms: z.string().max(200).trim().optional().or(z.literal('')),
  freightTerms: z.string().max(200).trim().optional().or(z.literal('')),
  deliveryAddress: z.string().max(350).trim().optional().or(z.literal('')),
  referenceNo: z.string().max(80).trim().optional().or(z.literal('')),
  gstType: poGstTypeSchema.default('INTRA'),
  freightCharges: z.number().min(0).default(0),
  termsAndConditions: z.string().max(2000).trim().optional().or(z.literal('')),
  queryContactName: z.string().max(100).trim().optional().or(z.literal('')),
  queryContactPhone: z.string().max(30).trim().optional().or(z.literal('')),
  remarks: z.string().max(300).optional(),
  items: z.array(poLineInputSchema).min(1, 'At least one PO line item is required'),
});

export const approveAmendPoSchema = z.object({
  amendmentNote: z.string().max(300).optional(),
  expectedDeliveryDate: z.string().optional().nullable().or(z.literal('')),
  supplierContactName: z.string().max(100).trim().optional(),
  supplierPhone: z.string().max(30).trim().optional(),
  supplierEmail: z.string().max(120).trim().optional(),
  supplierGstin: z.string().max(24).trim().optional(),
  supplierAddress: z.string().max(350).trim().optional(),
  paymentTerms: z.string().max(200).trim().optional(),
  freightTerms: z.string().max(200).trim().optional(),
  deliveryAddress: z.string().max(350).trim().optional(),
  referenceNo: z.string().max(80).trim().optional(),
  gstType: poGstTypeSchema.optional(),
  freightCharges: z.number().min(0).optional(),
  termsAndConditions: z.string().max(2000).trim().optional(),
  items: z.array(poLineInputSchema).min(1).optional(),
});

export const receivePoSchema = z.object({
  receivedDate: z.string().optional(),
  poItemId: z.string().uuid(),
  invoiceDetail: z.string().min(1, 'Invoice / Challan detail required').max(150).trim(),
  qtyReceived: z.number().positive('Received qty must be > 0'),
  grossKg: z.number().positive('Gross Kg must be > 0'),
  coreKg: z.number().min(0).default(0),
  rollNo: z.string().max(80).trim().optional().or(z.literal('')),
  remark: z.string().max(200).optional(),
});



