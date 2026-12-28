import { z } from 'zod';
import { CATEGORY_BY_CODE } from './categories.js';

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

export const erpModuleSchema = z.enum([
  'OVERVIEW',
  'MASTERS',
  'PROCUREMENT',
  'STORE',
  'PRODUCTION',
  'DISPATCH',
  'ADMIN',
]);

export const createStaffSchema = z.object({
  empCode: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(100).trim(),
  phone: z.string().min(8).max(15).trim(),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(6).max(100),
  tier: roleTierSchema,
  departmentCode: departmentCodeSchema,
  canViewRates: z.boolean().default(false),
  allowedModules: z.array(erpModuleSchema).default([]),
});

export const updateStaffSchema = z.object({
  name: z.string().min(2).max(100).trim().optional(),
  phone: z.string().min(8).max(15).trim().optional(),
  email: z.string().email().optional().or(z.literal('')),
  tier: roleTierSchema.optional(),
  departmentCode: departmentCodeSchema.optional(),
  canViewRates: z.boolean().optional(),
  allowedModules: z.array(erpModuleSchema).optional(),
  isActive: z.boolean().optional(),
  resetPassword: z.string().min(6).max(100).optional(),
});

export const partyRoleSchema = z.enum([
  'VENDOR',
  'MANUFACTURER',
  'CUSTOMER',
  'JOBWORKER',
  'TRANSPORTER',
]);

export const vendorCategoryCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .refine((code) => CATEGORY_BY_CODE.has(code), { message: 'Unknown raw material category code' });

export const createPartySchema = z.object({
  partyCode: z.string().min(2).max(24).trim().toUpperCase().optional(),
  name: z.string().min(2).max(150).trim(),
  roles: z.array(partyRoleSchema).min(1),
  suppliedCategories: z.array(vendorCategoryCodeSchema).max(25).optional().default([]),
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

export const updatePartySchema = z.object({
  name: z.string().min(2).max(150).trim().optional(),
  roles: z.array(partyRoleSchema).min(1).optional(),
  suppliedCategories: z.array(vendorCategoryCodeSchema).max(25).optional(),
  email: z.string().email().optional().or(z.literal('')),
  gstin: z.string().max(20).trim().optional().or(z.literal('')),
  pan: z.string().max(15).trim().optional().or(z.literal('')),
  city: z.string().max(80).trim().optional().or(z.literal('')),
  state: z.string().max(80).trim().optional().or(z.literal('')),
  pincode: z.string().max(12).trim().optional().or(z.literal('')),
  address: z.string().max(300).trim().optional().or(z.literal('')),
  creditDays: z.number().int().min(0).max(365).optional(),
  primaryContact: z
    .object({
      name: z.string().min(1).max(100),
      phone: z.string().min(6).max(20),
      email: z.string().email().optional().or(z.literal('')),
      designation: z.string().max(60).optional(),
    })
    .optional()
    .nullable(),
});

export const createLinerSpecSchema = z.object({
  sizeLabel: z.string().min(2).max(100).trim(),
  material: z.enum(['LD', 'HM', 'LLDPE']).default('LD'),
  weightGms: z.number().positive().max(5000),
  orderBufferKg: z.number().min(0).default(0),
  notes: z.string().max(200).optional(),
});

export const rollSplitEntrySchema = z
  .object({
    rollNo: z.string().max(80).trim().optional().or(z.literal('')),
    grossKg: z.number().min(0).optional(),
    coreKg: z.number().min(0).optional(),
    netKg: z.number().min(0).optional().default(0),
    mtr: z.number().min(0).default(0),
  })
  .superRefine((r, ctx) => {
    const g = r.grossKg ?? 0;
    const c = r.coreKg ?? 0;
    const n = r.netKg ?? 0;
    if (n > 0) return;
    if (g > 0 && g > c) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Unit Net Weight must be > 0 (or Gross Kg > Core Kg)',
      path: ['netKg'],
    });
  });

export const wipBrandGroupSchema = z.enum(['FORTUNE', 'KB', 'DAAWAT', 'MISC', 'GENERAL']);

export const boppCostMethodSchema = z.enum([
  'PER_BAG',
  'PER_KG',
  'CONVERSION_PLUS_RM',
  'JOBWORK',
  'EX_WORKS',
  'FOR_DELIVERY',
]);

