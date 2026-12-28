export type CategoryGroup = 'RM' | 'WIP' | 'FG';

export const CATEGORY_FIELD_UNITS: Record<string, string> = {
  sizeMm: 'mm',
  micron: 'μm',
  density: 'g/cc',
  gsm: 'GSM',
  gmsPerMtr: 'g/m',
  solids: '%',
  drumWtKg: 'Kg/Drum',
  presentPrice: '₹/Kg',
  bagWtKg: 'Kg',
  widthMm: 'mm',
  weightGms: 'g',
  sizeInch: 'inch',
  gauge: 'GSM',
  widthInch: 'inch',
  coatingGsm: 'GSM',
  paperSizeInch: 'inch',
  paperGauge: 'GSM',
  bagWeightGms: 'g',
};

export interface AttributeFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required?: boolean;
  options?: string[];
  placeholder?: string;
  isRateField?: boolean;
}

export interface CategoryDefinition {
  keyNumber: number;
  code: string;
  name: string;
  group: CategoryGroup;
  stockShortCodes: string[];
  baseUom: string;
  secondaryUom?: string;
  fields: AttributeFieldDef[];
}

export const KEY_CATEGORIES: CategoryDefinition[] = [
  {
    keyNumber: 1,
    code: 'PLASTIC_FILM',
    name: 'Plastic Film',
    group: 'RM',
    stockShortCodes: ['UNPRINTED BOPP', 'FILM PATTI'],
    baseUom: 'KG',
    secondaryUom: 'ROLL',
    fields: [
      { key: 'filmType', label: 'Film Type', type: 'select', required: true, options: ['PET', 'MATT BOPP', 'GLOSSY BOPP', 'METAL BOPP', 'WINDOW BOPP', 'HOLOGRAPH'] },
      { key: 'sizeMm', label: 'Size (mm)', type: 'number', required: true, placeholder: '670' },
      { key: 'micron', label: 'Micron', type: 'number', placeholder: '18' },
      { key: 'density', label: 'Density', type: 'number', placeholder: '0.91' },
      { key: 'gsm', label: 'GSM', type: 'number', placeholder: '16.5' },
      { key: 'gmsPerMtr', label: 'Gms / Mtr', type: 'number', placeholder: '11.05' },
    ],
  },
  {
    keyNumber: 2,
    code: 'INK',
    name: 'Ink',
    group: 'RM',
    stockShortCodes: ['INK', 'MIX INK'],
    baseUom: 'KG',
    secondaryUom: 'NOS',
    fields: [
      { key: 'manufacturer', label: 'Company (Mfd Brand)', type: 'select', options: ['SAKATA', 'TOYO', 'UFLEX', 'HTI', 'HUBER', 'FLINT', 'OTHER'] },
      { key: 'inkSeries', label: 'Ink Series', type: 'text', placeholder: 'XGL-0365 / LAMITOP / OP MAX' },
      { key: 'inkType', label: 'Ink Type', type: 'select', required: true, options: ['ARSR', 'NON ARSR', 'EXTRULAM', 'MEDIUM', 'HARDNER', 'ADDITIVE'] },
      { key: 'colour', label: 'Colour / Shade', type: 'text', required: true, placeholder: 'TR. YELLOW 260 / HS WHITE' },
      { key: 'code', label: 'Maker / Grade Code', type: 'text', placeholder: 'PR-24 / PR-24-D020 / RE-21' },
      { key: 'hsnCode', label: 'HSN / SAC Code', type: 'text', placeholder: '3215.1990' },
      { key: 'drumWtKg', label: 'Packing Drum Size (Kg)', type: 'number', placeholder: '20' },
      { key: 'outputUnit', label: 'O/P (Issue) Unit', type: 'select', options: ['KG', 'NOS', 'DRUM', 'LTR'] },
      { key: 'presentPrice', label: 'Invoice Rate (₹/Kg)', type: 'number', isRateField: true, placeholder: '329.00' },
      { key: 'solids', label: 'Solids %', type: 'number' },
    ],
  },
  {
    keyNumber: 3,
    code: 'SOLVENT',
    name: 'Solvent',
    group: 'RM',
    stockShortCodes: ['SOLVENT'],
    baseUom: 'KG',
    secondaryUom: 'DRUM',
    fields: [
      { key: 'chemicalName', label: 'Solvent Name', type: 'text', required: true, placeholder: 'ETHYL ACETATE' },
      { key: 'grade', label: 'Purity / Grade', type: 'text', placeholder: 'Commercial' },
    ],
  },
  {
    keyNumber: 4,
    code: 'PLASTIC_GRANULES',
    name: 'Plastic Granules',
    group: 'RM',
    stockShortCodes: ['MB', 'HDPE', 'PP', 'PPLD', 'LLDPE', 'LDPE', 'CMB', 'REPROCESS'],
    baseUom: 'KG',
    secondaryUom: 'BAG',
    fields: [
      { key: 'polymer', label: 'Polymer / Brand', type: 'select', required: true, options: ['HDPE', 'PP', 'LDPE', 'LLDPE', 'PPLD', 'MB', 'CMB', 'ALOK', 'BD PLASTO', 'CALCO', 'REPROCESS'] },
      { key: 'grade', label: 'Grade / Compound', type: 'text', required: true, placeholder: 'E52009 / H030SG' },
      { key: 'bagWtKg', label: 'Bag Weight (Kg)', type: 'number', placeholder: '25' },
    ],
  },
  {
    keyNumber: 5,
    code: 'THREAD',
    name: 'Thread',
    group: 'RM',
    stockShortCodes: ['YARN'],
    baseUom: 'KG',
    secondaryUom: 'CONE',
    fields: [
      { key: 'colour', label: 'Colour', type: 'text', required: true, placeholder: 'White' },
      { key: 'denier', label: 'Denier / Ply', type: 'text', placeholder: '840D' },
    ],
  },
  {
    keyNumber: 6,
    code: 'NIVAD',
    name: 'Nivad',
    group: 'RM',
    stockShortCodes: ['NIWAR'],
    baseUom: 'KG',
    secondaryUom: 'ROLL',
    fields: [
      { key: 'widthMm', label: 'Width (mm)', type: 'number', required: true },
      { key: 'colour', label: 'Colour', type: 'text', required: true },
    ],
  },
  {
    keyNumber: 7,
    code: 'LINER',
    name: 'Liner',
    group: 'RM',
    stockShortCodes: ['LINER'],
    baseUom: 'KG',
    secondaryUom: 'PCS',
    fields: [
      { key: 'partyName', label: 'Party Name', type: 'text', required: true, placeholder: 'ADANI' },
      { key: 'size', label: 'Size (W x L + Flap)', type: 'text', required: true, placeholder: '15" X (22.5" + 2.5")' },
      { key: 'material', label: 'Material', type: 'select', options: ['LD', 'HM', 'LLDPE'], required: true },
      { key: 'weightGms', label: 'Weight (Gms)', type: 'number', required: true },
    ],
  },
  {
    keyNumber: 8,
    code: 'PAPER',
    name: 'Paper',
    group: 'RM',
    stockShortCodes: ['PAPER UNLAM', 'PAPER PATTI'],
    baseUom: 'KG',
    secondaryUom: 'REEL',
    fields: [
      { key: 'sizeInch', label: 'Size (Inch)', type: 'number', required: true, placeholder: '45' },
      { key: 'gauge', label: 'Gauge / GSM', type: 'number', required: true, placeholder: '100' },
      { key: 'colour', label: 'Colour', type: 'select', required: true, options: ['Brown', 'White'] },
    ],
  },
  {
    keyNumber: 9,
    code: 'TAPES_STRIPS',
    name: 'Tapes / Strips',
    group: 'WIP',
    stockShortCodes: ['TAPE'],
    baseUom: 'KG',
    secondaryUom: 'BOBBIN',
    fields: [
      { key: 'polymer', label: 'Polymer', type: 'select', required: true, options: ['PP', 'HD'] },
      { key: 'denier', label: 'Denier', type: 'number', required: true },
      { key: 'colour', label: 'Colour', type: 'text', required: true },
    ],
  },
  {
    keyNumber: 10,
    code: 'LAMINATED_FABRIC_PARTY_KP',
    name: 'Laminated Fabric With Party Kraft Paper',
    group: 'FG',
    stockShortCodes: ['PAPER FABRIC'],
    baseUom: 'KG',
    secondaryUom: 'ROLL',
    fields: [
      { key: 'partyName', label: 'Party Name', type: 'text', required: true },
      { key: 'fabricSpec', label: 'Fabric Spec', type: 'text', required: true },
      { key: 'paperSpec', label: 'Kraft Paper Spec', type: 'text', required: true },
    ],
  },
  {
    keyNumber: 11,
    code: 'LAMINATION_ON_KP',
    name: 'Lamination On Kraft Paper',
    group: 'FG',
    stockShortCodes: ['PAPER FABRIC'],
    baseUom: 'KG',
    secondaryUom: 'ROLL',
    fields: [
      { key: 'paperSizeInch', label: 'Paper Size (Inch)', type: 'number', required: true },
      { key: 'coatingGsm', label: 'Coating GSM', type: 'number', required: true },
    ],
  },
  {
    keyNumber: 12,
    code: 'WASTAGE',
    name: 'Wastage',
    group: 'FG',
    stockShortCodes: ['FILM WASTAGE', 'WASTAGE', 'PAPER WASTAGE', 'PAPER CUTTING'],
    baseUom: 'KG',
    fields: [
      { key: 'wastageType', label: 'Wastage Type', type: 'select', required: true, options: ['FILM WASTAGE', 'FABRIC WASTAGE', 'PAPER WASTAGE', 'PAPER CUTTING'] },
      { key: 'reprocessable', label: 'Reprocessable', type: 'select', options: ['YES', 'NO'] },
    ],
  },
  {
    keyNumber: 13,
    code: 'UNLAM_FABRIC',
    name: 'Unlam Fabric',
    group: 'WIP',
    stockShortCodes: ['CUF'],
    baseUom: 'KG',
    secondaryUom: 'MTR',
    fields: [
      { key: 'widthInch', label: 'Width (Inch)', type: 'number', required: true, placeholder: '18.8' },
      { key: 'polymer', label: 'Polymer', type: 'select', required: true, options: ['PP', 'HD'] },
      { key: 'denierWeight', label: 'Mesh / Weight', type: 'number', required: true, placeholder: '3.15' },
      { key: 'styleColor', label: 'Style / Colour', type: 'text', required: true, placeholder: 'WHITE' },
      { key: 'form', label: 'Form', type: 'select', required: true, options: ['TUBE', 'FLAT'] },
    ],
  },
  {
    keyNumber: 14,
    code: 'UNLAM_FABRIC_PURCHASE',
    name: 'Unlam Fabric (Purchase)',
    group: 'WIP',
    stockShortCodes: ['CUF'],
    baseUom: 'KG',
    secondaryUom: 'MTR',
    fields: [
      { key: 'widthInch', label: 'Width (Inch)', type: 'number', required: true },
      { key: 'polymer', label: 'Polymer', type: 'select', required: true, options: ['PP', 'HD'] },
      { key: 'denierWeight', label: 'Mesh / Weight', type: 'number', required: true },
      { key: 'styleColor', label: 'Style / Colour', type: 'text', required: true },
      { key: 'form', label: 'Form', type: 'select', required: true, options: ['TUBE', 'FLAT'] },
    ],
  },
  {
    keyNumber: 15,
    code: 'LAM_FABRIC',
    name: 'Lam Fabric',
    group: 'WIP',
    stockShortCodes: ['CLF'],
    baseUom: 'KG',
    secondaryUom: 'MTR',
    fields: [
      { key: 'widthInch', label: 'Width (Inch)', type: 'number', required: true },
      { key: 'polymer', label: 'Polymer', type: 'select', required: true, options: ['PP', 'HD'] },
      { key: 'coatingGsm', label: 'Coating GSM', type: 'number', required: true },
      { key: 'colour', label: 'Colour', type: 'text', required: true },
    ],
  },
  {
    keyNumber: 16,
    code: 'FILM_LAM_FABRIC',
    name: 'Film Lam Fabric',
    group: 'WIP',
    stockShortCodes: ['FOLM FABRIC', 'FILM KAKU JI', 'FILM VIPIN JI', 'REJECTED BOPP'],
    baseUom: 'KG',
    secondaryUom: 'MTR',
    fields: [
      { key: 'filmType', label: 'Film Type', type: 'select', required: true, options: ['MATT BOPP', 'GLOSSY BOPP', 'METAL BOPP', 'PET'] },
      { key: 'widthInch', label: 'Width (Inch)', type: 'number', required: true },
      { key: 'jobName', label: 'Job / Brand Name', type: 'text', required: true },
    ],
  },
  {
    keyNumber: 17,
    code: 'PAPER_LAM_FABRIC',
    name: 'Paper Lam Fabric',
    group: 'WIP',
    stockShortCodes: ['PAPER FABRIC'],
    baseUom: 'KG',
    secondaryUom: 'MTR',
    fields: [
      { key: 'paperColour', label: 'Paper Colour', type: 'select', required: true, options: ['Brown', 'White'] },
      { key: 'widthInch', label: 'Width (Inch)', type: 'number', required: true },
      { key: 'paperGauge', label: 'Paper Gauge', type: 'number', required: true },
    ],
  },
  {
    keyNumber: 18,
    code: 'UNLAM_BAGS',
    name: 'Unlam Bags',
    group: 'FG',
    stockShortCodes: ['CUB'],
    baseUom: 'PCS',
    secondaryUom: 'KG',
    fields: [
      { key: 'bagSize', label: 'Bag Size (W x L)', type: 'text', required: true, placeholder: '20" x 34"' },
      { key: 'bagWeightGms', label: 'Bag Weight (Gms)', type: 'number', required: true },
      { key: 'defineCode', label: 'DEFINE SKU Code', type: 'text', placeholder: 'BN-PWU-TSS' },
    ],
  },
  {
    keyNumber: 19,
    code: 'LAM_BAGS',
    name: 'Lam Bags',
    group: 'FG',
    stockShortCodes: ['CLB'],
    baseUom: 'PCS',
    secondaryUom: 'KG',
    fields: [
      { key: 'bagSize', label: 'Bag Size (W x L)', type: 'text', required: true },
      { key: 'bagWeightGms', label: 'Bag Weight (Gms)', type: 'number', required: true },
      { key: 'defineCode', label: 'DEFINE SKU Code', type: 'text', placeholder: 'BN-PWL-TSS' },
    ],
  },
  {
    keyNumber: 20,
    code: 'FILM_BAGS',
    name: 'Film Bags',
    group: 'FG',
    stockShortCodes: ['FILM BAGS', 'POUCH'],
    baseUom: 'PCS',
    secondaryUom: 'KG',
    fields: [
      { key: 'bagSize', label: 'Bag / Pouch Size', type: 'text', required: true },
      { key: 'bagWeightGms', label: 'Bag Weight (Gms)', type: 'number', required: true },
      { key: 'defineCode', label: 'DEFINE SKU Code', type: 'text', placeholder: 'BF-PWL-TSS' },
    ],
  },
  {
    keyNumber: 21,
    code: 'KP_LAM_BAGS',
    name: 'Kraft Paper Lam Bags',
    group: 'FG',
    stockShortCodes: ['PAPER BAGS'],
    baseUom: 'PCS',
    secondaryUom: 'KG',
    fields: [
      { key: 'bagSize', label: 'Bag Size', type: 'text', required: true },
      { key: 'bagWeightGms', label: 'Bag Weight (Gms)', type: 'number', required: true },
      { key: 'defineCode', label: 'DEFINE SKU Code', type: 'text', placeholder: 'BB-PWL-PSS' },
    ],
  },
];

