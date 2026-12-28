export type RoleTier = 'TIER_1' | 'TIER_2' | 'TIER_3';

export type DepartmentCode =
  | 'STORE'
  | 'EXTRUSION_LOOMS'
  | 'LAMINATION_PRINTING'
  | 'CUTTING_STITCHING'
  | 'DISPATCH'
  | 'ACCOUNTS_ADMIN';

export const DEPARTMENT_LABELS: Record<DepartmentCode, string> = {
  STORE: 'Raw Material & General Store',
  EXTRUSION_LOOMS: 'Extrusion & Looms',
  LAMINATION_PRINTING: 'Lamination & Printing',
  CUTTING_STITCHING: 'Cutting & Stitching',
  DISPATCH: 'Finished Goods & Dispatch',
  ACCOUNTS_ADMIN: 'Accounts & Administration',
};

export const TIER_LABELS: Record<RoleTier, string> = {
  TIER_1: 'Owner / Super Admin',
  TIER_2: 'Department Manager / Supervisor',
  TIER_3: 'Floor / Store Operator',
};

export const ROLE_DISPLAY_NAMES: Record<RoleTier, string> = {
  TIER_1: 'Owner / Admin',
  TIER_2: 'Dept Manager',
  TIER_3: 'Operator',
};

export function formatRoleTier(tier: RoleTier | string): string {
  if (tier === 'TIER_1' || tier === 'TIER_2' || tier === 'TIER_3') {
    return ROLE_DISPLAY_NAMES[tier];
  }
  return String(tier);
}

export type ErpModuleCode =
  | 'OVERVIEW'
  | 'MASTERS'
  | 'PROCUREMENT'
  | 'STORE'
  | 'PRODUCTION'
  | 'DISPATCH'
  | 'ADMIN';

export const ERP_MODULES: ReadonlyArray<{
  code: ErpModuleCode;
  label: string;
  description: string;
}> = [
  { code: 'OVERVIEW', label: 'Overview & Analytics', description: 'Factory KPIs, 21 KEY Summary & Stock Charts' },
  { code: 'MASTERS', label: 'Master Data', description: 'Master Products Catalog & Vendors / Parties' },
  { code: 'PROCUREMENT', label: 'Procurement (PO)', description: 'Purchase Orders, Approvals & Vendor Dispatch' },
  { code: 'STORE', label: 'Store & Inventory', description: 'Live Stock, Inward GRN, Outward Issue & Roll Ledger' },
  { code: 'PRODUCTION', label: 'Production & Wastage', description: 'Looms, Lamination, Party KP & Scrap Logs' },
  { code: 'DISPATCH', label: 'Finishing & Dispatch', description: 'Bag Cutting, Stitching, Bales, Challan & Liner Tracker' },
  { code: 'ADMIN', label: 'Admin & Settings', description: 'Staff RBAC & Company Buyer Profile' },
];

export const ALL_ERP_MODULE_CODES: ErpModuleCode[] = ERP_MODULES.map((m) => m.code);

export type Permission =
  | 'OVERVIEW_VIEW'
  | 'STAFF_MANAGE'
  | 'STAFF_VIEW_DEPT'
  | 'MASTER_READ'
  | 'MASTER_CREATE'
  | 'MASTER_EDIT'
  | 'MASTER_DELETE'
  | 'PARTY_READ'
  | 'PARTY_CREATE'
  | 'PARTY_EDIT'
  | 'VIEW_RATES'
  | 'EDIT_OPENING_STOCK'
  | 'LOCK_OPENING_STOCK'
  | 'AUDIT_VIEW_ALL'
  | 'AUDIT_VIEW_DEPT'
  | 'INVENTORY_READ'
  | 'INWARD_CREATE'
  | 'OUTWARD_CREATE'
  | 'STOCK_ADJUST'
  | 'PRODUCTION_READ'
  | 'PRODUCTION_CREATE'
  | 'PRODUCTION_VERIFY'
  | 'PO_READ'
  | 'PO_CREATE'
  | 'PO_APPROVE_AMEND'
  | 'PO_SEND'
  | 'PO_RECEIVE'
  | 'BAG_READ'
  | 'BAG_CONVERT'
  | 'DISPATCH_CREATE'
  | 'CUSTOMER_PO_READ'
  | 'CUSTOMER_PO_CREATE'
  | 'CUSTOMER_PO_VERIFY'
  | 'COMPANY_SETTINGS_EDIT';