export const boppBagSpecPayloadSchema = z.object({
  brandGroup: wipBrandGroupSchema.default('GENERAL'),
  partyId: z.string().uuid().optional().nullable(),
  buyerItemCode: z.string().max(60).trim().optional().or(z.literal('')).nullable(),
  packSizeKg: z.number().min(0).max(500).optional().nullable(),
  bagWeightKg: z.number().min(0).max(500).default(0),
  widthMm: z.number().min(0).max(5000).default(0),
  heightMm: z.number().min(0).max(5000).default(0),
  coil: z.number().positive().max(10).default(1),
  filmType: z.enum(['MATT', 'GLOSSY', 'WINDOW', 'PET', 'NONE']).default('MATT'),
  metalType: z.enum(['M', 'PET', 'W', 'NONE']).default('NONE'),
  layer1Gsm: z.number().min(0).max(200).default(13.65),
  inkGsm: z.number().min(0).max(50).default(1),
  adh1Gsm: z.number().min(0).max(50).default(0),
  layer2Gsm: z.number().min(0).max(200).default(0),
  adh2Gsm: z.number().min(0).max(50).default(0),
  layer3Gsm: z.number().min(0).max(200).default(0),
  lamSizeMm: z.number().min(0).max(5000).optional().nullable(),
  lamGaugeGsm: z.number().min(0).max(500).optional().nullable(),
  lamColour: z.string().max(60).trim().optional().or(z.literal('')).nullable(),
  unlamFabricItemId: z.string().uuid().optional().nullable(),
  paperItemId: z.string().uuid().optional().nullable(),
  fabWidthInch: z.number().min(0).max(200).default(0),
  fabHeightInch: z.number().min(0).max(200).default(0),
  fabDenier: z.number().min(0).max(5000).default(0),
  fabMesh: z.number().min(0).max(100).default(10),
  fabColor: z.string().max(60).trim().optional().or(z.literal('')).nullable(),
  fabSpecNote: z.string().max(160).trim().optional().or(z.literal('')).nullable(),
  nivadSpec: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  threadColor: z.string().max(60).trim().optional().or(z.literal('')).nullable(),
  pattaColor: z.string().max(60).trim().optional().or(z.literal('')).nullable(),
  linerSize: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  linerWeightGms: z.number().min(0).max(5000).default(0),
  cylinderSpec: z.string().max(140).trim().optional().or(z.literal('')).nullable(),
  cylinderCount: z.number().int().min(0).max(20).default(0),
  cylinderStatus: z.enum(['READY', 'PENDING', 'NEW_ENGRAVING', 'CORRECTION']).default('PENDING'),
  centreSeal: z.boolean().default(false),
  centreSealSpec: z.string().max(100).trim().optional().or(z.literal('')).nullable(),
  pinchBottom: z.boolean().default(false),
  pinchBottomSpec: z.string().max(100).trim().optional().or(z.literal('')).nullable(),
  gussetSpec: z.string().max(100).trim().optional().or(z.literal('')).nullable(),
  stitchingTop: z.string().max(100).trim().optional().or(z.literal('')).nullable(),
  stitchingBottom: z.string().max(100).trim().optional().or(z.literal('')).nullable(),
  freightCost: z.number().min(0).max(100000).optional().nullable(),
  overheadCost: z.number().min(0).max(100000).optional().nullable(),
  discountPct: z.number().min(0).max(100).optional().nullable(),
  costMethod: boppCostMethodSchema.optional().nullable(),
  poTolerancePct: z.number().min(0).max(100).default(10),
  poRefBatch: z.string().max(120).trim().optional().or(z.literal('')).nullable(),
  wipPntKg: z.number().min(0).optional(),
  wipMetPetKg: z.number().min(0).optional(),
  wipLamMtr: z.number().min(0).optional(),
  wipCsPcs: z.number().int().min(0).optional(),
  wipPbPcs: z.number().int().min(0).optional(),
});

export const createItemSchema = z.object({
  categoryCode: z.string().min(2),
  skuCode: z.string().min(2).max(80).trim().toUpperCase().optional(),
  displayName: z.string().min(2).max(200).trim(),
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  vendorId: z.string().uuid().optional().nullable(),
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
      vendorId: z.string().uuid().optional().nullable(),
      challanNo: z.string().max(60).trim().optional().or(z.literal('')),
      inwardDate: z.string().optional(),
      ratePerKg: z.number().nonnegative().optional().nullable(),
      packingDesc: z.string().max(60).trim().optional(),
      rolls: z.array(rollSplitEntrySchema).max(200).optional(),
    })
    .optional(),
  boppBagSpec: boppBagSpecPayloadSchema.optional().nullable(),
});

export const updateItemSchema = createItemSchema.partial().omit({ categoryCode: true });

export const upsertVendorRateSchema = z.object({
  itemId: z.string().uuid(),
  ratePerUnit: z.number().positive(),
  uom: z.string().min(1).max(20).default('KG'),
  remarks: z.string().max(200).optional(),
});

// ---- MODULE 2: INWARD / OUTWARD & ROLL LEDGER ----

