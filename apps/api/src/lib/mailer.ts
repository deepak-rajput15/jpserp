import nodemailer from 'nodemailer';
import { DEPARTMENT_LABELS, type DepartmentCode } from '@jps/shared';
import { formatInrAscii, type PoPdfCompanyProfile, type PoPdfData, computePoPdfTotals } from './poPdf.js';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

export function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) return null;

  const port = Number(process.env.SMTP_PORT || 587) || 587;
  const secureRaw = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureRaw === 'true' ? true : secureRaw === 'false' ? false : port === 465;
  const fromEmail = process.env.SMTP_FROM?.trim() || user;
  const fromName = process.env.SMTP_FROM_NAME?.trim() || 'JPS Packaging Procurement';

  return { host, port, secure, user, pass, fromEmail, fromName };
}

export function getMailStatus() {
  const cfg = getSmtpConfig();
  return {
    smtpConfigured: Boolean(cfg),
    fromAddress: cfg?.fromEmail || null,
    fromName: cfg?.fromName || null,
    host: cfg?.host || null,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SendPoEmailInput {
  to: string;
  cc?: string[];
  subject?: string;
  message?: string;
  replyTo?: string | null;
  po: PoPdfData;
  company: PoPdfCompanyProfile;
  pdfBuffer: Buffer;
  pdfFilename: string;
  includeRates: boolean;
}

export async function sendPurchaseOrderEmail(
  input: SendPoEmailInput
): Promise<{ messageId: string; accepted: string[] }> {
  const cfg = getSmtpConfig();
  if (!cfg) {
    const err = new Error(
      'SMTP email server is not configured on the backend yet. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in apps/api/.env.'
    ) as Error & { code?: string };
    err.code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });

  const buyerName = input.company.legalName || 'JPS Packaging Pvt. Ltd.';
  const poDateStr =
    typeof input.po.poDate === 'string'
      ? input.po.poDate.slice(0, 10).split('-').reverse().join('-')
      : input.po.poDate.toISOString().slice(0, 10).split('-').reverse().join('-');
  const dueStr = input.po.expectedDeliveryDate
    ? (typeof input.po.expectedDeliveryDate === 'string'
        ? input.po.expectedDeliveryDate.slice(0, 10)
        : input.po.expectedDeliveryDate.toISOString().slice(0, 10)
      )
        .split('-')
        .reverse()
        .join('-')
    : 'As Scheduled';
  const deptLabel = DEPARTMENT_LABELS[input.po.concernedDepartment as DepartmentCode] || input.po.concernedDepartment;
  const totals = computePoPdfTotals(input.po, input.includeRates);

  const subject =
    input.subject?.trim() || `Purchase Order ${input.po.poNumber} from ${buyerName}`;

  const itemLinesText = input.po.items
    .map((it) => {
      const name = it.descriptionOverride || it.item.displayName;
      const qty = `${Number(it.orderedQty)} ${it.uom}`;
      const ratePart =
        input.includeRates && it.pricingMode !== 'BLANK' && it.unitPrice != null && it.unitPrice !== ''
          ? ` @ Rs. ${formatInrAscii(Number(it.unitPrice))}`
          : '';
      return `${it.sNo}. ${name} — ${qty}${ratePart}`;
    })
    .join('\n');

  const textBody = [
    `Dear ${input.po.supplierContactName || input.po.supplier.name},`,
    '',
    input.message?.trim() ||
      `Please find attached Purchase Order ${input.po.poNumber} (${poDateStr}) from ${buyerName}.`,
    '',
    `PO Number: ${input.po.poNumber}`,
    `PO Date: ${poDateStr}`,
    `Department: ${deptLabel}`,
    `Expected Delivery: ${dueStr}`,
    `Payment Terms: ${input.po.paymentTerms || 'As per agreement'}`,
    `Freight Terms: ${input.po.freightTerms || 'As per agreement'}`,
    input.includeRates && totals.grandTotal > 0 ? `Grand Total: Rs. ${formatInrAscii(totals.grandTotal)}` : null,
    '',
    'Line Items:',
    itemLinesText,
    '',
    `Please confirm order acceptance and delivery schedule. Mention PO No. ${input.po.poNumber} on your Invoice / E-Way Bill.`,
    '',
    `Regards,`,
    `${input.po.queryContactName || buyerName}`,
    input.po.queryContactPhone ? `Contact: ${input.po.queryContactPhone}` : null,
    input.company.email ? `Email: ${input.company.email}` : null,
  ]
    .filter((l) => l !== null)
    .join('\n');

  const itemsHtmlRows = input.po.items
    .map((it) => {
      const name = escapeHtml(it.descriptionOverride || it.item.displayName);
      const qty = `${Number(it.orderedQty)} ${escapeHtml(it.uom)}`;
      const rateHtml =
        input.includeRates && it.pricingMode !== 'BLANK' && it.unitPrice != null && it.unitPrice !== ''
          ? `Rs. ${formatInrAscii(Number(it.unitPrice))}`
          : it.pricingMode === 'LAST_PURCHASE' && !input.includeRates
            ? '—'
            : '';
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;">${it.sNo}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${name}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${qty}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${rateHtml}</td>
        </tr>
      `;
    })
    .join('');

  const customNoteHtml = input.message?.trim()
    ? `<div style="margin:12px 0;padding:12px 14px;background:#f8fafc;border-left:4px solid #4f46e5;border-radius:6px;color:#334155;font-size:13px;line-height:1.5;white-space:pre-line;">${escapeHtml(input.message.trim())}</div>`
    : `<p style="margin:0 0 12px;color:#334155;font-size:14px;line-height:1.5;">Please find attached Purchase Order <strong>${escapeHtml(input.po.poNumber)}</strong> dated <strong>${poDateStr}</strong> from <strong>${escapeHtml(buyerName)}</strong>.</p>`;

  const htmlBody = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:680px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#ffffff;">
      <div style="background:#0f172a;color:#ffffff;padding:18px 22px;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;font-weight:700;">Purchase Order Dispatch</div>
        <div style="font-size:20px;font-weight:800;margin-top:4px;">${escapeHtml(buyerName)}</div>
        <div style="font-size:13px;color:#cbd5e1;margin-top:2px;">PO No: <strong>${escapeHtml(input.po.poNumber)}</strong> &bull; Date: ${poDateStr}</div>
      </div>
      <div style="padding:20px 22px;">
        <p style="margin:0 0 10px;color:#0f172a;font-size:14px;">Dear <strong>${escapeHtml(input.po.supplierContactName || input.po.supplier.name)}</strong>,</p>
        ${customNoteHtml}
        <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;border:1px solid #e2e8f0;">
          <thead>
            <tr style="background:#f1f5f9;color:#334155;font-size:11px;text-transform:uppercase;">
              <th style="padding:8px 10px;text-align:center;width:48px;">S.No</th>
              <th style="padding:8px 10px;text-align:left;">Material Description</th>
              <th style="padding:8px 10px;text-align:right;">Qty</th>
              <th style="padding:8px 10px;text-align:right;">Rate</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtmlRows}
          </tbody>
        </table>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;font-size:12.5px;color:#334155;line-height:1.6;">
          <div><strong>Supplier:</strong> ${escapeHtml(input.po.supplier.name)} (${escapeHtml(input.po.supplier.partyCode)})</div>
          <div><strong>Expected Delivery:</strong> ${dueStr} &bull; <strong>Dept:</strong> ${escapeHtml(deptLabel)}</div>
          <div><strong>Payment Terms:</strong> ${escapeHtml(input.po.paymentTerms || 'As per agreement')}</div>
          <div><strong>Freight Terms:</strong> ${escapeHtml(input.po.freightTerms || 'As per agreement')}</div>
          ${input.includeRates && totals.grandTotal > 0 ? `<div><strong>Grand Total (incl. GST):</strong> <span style="color:#0f172a;font-weight:700;">Rs. ${formatInrAscii(totals.grandTotal)}</span></div>` : ''}
        </div>
        <p style="margin:14px 0 0;font-size:12.5px;color:#475569;">
          The official Purchase Order PDF (<strong>${escapeHtml(input.pdfFilename)}</strong>) is attached with this email. Kindly acknowledge receipt and mention <strong>${escapeHtml(input.po.poNumber)}</strong> on your Tax Invoice &amp; E-Way Bill.
        </p>
      </div>
      <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:12px 22px;font-size:11.5px;color:#64748b;">
        Sent via <strong>${escapeHtml(buyerName)}</strong> &bull; Query Contact: ${escapeHtml(input.po.queryContactName || 'Purchase Desk')}${input.po.queryContactPhone ? ` (${escapeHtml(input.po.queryContactPhone)})` : ''}
      </div>
    </div>
  `;

  const info = await transporter.sendMail({
    from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
    to: input.to,
    cc: input.cc && input.cc.length > 0 ? input.cc : undefined,
    replyTo: input.replyTo || input.company.email || undefined,
    subject,
    text: textBody,
    html: htmlBody,
    attachments: [
      {
        filename: input.pdfFilename,
        content: input.pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  });

  return {
    messageId: info.messageId,
    accepted: Array.isArray(info.accepted) ? info.accepted.map(String) : [input.to],
  };
}
