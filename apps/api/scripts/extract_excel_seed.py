#!/usr/bin/env python3
"""
Extracts and normalizes master items, parties, liner specs, and opening stock
from MANOJ FILE.xlsx into apps/api/prisma/seed-data.json using only Python stdlib.
"""
import json
import os
import re
import zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
XLSX_PATH = os.path.join(ROOT, 'MANOJ FILE.xlsx')
OUT_PATH = os.path.join(ROOT, 'apps/api/prisma/seed-data.json')

NS = {'main': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

SPELLING_FIXES = [
    (re.compile(r'\bTRANSPARANT\b'), 'TRANSPARENT'),
    (re.compile(r'\bTPTSTRIP\b'), 'TPT STRIP'),
    (re.compile(r'\bYELLOWCHECK\b'), 'YELLOW CHECK'),
    (re.compile(r'\bREDCHECK\b'), 'RED CHECK'),
    (re.compile(r'\bBABYBLUE\b'), 'BABY BLUE'),
    (re.compile(r'\s+'), ' '),
]


def normalize_spec(raw: str) -> str:
    s = raw.strip().upper()
    for pat, rep in SPELLING_FIXES:
        s = pat.sub(rep, s)
    return s.strip()


def parse_unlam_fabric(raw: str):
    norm = normalize_spec(raw)
    m = re.match(r'^(\d+(?:\.\d+)?)\s+(PP|HD)\s+(\d+(?:\.\d+)?)\s+(.+?)\s+(TUBE|FLAT)$', norm)
    if not m:
        return None
    w = float(m.group(1))
    w_str = str(int(w)) if w.is_integer() else str(w)
    poly = m.group(2)
    d = float(m.group(3))
    d_str = str(int(d)) if d.is_integer() else str(d)
    col = m.group(4).strip()
    form = m.group(5)
    sku = f"UF-{w_str.replace('.', '_')}-{poly}{d_str.replace('.', '_')}-{re.sub(r'[^A-Z0-9]+', '_', col).strip('_')}-{'T' if form == 'TUBE' else 'F'}"
    return {
        'skuCode': sku,
        'displayName': f"{w_str} {poly} {d_str} {col} {form}",
        'attributes': {
            'widthInch': w,
            'polymer': poly,
            'denierWeight': d,
            'styleColor': col,
            'form': form,
        },
    }


def read_sheet_rows(z, sheet_path, shared_strings):
    root = ET.fromstring(z.read(sheet_path))
    rows = {}
    for r in root.findall('.//main:sheetData/main:row', NS):
        ri = int(r.attrib['r'])
        row_data = {}
        for c in r.findall('main:c', NS):
            ref = c.attrib['r']
            col = ''.join(ch for ch in ref if ch.isalpha())
            t = c.attrib.get('t', '')
            v = c.find('main:v', NS)
            if v is not None and v.text is not None:
                val = shared_strings[int(v.text)] if t == 's' else v.text
                if str(val).strip() != '':
                    row_data[col] = str(val).strip()
        if row_data:
            rows[ri] = row_data
    return rows


def main():
    z = zipfile.ZipFile(XLSX_PATH)
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rel_map = {r.attrib['Id']: r.attrib['Target'] for r in rels}
    ss = [
        ''.join(el.text for el in si.iter() if el.tag.endswith('}t') and el.text)
        for si in ET.fromstring(z.read('xl/sharedStrings.xml'))
    ]

    sheet_paths = {}
    for s in wb.find('main:sheets', NS):
        name = s.attrib['name']
        rid = s.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
        t = rel_map[rid]
        sheet_paths[name] = 'xl/' + t.lstrip('/') if not t.startswith('xl/') else t

    # 1. PLASTIC FILM (sheet6)
    film_rows = read_sheet_rows(z, sheet_paths['PLASTIC FILM'], ss)
    films = []
    film_types = ['PET', 'MATT BOPP', 'GLOSSY BOPP', 'METAL BOPP', 'WINDOW BOPP', 'HOLOGRAPH']
    for ft in film_types:
        code = 'PF-' + re.sub(r'[^A-Z0-9]+', '_', ft).strip('_')
        films.append({
            'categoryCode': 'PLASTIC_FILM',
            'skuCode': code,
            'displayName': f"{ft} (Master Template)",
            'baseUom': 'KG',
            'secondaryUom': 'ROLL',
            'attributes': {'filmType': ft, 'sizeMm': 670 if ft == 'METAL BOPP' else 0},
        })

    # 2. SOLVENT (sheet8)
    solv_rows = read_sheet_rows(z, sheet_paths['SOLVENT'], ss)
    solvents = []
    for ri in sorted(solv_rows):
        if ri == 1:
            continue
        name = solv_rows[ri].get('A', '').strip()
        if name:
            solvents.append({
                'categoryCode': 'SOLVENT',
                'skuCode': 'SLV-' + re.sub(r'[^A-Z0-9]+', '_', name.upper()).strip('_'),
                'displayName': name.upper(),
                'baseUom': 'KG',
                'secondaryUom': 'DRUM',
                'attributes': {'chemicalName': name.upper()},
            })

    # 3. PLASTIC GRANULES (sheet9)
    gran_rows = read_sheet_rows(z, sheet_paths['PLASTIC GRANULES'], ss)
    granules = []
    for ri in sorted(gran_rows):
        if ri == 1:
            continue
        poly = gran_rows[ri].get('A', '').strip().upper()
        grade = gran_rows[ri].get('B', '').strip().upper()
        if poly and grade:
            sku = f"GR-{re.sub(r'[^A-Z0-9]+', '_', poly)}-{re.sub(r'[^A-Z0-9]+', '_', grade)}".strip('_')
            granules.append({
                'categoryCode': 'PLASTIC_GRANULES',
                'skuCode': sku,
                'displayName': f"{poly} {grade}",
                'baseUom': 'KG',
                'secondaryUom': 'BAG',
                'attributes': {'polymer': poly, 'grade': grade, 'bagWtKg': 25},
            })

    # 4. PAPER (sheet13)
    paper_rows = read_sheet_rows(z, sheet_paths['PAPER'], ss)
    papers = []
    for ri in sorted(paper_rows):
        if ri == 1:
            continue
        r = paper_rows[ri]
        size = int(float(r['A']))
        gauge = int(float(r['B']))
        col = r['C'].strip().title()
        papers.append({
            'categoryCode': 'PAPER',
            'skuCode': f"PPR-{size}IN-{gauge}G-{col.upper()}",
            'displayName': f"Kraft Paper {size}\" {gauge}G {col}",
            'baseUom': 'KG',
            'secondaryUom': 'REEL',
            'attributes': {'sizeInch': size, 'gauge': gauge, 'colour': col},
        })

    # 5. INK (sheet7) - unify structured stock (rows 70-96) + OP MAX (rows 36-48) + Sakata/Lamiall (rows 2-34)
    ink_rows = read_sheet_rows(z, sheet_paths['INK'], ss)
    inks_by_sku = {}
    for ri in range(70, 97):
        if ri not in ink_rows:
            continue
        r = ink_rows[ri]
        colour = r.get('A', '').strip().upper()
        code = r.get('B', '').strip().upper()
        ink_type = r.get('C', 'ARSR').strip().upper()
        nos = int(float(r.get('D', 0) or 0))
        drum_wt = float(r.get('E', 20) or 20)
        net_kg = float(r.get('F', 0) or 0)
        mfd = r.get('G', 'OTHER').strip().upper()
        raw_sku = f"INK-{mfd}-{colour}-{code}".replace(' ', '_')
        sku = re.sub(r'[^A-Z0-9_-]+', '_', raw_sku)[:75]
        if sku in inks_by_sku:
            sku = f"{sku}_{ri}"
        inks_by_sku[sku] = {
            'categoryCode': 'INK',
            'skuCode': sku,
            'displayName': f"{colour} ({code}) - {mfd}",
            'baseUom': 'KG',
            'secondaryUom': 'NOS',
            'attributes': {
                'inkType': ink_type,
                'colour': colour,
                'code': code,
                'manufacturer': mfd,
                'drumWtKg': drum_wt,
            },
            'openingStock': {
                'grossKg': net_kg,
                'coreKg': 0,
                'netKg': net_kg,
                'mtr': 0,
                'nosRolls': nos,
            },
        }
    # Add Toyo OP MAX (rows 36-48) & GR.BOPP EXTRULAM (rows 49-58)
    for ri in range(36, 59):
        if ri not in ink_rows:
            continue
        r = ink_rows[ri]
        mat_code = r.get('A', '').strip().upper()
        desc = r.get('B', '').strip().upper()
        if not desc:
            continue
        mfd = 'TOYO' if 'OP MAX' in desc else 'HTI'
        ink_type = 'EXTRULAM' if 'EXTRULAM' in desc else 'ARSR'
        sku = 'INK-' + (mat_code if mat_code else re.sub(r'[^A-Z0-9]+', '_', desc)[:55].strip('_'))
        if sku not in inks_by_sku:
            inks_by_sku[sku] = {
                'categoryCode': 'INK',
                'skuCode': sku,
                'displayName': f"{desc} ({mat_code})" if mat_code else desc,
                'baseUom': 'KG',
                'secondaryUom': 'NOS',
                'attributes': {
                    'inkType': ink_type,
                    'colour': desc,
                    'code': mat_code or desc,
                    'manufacturer': mfd,
                    'drumWtKg': 20,
                },
            }

    # Add Sakata / Lamiall master list rows 2-34 if distinct
    for ri in range(2, 35):
        if ri not in ink_rows:
            continue
        desc = ink_rows[ri].get('B', '').strip().upper()
        if not desc:
            continue
        sku = 'INK-MST-' + re.sub(r'[^A-Z0-9]+', '_', desc)[:65].strip('_')
        if sku not in inks_by_sku:
            mfd = 'SAKATA' if 'XGL' in desc or 'XGS' in desc else 'OTHER'
            inks_by_sku[sku] = {
                'categoryCode': 'INK',
                'skuCode': sku,
                'displayName': desc,
                'baseUom': 'KG',
                'secondaryUom': 'NOS',
                'attributes': {
                    'inkType': 'ARSR' if 'ARSR' in desc else 'MEDIUM',
                    'colour': desc,
                    'code': desc.split()[0],
                    'manufacturer': mfd,
                    'drumWtKg': 20,
                },
            }

    # 6. LINER -> Parties + LinerSpecs (sheet12)
    liner_rows = read_sheet_rows(z, sheet_paths['LINER'], ss)
    parties_map = {}
    liner_items = []
    for ri in sorted(liner_rows):
        if ri == 1:
            continue
        r = liner_rows[ri]
        party_name = r.get('A', '').strip().upper()
        size_label = r.get('B', '').strip()
        material = r.get('C', 'LD').strip().upper()
        wt_gms = float(r.get('D', 0) or 0)
        if not party_name or not size_label:
            continue
        pcode = 'PTY-' + re.sub(r'[^A-Z0-9]+', '_', party_name).strip('_')
        if party_name not in parties_map:
            parties_map[party_name] = {
                'partyCode': pcode,
                'name': party_name,
                'roles': ['CUSTOMER'],
                'linerSpecs': [],
            }
        parties_map[party_name]['linerSpecs'].append({
            'sizeLabel': size_label,
            'material': material,
            'weightGms': wt_gms,
            'orderBufferKg': 0,
        })
        l_sku = f"LNR-{re.sub(r'[^A-Z0-9]+', '_', party_name)}-{ri}"
        liner_items.append({
            'categoryCode': 'LINER',
            'skuCode': l_sku,
            'displayName': f"{party_name} {size_label} ({material} {wt_gms}g)",
            'baseUom': 'KG',
            'secondaryUom': 'PCS',
            'attributes': {
                'partyName': party_name,
                'size': size_label,
                'material': material,
                'weightGms': wt_gms,
            },
        })

    # 7. UNLAM. FABRIC (sheet18) - merge Sec 1 (2..260) + Sec 2 (263..486)
    uf_rows = read_sheet_rows(z, sheet_paths['UNLAM. FABRIC'], ss)
    uf_map = {}
    for ri in sorted(uf_rows):
        if ri in (1, 262):
            continue
        r = uf_rows[ri]
        raw_spec = r.get('A', '').strip()
        if not raw_spec:
            continue
        parsed = parse_unlam_fabric(raw_spec)
        if not parsed:
            norm = normalize_spec(raw_spec)
            sku = 'UF-CUSTOM-' + re.sub(r'[^A-Z0-9]+', '_', norm)[:60].strip('_')
            parsed = {
                'skuCode': sku,
                'displayName': norm,
                'attributes': {'rawSpec': norm},
            }
        sku = parsed['skuCode']
        if sku not in uf_map:
            uf_map[sku] = {
                'categoryCode': 'UNLAM_FABRIC',
                'skuCode': sku,
                'displayName': parsed['displayName'],
                'aliases': [raw_spec] if raw_spec.upper() != parsed['displayName'] else [],
                'baseUom': 'KG',
                'secondaryUom': 'MTR',
                'attributes': parsed['attributes'],
            }
        else:
            if raw_spec not in uf_map[sku]['aliases'] and raw_spec.upper() != parsed['displayName']:
                uf_map[sku]['aliases'].append(raw_spec)

        # Stock section (ri > 262)
        if ri > 262 and ('B' in r or 'D' in r):
            gross = float(r.get('B', 0) or 0)
            core = float(r.get('C', 0) or 0)
            net = float(r.get('D', 0) or 0)
            mtr = float(r.get('E', 0) or 0)
            existing = uf_map[sku].get('openingStock')
            if existing:
                existing['grossKg'] = round(existing['grossKg'] + gross, 3)
                existing['coreKg'] = round(existing['coreKg'] + core, 3)
                existing['netKg'] = round(existing['netKg'] + net, 3)
                existing['mtr'] = round(existing['mtr'] + mtr, 2)
            else:
                uf_map[sku]['openingStock'] = {
                    'grossKg': round(gross, 3),
                    'coreKg': round(core, 3),
                    'netKg': round(net, 3),
                    'mtr': round(mtr, 2),
                    'nosRolls': 0,
                }

    # Add Ink Manufacturers as Vendors too
    for v_name in ['SAKATA', 'TOYO', 'UFLEX', 'HTI', 'ALOK', 'BD PLASTO', 'CALCO']:
        if v_name not in parties_map:
            parties_map[v_name] = {
                'partyCode': 'VND-' + re.sub(r'[^A-Z0-9]+', '_', v_name).strip('_'),
                'name': v_name,
                'roles': ['VENDOR'],
                'linerSpecs': [],
            }

    all_items = films + solvents + granules + papers + list(inks_by_sku.values()) + liner_items + list(uf_map.values())
    payload = {
        'parties': list(parties_map.values()),
        'items': all_items,
        'summary': {
            'partiesCount': len(parties_map),
            'itemsCount': len(all_items),
            'unlamFabricCount': len(uf_map),
            'inkCount': len(inks_by_sku),
            'linerSpecsCount': sum(len(p['linerSpecs']) for p in parties_map.values()),
        },
    }
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2)
    print('Seed JSON generated:', payload['summary'])


if __name__ == '__main__':
    main()
