import PDFDocument from 'pdfkit';
import { DEPARTMENT_LABELS, type DepartmentCode } from '@jps/shared';

type DecimalLike = number | string | { toString(): string } | null | undefined;

export interface PoPdfCompanyProfile {
  legalName: string;
  tradeName?: string | null;
  addressLine: string;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  gstin?: string | null;
  pan?: string | null;
  phone?: string | null;
  email?: string | null;
  shipToName?: string | null;
  shipToAddress?: string | null;
  defaultPoTerms?: string | null;
}

export interface PoPdfData {
  poNumber: string;
  poDate: Date | string;
  expectedDeliveryDate?: Date | string | null;
  concernedDepartment: DepartmentCode | string;
  status: string;
  gstType: string;
  freightCharges: DecimalLike;
  paymentTerms?: string | null;
  freightTerms?: string | null;
  deliveryAddress?: string | null;
  referenceNo?: string | null;
  termsAndConditions?: string | null;
  queryContactName?: string | null;
  queryContactPhone?: string | null;
  remarks?: string | null;
  supplierContactName?: string | null;
  supplierPhone?: string | null;
  supplierEmail?: string | null;
  supplierGstin?: string | null;
  supplierAddress?: string | null;
  supplier: {
    name: string;
    partyCode: string;
    email?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    gstin?: string | null;
    contacts?: Array<{ name: string; phone: string; email?: string | null }>;
  };
  requestedBy?: { name: string } | null;
  approvedBy?: { name: string } | null;
  sentBy?: { name: string } | null;
  items: Array<{
    sNo: number;
    descriptionOverride?: string | null;
    hsnCode?: string | null;
    pricingMode: string;
    unitPrice?: DecimalLike;
    gstRate?: DecimalLike;
    orderedQty: DecimalLike;
    uom: string;
    tolerance?: string | null;
    item: { displayName: string };
  }>;
  receipts?: Array<{
    invoiceDetail: string;
    qtyReceived: DecimalLike;
    qtyPendingAfter: DecimalLike;
    remark?: string | null;
    poItem?: {
      descriptionOverride?: string | null;
      item: { displayName: string };
    };
  }>;
}

