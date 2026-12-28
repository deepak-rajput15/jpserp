#!/usr/bin/env python3
"""
Extracts WIP & FG Bag BOMs, WIP balances, Opening Orders, Fabric Consolidate specs
(with Extrusion Granule recipes), and BOPP Printing Schedule from:
- NEW WIP.xlsx
- FABRIC CONSOLIDATE.xlsx
- BOPP ORDER SHEET.xlsx
into apps/api/prisma/wip-fg-seed.json using Python stdlib only.
"""
import datetime
import json
import os
import re
import zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
NEW_WIP_PATH = os.path.join(ROOT, 'NEW WIP.xlsx')
FABRIC_PATH = os.path.join(ROOT, 'FABRIC CONSOLIDATE.xlsx')
BOPP_PATH = os.path.join(ROOT, 'BOPP ORDER SHEET.xlsx')
OUT_PATH = os.path.join(ROOT, 'apps/api/prisma/wip-fg-seed.json')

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
        m2 = re.match(r'^(\d+(?:\.\d+)?)\s+(PP|HD)\s+(\d+(?:\.\d+)?)\s+(.+)$', norm)
        if not m2:
            return None
        w = float(m2.group(1))
        w_str = str(int(w)) if w.is_integer() else str(w)
        poly = m2.group(2)
        d = float(m2.group(3))
        d_str = str(int(d)) if d.is_integer() else str(d)
        col = m2.group(4).strip()
        form = 'FLAT' if 'FLAT' in col else 'TUBE'
        sku = f"UF-{w_str.replace('.', '_')}-{poly}{d_str.replace('.', '_')}-{re.sub(r'[^A-Z0-9]+', '_', col).strip('_')}-{'T' if form == 'TUBE' else 'F'}"
        return {
            'skuCode': sku,
            'displayName': f"{w_str} {poly} {d_str} {col} {form}" if form not in col else f"{w_str} {poly} {d_str} {col}",
            'attributes': {
                'widthInch': w,
                'polymer': poly,
                'denierWeight': d,
                'styleColor': col,
                'form': form,
            },
        }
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


def read_workbook_sheets(xlsx_path: str):
    z = zipfile.ZipFile(xlsx_path)
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rel_map = {r.attrib['Id']: r.attrib['Target'] for r in rels}
    ss = []
    if 'xl/sharedStrings.xml' in z.namelist():
        ss = [
            ''.join(el.text for el in si.iter() if el.tag.endswith('}t') and el.text)
            for si in ET.fromstring(z.read('xl/sharedStrings.xml'))
        ]
    sheets = {}
    for s in wb.find('main:sheets', NS):
        name = s.attrib['name']
        rid = s.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
        t = rel_map[rid]
        spath = 'xl/' + t.lstrip('/') if not t.startswith('xl/') else t
        root = ET.fromstring(z.read(spath))
        rows = {}
        for r in root.findall('.//main:sheetData/main:row', NS):
            ri = int(r.attrib['r'])
            rd = {}
            for c in r.findall('main:c', NS):
                ref = c.attrib['r']
                col = ''.join(ch for ch in ref if ch.isalpha())
                t_attr = c.attrib.get('t', '')
                v = c.find('main:v', NS)
                f = c.find('main:f', NS)
                val = None
                if v is not None and v.text is not None:
                    val = ss[int(v.text)] if t_attr == 's' else v.text
                elif t_attr == 'inlineStr':
                    is_el = c.find('main:is', NS)
                    if is_el is not None:
                        val = ''.join(el.text for el in is_el.iter() if el.tag.endswith('}t') and el.text)
                ft = f.text if (f is not None and f.text) else None
                if val is not None or ft is not None:
                    rd[col] = (val, ft)
            if rd:
                rows[ri] = rd
        sheets[name] = rows
    z.close()
    return sheets


def to_float(val, default=0.0):
    if val is None:
        return default
    s = str(val).strip()
    if not s or s.startswith('#'):
        return default
    try:
        return float(s)
    except ValueError:
        return default


def to_int(val, default=0):
    return int(round(to_float(val, float(default))))