export const inwardEntrySchema = z
  .object({
    entryDate: z.string().optional(),
    itemId: z.string().uuid(),
    vendorId: z.string().uuid().optional().nullable(),
    companyName: z.string().max(120).trim().optional().or(z.literal('')),
    challanNo: z.string().max(60).trim().optional().or(z.literal('')),
    rollNo: z.string().max(80).trim().optional().or(z.literal('')),
    grossKg: z.number().min(0).default(0),
    coreKg: z.number().min(0).default(0),
    netKg: z.number().min(0).optional(),
    mtrMode: z.enum(['AUTO', 'MANUAL']).default('MANUAL'),
    mtr: z.number().min(0).default(0),
    nosCount: z.number().int().min(0).default(1),
    balanceRoll: z.boolean().default(true),
    ratePerKg: z.number().nonnegative().optional().nullable(),
    remarks: z.string().max(300).optional(),
    rolls: z.array(rollSplitEntrySchema).max(200).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.rolls && d.rolls.length > 0) return;
    if ((d.netKg ?? 0) > 0 && d.grossKg === 0 && d.coreKg === 0) return;
    if (d.grossKg <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Gross weight must be > 0 (or provide roll net weights)',
        path: ['grossKg'],
      });
    } else if (d.grossKg <= d.coreKg) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Gross Kg must be greater than Core Kg',
        path: ['grossKg'],
      });
    }
  });

export const outwardRollLineSchema = z.object({
  stockUnitId: z.string().uuid(),
  issueKg: z.number().positive('Issue weight must be > 0'),
  issueMtr: z.number().min(0).default(0),
  issueNos: z.number().int().min(0).default(0),
  balanceRoll: z.boolean().default(true),
});

export const outwardEntrySchema = z
  .object({
    entryDate: z.string().optional(),
    stockUnitId: z.string().uuid().optional(),
    issueKg: z.number().positive('Issue weight must be > 0').optional(),
    issueMtr: z.number().min(0).default(0),
    issueNos: z.number().int().min(0).default(0),
    balanceRoll: z.boolean().default(true),
    items: z.array(outwardRollLineSchema).min(1).max(100).optional(),
    departmentCode: departmentCodeSchema,
    jobName: z.string().min(1, 'Job Name is required').max(120).trim(),
    usedIn: z.string().max(120).trim().optional().or(z.literal('')),
    remarks: z.string().max(300).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.items && d.items.length > 0) return;
    if (!d.stockUnitId || !(d.issueKg && d.issueKg > 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select at least one Roll / Lot with Issue Weight > 0',
        path: ['stockUnitId'],
      });
    }
  });

export const balanceReturnRollLineSchema = z
  .object({
    stockUnitId: z.string().uuid(),
    grossKg: z.number().min(0).default(0),
    coreKg: z.number().min(0).default(0),
    netKg: z.number().min(0).optional(),
    mtr: z.number().min(0).default(0),
    nosCount: z.number().int().min(0).default(1),
  })
  .superRefine((l, ctx) => {
    if ((l.netKg ?? 0) > 0 && l.grossKg === 0 && l.coreKg === 0) return;
    if (l.grossKg <= 0 || l.grossKg <= l.coreKg) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Return weight must exceed Core Kg',
        path: ['grossKg'],
      });
    }
  });

export const balanceReturnEntrySchema = z
  .object({
    entryDate: z.string().optional(),
    stockUnitId: z.string().uuid().optional().nullable(),
    itemId: z.string().uuid().optional().nullable(),
    rollNo: z.string().max(80).trim().optional().or(z.literal('')),
    departmentCode: departmentCodeSchema,
    jobName: z.string().min(1, 'Job / Return Ref is required').max(120).trim(),
    grossKg: z.number().min(0).default(0),
    coreKg: z.number().min(0).default(0),
    netKg: z.number().min(0).optional(),
    mtrMode: z.enum(['AUTO', 'MANUAL']).default('MANUAL'),
    mtr: z.number().min(0).default(0),
    nosCount: z.number().int().min(0).default(1),
    remarks: z.string().max(300).optional(),
    items: z.array(balanceReturnRollLineSchema).min(1).max(100).optional(),
    rolls: z.array(rollSplitEntrySchema).max(100).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.items && d.items.length > 0) return;
    if (d.itemId && d.rolls && d.rolls.length > 0) return;
    if (!d.stockUnitId && !d.itemId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select either original issued Roll(s) or a Master Item',
        path: ['stockUnitId'],
      });
      return;
    }
    if ((d.netKg ?? 0) > 0 && d.grossKg === 0 && d.coreKg === 0) return;
    if (d.grossKg <= 0 || d.grossKg <= d.coreKg) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Gross Kg must be greater than Core Kg (or provide Net Kg)',
        path: ['grossKg'],
      });
    }
  });

// ---- MODULE 3: PRODUCTION, LAMINATION, PARTY KP & WASTAGE ----

