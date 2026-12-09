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
  TIER_1: 'Tier 1 — Owner / Super Admin',
  TIER_2: 'Tier 2 — Department Manager / Supervisor',
  TIER_3: 'Tier 3 — Floor / Store Operator',
};

export type Permission =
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
  | 'COMPANY_SETTINGS_EDIT';

const TIER_PERMISSIONS: Record<RoleTier, Permission[]> = {
  TIER_1: [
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
    'COMPANY_SETTINGS_EDIT',
  ],
  TIER_2: [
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
  ],
};

export interface RbacSubject {
  tier: RoleTier;
  departmentCode: DepartmentCode;
  canViewRates: boolean;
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
  return TIER_PERMISSIONS[user.tier].includes(permission);
}

const RATE_KEYS = new Set([
  'rate',
  'presentPrice',
  'present_price',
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
  'taxableAmount',
  'gstAmount',
  'lineTotal',
  'subtotalAmount',
  'totalGstAmount',
  'grandTotal',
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