def clean_str(val):
    if val is None:
        return ''
    return re.sub(r'\s+', ' ', str(val)).strip()


def excel_serial_to_iso(val):
    num = to_float(val, 0.0)
    if num < 30000 or num > 70000:
        return None
    base = datetime.date(1899, 12, 30)
    dt = base + datetime.timedelta(days=int(num))
    return dt.isoformat()


def normalize_film_type(raw: str, layer1_gsm: float) -> str:
    s = clean_str(raw).upper()
    if s in ('G', 'GLOSSY'):
        return 'GLOSSY'
    if s in ('W', 'WINDOW'):
        return 'WINDOW'
    if s in ('M', 'MATT'):
        return 'MATT'
    return 'MATT' if layer1_gsm > 0 else 'NONE'


def normalize_metal_type(raw: str, layer2_gsm: float) -> str:
    s = clean_str(raw).upper()
    if s in ('M', 'METAL'):
        return 'M'
    if s in ('W', 'WINDOW'):
        return 'W'
    return 'M' if layer2_gsm > 0 else 'NONE'


def extract_fabric_consolidate(fc_sheets):
    ok_rows = fc_sheets['29.8.25 OK']
    specs = []
    seen_skus = set()
    fc_row_to_sku = {}
    spec_lookup = []

    skip_rows = {1, 350, 354, 355, 357, 358, 361, 363, 364, 366, 368, 369, 474, 480}
    for ri in sorted(ok_rows):
        if ri in skip_rows:
            continue
        r = ok_rows[ri]
        serial_raw = r.get('A', (None,))[0]
        raw_spec = clean_str(r.get('B', (None,))[0])
        if not serial_raw or not raw_spec:
            continue
        serial_no = to_int(serial_raw, 0)
        if serial_no <= 0:
            continue

        parsed = parse_unlam_fabric(raw_spec)
        if not parsed:
            norm = normalize_spec(raw_spec)
            sku = 'UF-CUSTOM-' + re.sub(r'[^A-Z0-9]+', '_', norm)[:60].strip('_')
            w_val = to_float(r.get('F', (None,))[0], 0.0)
            qlty_val = to_float(r.get('H', (None,))[0], 0.0)
            poly_val = clean_str(r.get('G', (None,))[0]).upper() or 'PP'
            col_val = clean_str(r.get('I', (None,))[0]).upper() or 'WHITE'
            form_val = 'FLAT' if 'FLAT' in clean_str(r.get('J', (None,))[0]).upper() or 'FLAT' in norm else 'TUBE'
            parsed = {
                'skuCode': sku,
                'displayName': norm,
                'attributes': {
                    'widthInch': w_val,
                    'polymer': poly_val if poly_val in ('PP', 'HD') else 'PP',
                    'denierWeight': qlty_val,
                    'styleColor': col_val,
                    'form': form_val,
                },
            }

        sku = parsed['skuCode']
        fc_row_to_sku[ri] = sku
        if sku in seen_skus:
            continue
        seen_skus.add(sku)

        gross_kg = round(to_float(r.get('L', (None,))[0], 0.0), 3)
        core_kg = round(to_float(r.get('M', (None,))[0], 0.0), 3)
        net_kg = round(to_float(r.get('N', (None,))[0], 0.0), 3)
        mtr = round(to_float(r.get('O', (None,))[0], 0.0), 2)

        pct_granule = round(to_float(r.get('AH', (None,))[0], 0.0), 2)
        pct_mod = round(to_float(r.get('AI', (None,))[0], 0.0), 2)
        pct_ah = round(to_float(r.get('AK', (None,))[0], 0.0), 2)
        pct_bp = round(to_float(r.get('AL', (None,))[0], 0.0), 2)
        pct_tpt = round(to_float(r.get('AM', (None,))[0], 0.0), 2)
        pct_elasto = round(to_float(r.get('AN', (None,))[0], 0.0), 2)
        if pct_granule + pct_mod + pct_ah + pct_bp + pct_tpt + pct_elasto <= 0:
            pct_granule = 95.0
            pct_mod = 5.0

        status_raw = clean_str(r.get('Q', (None,))[0]).upper() or ('PROGRAMMED' if ri < 354 else 'MANUAL')
        planning_mode = 'MANUAL' if status_raw == 'MANUAL' else 'PROGRAMMED'

        excel_manual = to_float(r.get('S', (None,))[0], -1.0)
        excel_extra = to_float(r.get('T', (None,))[0], -1.0)

        item = {
            'skuCode': sku,
            'displayName': parsed['displayName'],
            'rawSpec': raw_spec,
            'attributes': parsed['attributes'],
            'serialNo': serial_no,
            'keyBadge': clean_str(r.get('C', (None,))[0]) or None,
            'partyLabel': clean_str(r.get('D', (None,))[0]) or None,
            'planningMode': planning_mode,
            'status': status_raw,
            'personName': clean_str(r.get('AC', (None,))[0]) or None,
            'remark': clean_str(r.get('AB', (None,))[0]) or None,
            'openingStock': {
                'grossKg': gross_kg,
                'coreKg': core_kg,
                'netKg': net_kg,
                'mtr': mtr,
            } if (net_kg > 0 or mtr > 0) else None,
            'excelRefManualMtr': round(excel_manual, 2) if excel_manual >= 0 else None,
            'excelRefExtraMtr': round(excel_extra, 2) if excel_extra >= 0 else None,
            'runLooms': max(0, to_int(r.get('X', (None,))[0], 0)),
            'pctGranule': pct_granule,
            'pctMod': pct_mod,
            'pctAh': pct_ah,
            'pctBp': pct_bp,
            'pctTpt': pct_tpt,
            'pctElasto': pct_elasto,
        }
        specs.append(item)
        spec_lookup.append(item)

    return specs, fc_row_to_sku, spec_lookup