export const productionJobTypeSchema = z.enum([
  'EXTRUSION_TAPES',
  'LOOM_FABRIC',
  'ROTO_PRINTING',
  'METAL_LAMINATION',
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

export const receivePoItemSchema = z.object({
  poItemId: z.string().uuid(),
  qtyReceived: z.number().positive('Received qty must be > 0'),
  grossKg: z.number().positive('Gross Kg must be > 0'),
  coreKg: z.number().min(0).default(0),
  rollNo: z.string().max(80).trim().optional().or(z.literal('')),
  remark: z.string().max(200).optional(),
});

export const receivePoSchema = z
  .object({
    receivedDate: z.string().optional(),
    invoiceDetail: z.string().min(1, 'Invoice / Challan detail required').max(150).trim(),
    remark: z.string().max(200).optional(),
    items: z.array(receivePoItemSchema).min(1, 'Select at least one PO line item').optional(),
    // Legacy single-item payload support
    poItemId: z.string().uuid().optional(),
    qtyReceived: z.number().positive('Received qty must be > 0').optional(),
    grossKg: z.number().positive('Gross Kg must be > 0').optional(),
    coreKg: z.number().min(0).optional(),
    rollNo: z.string().max(80).trim().optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.items && data.items.length > 0) {
      data.items.forEach((item, idx) => {
        if (item.grossKg <= (item.coreKg ?? 0)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['items', idx, 'grossKg'],
            message: 'Gross Kg must be greater than Core Kg',
          });
        }
      });
      return;
    }
    if (!data.poItemId || data.qtyReceived == null || data.grossKg == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: 'Provide at least one item in items[] or single-item GRN fields',
      });
      return;
    }
    if (data.grossKg <= (data.coreKg ?? 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['grossKg'],
        message: 'Gross Kg must be greater than Core Kg',
      });
    }
  });

export const emailPoSchema = z.object({
  to: z.string().trim().email('Valid recipient email required').max(150),
  cc: z
    .array(z.string().trim().email('Invalid CC email address').max(150))
    .max(10)
    .optional(),
  subject: z.string().trim().min(1).max(200).optional(),
  message: z.string().trim().max(2500).optional().or(z.literal('')),
  autoRelease: z.boolean().optional(),
});

// ---- MODULE 5: CUTTING, STITCHING, FINISHED BAGS & DISPATCH ----

export const bagStageSchema = z.enum([
  'CUTTING',
  'STITCHING_LINER',
  'POUCH_MAKING',
  'BALE_PACKING',
]);

export const createBagConversionSchema = z.object({
  runDate: z.string().optional(),
  stage: bagStageSchema,
  shift: z.enum(['DAY', 'NIGHT']).default('DAY'),
  machineNo: z.string().max(40).trim().optional().or(z.literal('')),
  jobName: z.string().min(1, 'Job / Brand Name required').max(120).trim(),
  partyId: z.string().uuid().optional().nullable(),
  fgItemId: z.string().uuid('Finished Bag SKU required'),
  baleNo: z.string().max(80).trim().optional().or(z.literal('')),
  outputBagPcs: z.number().int().positive('Bag Qty (PCS) must be > 0'),
  outputBales: z.number().int().positive('Bales / Bundles must be > 0').default(1),
  outputGrossKg: z.number().positive('Output Gross Kg must be > 0'),
  outputTareKg: z.number().min(0).default(0),
  wastageKg: z.number().min(0).default(0),
  wastageType: wastageTypeSchema.optional(),
  remarks: z.string().max(300).optional().or(z.literal('')),
  inputs: z
    .array(
      z.object({
        stockUnitId: z.string().uuid(),
        consumeKg: z.number().positive('Consume Kg must be > 0'),
        consumeMtr: z.number().min(0).default(0),
        consumeNos: z.number().int().min(0).default(0),
      })
    )
    .min(1, 'At least one input fabric roll / consumable is required'),
});

export const createDispatchChallanSchema = z.object({
  challanNumber: z.string().max(40).trim().toUpperCase().optional().or(z.literal('')),
  dispatchDate: z.string().optional(),
  customerId: z.string().uuid('Customer party required'),
  customerOrderId: z.string().uuid().optional().nullable(),
  transporterName: z.string().max(120).trim().optional().or(z.literal('')),
  vehicleNo: z.string().max(32).trim().toUpperCase().optional().or(z.literal('')),
  lrNo: z.string().max(60).trim().optional().or(z.literal('')),
  ewayBillNo: z.string().max(60).trim().optional().or(z.literal('')),
  freightTerms: z.string().max(100).trim().optional().or(z.literal('')),
  remarks: z.string().max(300).optional().or(z.literal('')),
  items: z
    .array(
      z.object({
        stockUnitId: z.string().uuid('Bag Lot / Bale required'),
        qtyPcs: z.number().int().positive('Dispatch PCS must be > 0'),
        qtyBales: z.number().int().positive('Bales must be > 0').default(1),
        netKg: z.number().positive('Dispatch Net Kg must be > 0'),
        ratePerPc: z.number().nonnegative().optional().nullable(),
      })
    )
    .min(1, 'At least one Finished Bag lot is required for dispatch'),
});