export const CATEGORY_BY_CODE = new Map(KEY_CATEGORIES.map((c) => [c.code, c]));

export const RAW_MATERIAL_CATEGORIES = KEY_CATEGORIES.filter(
  (c) => c.group === 'RM' || c.code === 'UNLAM_FABRIC_PURCHASE'
);

export const RM_SUBTYPE_FIELD_KEY: Record<string, string> = {
  PLASTIC_FILM: 'filmType',
  INK: 'inkType',
  PLASTIC_GRANULES: 'polymer',
  LINER: 'material',
  PAPER: 'colour',
};

export interface CategorySubTypeConfig {
  categoryCode: string;
  catName: string;
  fieldKey: string;
  label: string;
  options: string[];
}

export function matchesInkCompany(
  attributes: Record<string, unknown> | null | undefined,
  targetCompany: string
): boolean {
  if (!targetCompany || targetCompany === 'ALL') return true;
  const raw = String(attributes?.manufacturer ?? '').trim().toUpperCase();
  const target = targetCompany.trim().toUpperCase();
  if (!raw || !target) return false;
  return raw === target || target.startsWith(`${raw} `);
}

export interface InkCompanyPartyLike {
  name: string;
  roles?: string[] | null;
  suppliedCategories?: string[] | null;
}

/**
 * Returns only company names whose Party Master record has Manufacturer role + INK selected.
 */