def trace_fabric_summary_links(wip_sheets, fc_row_to_sku):
    """
    Traces NEW WIP 'FABRIC SUMMARY' -> 'FABRIC SUM * NEW' -> source sheet row numbers
    to recover exact Bag-row -> UNLAM_FABRIC SKU links.
    """
    fs = wip_sheets['FABRIC SUMMARY']
    sum_sheets = {
        'FABRIC SUM FORTUNE NEW': 'FORTUNE',
        'FABRIC SUM KB NEW': 'KB',
        'FABRIC SUM DAAWAT NEW': 'DAAWAT',
        'FABRIC SUM MISC NEW': 'MISC',
    }
    sum_group_map = {}
    for sname, src_sheet in sum_sheets.items():
        rows = wip_sheets[sname]
        row_to_src = {}
        group_to_src_rows = {}
        for ri in sorted(rows):
            r = rows[ri]
            g_f = r.get('G', (None, None))[1] or ''
            m_src = re.search(r'!B[DE](\d+)', g_f)
            if m_src:
                row_to_src[ri] = int(m_src.group(1))
            h_f = r.get('H', (None, None))[1] or ''
            m_range = re.search(r'SUM\(G(\d+)(?::G(\d+))?\)', h_f)
            if m_range:
                r1 = int(m_range.group(1))
                r2 = int(m_range.group(2) or r1)
                src_list = [row_to_src[k] for k in range(r1, r2 + 1) if k in row_to_src]
                group_to_src_rows[ri] = src_list
        sum_group_map[sname] = (src_sheet, group_to_src_rows)

    bag_row_to_uf_sku = {}
    col_to_sum = {
        'C': 'FABRIC SUM KB NEW',
        'D': 'FABRIC SUM FORTUNE NEW',
        'E': 'FABRIC SUM DAAWAT NEW',
        'F': 'FABRIC SUM MISC NEW',
    }
    for ri in sorted(fs):
        if ri > 83:
            continue
        r = fs[ri]
        imp = r.get('I', (None, None))[1] or ''
        m_ok = re.search(r'29\.8\.25 OK!O(\d+)', imp)
        if not m_ok:
            continue
        ok_row = int(m_ok.group(1))
        uf_sku = fc_row_to_sku.get(ok_row)
        if not uf_sku:
            continue
        for col, sum_name in col_to_sum.items():
            cell_f = r.get(col, (None, None))[1] or ''
            m_h = re.search(r'!H(\d+)', cell_f)
            if m_h:
                h_row = int(m_h.group(1))
                src_sheet, grp_map = sum_group_map[sum_name]
                for src_ri in grp_map.get(h_row, []):
                    bag_row_to_uf_sku[(src_sheet, src_ri)] = uf_sku
    return bag_row_to_uf_sku