export const updateLinerBufferSchema = z.object({
  orderBufferKg: z.number().min(0),
  notes: z.string().max(250).trim().optional().or(z.literal('')),
});

// ---- MODULE 9: WIP, FG BOM & MATERIAL REQUIREMENT PLANNING ----

export const upsertBagBomSchema = boppBagSpecPayloadSchema.extend({
  itemId: z.string().uuid(),
});

export const updateBagWipOverrideSchema = z.object({
  clearOverride: z.boolean().default(false),
  manualOrderPcs: z.number().int().min(0).optional().nullable(),
  extraBufferPcs: z.number().int().min(0).default(0),
  overrideReason: z.string().max(250).trim().optional().or(z.literal('')).nullable(),
});

export const updateBagWipStagesSchema = z.object({
  wipPntKg: z.number().min(0).optional(),
  wipMetPetKg: z.number().min(0).optional(),
  wipLamMtr: z.number().min(0).optional(),
  wipCsPcs: z.number().int().min(0).optional(),
  wipPbPcs: z.number().int().min(0).optional(),
  readyFgPcs: z.number().int().min(0).optional(),
  remarks: z.string().max(250).trim().optional().or(z.literal('')),
});

export const updateFabricPlanSchema = z.object({
  clearOverride: z.boolean().default(false),
  manualReqMtr: z.number().min(0).optional().nullable(),
  extraBufferMtr: z.number().min(0).default(0),
  overrideReason: z.string().max(250).trim().optional().or(z.literal('')).nullable(),
  runLooms: z.number().int().min(0).max(500).optional(),
  loomCapacityMtrPerDay: z.number().int().min(100).max(50000).optional(),
  planningMode: z.enum(['PROGRAMMED', 'MANUAL']).optional(),
  personName: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  remark: z.string().max(200).trim().optional().or(z.literal('')).nullable(),
  pctGranule: z.number().min(0).max(200).optional(),
  pctMod: z.number().min(0).max(100).optional(),
  pctAh: z.number().min(0).max(100).optional(),
  pctBp: z.number().min(0).max(100).optional(),
  pctTpt: z.number().min(0).max(100).optional(),
  pctElasto: z.number().min(0).max(100).optional(),
});

export const upsertBoppScheduleSchema = z.object({
  orderDate: z.string().optional().nullable(),
  bagItemId: z.string().uuid().optional().nullable(),
  jobName: z.string().min(1).max(200).trim(),
  marketingRemark: z.string().max(200).trim().optional().or(z.literal('')).nullable(),
  filmSizeMm: z.number().positive().max(5000),
  circumMm: z.number().positive().max(5000),
  filmSpec: z.string().min(1).max(60).trim().default('15 MATT'),
  numBags: z.number().int().positive(),
  extraThanOrder: z.number().int().min(0).default(0),
  bufferPercent: z.number().min(0).max(50).default(5),
  cylReady: z.boolean().default(true),
  pressureOk: z.boolean().default(true),
  inkType: z.string().max(40).trim().default('EXT'),
  priority: z.number().int().min(1).max(999).default(50),
  rotoSpeedMpm: z.number().positive().max(1000).default(115),
  rotoShiftMtr: z.number().positive().max(200000).default(30000),
  fabLamShiftMtr: z.number().positive().max(200000).default(60000),
  postProcessStage: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  readyStatus: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
});

// ---- MODULE 6: TICKETING & WORKFLOW NOTIFICATIONS ----

export const ticketCategorySchema = z.enum([
  'PO_APPROVAL',
  'STOCK_MISMATCH',
  'PRODUCTION_ISSUE',
  'QUALITY_HOLD',
  'DISPATCH_URGENT',
  'GENERAL',
]);

export const ticketPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const ticketStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);

export const createTicketSchema = z.object({
  title: z.string().min(3, 'Ticket subject required').max(140).trim(),
  description: z.string().min(3, 'Describe issue or request').max(1500).trim(),
  category: ticketCategorySchema.default('GENERAL'),
  priority: ticketPrioritySchema.default('MEDIUM'),
  targetDepartment: departmentCodeSchema.optional().nullable(),
  assignedToId: z.string().uuid().optional().nullable(),
  relatedRefCode: z.string().max(80).trim().optional().or(z.literal('')),
});

