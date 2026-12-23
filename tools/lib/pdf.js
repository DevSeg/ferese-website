// Browser-side PDF generation for frame invoices (pdfmake).
// Layout follows the FÈRÈSÉ invoice template: logo + contact pill header,
// customer block, frames table, totals, and footer notes.

import { billableArea, rateFor, vatFor, VAT_RATE, quantityOf, PANEL_TYPES } from './pricing.js';
import { formatDate } from './invoice.js';
import { renderFramePlanSvg } from './framePlan.js';

const PDFMAKE_CDN = 'https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/pdfmake.min.js';
const PDFMAKE_FONTS_CDN = 'https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/vfs_fonts.js';
const FONT_DIR = new URL('../fonts/', import.meta.url);

const INK = '#103c3b';
const INK_DARK = '#0a2c2d';
const ORANGE = '#bd5837';
const MUTED = '#656c67';
const LINE = '#d9d6cc';
const PAPER = '#f6f5f0';

const COMPANY = {
  name: 'FÈRÈSÉ BLINDS & NETS',
  phone: '+234 814 655 2187',
  email: 'fereseblindsandnets@gmail.com',
  location: 'Abuja, Nigeria',
};

let pdfMakePromise = null;

const loadScript = (src) =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });

const toBase64 = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}`);
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const loadPdfMake = async () => {
  if (pdfMakePromise) return pdfMakePromise;
  pdfMakePromise = (async () => {
    await loadScript(PDFMAKE_CDN);
    if (!window.pdfMake) throw new Error('pdfMake failed to initialise.');
    // vfs_fonts.js registers the default Roboto family via addVirtualFileSystem.
    await loadScript(PDFMAKE_FONTS_CDN);

    const [normal, bold] = await Promise.all([
      toBase64(new URL('Roboto_Condensed-Regular.ttf', FONT_DIR)),
      toBase64(new URL('Roboto_Condensed-Bold.ttf', FONT_DIR)),
    ]);
    window.pdfMake.addVirtualFileSystem({
      'Roboto_Condensed-Regular.ttf': normal,
      'Roboto_Condensed-Bold.ttf': bold,
    });
    window.pdfMake.setFonts({
      Roboto: {
        normal: 'Roboto-Regular.ttf',
        bold: 'Roboto-Medium.ttf',
        italics: 'Roboto-Italic.ttf',
        bolditalics: 'Roboto-MediumItalic.ttf',
      },
      Condensed: {
        normal: 'Roboto_Condensed-Regular.ttf',
        bold: 'Roboto_Condensed-Bold.ttf',
        italics: 'Roboto_Condensed-Regular.ttf',
        bolditalics: 'Roboto_Condensed-Bold.ttf',
      },
    });
    return window.pdfMake;
  })().catch((err) => {
    pdfMakePromise = null;
    throw err;
  });
  return pdfMakePromise;
};

const money = (v) => {
  const n = parseFloat(v || 0);
  return '₦' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

const dims = (f) => {
  const w = Math.max(1, parseFloat(f.width) || 0);
  const h = Math.max(1, parseFloat(f.height) || 0);
  return `${w} × ${h} m`;
};

const PILL_W = 196;
const PILL_H = 42;

const headerBlock = (logoBase64) => ({
  columns: [
    logoBase64
      ? { image: 'data:image/png;base64,' + logoBase64, width: 150 }
      : { text: COMPANY.name, bold: true, fontSize: 16, color: INK },
    { width: '*', text: '' },
    {
      width: PILL_W,
      // Fixed width so the pill sits flush against the right margin.
      table: {
        widths: [PILL_W],
        body: [
          [
            {
              border: [false, false, false, false],
              margin: [0, 0, 0, 0],
              stack: [
                {
                  canvas: [{ type: 'rect', x: 0, y: 0, w: PILL_W, h: PILL_H, r: PILL_H / 2, color: INK_DARK }],
                },
                {
                  margin: [0, -PILL_H + 9, 0, 0],
                  stack: [
                    { text: COMPANY.phone, color: '#ffffff', fontSize: 9, bold: true, alignment: 'center' },
                    { text: COMPANY.email, color: '#f5b69a', fontSize: 8, margin: [0, 3, 0, 0], alignment: 'center' },
                  ],
                },
              ],
            },
          ],
        ],
      },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingLeft: () => 0,
        paddingRight: () => 0,
        paddingTop: () => 0,
        paddingBottom: () => 0,
      },
    },
  ],
  margin: [0, 0, 0, 6],
});

const sectionLabel = (text) => ({
  text: text.toUpperCase(),
  fontSize: 7.5,
  bold: true,
  color: ORANGE,
  characterSpacing: 1.2,
  margin: [0, 0, 0, 4],
});

const infoRow = (label, value) => ({
  columns: [
    { width: 78, text: label, fontSize: 8.5, color: MUTED },
    { width: '*', text: value || '—', fontSize: 8.5, color: INK, bold: true },
  ],
  margin: [0, 1.5, 0, 1.5],
});

export const buildInvoiceDocDefinition = ({ invoice, customer, frames, logoBase64 = '' }) => {
  const inst = parseFloat(invoice.installation_cost || 0);
  const trans = parseFloat(invoice.transportation_cost || 0);
  const framesTotal = parseFloat(invoice.total_amount || 0);
  const discount = parseFloat(invoice.discount_amount || 0);
  const paid = parseFloat(invoice.amount_paid || 0);
  const vat = vatFor(framesTotal);
  const grand = framesTotal + vat + inst + trans - discount;
  const balance = Math.max(0, grand - paid);

  const th = (text, extra = {}) => ({
    text,
    bold: true,
    fontSize: 7.5,
    color: '#ffffff',
    fillColor: INK,
    margin: [4, 5, 4, 5],
    ...extra,
  });

  const body = [
    [
      th('S/N', { alignment: 'center' }),
      th('Description'),
      th('Size'),
      th('Price/m²', { alignment: 'right' }),
      th('SQM', { alignment: 'right' }),
      th('Amount', { alignment: 'right' }),
    ],
  ];

  frames.forEach((f, i) => {
    const qty = parseInt(f.quantity, 10) || 1;
    const area = billableArea(f.width, f.height);
    const rate = rateFor(f.finish_type, f.frame_type);
    const amount = parseFloat(f.price || 0) * qty;
    const cell = (text, extra = {}) => ({ text: String(text ?? ''), fontSize: 8, margin: [4, 4, 4, 4], ...extra });
    body.push([
      cell(i + 1, { alignment: 'center', color: MUTED }),
      cell(f.description || `Frame ${i + 1}`, { bold: true }),
      cell(dims(f)),
      cell(money(rate), { alignment: 'right' }),
      cell(area.toFixed(2), { alignment: 'right' }),
      cell(money(amount), { alignment: 'right', bold: true }),
    ]);
  });

  const totals = [[{ text: 'Frames Total', fontSize: 9, color: MUTED }, { text: money(framesTotal), fontSize: 9, alignment: 'right' }]];
  totals.push([
    { text: `VAT (${(VAT_RATE * 100).toFixed(1)}%)`, fontSize: 9, color: MUTED },
    { text: money(vat), fontSize: 9, alignment: 'right' },
  ]);
  if (inst > 0) totals.push([{ text: 'Installation', fontSize: 9, color: MUTED }, { text: money(inst), fontSize: 9, alignment: 'right' }]);
  if (trans > 0) totals.push([{ text: 'Transportation', fontSize: 9, color: MUTED }, { text: money(trans), fontSize: 9, alignment: 'right' }]);
  if (discount > 0) totals.push([{ text: 'Discount', fontSize: 9, color: MUTED }, { text: '-' + money(discount), fontSize: 9, alignment: 'right' }]);
  totals.push([
    { text: 'GRAND TOTAL', fontSize: 10, bold: true, color: INK, fillColor: PAPER, margin: [6, 7, 6, 7] },
    { text: money(grand), fontSize: 12, bold: true, color: ORANGE, alignment: 'right', fillColor: PAPER, margin: [6, 5, 6, 5] },
  ]);
  if (paid > 0) {
    totals.push([{ text: 'Amount Paid', fontSize: 9, color: MUTED }, { text: money(paid), fontSize: 9, alignment: 'right' }]);
    totals.push([{ text: 'Balance Due', fontSize: 9, bold: true }, { text: money(balance), fontSize: 9, bold: true, alignment: 'right' }]);
  }

  const notes = invoice.notes
    ? [
        { text: 'Notes', fontSize: 8, bold: true, color: INK, margin: [0, 0, 0, 2] },
        { text: invoice.notes, fontSize: 8, color: MUTED, lineHeight: 1.3 },
      ]
    : [{ text: ' ' }];

  return {
    pageSize: 'A4',
    pageMargins: [40, 36, 40, 40],
    content: [
      headerBlock(logoBase64),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: LINE }], margin: [0, 6, 0, 18] },

      { text: 'INVOICE', fontSize: 26, bold: true, color: INK, characterSpacing: 2 },
      { text: 'Pleated net frames · made to measure', fontSize: 9, color: MUTED, margin: [0, 2, 0, 18] },

      {
        columns: [
          {
            width: '*',
            stack: [
              sectionLabel('Billed to'),
              { text: customer?.name || 'N/A', fontSize: 12, bold: true, color: INK },
              customer?.phone ? { text: customer.phone, fontSize: 8.5, color: MUTED, margin: [0, 2, 0, 0] } : { text: '' },
              customer?.email ? { text: customer.email, fontSize: 8.5, color: MUTED, margin: [0, 1, 0, 0] } : { text: '' },
              customer?.whatsapp ? { text: `WhatsApp: ${customer.whatsapp}`, fontSize: 8.5, color: MUTED, margin: [0, 1, 0, 0] } : { text: '' },
            ],
          },
          {
            width: 190,
            stack: [
              sectionLabel('Invoice details'),
              infoRow('Invoice No', invoice.invoice_number),
              infoRow('Date', formatDate(invoice.created_at)),
              infoRow('Production', invoice.production_days),
              infoRow('Location', invoice.created_by_outlet || COMPANY.location),
            ],
          },
        ],
        margin: [0, 0, 0, 20],
      },

      {
        table: { headerRows: 1, widths: [30, '*', 70, 80, 50, 90], body },
        layout: {
          hLineWidth: (i) => (i === 0 || i === 1 ? 0 : 0.5),
          vLineWidth: () => 0,
          hLineColor: () => LINE,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0,
        },
      },

      {
        columns: [
          { width: '*', stack: notes, margin: [0, 18, 20, 0] },
          {
            width: 210,
            margin: [0, 18, 0, 0],
            table: { widths: ['*', 'auto'], body: totals },
            layout: {
              hLineWidth: (i, node) => (i === node.table.body.length - 1 ? 0 : 0.5),
              vLineWidth: () => 0,
              hLineColor: () => LINE,
              paddingLeft: () => 6,
              paddingRight: () => 6,
              paddingTop: () => 4,
              paddingBottom: () => 4,
            },
          },
        ],
      },

      { text: 'Measurements taken after production may vary by ±10 mm due to differences in tape measurement.', fontSize: 7.5, color: MUTED, alignment: 'right', margin: [0, 22, 0, 0] },
      { text: 'Please do not make any payment into an account other than the account details provided by FÈRÈSÉ.', fontSize: 7.5, color: MUTED, alignment: 'right', margin: [0, 3, 0, 0] },

      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: LINE }], margin: [0, 26, 0, 10] },
      {
        columns: [
          { width: '*', text: COMPANY.name, fontSize: 7.5, color: MUTED, lineHeight: 1.4 },
          { width: 'auto', text: `${COMPANY.phone}  ·  ${COMPANY.email}\n${COMPANY.location}`, fontSize: 7.5, color: MUTED, alignment: 'right', lineHeight: 1.4 },
        ],
      },
      { text: 'Thank you for your patronage!', fontSize: 8, bold: true, color: INK, alignment: 'center', margin: [0, 14, 0, 2] },
      { text: 'This is a computer-generated invoice and does not require a signature.', fontSize: 7, color: MUTED, alignment: 'center' },
    ],
    defaultStyle: { font: 'Condensed', fontSize: 9, color: INK },
  };
};

export const buildQuoteDocDefinition = ({ quote, customer, frames, logoBase64 = '' }) => {
  const framesTotal = parseFloat(quote.total_amount || 0);
  const compactQuote = frames.length <= 12;
  const vat = vatFor(framesTotal);
  const installation = parseFloat(quote.installation_cost || 0);
  const transportation = parseFloat(quote.transportation_cost || 0);
  const grand = framesTotal + vat + installation + transportation;
  const cell = (text, extra = {}) => ({
    text: String(text ?? ''),
    fontSize: compactQuote ? 7.5 : 8,
    margin: compactQuote ? [3, 3, 3, 3] : [4, 4, 4, 4],
    ...extra,
  });
  const tableBody = [[
    { text: '#', bold: true, fontSize: 8, color: '#ffffff', fillColor: INK, alignment: 'center', margin: [4, 6, 4, 6] },
    { text: 'Description', bold: true, fontSize: 8, color: '#ffffff', fillColor: INK, margin: [4, 6, 4, 6] },
    { text: 'Size', bold: true, fontSize: 8, color: '#ffffff', fillColor: INK, margin: [4, 6, 4, 6] },
    { text: 'Qty', bold: true, fontSize: 8, color: '#ffffff', fillColor: INK, alignment: 'center', margin: [4, 6, 4, 6] },
    { text: 'Amount', bold: true, fontSize: 8, color: '#ffffff', fillColor: INK, alignment: 'right', margin: [4, 6, 4, 6] },
  ]];

  frames.forEach((frame, index) => {
    const quantity = quantityOf(frame);
    const width = parseFloat(frame.width) || 0;
    const height = parseFloat(frame.height) || 0;
    const measuredArea = width * height;
    const billedArea = billableArea(width, height);
    const squareMetreRate = rateFor(frame.finish_type, frame.frame_type || 'small');
    const areaBreakdown = [
      `Area: ${width} × ${height} = ${measuredArea.toFixed(2)} m²`,
      ...(measuredArea < billedArea ? [`billed as ${billedArea.toFixed(2)} m²`] : []),
      `Rate: ${money(squareMetreRate)}/m²`,
    ].join(' · ');
    const specifications = [
      frame.finish_type,
      `${frame.frame_type || 'small'} frame`,
      PANEL_TYPES[frame.panel_type]?.label,
      frame.colour ? `${frame.colour} frame` : '',
      frame.net_colour ? `${frame.net_colour} net` : '',
      frame.opening_direction === 'up_down' ? 'Up/down opening' : 'Sliding opening',
    ]
      .filter(Boolean)
      .join(' · ');
    tableBody.push([
      cell(index + 1, { alignment: 'center', color: MUTED }),
      {
        stack: [
          {
            text: frame.description || `Frame ${index + 1}`,
            fontSize: compactQuote ? 7.5 : 8,
            bold: true,
            margin: compactQuote ? [3, 2, 3, 0] : [4, 4, 4, 1],
          },
          {
            text: specifications,
            fontSize: compactQuote ? 6 : 6.5,
            color: MUTED,
            margin: compactQuote ? [3, 0, 3, 2] : [4, 0, 4, 4],
          },
          {
            text: areaBreakdown,
            fontSize: compactQuote ? 6 : 6.5,
            color: MUTED,
            margin: compactQuote ? [3, 0, 3, 2] : [4, 0, 4, 4],
          },
        ],
      },
      cell(dims(frame)),
      cell(quantity, { alignment: 'center' }),
      cell(money((parseFloat(frame.price) || 0) * quantity), { alignment: 'right', bold: true }),
    ]);
  });

  const totals = [
    [{ text: 'Frames subtotal', fontSize: 9, color: MUTED }, { text: money(framesTotal), fontSize: 9, alignment: 'right' }],
    [{ text: `VAT (${(VAT_RATE * 100).toFixed(1)}%)`, fontSize: 9, color: MUTED }, { text: money(vat), fontSize: 9, alignment: 'right' }],
  ];
  if (installation > 0) totals.push([{ text: 'Installation', fontSize: 9, color: MUTED }, { text: money(installation), fontSize: 9, alignment: 'right' }]);
  if (transportation > 0) totals.push([{ text: 'Transportation', fontSize: 9, color: MUTED }, { text: money(transportation), fontSize: 9, alignment: 'right' }]);
  totals.push([
    { text: 'TOTAL QUOTED', fontSize: 10, bold: true, color: INK, fillColor: PAPER, margin: [6, 7, 6, 7] },
    { text: money(grand), fontSize: 12, bold: true, color: ORANGE, alignment: 'right', fillColor: PAPER, margin: [6, 5, 6, 5] },
  ]);

  const notes = quote.notes
    ? [{ text: 'Notes', fontSize: 8, bold: true, color: INK, margin: [0, 0, 0, 2] }, { text: quote.notes, fontSize: 8, color: MUTED, lineHeight: 1.3 }]
    : [{ text: ' ' }];
  const locations = quote.locations?.length
    ? quote.locations
    : [{ id: 'location-1', name: quote.location || 'Room 1' }];
  const locationGroups = new Map(
    locations.map((location, index) => [
      String(location.id || `location-${index + 1}`),
      { name: location.name || `Room ${index + 1}`, frames: [] },
    ])
  );
  frames.forEach((frame, index) => {
    const locationId = String(frame.layout_location_id || locations[0]?.id || 'location-1');
    const group = locationGroups.get(locationId) || locationGroups.values().next().value;
    if (!group) return;
    const panel = PANEL_TYPES[frame.panel_type]?.label || (frame.panel_type === 'single' ? 'Single panel' : 'Double panel');
    const opening = frame.opening_direction === 'up_down' ? 'Up/down' : 'Sliding';
    group.frames.push(`Frame ${index + 1} · ${panel} · ${opening}`);
  });
  const populatedLocationGroups = [...locationGroups.values()].filter((group) => group.frames.length);
  const framePlanColumns = [[], []];
  const columnLoads = [0, 0];
  populatedLocationGroups.forEach((group) => {
    const column = columnLoads[0] <= columnLoads[1] ? 0 : 1;
    framePlanColumns[column].push(
      { text: group.name, fontSize: 8, bold: true, color: INK, margin: [0, 0, 0, 2] },
      { text: group.frames.join('\n'), fontSize: 7.5, color: MUTED, lineHeight: 1.15, margin: [0, 0, 0, 6] }
    );
    columnLoads[column] += group.frames.length + 1;
  });
  const framePlanDetails = populatedLocationGroups.length
    ? framePlanColumns.map((stack) => ({ width: '*', stack }))
    : [{ width: '*', text: 'No frames added.', fontSize: 8, color: MUTED }];

  return {
    pageSize: 'A4',
    pageMargins: [40, 36, 40, 40],
    content: [
      headerBlock(logoBase64),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: LINE }], margin: [0, 6, 0, 12] },
      { text: 'QUOTATION', fontSize: 26, bold: true, color: INK, characterSpacing: 2 },
      { text: 'Pleated net frames · made to measure', fontSize: 9, color: MUTED, margin: [0, 2, 0, 10] },
      {
        columns: [
          {
            width: '*',
            stack: [
              sectionLabel('Prepared for'),
              { text: customer?.name || 'N/A', fontSize: 12, bold: true, color: INK },
              customer?.phone ? { text: customer.phone, fontSize: 8.5, color: MUTED, margin: [0, 2, 0, 0] } : { text: '' },
              customer?.email ? { text: customer.email, fontSize: 8.5, color: MUTED, margin: [0, 1, 0, 0] } : { text: '' },
              customer?.whatsapp ? { text: `WhatsApp: ${customer.whatsapp}`, fontSize: 8.5, color: MUTED, margin: [0, 1, 0, 0] } : { text: '' },
            ],
          },
          {
            width: 190,
            stack: [
              sectionLabel('Quote details'),
              infoRow('Quote No', quote.quote_number),
              infoRow('Date', formatDate(quote.created_at)),
              infoRow('Valid until', formatDate(quote.valid_until)),
              infoRow('Location', quote.location || COMPANY.location),
            ],
          },
        ],
        margin: [0, 0, 0, 12],
      },
      {
        table: {
          headerRows: 1,
          widths: compactQuote ? [24, '*', 72, 34, 88] : [28, '*', 78, 40, 100],
          body: tableBody,
        },
        layout: {
          hLineWidth: (index) => (index === 0 || index === 1 ? 0 : 0.5),
          vLineWidth: () => 0,
          hLineColor: () => LINE,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0,
        },
      },
      {
        columns: [
          { width: '*', stack: notes, margin: [0, 10, 20, 0] },
          {
            width: 210,
            margin: [0, 10, 0, 0],
            table: { widths: ['*', 'auto'], body: totals },
            layout: {
              hLineWidth: (index, node) => (index === node.table.body.length - 1 ? 0 : 0.5),
              vLineWidth: () => 0,
              hLineColor: () => LINE,
              paddingLeft: () => 6,
              paddingRight: () => 6,
              paddingTop: () => 4,
              paddingBottom: () => 4,
            },
          },
        ],
      },
      { text: 'PAYMENT & DELIVERY TERMS', fontSize: 8, bold: true, color: INK, margin: [0, 10, 0, 4] },
      { text: 'Payment: A 60% down payment is required to confirm the order, with the remaining 40% payable upon installation.', fontSize: 8, color: MUTED, margin: [0, 0, 0, 3] },
      { text: `Delivery: Orders typically take ${quote.production_days || '3–6 working days'} to complete.`, fontSize: 8, color: MUTED, margin: [0, 0, 0, 3] },
      { text: `Validity: This quotation is valid for ${quote.validity_days || 14} days from the date of issue.`, fontSize: 8, color: MUTED },
      { text: 'Please do not make any payment into an account other than the account details provided by FÈRÈSÉ.', fontSize: 7.5, color: MUTED, alignment: 'right', margin: [0, 8, 0, 0] },
      {
        columns: [
          { width: '*', text: COMPANY.name, fontSize: 7.5, color: MUTED },
          { width: 'auto', text: `${COMPANY.phone}  ·  ${COMPANY.email}\n${COMPANY.location}`, fontSize: 7.5, color: MUTED, alignment: 'right', lineHeight: 1.4 },
        ],
        margin: [0, 8, 0, 0],
      },
      { text: 'Thank you for considering FÈRÈSÉ Blinds & Nets.', fontSize: 8, bold: true, color: INK, alignment: 'center', margin: [0, 6, 0, 0] },
      { text: '', pageBreak: 'before' },
      headerBlock(logoBase64),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: LINE }], margin: [0, 6, 0, 12] },
      { text: 'FRAME LAYOUT', fontSize: 23, bold: true, color: INK, alignment: 'center', margin: [0, 2, 0, 3] },
      { text: 'Where each pleated net is installed, and how it opens', fontSize: 9, color: MUTED, alignment: 'center', margin: [0, 0, 0, 8] },
      { text: 'FRAME POSITION', fontSize: 10, bold: true, color: INK, margin: [0, 0, 0, 3] },
      { svg: renderFramePlanSvg(frames, locations, { compact: true }), width: 515, alignment: 'center' },
      { text: 'FRAME PLAN | OPENING DIRECTION', fontSize: 10, bold: true, color: INK, margin: [0, 4, 0, 4] },
      {
        columns: [
          ...framePlanDetails,
        ],
        columnGap: 12,
      },
      { text: 'FÈRÈSÉ Blinds & Nets  |  Frame Plan', fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
    defaultStyle: { font: 'Condensed', fontSize: 9, color: INK },
  };
};

const savePdf = async (pdfMake, docDefinition, filename) => {
  const pdf = pdfMake.createPdf(docDefinition);
  const blob = await new Promise((resolve, reject) => pdf.getBlob(resolve, reject));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

export const downloadInvoicePdf = async (data) => {
  const pdfMake = await loadPdfMake();
  const docDefinition = buildInvoiceDocDefinition(data);
  const filename = `${data.invoice?.invoice_number || 'invoice'}.pdf`;
  await savePdf(pdfMake, docDefinition, filename);
  return filename;
};

export const downloadQuotePdf = async (data) => {
  const pdfMake = await loadPdfMake();
  const docDefinition = buildQuoteDocDefinition(data);
  const filename = `${data.quote?.quote_number || 'quote'}.pdf`;
  await savePdf(pdfMake, docDefinition, filename);
  return filename;
};