const STATUS_LABELS: Record<string, string> = {
  PENDING_APPROVAL: 'Pending Approval',
  APPROVED_TO_SEND: 'Ready to Send',
  RELEASED: 'Released',
  PARTIAL_RECEIVED: 'Partial Recd',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

function toNum(v: DecimalLike): number {
  if (v == null || v === '') return 0;
  const n = Number(typeof v === 'object' ? v.toString() : v);
  return Number.isFinite(n) ? n : 0;
}

export function formatInrAscii(val: number): string {
  return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function amountInWordsInr(num: number): string {
  const rounded = Math.round(num);
  if (rounded <= 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n: number) =>
    n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  const threeDigits = (n: number) =>
    n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${twoDigits(n % 100)}` : ''}` : twoDigits(n);

  const parts: string[] = [];
  const crore = Math.floor(rounded / 10000000);
  const lakh = Math.floor((rounded % 10000000) / 100000);
  const thousand = Math.floor((rounded % 100000) / 1000);
  const rest = rounded % 1000;
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return `INR ${parts.join(' ')} Only`;
}

export function computePoPdfTotals(po: PoPdfData, includeRates: boolean) {
  let taxableSubtotal = 0;
  let totalGst = 0;
  let hasOpenRate = false;

  for (const it of po.items) {
    if (!includeRates || it.pricingMode === 'BLANK' || it.unitPrice == null || it.unitPrice === '') {
      if (it.pricingMode === 'BLANK' || it.unitPrice == null || it.unitPrice === '') {
        hasOpenRate = true;
      }
      continue;
    }
    const rate = toNum(it.unitPrice);
    const qty = toNum(it.orderedQty);
    const gst = toNum(it.gstRate ?? 18);
    const sub = rate * qty;
    taxableSubtotal += sub;
    totalGst += (sub * gst) / 100;
  }

  const freight = includeRates ? toNum(po.freightCharges) : 0;
  const grandTotal = taxableSubtotal + totalGst + freight;
  return { taxableSubtotal, totalGst, freight, grandTotal, hasOpenRate };
}

function fmtDateDmy(d: Date | string | null | undefined, fallback = '—'): string {
  if (!d) return fallback;
  const iso = typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fallback;
  return iso.split('-').reverse().join('.');
}

function formatAddr(parts: {
  line?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
}): string {
  const base = [parts.line, parts.city, parts.state]
    .filter((x): x is string => Boolean(x && x.trim()))
    .join(', ');
  if (parts.pincode && parts.pincode.trim()) {
    return base ? `${base} - ${parts.pincode.trim()}` : `PIN: ${parts.pincode.trim()}`;
  }
  return base;
}

export function sanitizePoFilename(poNumber: string): string {
  const clean = poNumber.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'PO';
  return `PO-${clean}.pdf`;
}

/**
 * Generates an official A4 Purchase Order PDF buffer cleanly using PDFKit.
 */
export async function generatePurchaseOrderPdf(
  po: PoPdfData,
  company: PoPdfCompanyProfile,
  options: { includeRates: boolean }
): Promise<{
  buffer: Buffer;
  filename: string;
  totals: ReturnType<typeof computePoPdfTotals>;
}> {
  const totals = computePoPdfTotals(po, options.includeRates);
  const filename = sanitizePoFilename(po.poNumber);

  const buyerName = company.legalName || 'JPS Packaging Pvt. Ltd.';
  const buyerAddr = formatAddr({
    line: company.addressLine,
    city: company.city,
    state: company.state,
    pincode: company.pincode,
  });
  const shipToAddr = po.deliveryAddress || company.shipToAddress || buyerAddr;
  const supplierAddr =
    po.supplierAddress ||
    formatAddr({
      line: po.supplier.address,
      city: po.supplier.city,
      state: po.supplier.state,
      pincode: po.supplier.pincode,
    });
  const supplierPhone = po.supplierPhone || po.supplier.contacts?.[0]?.phone || '';
  const supplierEmail = po.supplierEmail || po.supplier.email || po.supplier.contacts?.[0]?.email || '';
  const supplierGstin = po.supplierGstin || po.supplier.gstin || '';
  const deptLabel = DEPARTMENT_LABELS[po.concernedDepartment as DepartmentCode] || po.concernedDepartment;

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 28,
      info: {
        Title: `Purchase Order ${po.poNumber}`,
        Author: buyerName,
        Subject: `Purchase Order for ${po.supplier.name}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 28;
    const width = doc.page.width - left * 2; // ~539.28pt
    const pageBottom = doc.page.height - 32;
    let y = 28;

    const ensureSpace = (needed: number) => {
      if (y + needed > pageBottom) {
        doc.addPage();
        y = 28;
        return true;
      }
      return false;
    };

    // 1. TOP BUYER LETTERHEAD BAND
    const buyerMetaParts = [
      company.gstin ? `GSTIN: ${company.gstin}` : null,
      company.pan ? `PAN: ${company.pan}` : null,
      company.phone ? `Ph: ${company.phone}` : null,
      company.email ? `Email: ${company.email}` : null,
    ]
      .filter(Boolean)
      .join('   |   ');

    const buyerTextW = width - 165;
    doc.font('Helvetica-Bold').fontSize(12);
    const nameH = doc.heightOfString(buyerName.toUpperCase(), { width: buyerTextW });
    doc.font('Helvetica').fontSize(8);
    const tradeH = company.tradeName ? doc.heightOfString(company.tradeName, { width: buyerTextW }) + 2 : 0;
    const addrH = buyerAddr ? doc.heightOfString(buyerAddr, { width: buyerTextW }) + 2 : 0;
    const metaH = buyerMetaParts ? doc.heightOfString(buyerMetaParts, { width: buyerTextW }) + 2 : 0;
    const headerH = Math.max(58, 18 + nameH + tradeH + addrH + metaH + 10);

    doc.rect(left, y, width, headerH).fillAndStroke('#F8FAFC', '#0F172A');
    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text('ISSUED BY (BUYER)', left + 8, y + 6);
    let hy = y + 16;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text(buyerName.toUpperCase(), left + 8, hy, {
      width: buyerTextW,
    });
    hy += nameH + 2;
    if (company.tradeName) {
      doc.fillColor('#334155').font('Helvetica').fontSize(8).text(company.tradeName, left + 8, hy, {
        width: buyerTextW,
      });
      hy += tradeH;
    }
    if (buyerAddr) {
      doc.fillColor('#334155').font('Helvetica').fontSize(8).text(buyerAddr, left + 8, hy, {
        width: buyerTextW,
      });
      hy += addrH;
    }
    if (buyerMetaParts) {
      doc.fillColor('#0F172A').font('Helvetica').fontSize(7.5).text(buyerMetaParts, left + 8, hy, {
        width: buyerTextW,
      });
    }

    const titleBoxW = 142;
    const titleBoxX = left + width - titleBoxW - 10;
    doc.rect(titleBoxX, y + 8, titleBoxW, 24).fillAndStroke('#FFFFFF', '#0F172A');
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('PURCHASE ORDER', titleBoxX, y + 15, { width: titleBoxW, align: 'center' });
    doc
      .fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(`STATUS: ${(STATUS_LABELS[po.status] || po.status).toUpperCase()}`, titleBoxX, y + 36, {
        width: titleBoxW,
        align: 'center',
      });

    y += headerH;

    // 2. SUPPLIER (TO) & PO METADATA SPLIT ROW
    const halfW = width / 2;
    const supNameLine = `${po.supplier.name} (${po.supplier.partyCode})`;
    const contactLine = `Contact: ${po.supplierContactName || '-'}${supplierPhone ? ` | Ph: ${supplierPhone}` : ''}`;

    doc.font('Helvetica-Bold').fontSize(9.5);
    const supNameH = doc.heightOfString(supNameLine, { width: halfW - 16 });
    doc.font('Helvetica').fontSize(8);
    const supAddrH = supplierAddr ? doc.heightOfString(supplierAddr, { width: halfW - 16 }) + 2 : 0;
    const supGstinH = supplierGstin ? 12 : 0;
    const supContactH = doc.heightOfString(contactLine, { width: halfW - 16 }) + 2;
    const supEmailH = supplierEmail ? 12 : 0;
    const leftColH = 20 + supNameH + supAddrH + supGstinH + supContactH + supEmailH + 8;

    const metaPairs: Array<[string, string]> = [
      ['PO NO:', po.poNumber],
      ['PO DATE:', fmtDateDmy(po.poDate)],
      ['DEPT:', deptLabel],
      ['DELIVERY DUE:', fmtDateDmy(po.expectedDeliveryDate, 'As Scheduled')],
      ['REF / QUOTE:', po.referenceNo || '-'],
      ['TAX MODE:', po.gstType === 'INTER' ? 'IGST (Inter-State)' : 'CGST + SGST (Intra)'],
      ['PAYMENT TERMS:', po.paymentTerms || 'As per agreement'],
      ['FREIGHT TERMS:', po.freightTerms || 'As per agreement'],
    ];
    let rightColH = 12;
    doc.font('Helvetica').fontSize(8);
    for (const [k, v] of metaPairs) {
      rightColH += Math.max(12, doc.heightOfString(`${k} ${v}`, { width: halfW - 16 }) + 3);
    }

    const row1H = Math.max(leftColH, rightColH);
    doc.rect(left, y, width, row1H).stroke('#0F172A');
    doc.moveTo(left + halfW, y).lineTo(left + halfW, y + row1H).stroke('#0F172A');

    let sy = y + 7;
    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text('TO - SUPPLIER / VENDOR', left + 8, sy);
    sy += 11;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(supNameLine, left + 8, sy, { width: halfW - 16 });
    sy += supNameH + 2;
    doc.font('Helvetica').fontSize(8).fillColor('#334155');
    if (supplierAddr) {
      doc.text(supplierAddr, left + 8, sy, { width: halfW - 16 });
      sy += supAddrH;
    }
    if (supplierGstin) {
      doc.fillColor('#0F172A').text(`GSTIN: ${supplierGstin}`, left + 8, sy, { width: halfW - 16 });
      sy += 12;
    }
    doc.fillColor('#0F172A').text(contactLine, left + 8, sy, { width: halfW - 16 });
    sy += supContactH;
    if (supplierEmail) {
      doc.fillColor('#1D4ED8').text(`Email: ${supplierEmail}`, left + 8, sy, { width: halfW - 16 });
    }

    let my = y + 7;
    for (const [k, v] of metaPairs) {
      const lineStr = `${k} ${v}`;
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(k, left + halfW + 8, my, { width: halfW - 16, continued: true });
      doc.font('Helvetica').text(` ${v}`);
      my += Math.max(12, doc.heightOfString(lineStr, { width: halfW - 16 }) + 3);
    }

    y += row1H;

    // 3. BILL TO / SHIP TO ROW
    const shipToName = company.shipToName || buyerName;
    const recvLine = `Receiving Contact: ${po.queryContactName || 'Store'}${po.queryContactPhone ? ` (${po.queryContactPhone})` : ''}`;

    doc.font('Helvetica').fontSize(7.8);
    const billH = 22 + doc.heightOfString(buyerAddr || '-', { width: halfW - 16 }) + (company.gstin ? 12 : 0) + 12;
    const shipH =
      22 +
      doc.heightOfString(shipToAddr || '-', { width: halfW - 16 }) +
      doc.heightOfString(recvLine, { width: halfW - 16 }) +
      12;
    const row2H = Math.max(billH, shipH);

    doc.rect(left, y, width, row2H).fillAndStroke('#F8FAFC', '#0F172A');
    doc.moveTo(left + halfW, y).lineTo(left + halfW, y + row2H).stroke('#0F172A');

    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text('BILL TO (BUYER)', left + 8, y + 6);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(buyerName, left + 8, y + 16, { width: halfW - 16 });
    doc.font('Helvetica').fontSize(7.8).fillColor('#334155').text(buyerAddr || '-', left + 8, y + 27, { width: halfW - 16 });
    if (company.gstin) {
      const gstY = y + 29 + doc.heightOfString(buyerAddr || '-', { width: halfW - 16 });
      doc.fillColor('#0F172A').text(`GSTIN: ${company.gstin}`, left + 8, gstY, { width: halfW - 16 });
    }

    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text('SHIP TO (DELIVERY DESTINATION)', left + halfW + 8, y + 6);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(shipToName, left + halfW + 8, y + 16, { width: halfW - 16 });
    const shipAddrY = y + 27;
    doc.font('Helvetica').fontSize(7.8).fillColor('#334155').text(shipToAddr || '-', left + halfW + 8, shipAddrY, { width: halfW - 16 });
    doc
      .fillColor('#0F172A')
      .text(recvLine, left + halfW + 8, shipAddrY + doc.heightOfString(shipToAddr || '-', { width: halfW - 16 }) + 2, {
        width: halfW - 16,
      });

    y += row2H + 6;

    // 4. LINE ITEMS TABLE
    const cols = [
      { key: 'sno', label: 'S.No', w: 26, align: 'center' as const },
      { key: 'desc', label: 'Material Description', w: 170, align: 'left' as const },
      { key: 'hsn', label: 'HSN', w: 46, align: 'center' as const },
      { key: 'qty', label: 'Qty.', w: 56, align: 'center' as const },
      { key: 'rate', label: 'Rate (Rs.)', w: 52, align: 'right' as const },
      { key: 'taxable', label: 'Taxable', w: 62, align: 'right' as const },
      { key: 'gst', label: 'GST %', w: 34, align: 'center' as const },
      { key: 'total', label: 'Total (Rs.)', w: 62, align: 'right' as const },
      { key: 'tol', label: 'Tol.', w: width - 508, align: 'center' as const },
    ];

    const drawTableHeader = () => {
      const thH = 20;
      doc.rect(left, y, width, thH).fillAndStroke('#F1F5F9', '#0F172A');
      let cx = left;
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(7.5);
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        doc.text(c.label, cx + 3, y + 6, { width: c.w - 6, align: c.align });
        if (i < cols.length - 1) {
          doc.moveTo(cx + c.w, y).lineTo(cx + c.w, y + thH).stroke('#0F172A');
        }
        cx += c.w;
      }
      y += thH;
    };

    drawTableHeader();

    for (const it of po.items) {
      const desc = it.descriptionOverride || it.item.displayName;
      const isBlank = it.pricingMode === 'BLANK';
      const hasRate = !isBlank && it.unitPrice != null && it.unitPrice !== '' && options.includeRates;
      const rateNum = hasRate ? toNum(it.unitPrice) : 0;
      const qtyNum = toNum(it.orderedQty);
      const gstPct = toNum(it.gstRate ?? 18);
      const taxable = hasRate ? rateNum * qtyNum : null;
      const lineTotal = taxable != null ? taxable * (1 + gstPct / 100) : null;

      doc.font('Helvetica').fontSize(8);
      const descH = doc.heightOfString(desc, { width: cols[1].w - 6 });
      const rowH = Math.max(18, descH + 8);

      if (ensureSpace(rowH + 10)) {
        drawTableHeader();
      }

      doc.rect(left, y, width, rowH).stroke('#0F172A');
      const cells = [
        String(it.sNo),
        desc,
        it.hsnCode || '-',
        `${qtyNum} ${it.uom}`,
        isBlank ? '' : hasRate ? formatInrAscii(rateNum) : it.pricingMode === 'LAST_PURCHASE' ? 'Last Pur.' : '',
        taxable != null ? formatInrAscii(taxable) : '',
        `${gstPct}%`,
        lineTotal != null ? formatInrAscii(lineTotal) : '',
        it.tolerance || '',
      ];

      let cx = left;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        if (i === 3) {
          doc.rect(cx, y, c.w, rowH).fill('#FEF9C3');
        }
        doc
          .fillColor('#0F172A')
          .font(i === 1 || i === 3 || i === 7 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(7.6)
          .text(cells[i], cx + 3, y + 4, { width: c.w - 6, align: c.align });
        if (i < cols.length - 1) {
          doc.moveTo(cx + c.w, y).lineTo(cx + c.w, y + rowH).stroke('#0F172A');
        }
        cx += c.w;
      }
      y += rowH;
    }

    // 5. GST TOTALS + TERMS FOOTER
    const termsText =
      po.termsAndConditions ||
      company.defaultPoTerms ||
      '1. Mention PO No. on all Invoices & E-Way Bills.\n2. Supply strictly as per approved PO specifications.';
    const leftFooterW = Math.round(width * 0.58);
    const rightFooterW = width - leftFooterW;

    doc.font('Helvetica').fontSize(7.5);
    const wordsText = options.includeRates && totals.grandTotal > 0 ? amountInWordsInr(totals.grandTotal) : '';
    const wordsH = wordsText ? doc.heightOfString(`AMOUNT IN WORDS: ${wordsText}`, { width: leftFooterW - 14 }) + 5 : 0;
    const remarksH = po.remarks ? doc.heightOfString(`REMARKS: ${po.remarks}`, { width: leftFooterW - 14 }) + 5 : 0;
    const termsH = 12 + doc.heightOfString(termsText, { width: leftFooterW - 14 }) + 8;

    const summaryRows: Array<[string, string, boolean?]> = [
      [
        'Taxable Subtotal',
        options.includeRates && totals.taxableSubtotal > 0
          ? `Rs. ${formatInrAscii(totals.taxableSubtotal)}${totals.hasOpenRate ? '*' : ''}`
          : '-',
      ],
      ...(po.gstType === 'INTER'
        ? ([
            [
              'IGST Total',
              options.includeRates && totals.totalGst > 0 ? `Rs. ${formatInrAscii(totals.totalGst)}` : '-',
            ],
          ] as Array<[string, string, boolean?]>)
        : ([
            [
              'CGST',
              options.includeRates && totals.totalGst > 0 ? `Rs. ${formatInrAscii(totals.totalGst / 2)}` : '-',
            ],
            [
              'SGST',
              options.includeRates && totals.totalGst > 0 ? `Rs. ${formatInrAscii(totals.totalGst / 2)}` : '-',
            ],
          ] as Array<[string, string, boolean?]>)),
      [
        'Freight / Forwarding',
        options.includeRates && totals.freight > 0 ? `Rs. ${formatInrAscii(totals.freight)}` : '-',
      ],
      [
        'GRAND TOTAL (INR)',
        options.includeRates && totals.grandTotal > 0 ? `Rs. ${formatInrAscii(totals.grandTotal)}` : '-',
        true,
      ],
    ];

    const rightBoxH = summaryRows.length * 18;
    const footerBoxH = Math.max(rightBoxH, wordsH + remarksH + termsH + 10);

    ensureSpace(footerBoxH + 80);
    doc.rect(left, y, width, footerBoxH).stroke('#0F172A');
    doc.moveTo(left + leftFooterW, y).lineTo(left + leftFooterW, y + footerBoxH).stroke('#0F172A');

    let fy = y + 6;
    if (wordsText) {
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('AMOUNT IN WORDS: ', left + 7, fy, { width: leftFooterW - 14, continued: true });
      doc.font('Helvetica-Oblique').text(wordsText);
      fy += wordsH;
    }
    if (po.remarks) {
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('REMARKS: ', left + 7, fy, { width: leftFooterW - 14, continued: true });
      doc.font('Helvetica').text(po.remarks);
      fy += remarksH;
    }
    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(7).text('TERMS & CONDITIONS:', left + 7, fy);
    fy += 10;
    doc.fillColor('#334155').font('Helvetica').fontSize(7.3).text(termsText, left + 7, fy, {
      width: leftFooterW - 14,
      lineGap: 1.5,
    });

    let ry = y;
    for (let i = 0; i < summaryRows.length; i++) {
      const [label, val, isBold] = summaryRows[i];
      if (isBold) {
        doc.rect(left + leftFooterW, ry, rightFooterW, 18).fill('#F1F5F9');
      }
      if (i > 0) {
        doc.moveTo(left + leftFooterW, ry).lineTo(left + width, ry).stroke('#CBD5E1');
      }
      doc
        .fillColor('#0F172A')
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(isBold ? 8.2 : 7.6)
        .text(label, left + leftFooterW + 7, ry + 5, { width: rightFooterW * 0.55 });
      doc
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .text(val, left + leftFooterW + 7, ry + 5, { width: rightFooterW - 14, align: 'right' });
      ry += 18;
    }

    y += footerBoxH + 10;

    // 6. AUTHORISATION SIGNATORIES BAR
    ensureSpace(58);
    const thirdW = width / 3;
    const sigH = 50;
    doc.rect(left, y, width, sigH).stroke('#0F172A');
    doc.moveTo(left + thirdW, y).lineTo(left + thirdW, y + sigH).stroke('#0F172A');
    doc.moveTo(left + thirdW * 2, y).lineTo(left + thirdW * 2, y + sigH).stroke('#0F172A');

    const sigCols = [
      { title: 'PREPARED / REQUESTED BY', name: po.requestedBy?.name || 'Department User' },
      { title: 'APPROVED BY', name: po.approvedBy?.name || 'Pending Approval' },
      {
        title: `FOR ${buyerName.toUpperCase()}`,
        name: po.sentBy?.name ? `${po.sentBy.name} (Released)` : 'Authorised Signatory',
      },
    ];
    sigCols.forEach((sc, idx) => {
      const sx = left + idx * thirdW;
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(6.8).text(sc.title, sx + 4, y + 6, {
        width: thirdW - 8,
        align: 'center',
      });
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(sc.name, sx + 4, y + 34, {
        width: thirdW - 8,
        align: 'center',
      });
    });

    y += sigH + 8;
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(7)
      .text(
        `In case of query please contact ${po.queryContactName || 'Store / Purchase Desk'}${po.queryContactPhone ? ` (M: ${po.queryContactPhone})` : ''}. Generated via JPS Cloud ERP.`,
        left,
        y,
        { width, align: 'center' }
      );

    doc.end();
  });

  return { buffer, filename, totals };
}