export const updateTicketSchema = z.object({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  assignedToId: z.string().uuid().optional().nullable(),
  resolutionNote: z.string().max(600).trim().optional().or(z.literal('')),
});

export const createTicketCommentSchema = z.object({
  message: z.string().min(1, 'Comment cannot be empty').max(1000).trim(),
});

// ---- USER PROFILE & AVATAR ----

const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export const updateMyAvatarSchema = z.object({
  avatarUrl: z
    .string()
    .max(450000, 'Profile image too large (max ~320KB compressed)')
    .refine(
      (val) => val === '' || /^https?:\/\//i.test(val) || AVATAR_DATA_URL_RE.test(val),
      'Only JPG, PNG, WEBP, GIF images or HTTP URLs are supported'
    )
    .nullable(),
});

export const updateMyProfileSchema = z.object({
  name: z.string().min(2, 'Full name required').max(100).trim(),
  email: z.string().email('Invalid email').max(120).trim().optional().or(z.literal('')).nullable(),
  designation: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  bio: z.string().max(400).trim().optional().or(z.literal('')).nullable(),
  emergencyContact: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  address: z.string().max(250).trim().optional().or(z.literal('')).nullable(),
  dob: z.string().max(20).trim().optional().or(z.literal('')).nullable(),
  bloodGroup: z.string().max(12).trim().optional().or(z.literal('')).nullable(),
  joiningDate: z.string().max(20).trim().optional().or(z.literal('')).nullable(),
  avatarUrl: updateMyAvatarSchema.shape.avatarUrl.optional(),
});

// ---- MODULE 7: AI CUSTOMER PO INTAKE & SALES ORDERS ----

export const customerOrderStatusSchema = z.enum([
  'DRAFT_REVIEW',
  'CONFIRMED',
  'IN_PRODUCTION',
  'PARTIAL_DISPATCHED',
  'COMPLETED',
  'CANCELLED',
]);

export const extractCustomerPoSchema = z.object({
  fileName: z.string().min(1, 'File name required').max(200).trim(),
  mimeType: z.string().min(3, 'MIME type required').max(120).trim(),
  fileBase64: z.string().min(16, 'File payload cannot be empty').max(28000000, 'File too large (max ~20MB)'),
});

export const inlineNewCustomerSchema = z.object({
  name: z.string().min(2, 'Customer legal name required').max(140).trim(),
  partyCode: z.string().max(24).trim().toUpperCase().optional().or(z.literal('')),
  gstin: z.string().max(20).trim().toUpperCase().optional().or(z.literal('')).nullable(),
  pan: z.string().max(16).trim().toUpperCase().optional().or(z.literal('')).nullable(),
  city: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  state: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  pincode: z.string().max(12).trim().optional().or(z.literal('')).nullable(),
  address: z.string().max(400).trim().optional().or(z.literal('')).nullable(),
  email: z.string().email('Invalid customer email').max(120).trim().optional().or(z.literal('')).nullable(),
  phone: z.string().max(40).trim().optional().or(z.literal('')).nullable(),
  creditDays: z.coerce.number().int().min(0).max(365).default(30),
});

export const customerOrderItemInputSchema = z.object({
  sNo: z.coerce.number().int().positive(),
  itemId: z.string().uuid().optional().nullable().or(z.literal('')),
  buyerItemCode: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  hsnCode: z.string().max(24).trim().optional().or(z.literal('')).nullable(),
  itemDescription: z.string().min(1, 'Item description required').max(400).trim(),
  orderedQty: z.coerce.number().positive('Ordered qty must be > 0'),
  uom: z.string().min(1).max(20).trim().toUpperCase().default('NOS'),
  pcsMultiplier: z.coerce.number().int().positive().max(100000).default(1),
  unitRate: z.coerce.number().nonnegative().default(0),
  taxableAmount: z.coerce.number().nonnegative().optional().nullable(),
  gstRate: z.coerce.number().min(0).max(50).default(18),
  gstAmount: z.coerce.number().nonnegative().optional().nullable(),
  lineTotal: z.coerce.number().nonnegative().optional().nullable(),
  deliveryDate: z.string().max(40).optional().nullable().or(z.literal('')),
  techSpecs: z.record(z.unknown()).optional().default({}),
});

export const normalizedPoFileSchema = z.object({
  fileName: z.string().min(1).max(200).trim(),
  mimeType: z.string().min(3).max(120).trim(),
  fileBase64: z.string().min(16).max(28000000),
  pageCount: z.coerce.number().int().positive().default(1),
  pagesSent: z.array(z.coerce.number().int().positive()).default([]),
});