def fallback_match_fabric(spec_lookup, fab_w, fab_gm_mtr, fab_color):
    if fab_w <= 0:
        return None
    col = clean_str(fab_color).upper()
    want_tpt = any(k in col for k in ('TPT', 'TRANS', 'NAT'))
    want_strip = 'STRIP' in col or 'PATTI' in col
    # estimate denierWeight (qlty) from fab_gm_mtr (~2.74, 3.15, 3.6, 4.05, 4.54)
    best = None
    best_score = -1.0
    for sp in spec_lookup:
        a = sp['attributes']
        sw = float(a.get('widthInch') or 0)
        sd = float(a.get('denierWeight') or 0)
        sc = str(a.get('styleColor') or '').upper()
        if abs(sw - fab_w) > 0.35:
            continue
        score = 100.0 - abs(sw - fab_w) * 20.0
        if fab_gm_mtr > 0 and sd > 0:
            score -= abs(sd - fab_gm_mtr) * 8.0
        is_tpt = 'TPT' in sc or 'TRANSPARENT' in sc
        is_strip = 'STRIP' in sc or 'PATTI' in sc
        if want_tpt == is_tpt:
            score += 15.0
        if want_strip == is_strip:
            score += 10.0
        if score > best_score:
            best_score = score
            best = sp['skuCode']
    return best