export function getInkCompanyOptions(parties: InkCompanyPartyLike[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parties) {
    const roles = p.roles;
    if (Array.isArray(roles) && !roles.includes('MANUFACTURER')) continue;
    const cats = p.suppliedCategories ?? [];
    if (!cats.includes('INK')) continue;
    const norm = String(p.name || '').trim().toUpperCase();
    if (norm && norm !== 'OTHER' && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function getCategorySubTypeConfig(categoryCode: string): CategorySubTypeConfig | null {
  if (!categoryCode || categoryCode === 'ALL') return null;
  const cat = CATEGORY_BY_CODE.get(categoryCode);
  const fieldKey = RM_SUBTYPE_FIELD_KEY[categoryCode];
  if (!cat || !fieldKey) return null;
  const field = cat.fields.find((f) => f.key === fieldKey);
  if (!field || !field.options?.length) return null;
  return {
    categoryCode,
    catName: cat.name,
    fieldKey,
    label: field.label,
    options: field.options,
  };
}

export function matchesCategorySubType(
  attributes: Record<string, unknown> | null | undefined,
  categoryCode: string,
  fieldKey: string,
  targetVal: string
): boolean {
  const raw = String(attributes?.[fieldKey] ?? '').trim().toUpperCase();
  const needle = targetVal.trim().toUpperCase();
  if (!raw) return false;
  if (raw === needle) return true;
  if (categoryCode === 'INK' && fieldKey === 'inkType') {
    if (needle === 'NON ARSR') return raw.includes('NON ARSR') || raw.includes('NON-ARSR');
    if (needle === 'ARSR') return raw.includes('ARSR') && !raw.includes('NON ARSR') && !raw.includes('NON-ARSR');
    if (needle === 'EXTRULAM') return raw.includes('EXTRULAM') && !raw.includes('NON ARSR') && !raw.includes('NON-ARSR');
  }
  return false;
}

/** Computes Plastic Film GSM = Micron × Density. */
export function calcPlasticFilmGsm(micron: number, density: number): number | null {
  if (!Number.isFinite(micron) || !Number.isFinite(density) || micron <= 0 || density <= 0) {
    return null;
  }
  return Number((micron * density).toFixed(3));
}

/** Computes Plastic Film Gms/Mtr = (GSM / 1000) × Size (mm). */
export function calcPlasticFilmGmsPerMtr(gsm: number, sizeMm: number): number | null {
  if (!Number.isFinite(gsm) || !Number.isFinite(sizeMm) || gsm <= 0 || sizeMm <= 0) {
    return null;
  }
  return Number(((gsm / 1000) * sizeMm).toFixed(3));
}

/** Fills missing (or force-recomputed) GSM & Gms/Mtr on PLASTIC_FILM attributes. */
export function applyPlasticFilmMetrics(
  attributes: Record<string, string | number | boolean | null>,
  forceRecalculate = false
): Record<string, string | number | boolean | null> {
  const next = { ...attributes };
  const micron = Number(next.micron);
  const density = Number(next.density);
  const sizeMm = Number(next.sizeMm);
  const existingGsm = Number(next.gsm);

  const computedGsm = calcPlasticFilmGsm(micron, density);
  if (computedGsm !== null && (forceRecalculate || !(existingGsm > 0))) {
    next.gsm = computedGsm;
  }

  const activeGsm = Number(next.gsm);
  const existingGmsPerMtr = Number(next.gmsPerMtr);
  const computedGmsPerMtr = calcPlasticFilmGmsPerMtr(activeGsm, sizeMm);
  if (computedGmsPerMtr !== null && (forceRecalculate || !(existingGmsPerMtr > 0))) {
    next.gmsPerMtr = computedGmsPerMtr;
  }

  return next;
}