export const createCustomerOrderSchema = z.object({
  poNumber: z.string().min(1, 'Customer PO number required').max(80).trim(),
  poDate: z.string().min(4, 'PO date required').max(40).trim(),
  amendmentNo: z.string().max(24).trim().optional().default(''),
  amendmentDate: z.string().max(40).trim().optional().nullable().or(z.literal('')),
  deliveryDate: z.string().max(40).trim().optional().nullable().or(z.literal('')),
  customerId: z.string().uuid().optional().nullable().or(z.literal('')),
  inlineNewCustomer: inlineNewCustomerSchema.optional().nullable(),
  buyerNameRaw: z.string().max(180).trim().optional().nullable().or(z.literal('')),
  buyerGstin: z.string().max(24).trim().toUpperCase().optional().nullable().or(z.literal('')),
  buyerAddress: z.string().max(500).trim().optional().nullable().or(z.literal('')),
  buyerState: z.string().max(80).trim().optional().nullable().or(z.literal('')),
  shipToAddress: z.string().max(500).trim().optional().nullable().or(z.literal('')),
  paymentTerms: z.string().max(200).trim().optional().nullable().or(z.literal('')),
  incoterms: z.string().max(120).trim().optional().nullable().or(z.literal('')),
  subtotalAmount: z.coerce.number().nonnegative().optional().nullable(),
  gstAmount: z.coerce.number().nonnegative().optional().nullable(),
  grandTotal: z.coerce.number().nonnegative().optional().nullable(),
  currency: z.string().max(8).trim().toUpperCase().default('INR'),
  remarks: z.string().max(1000).trim().optional().nullable().or(z.literal('')),
  sourceType: z.enum(['AI_PDF', 'AI_IMAGE', 'MANUAL']).default('AI_PDF'),
  status: z.enum(['DRAFT_REVIEW', 'CONFIRMED']).default('CONFIRMED'),
  watermarkAck: z.boolean().optional().default(false),
  aiConfidence: z.coerce.number().min(0).max(1).optional().nullable(),
  aiModel: z.string().max(80).optional().nullable(),
  aiMode: z.string().max(80).optional().nullable(),
  aiWarnings: z.array(z.string()).default([]),
  aiExtractedRaw: z.unknown().optional().nullable(),
  usageLogId: z.string().uuid().optional().nullable(),
  normalizedFile: normalizedPoFileSchema.optional().nullable(),
  saveItemMappings: z.boolean().optional().default(true),
  items: z.array(customerOrderItemInputSchema).min(1, 'At least one PO line item is required'),
});

export const updateCustomerOrderSchema = z.object({
  poNumber: z.string().min(1).max(80).trim().optional(),
  poDate: z.string().max(40).trim().optional(),
  amendmentNo: z.string().max(24).trim().optional(),
  amendmentDate: z.string().max(40).trim().optional().nullable().or(z.literal('')),
  deliveryDate: z.string().max(40).trim().optional().nullable().or(z.literal('')),
  customerId: z.string().uuid().optional(),
  inlineNewCustomer: inlineNewCustomerSchema.optional().nullable(),
  shipToAddress: z.string().max(500).trim().optional().nullable().or(z.literal('')),
  paymentTerms: z.string().max(200).trim().optional().nullable().or(z.literal('')),
  incoterms: z.string().max(120).trim().optional().nullable().or(z.literal('')),
  remarks: z.string().max(1000).trim().optional().nullable().or(z.literal('')),
  status: customerOrderStatusSchema.optional(),
  saveItemMappings: z.boolean().optional().default(true),
  items: z.array(customerOrderItemInputSchema).min(1).optional(),
});

export const aiConfigSchema = z.object({
  geminiApiKey: z.string().max(240).trim().optional(),
  clearApiKey: z.boolean().optional().default(false),
  aiThinkingBudget: z.coerce.number().int().min(-1).max(8192).optional(),
});

// ---- MODULE 8: AI VENDOR RM INWARD BILLS & BATCH GRN ----

export const inlineNewVendorSchema = z.object({
  name: z.string().min(2, 'Vendor name required').max(140).trim(),
  partyCode: z.string().max(24).trim().toUpperCase().optional().or(z.literal('')),
  roles: z.array(partyRoleSchema).min(1).default(['VENDOR']),
  suppliedCategories: z.array(z.string().max(40)).default([]),
  gstin: z.string().max(20).trim().toUpperCase().optional().or(z.literal('')).nullable(),
  pan: z.string().max(16).trim().toUpperCase().optional().or(z.literal('')).nullable(),
  city: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  state: z.string().max(80).trim().optional().or(z.literal('')).nullable(),
  pincode: z.string().max(12).trim().optional().or(z.literal('')).nullable(),
  address: z.string().max(400).trim().optional().or(z.literal('')).nullable(),
  email: z.string().email('Invalid email').max(120).trim().optional().or(z.literal('')).nullable(),
  phone: z.string().max(40).trim().optional().or(z.literal('')).nullable(),
  creditDays: z.coerce.number().int().min(0).max(365).default(30),
});