def extract_bag_boms(wip_sheets, bag_row_to_uf_sku, spec_lookup):
    # Column mappings for the 4 brand sheets in NEW WIP.xlsx
    sheet_configs = [
        {
            'sheet': 'FORTUNE', 'brandGroup': 'FORTUNE', 'defaultParty': 'ADANI WILMAR (FORTUNE)', 'startRow': 3,
            'serial': 'A', 'party': None, 'name': 'B', 'wtKg': 'C', 'code': 'D', 'ord': 'E',
            'pnt': 'G', 'met': 'H', 'lam': 'I', 'cs': 'J', 'pb': 'K', 'rdy': 'L',
            'coil': 'AG', 'wMm': 'AH', 'hMm': 'AI', 'l1': 'AJ', 'ink': 'AK', 'adh1': 'AL', 'l2': 'AM', 'adh2': 'AN', 'l3': 'AO',
            'fw': 'AV', 'fh': 'AW', 'fd': 'AX', 'fm': 'AY', 'fgm': 'BA', 'fc': 'BC',
            'filmT': 'BF', 'metT': 'BL', 'nivad': 'BN', 'thread': 'BO', 'patta': 'BP', 'liner': 'BQ', 'linerWt': 'BR',
        },
        {
            'sheet': 'KB', 'brandGroup': 'KB', 'defaultParty': 'KRBL LTD (KB)', 'startRow': 3,
            'serial': None, 'party': None, 'name': 'A', 'wtKg': 'B', 'code': None, 'ord': 'C',
            'pnt': 'E', 'met': 'F', 'lam': 'G', 'cs': 'H', 'pb': 'I', 'rdy': 'J',
            'coil': 'AE', 'wMm': 'AF', 'hMm': 'AG', 'l1': 'AH', 'ink': 'AI', 'adh1': 'AJ', 'l2': 'AK', 'adh2': 'AL', 'l3': 'AM',
            'fw': 'AT', 'fh': 'AU', 'fd': 'AV', 'fm': 'AW', 'fgm': 'AY', 'fc': 'BA',
            'filmT': 'BD', 'metT': 'BJ', 'nivad': 'BL', 'thread': 'BM', 'patta': None, 'liner': 'BN', 'linerWt': None,
        },
        {
            'sheet': 'DAAWAT', 'brandGroup': 'DAAWAT', 'defaultParty': 'LT FOODS (DAAWAT)', 'startRow': 3,
            'serial': None, 'party': None, 'name': 'A', 'wtKg': 'B', 'code': 'C', 'ord': 'D',
            'pnt': 'F', 'met': 'G', 'lam': 'H', 'cs': 'I', 'pb': 'J', 'rdy': 'K',
            'coil': 'AF', 'wMm': 'AG', 'hMm': 'AH', 'l1': 'AI', 'ink': 'AJ', 'adh1': 'AK', 'l2': 'AL', 'adh2': 'AM', 'l3': 'AN',
            'fw': 'AU', 'fh': 'AV', 'fd': 'AW', 'fm': 'AX', 'fgm': 'AZ', 'fc': 'BB',
            'filmT': 'BE', 'metT': 'BK', 'nivad': 'BM', 'thread': 'BN', 'patta': 'BO', 'liner': 'BP', 'linerWt': None,
        },
        {
            'sheet': 'MISC', 'brandGroup': 'MISC', 'defaultParty': 'MISCELLANEOUS', 'startRow': 4,
            'serial': 'A', 'party': 'B', 'name': 'C', 'wtKg': 'D', 'code': None, 'ord': 'E',
            'pnt': 'G', 'met': 'H', 'lam': 'I', 'cs': 'J', 'pb': 'K', 'rdy': 'L',
            'coil': 'AG', 'wMm': 'AH', 'hMm': 'AI', 'l1': 'AJ', 'ink': 'AK', 'adh1': 'AL', 'l2': 'AM', 'adh2': 'AN', 'l3': 'AO',
            'fw': 'AV', 'fh': 'AW', 'fd': 'AX', 'fm': 'AY', 'fgm': 'BA', 'fc': 'BC',
            'filmT': 'BF', 'metT': 'BL', 'nivad': 'BN', 'thread': 'BO', 'patta': None, 'liner': 'BP', 'linerWt': 'BQ',
        },
    ]

    boms = []
    seen_skus = set()

    for cfg in sheet_configs:
        rows = wip_sheets[cfg['sheet']]
        for ri in sorted(rows):
            if ri < cfg['startRow']:
                continue
            r = rows[ri]
            name = clean_str(r.get(cfg['name'], (None,))[0])
            if not name or name.upper() in ('VARIENT', 'KG', 'TOTAL WIP+RDY'):
                continue
            w_mm = to_float(r.get(cfg['wMm'], (None,))[0], 0.0)
            h_mm = to_float(r.get(cfg['hMm'], (None,))[0], 0.0)
            ord_check = max(0, to_int(r.get(cfg['ord'], (None,))[0], 0))
            if (w_mm <= 0 or h_mm <= 0) and ord_check <= 0:
                continue

            party_name = (
                clean_str(r.get(cfg['party'], (None,))[0]).upper()
                if cfg['party'] else cfg['defaultParty']
            ) or cfg['defaultParty']
            display_name = name if cfg['brandGroup'] != 'MISC' else f"{party_name} - {name}"

            l1 = to_float(r.get(cfg['l1'], (None,))[0], 0.0)
            ink = to_float(r.get(cfg['ink'], (None,))[0], 0.0)
            adh1 = to_float(r.get(cfg['adh1'], (None,))[0], 0.0)
            l2 = to_float(r.get(cfg['l2'], (None,))[0], 0.0)
            adh2 = to_float(r.get(cfg['adh2'], (None,))[0], 0.0)
            l3 = to_float(r.get(cfg['l3'], (None,))[0], 0.0)
            coil = max(1.0, to_float(r.get(cfg['coil'], (None,))[0], 1.0))

            fab_w = to_float(r.get(cfg['fw'], (None,))[0], 0.0)
            fab_h = to_float(r.get(cfg['fh'], (None,))[0], 0.0)
            if fab_h <= 0 and h_mm > 0:
                fab_h = round(h_mm / 25.4, 2)
            fab_d = to_float(r.get(cfg['fd'], (None,))[0], 0.0)
            fab_m = to_float(r.get(cfg['fm'], (None,))[0], 10.0)
            fab_gm = to_float(r.get(cfg['fgm'], (None,))[0], 0.0)
            fab_color = clean_str(r.get(cfg['fc'], (None,))[0]) or None

            uf_sku = bag_row_to_uf_sku.get((cfg['sheet'], ri))
            if not uf_sku:
                uf_sku = fallback_match_fabric(spec_lookup, fab_w, fab_gm, fab_color)

            # Determine FG Category
            upper_nm = display_name.upper()
            if l1 > 0:
                cat_code = 'FILM_BAGS'
            elif 'KRAFT' in upper_nm or 'PAPER' in upper_nm:
                cat_code = 'KP_LAM_BAGS'
            else:
                cat_code = 'UNLAM_BAGS'

            slug = re.sub(r'[^A-Z0-9]+', '_', display_name.upper()).strip('_')[:44]
            sku_code = f"FG-{cfg['brandGroup'][:3]}-{ri}-{slug}"
            if sku_code in seen_skus:
                sku_code = f"{sku_code[:65]}_{ri}"
            seen_skus.add(sku_code)

            buyer_code = clean_str(r.get(cfg['code'], (None,))[0]) if cfg['code'] else ''
            # clean float scientific formatting on Daawat codes like 1.20000305E9
            if buyer_code and 'E' in buyer_code.upper():
                try:
                    buyer_code = str(int(float(buyer_code)))
                except Exception:
                    pass

            ord_bal = max(0, to_int(r.get(cfg['ord'], (None,))[0], 0))
            pnt_kg = round(max(0.0, to_float(r.get(cfg['pnt'], (None,))[0], 0.0)), 3)
            met_kg = round(max(0.0, to_float(r.get(cfg['met'], (None,))[0], 0.0)), 3)
            lam_mtr = round(max(0.0, to_float(r.get(cfg['lam'], (None,))[0], 0.0)), 2)
            cs_pcs = max(0, to_int(r.get(cfg['cs'], (None,))[0], 0))
            pb_pcs = max(0, to_int(r.get(cfg['pb'], (None,))[0], 0))
            rdy_pcs = max(0, to_int(r.get(cfg['rdy'], (None,))[0], 0))

            boms.append({
                'categoryCode': cat_code,
                'skuCode': sku_code,
                'displayName': display_name,
                'brandGroup': cfg['brandGroup'],
                'partyName': party_name,
                'serialNo': to_int(r.get(cfg['serial'], (None,))[0], ri) if cfg['serial'] else ri,
                'buyerItemCode': buyer_code or None,
                'bagWeightKg': round(to_float(r.get(cfg['wtKg'], (None,))[0], 0.0), 2),
                'widthMm': round(w_mm, 2),
                'heightMm': round(h_mm, 2),
                'coil': round(coil, 2),
                'filmType': normalize_film_type(r.get(cfg['filmT'], (None,))[0], l1),
                'metalType': normalize_metal_type(r.get(cfg['metT'], (None,))[0], l2),
                'layer1Gsm': round(l1, 3),
                'inkGsm': round(ink, 3),
                'adh1Gsm': round(adh1, 3),
                'layer2Gsm': round(l2, 3),
                'adh2Gsm': round(adh2, 3),
                'layer3Gsm': round(l3, 3),
                'unlamFabricSku': uf_sku,
                'fabWidthInch': round(fab_w, 2),
                'fabHeightInch': round(fab_h, 2),
                'fabDenier': round(fab_d, 2),
                'fabMesh': round(fab_m, 2),
                'fabColor': fab_color,
                'nivadSpec': clean_str(r.get(cfg['nivad'], (None,))[0]) or None,
                'threadColor': clean_str(r.get(cfg['thread'], (None,))[0]) or None,
                'pattaColor': clean_str(r.get(cfg['patta'], (None,))[0]) if cfg['patta'] else None,
                'linerSize': clean_str(r.get(cfg['liner'], (None,))[0]) or None,
                'linerWeightGms': round(to_float(r.get(cfg['linerWt'], (None,))[0], 0.0), 2) if cfg['linerWt'] else 0.0,
                'wipPntKg': pnt_kg,
                'wipMetPetKg': met_kg,
                'wipLamMtr': lam_mtr,
                'wipCsPcs': cs_pcs,
                'wipPbPcs': pb_pcs,
                'readyFgPcs': rdy_pcs,
                'excelOrderBalPcs': ord_bal,
            })

    return boms