const TIER_PERMISSIONS: Record<RoleTier, Permission[]> = {
  TIER_1: [
    'OVERVIEW_VIEW',
    'STAFF_MANAGE',
    'STAFF_VIEW_DEPT',
    'MASTER_READ',
    'MASTER_CREATE',
    'MASTER_EDIT',
    'MASTER_DELETE',
    'PARTY_READ',
    'PARTY_CREATE',
    'PARTY_EDIT',
    'VIEW_RATES',
    'EDIT_OPENING_STOCK',
    'LOCK_OPENING_STOCK',
    'AUDIT_VIEW_ALL',
    'AUDIT_VIEW_DEPT',
    'INVENTORY_READ',
    'INWARD_CREATE',
    'OUTWARD_CREATE',
    'STOCK_ADJUST',
    'PRODUCTION_READ',
    'PRODUCTION_CREATE',
    'PRODUCTION_VERIFY',
    'PO_READ',
    'PO_CREATE',
    'PO_APPROVE_AMEND',
    'PO_SEND',
    'PO_RECEIVE',
    'BAG_READ',
    'BAG_CONVERT',
    'DISPATCH_CREATE',
    'CUSTOMER_PO_READ',
    'CUSTOMER_PO_CREATE',
    'CUSTOMER_PO_VERIFY',
    'COMPANY_SETTINGS_EDIT',
  ],
  TIER_2: [
    'OVERVIEW_VIEW',
    'STAFF_VIEW_DEPT',
    'MASTER_READ',
    'MASTER_CREATE',
    'MASTER_EDIT',
    'PARTY_READ',
    'PARTY_CREATE',
    'PARTY_EDIT',
    'AUDIT_VIEW_DEPT',
    'INVENTORY_READ',
    'INWARD_CREATE',
    'OUTWARD_CREATE',
    'STOCK_ADJUST',
    'PRODUCTION_READ',
    'PRODUCTION_CREATE',
    'PRODUCTION_VERIFY',
    'PO_READ',
    'PO_CREATE',
    'PO_SEND',
    'PO_RECEIVE',
    'BAG_READ',
    'BAG_CONVERT',
    'DISPATCH_CREATE',
    'CUSTOMER_PO_READ',
    'CUSTOMER_PO_CREATE',
    'CUSTOMER_PO_VERIFY',
  ],
  TIER_3: [
    'MASTER_READ',
    'PARTY_READ',
    'INVENTORY_READ',
    'INWARD_CREATE',
    'OUTWARD_CREATE',
    'PRODUCTION_READ',
    'PRODUCTION_CREATE',
    'PO_READ',
    'PO_CREATE',
    'PO_RECEIVE',
    'BAG_READ',
    'BAG_CONVERT',
    'DISPATCH_CREATE',
    'CUSTOMER_PO_READ',
    'CUSTOMER_PO_CREATE',
  ],
};

const PERMISSION_REQUIRED_MODULE: Partial<Record<Permission, ErpModuleCode>> = {
  OVERVIEW_VIEW: 'OVERVIEW',
  MASTER_CREATE: 'MASTERS',
  MASTER_EDIT: 'MASTERS',
  MASTER_DELETE: 'MASTERS',
  PARTY_CREATE: 'MASTERS',
  PARTY_EDIT: 'MASTERS',
  EDIT_OPENING_STOCK: 'MASTERS',
  LOCK_OPENING_STOCK: 'MASTERS',
  PO_READ: 'PROCUREMENT',
  PO_CREATE: 'PROCUREMENT',
  PO_APPROVE_AMEND: 'PROCUREMENT',
  PO_SEND: 'PROCUREMENT',
  PO_RECEIVE: 'PROCUREMENT',
  INWARD_CREATE: 'STORE',
  OUTWARD_CREATE: 'STORE',
  STOCK_ADJUST: 'STORE',
  PRODUCTION_READ: 'PRODUCTION',
  PRODUCTION_CREATE: 'PRODUCTION',
  PRODUCTION_VERIFY: 'PRODUCTION',
  BAG_READ: 'DISPATCH',
  BAG_CONVERT: 'DISPATCH',
  DISPATCH_CREATE: 'DISPATCH',
  STAFF_VIEW_DEPT: 'ADMIN',
  STAFF_MANAGE: 'ADMIN',
  AUDIT_VIEW_DEPT: 'ADMIN',
  AUDIT_VIEW_ALL: 'ADMIN',
  COMPANY_SETTINGS_EDIT: 'ADMIN',
};