export const aiVendorInwardLineInputSchema = z
  .object({
    sNo: z.coerce.number().int().positive(),
    include: z.boolean().default(true),
    itemId: z.string().uuid('Select JPS Master Material for each checked line'),
    rawDescription: z.string().max(400).trim().optional().default(''),
    poItemId: z.string().uuid().optional().nullable(),
    rollNo: z.string().max(75).trim().toUpperCase().optional().or(z.literal('')),
    grossKg: z.coerce.number().min(0).default(0),
    coreKg: z.coerce.number().min(0).default(0),
    netKg: z.coerce.number().min(0).default(0),
    nosCount: z.coerce.number().int().min(0).default(1),
    packSizeKg: z.coerce.number().min(0).optional().nullable(),
    mtrMode: z.enum(['AUTO', 'MANUAL']).default('MANUAL'),
    mtr: z.coerce.number().min(0).default(0),
    ratePerKg: z.coerce.number().nonnegative().optional().nullable(),
    rememberAlias: z.boolean().default(true),
    rolls: z.array(rollSplitEntrySchema).max(200).optional(),
  })
  .superRefine((row, ctx) => {
    if (!row.include) return;
    if (row.rolls && row.rolls.length > 0) return;
    if (row.netKg > 0) return;
    if (row.grossKg > 0 && row.grossKg > row.coreKg) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Row #${row.sNo}: Enter Net Kg > 0 (or Gross Kg > Core Kg, or split rolls)`,
      path: ['netKg'],
    });
  });

export const createAiVendorInwardSchema = z.object({
  entryDate: z.string().min(4, 'Inward date required').max(40),
  invoiceNumber: z.string().max(80).trim().optional().or(z.literal('')),
  invoiceDate: z.string().max(40).trim().optional().nullable().or(z.literal('')),
  vendorId: z.string().uuid().optional().nullable().or(z.literal('')),
  inlineNewVendor: inlineNewVendorSchema.optional().nullable(),
  vendorNameRaw: z.string().max(180).trim().optional().nullable().or(z.literal('')),
  vendorGstin: z.string().max(24).trim().toUpperCase().optional().nullable().or(z.literal('')),
  companyName: z.string().max(120).trim().optional().or(z.literal('')),
  vehicleNo: z.string().max(40).trim().toUpperCase().optional().or(z.literal('')),
  ewayBillNo: z.string().max(60).trim().optional().or(z.literal('')),
  linkedPoId: z.string().uuid().optional().nullable().or(z.literal('')),
  freightAmount: z.coerce.number().nonnegative().default(0),
  grandTotal: z.coerce.number().nonnegative().default(0),
  duplicateAck: z.boolean().optional().default(false),
  remarks: z.string().max(500).trim().optional().or(z.literal('')),
  aiConfidence: z.coerce.number().min(0).max(1).optional().nullable(),
  aiModel: z.string().max(80).optional().nullable(),
  aiMode: z.string().max(80).optional().nullable(),
  aiWarnings: z.array(z.string()).default([]),
  aiExtractedRaw: z.unknown().optional().nullable(),
  usageLogId: z.string().uuid().optional().nullable(),
  normalizedFile: normalizedPoFileSchema.optional().nullable(),
  items: z.array(aiVendorInwardLineInputSchema).min(1, 'At least one item is required'),
});

// ---- MODULE 10: AI VOICE & ERP COPILOT ASSISTANT ----

export const VOICE_ASSISTANT_VOICES = ['Aoede', 'Charon', 'Puck', 'Kore', 'Fenrir', 'Zephyr'] as const;
export type VoiceAssistantVoice = (typeof VOICE_ASSISTANT_VOICES)[number];

export const voiceAssistantSpeakSchema = z.object({
  text: z.string().min(1, 'Text to speak required').max(1200).trim(),
  voiceName: z.enum(VOICE_ASSISTANT_VOICES).default('Aoede'),
});

export const voiceAssistantQuerySchema = z
  .object({
    queryText: z.string().max(1500).trim().optional().or(z.literal('')),
    audioBase64: z.string().max(9_000_000, 'Voice clip too large (max ~6MB)').optional().or(z.literal('')),
    audioMimeType: z.string().max(120).trim().optional().or(z.literal('')),
    currentTab: z.string().max(40).trim().optional().or(z.literal('')),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          text: z.string().max(2000),
        })
      )
      .max(12)
      .optional()
      .default([]),
  })
  .superRefine((d, ctx) => {
    if (!(d.queryText && d.queryText.trim()) && !(d.audioBase64 && d.audioBase64.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide a voice message or text question',
        path: ['queryText'],
      });
    }
  });