def extract_bopp_schedules(bopp_sheets, bag_boms):
    s1 = bopp_sheets['Sheet1']
    # Build fuzzy lookup by normalized job name
    bom_by_name = {}
    for b in bag_boms:
        key = re.sub(r'[^A-Z0-9]+', '', b['displayName'].upper())
        bom_by_name[key] = b['skuCode']

    entries = []
    for ri in sorted(s1):
        if ri < 2 or ri > 54:
            continue
        r = s1[ri]
        job_name = clean_str(r.get('E', (None,))[0])
        if not job_name:
            continue
        film_size = to_float(r.get('F', (None,))[0], 0.0)
        circum = to_float(r.get('G', (None,))[0], 0.0)
        num_bags = to_int(r.get('I', (None,))[0], 0)
        if num_bags <= 0:
            continue
        norm_job = re.sub(r'[^A-Z0-9]+', '', job_name.upper())
        matched_sku = bom_by_name.get(norm_job)
        if not matched_sku:
            for k, sku in bom_by_name.items():
                if norm_job[:14] and norm_job[:14] in k:
                    matched_sku = sku
                    break

        entries.append({
            'serialNo': to_int(r.get('C', (None,))[0], ri),
            'orderDate': excel_serial_to_iso(r.get('A', (None,))[0]),
            'bagSkuCode': matched_sku,
            'jobName': job_name,
            'marketingRemark': clean_str(r.get('D', (None,))[0]) or None,
            'filmSizeMm': round(film_size if film_size > 0 else 810.0, 2),
            'circumMm': round(circum if circum > 0 else 560.0, 2),
            'filmSpec': clean_str(r.get('H', (None,))[0]) or '15 MATT',
            'numBags': num_bags,
            'extraThanOrder': max(0, to_int(r.get('M', (None,))[0], 0)),
            'bufferPercent': 5.0,
            'cylReady': clean_str(r.get('N', (None,))[0]).upper() != 'NO',
            'pressureOk': clean_str(r.get('O', (None,))[0]).upper() != 'NO',
            'inkType': clean_str(r.get('P', (None,))[0]) or 'EXT',
            'priority': to_int(r.get('C', (None,))[0], 50) or 50,
            'readyStatus': clean_str(r.get('S', (None,))[0]) or None,
        })
    return entries