export interface RbacSubject {
  tier: RoleTier;
  departmentCode: DepartmentCode;
  canViewRates: boolean;
  allowedModules?: string[] | null;
}

export function getDefaultModulesForUser(
  tier: RoleTier,
  departmentCode: DepartmentCode
): ErpModuleCode[] {
  if (tier === 'TIER_1' || departmentCode === 'ACCOUNTS_ADMIN') {
    return [...ALL_ERP_MODULE_CODES];
  }
  if (departmentCode === 'STORE') {
    return ['STORE'];
  }
  if (departmentCode === 'DISPATCH' || departmentCode === 'CUTTING_STITCHING') {
    return ['DISPATCH'];
  }
  return ['PRODUCTION'];
}

const VALID_MODULES_SET = new Set<string>(ALL_ERP_MODULE_CODES);

export function getEffectiveModules(user: {
  tier: RoleTier;
  departmentCode: DepartmentCode;
  allowedModules?: string[] | null;
}): ErpModuleCode[] {
  if (user.tier === 'TIER_1') {
    return [...ALL_ERP_MODULE_CODES];
  }
  if (Array.isArray(user.allowedModules) && user.allowedModules.length > 0) {
    const valid = user.allowedModules.filter((m): m is ErpModuleCode => VALID_MODULES_SET.has(m));
    if (valid.length > 0) return valid;
  }
  return getDefaultModulesForUser(user.tier, user.departmentCode);
}

export function hasModuleAccess(
  user: { tier: RoleTier; departmentCode: DepartmentCode; allowedModules?: string[] | null },
  moduleCode: ErpModuleCode
): boolean {
  return getEffectiveModules(user).includes(moduleCode);
}

export function canUserViewRates(user: RbacSubject): boolean {
  if (user.tier === 'TIER_1') return true;
  if (user.tier === 'TIER_2') {
    return user.departmentCode === 'ACCOUNTS_ADMIN' || user.canViewRates;
  }
  return false;
}

export function hasPermission(user: RbacSubject, permission: Permission): boolean {
  if (permission === 'VIEW_RATES') {
    return canUserViewRates(user);
  }
  if (!TIER_PERMISSIONS[user.tier].includes(permission)) {
    return false;
  }
  const reqModule = PERMISSION_REQUIRED_MODULE[permission];
  if (reqModule && !hasModuleAccess(user, reqModule)) {
    return false;
  }
  return true;
}

const RATE_KEYS = new Set([
  'rate',
  'presentPrice',
  'present_price',
  'presentMarketPrice',
  'present_market_price',
  'marketPrice',
  'valuationRate',
  'valuation',
  'valuations',
  'avgRatePerKg',
  'closingValueInr',
  'totalClosingValueInr',
  'ratePerKg',
  'ratePerUnit',
  'purchaseRate',
  'vendorRate',
  'vendorRates',
  'totalValue',
  'unitPrice',
  'lastPurchaseRate',
  'jpsDecidedRate',
  'freightCharges',
  'freightCost',
  'overheadCost',
  'discountPct',
  'taxableAmount',
  'gstAmount',
  'lineTotal',
  'subtotalAmount',
  'totalGstAmount',
  'grandTotal',
  'ratePerPc',
  'totalAmount',
  'unitRate',
  'lastRate',
  'inputCostUsd',
  'outputCostUsd',
  'estimatedCostUsd',
  'estimatedCostInr',
  'costUsd',
  'costInr',
]);

/**
 * Recursively strips rate/price fields from API payloads for users without VIEW_RATES.
 */
export function sanitizeRates<T>(data: T, allowRates: boolean): T {
  if (allowRates || data === null || data === undefined) {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeRates(item, false)) as T;
  }
  if (data instanceof Date) {
    return data;
  }
  const maybeJson = data as unknown as { toJSON?: () => unknown };
  if (typeof maybeJson.toJSON === 'function') {
    return maybeJson.toJSON() as T;
  }
  if (typeof data === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      if (RATE_KEYS.has(key)) {
        out[key] = null;
      } else {
        out[key] = sanitizeRates(val, false);
      }
    }
    return out as T;
  }
  return data;
}
