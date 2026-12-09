export const DEFINE_OPTIONS = {
  product: [
    { code: 'B', label: 'BAG' },
    { code: 'F', label: 'FABRIC' },
  ],
  layerType: [
    { code: 'F', label: 'FILM' },
    { code: 'N', label: 'NORMAL' },
    { code: 'B', label: 'BOX' },
  ],
  polymer: [
    { code: 'P', label: 'PP' },
    { code: 'H', label: 'HD' },
  ],
  colorStyle: [
    { code: 'W', label: 'WHITE' },
    { code: 'N', label: 'NATURAL' },
    { code: 'C', label: 'COLOUR' },
    { code: 'H', label: 'CHECK' },
    { code: 'W', label: 'WINDOW' },
  ],
  lamination: [
    { code: 'L', label: 'LAM' },
    { code: 'U', label: 'UNLAM' },
  ],
  form: [
    { code: 'T', label: 'TUBE' },
    { code: 'B', label: 'BACKSEAM' },
    { code: 'L', label: 'L TYPE' },
    { code: 'C', label: 'CIRCULAR' },
  ],
  bottomType: [
    { code: 'S', label: 'BOTTOM SF' },
    { code: 'D', label: 'BOTTOM DF' },
    { code: 'P', label: 'PINCH BOTTOM' },
  ],
  topType: [
    { code: 'S', label: 'TOP SC' },
    { code: 'Z', label: 'TOP ZIGZAG' },
    { code: 'E', label: 'TOP HEMM' },
    { code: 'H', label: 'TOP HANDLE' },
  ],
} as const;

export interface DefineSkuInput {
  product: 'B' | 'F';
  layerType: 'F' | 'N' | 'B';
  polymer: 'P' | 'H';
  colorStyle: 'W' | 'N' | 'C' | 'H';
  lamination: 'L' | 'U';
  form: 'T' | 'B' | 'L' | 'C';
  bottomType: 'S' | 'D' | 'P';
  topType: 'S' | 'Z' | 'E' | 'H';
  sizeSuffix?: string;
}

/**
 * Generates standardized DEFINE sheet SKU e.g. "BF-PWL-TSS" (or with size suffix).
 */
export function buildDefineSku(input: DefineSkuInput): string {
  const base = `${input.product}${input.layerType}-${input.polymer}${input.colorStyle}${input.lamination}-${input.form}${input.bottomType}${input.topType}`;
  if (input.sizeSuffix && input.sizeSuffix.trim()) {
    const clean = input.sizeSuffix.trim().toUpperCase().replace(/\s+/g, '');
    return `${base}-${clean}`;
  }
  return base;
}

export interface ParsedUnlamFabricSpec {
  widthInch: number;
  polymer: 'PP' | 'HD';
  denierWeight: number;
  styleColor: string;
  form: 'TUBE' | 'FLAT';
  normalizedSpec: string;
}

const SPELLING_FIXES: Array<[RegExp, string]> = [
  [/\bTRANSPARANT\b/g, 'TRANSPARENT'],
  [/\bTPTSTRIP\b/g, 'TPT STRIP'],
  [/\bYELLOWCHECK\b/g, 'YELLOW CHECK'],
  [/\bREDCHECK\b/g, 'RED CHECK'],
  [/\bBABYBLUE\b/g, 'BABY BLUE'],
  [/\s+/g, ' '],
];

export function normalizeSpecText(raw: string): string {
  let out = raw.trim().toUpperCase();
  for (const [pattern, replacement] of SPELLING_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out.trim();
}

/**
 * Parses specs like "11.8 PP 3.15 TRANSPARANT TUBE" or "18 HD 2.54 WHITE FLAT".
 */
export function parseUnlamFabricSpec(raw: string): ParsedUnlamFabricSpec | null {
  const cleaned = normalizeSpecText(raw);
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s+(PP|HD)\s+(\d+(?:\.\d+)?)\s+(.+?)\s+(TUBE|FLAT)$/);
  if (!match) return null;

  const widthInch = Number(match[1]);
  const polymer = match[2] as 'PP' | 'HD';
  const denierWeight = Number(match[3]);
  const styleColor = match[4].trim();
  const form = match[5] as 'TUBE' | 'FLAT';

  return {
    widthInch,
    polymer,
    denierWeight,
    styleColor,
    form,
    normalizedSpec: `${widthInch} ${polymer} ${denierWeight} ${styleColor} ${form}`,
  };
}

export function buildUnlamFabricSku(spec: ParsedUnlamFabricSpec): string {
  const w = String(spec.widthInch).replace('.', '_');
  const d = String(spec.denierWeight).replace('.', '_');
  const col = spec.styleColor.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const f = spec.form === 'TUBE' ? 'T' : 'F';
  return `UF-${w}-${spec.polymer}${d}-${col}-${f}`;
}