def main():
    fc_sheets = read_workbook_sheets(FABRIC_PATH)
    wip_sheets = read_workbook_sheets(NEW_WIP_PATH)
    bopp_sheets = read_workbook_sheets(BOPP_PATH)

    fabric_specs, fc_row_to_sku, spec_lookup = extract_fabric_consolidate(fc_sheets)
    bag_row_to_uf_sku = trace_fabric_summary_links(wip_sheets, fc_row_to_sku)
    bag_boms = extract_bag_boms(wip_sheets, bag_row_to_uf_sku, spec_lookup)
    bopp_schedules = extract_bopp_schedules(bopp_sheets, bag_boms)

    matched_fab = sum(1 for b in bag_boms if b['unlamFabricSku'])
    active_orders = [b for b in bag_boms if b['excelOrderBalPcs'] > 0]
    with_wip = sum(1 for b in bag_boms if (b['wipPntKg'] + b['wipMetPetKg'] + b['wipLamMtr'] + b['wipCsPcs'] + b['wipPbPcs'] + b['readyFgPcs']) > 0)

    payload = {
        'fabricSpecs': fabric_specs,
        'bagBoms': bag_boms,
        'boppSchedules': bopp_schedules,
        'summary': {
            'fabricSpecsCount': len(fabric_specs),
            'bagBomsCount': len(bag_boms),
            'matchedToUnlamFabricCount': matched_fab,
            'activeOrderRowsCount': len(active_orders),
            'totalActiveOrderPcs': sum(b['excelOrderBalPcs'] for b in active_orders),
            'rowsWithWipOrReady': with_wip,
            'boppSchedulesCount': len(bopp_schedules),
        },
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2)
    print('WIP/FG Seed JSON generated:', payload['summary'])


if __name__ == '__main__':
    main()
