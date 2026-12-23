// Invoice Generator — standalone module.
// Pricing/cutting logic: ./lib/pricing.js, ./lib/cuttingList.js
// PDF output: ./lib/pdf.js

import {
  FINISH_TYPES,
  FRAME_TYPES,
  OPENING_TYPES,
  FRAME_COLOURS,
  NET_COLOURS,
  PANEL_TYPES,
  calculateFramePrice,
  quantityOf,
  formatNaira,
  vatFor,
  VAT_RATE,
} from './lib/pricing.js';
import { generateCuttingList } from './lib/cuttingList.js';
import { PRODUCTION_DAYS, nextInvoiceNumber } from './lib/invoice.js';
import { downloadInvoicePdf } from './lib/pdf.js';

const STORAGE_KEY = 'ferese.invoices.v1';
const LOGO_URL = new URL('./assets/ferese-logo.png', import.meta.url).href;

const DEFAULTS = {
  finish_type: 'Nets Only',
  frame_type: 'small',
  panel_type: 'single',
  colour: 'black',
  net_colour: 'black',
  opening_direction: 'sliding',
};

const makeFrame = (defaults) => ({ ...defaults, width: '', height: '', description: '', quantity: 1 });

const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const selectOptions = (values, selected, labelFn = titleCase) =>
  values
    .map((v) => `<option value="${v}"${v === selected ? ' selected' : ''}>${labelFn(v)}</option>`)
    .join('');

const panelOptions = (selected) =>
  Object.values(PANEL_TYPES)
    .map(
      (p) =>
        `<option value="${p.key}"${p.key === selected ? ' selected' : ''}>${p.label}${
          p.surcharge > 0 ? ` (+${formatNaira(p.surcharge)})` : ''
        }</option>`
    )
    .join('');

const specFieldsHtml = (frame, prefix) => `
  <div class="calc-specs">
    <label>Finish Type
      <select data-field="finish_type" data-prefix="${prefix}">${selectOptions(FINISH_TYPES, frame.finish_type)}</select>
    </label>
    <label>Frame Type
      <select data-field="frame_type" data-prefix="${prefix}">${selectOptions(FRAME_TYPES, frame.frame_type)}</select>
    </label>
    <label>Panels
      <select data-field="panel_type" data-prefix="${prefix}">${panelOptions(frame.panel_type)}</select>
    </label>
    <label>Frame Colour
      <select data-field="colour" data-prefix="${prefix}">${selectOptions(FRAME_COLOURS, frame.colour)}</select>
    </label>
    <label>Net Colour
      <select data-field="net_colour" data-prefix="${prefix}">${selectOptions(NET_COLOURS, frame.net_colour)}</select>
    </label>
    <label>Opening
      <select data-field="opening_direction" data-prefix="${prefix}">${selectOptions(
        OPENING_TYPES,
        frame.opening_direction,
        (v) => (v === 'sliding' ? 'Sliding' : 'Up/Down')
      )}</select>
    </label>
  </div>`;

const loadInvoices = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveInvoices = (invoices) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(invoices));
    return '';
  } catch (error) {
    return `Could not save invoices in this browser: ${error.message}`;
  }
};

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const readLogoBase64 = async () => {
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return '';
    const buffer = await res.arrayBuffer();
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  } catch {
    return '';
  }
};

export const mountInvoiceGenerator = (root) => {
  if (!root) return;

  let invoices = loadInvoices();
  let defaults = { ...DEFAULTS };
  let frames = [makeFrame(defaults)];
  let expanded = 0;
  let customer = { name: '', phone: '', email: '', whatsapp: '' };
  let notes = '';
  let productionDays = '';
  let costs = { installation: '', transportation: '' };
  let discountAmount = 0;
  let sourceQuoteId = null;

  root.innerHTML = `
    <div class="inv-layout">
      <form class="inv-form" novalidate>
        <section class="inv-card">
          <h3>Customer</h3>
          <div class="calc-grid">
            <label>Invoice Number<input type="text" data-role="document-number" value="${escapeHtml(nextInvoiceNumber(invoices.map((invoice) => invoice.invoice_number)))}" autocomplete="off" required></label>
            <label>Name *<input type="text" data-customer="name" autocomplete="name"></label>
            <label>Phone *<input type="tel" data-customer="phone" autocomplete="tel"></label>
            <label>Email<input type="email" data-customer="email" autocomplete="email"></label>
            <label>WhatsApp<input type="tel" data-customer="whatsapp"></label>
          </div>
          <p class="calc-hint">The invoice number is generated automatically and can be changed. Each saved invoice must have a unique number.</p>
        </section>

        <section class="inv-card inv-card-accent">
          <div class="calc-defaults-head">
            <h3>Default Frame Specs</h3>
            <button type="button" class="calc-apply" data-action="apply-all">Apply to all frames</button>
          </div>
          <p class="calc-hint">Set once here, then just add each frame's dimensions. Every frame can still be edited individually.</p>
          ${specFieldsHtml(defaults, 'default')}
        </section>

        <section class="inv-frames">
          <h3>Frames (<span data-role="frame-count">1</span>)</h3>
          <div data-role="frames"></div>
          <div class="calc-actions"><button type="button" class="calc-add" data-action="add">+ Add Frame</button></div>
        </section>

        <section class="inv-card">
          <h3>Notes &amp; Additional Costs</h3>
          <div class="calc-grid">
            <label>Production Days
              <select data-role="production-days">
                <option value="">Select production days</option>
                ${PRODUCTION_DAYS.map((d) => `<option value="${d}">${d}</option>`).join('')}
              </select>
            </label>
            <label>Installation Cost (₦)<input type="number" step="0.01" min="0" data-cost="installation"></label>
            <label>Transportation Cost (₦)<input type="number" step="0.01" min="0" data-cost="transportation"></label>
            <label data-role="discount-field" hidden>Discount (₦)<input type="number" step="0.01" min="0" data-role="discount" value="0"></label>
          </div>
          <label class="inv-notes">Notes<textarea rows="2" data-role="notes" placeholder="Notes for this invoice..."></textarea></label>
        </section>

        <section class="inv-card inv-summary">
          <div><span>Frames Total</span><strong data-role="frames-total">${formatNaira(0)}</strong></div>
          <div><span>VAT (${(VAT_RATE * 100).toFixed(1)}%)</span><strong data-role="vat-total">${formatNaira(0)}</strong></div>
          <div data-role="install-row" hidden><span>Installation</span><strong data-role="install-total"></strong></div>
          <div data-role="transport-row" hidden><span>Transportation</span><strong data-role="transport-total"></strong></div>
          <div data-role="discount-row" hidden><span>Discount</span><strong data-role="discount-total"></strong></div>
          <div class="inv-grand"><span>Grand Total</span><strong data-role="grand-total">${formatNaira(0)}</strong></div>
        </section>

        <p class="inv-error" data-role="error" role="alert" hidden></p>
        <div class="inv-submit">
          <button type="submit" class="button button-dark">Generate Invoice <span aria-hidden="true">↗</span></button>
        </div>
      </form>

      <aside class="inv-saved">
        <h3>Saved Invoices</h3>
        <p class="calc-hint">Invoices are stored in this browser only.</p>
        <div data-role="saved-list"></div>
      </aside>
    </div>`;

  const form = root.querySelector('form');
  const framesEl = root.querySelector('[data-role="frames"]');
  const frameCountEl = root.querySelector('[data-role="frame-count"]');
  const savedListEl = root.querySelector('[data-role="saved-list"]');
  const errorEl = root.querySelector('[data-role="error"]');
  const discountFieldEl = root.querySelector('[data-role="discount-field"]');
  const discountInputEl = root.querySelector('[data-role="discount"]');

  const framePrice = (f) =>
    calculateFramePrice(f.frame_type, f.width, f.height, f.panel_type, f.number_of_doors, f.finish_type) * quantityOf(f);

  const totals = () => {
    const framesTotal = frames.reduce((sum, f) => sum + framePrice(f), 0);
    const vat = vatFor(framesTotal);
    const install = parseFloat(costs.installation) || 0;
    const transport = parseFloat(costs.transportation) || 0;
    const gross = framesTotal + vat + install + transport;
    return { framesTotal, vat, install, transport, gross, grand: Math.max(0, gross - discountAmount) };
  };

  const renderTotals = () => {
    const { framesTotal, vat, install, transport, gross, grand } = totals();
    root.querySelector('[data-role="frames-total"]').textContent = formatNaira(framesTotal);
    root.querySelector('[data-role="vat-total"]').textContent = formatNaira(vat);
    root.querySelector('[data-role="install-row"]').hidden = install <= 0;
    root.querySelector('[data-role="install-total"]').textContent = formatNaira(install);
    root.querySelector('[data-role="transport-row"]').hidden = transport <= 0;
    root.querySelector('[data-role="transport-total"]').textContent = formatNaira(transport);
    root.querySelector('[data-role="discount-row"]').hidden = discountAmount <= 0;
    root.querySelector('[data-role="discount-total"]').textContent = `-${formatNaira(discountAmount)}`;
    discountInputEl.max = String(gross);
    root.querySelector('[data-role="grand-total"]').textContent = formatNaira(grand);
  };

  const renderSaved = () => {
    if (!invoices.length) {
      savedListEl.innerHTML = '<p class="calc-hint">No invoices yet.</p>';
      return;
    }
    savedListEl.innerHTML = invoices
      .slice()
      .reverse()
      .map(
        (inv) => `
        <div class="inv-saved-item">
          <div>
            <strong>${escapeHtml(inv.invoice_number)}</strong>
            <span>${escapeHtml(inv.customer?.name || 'Unknown')} · ${escapeHtml(inv.created_at.slice(0, 10))}</span>
          </div>
          <div class="inv-saved-tools">
            <button type="button" data-action="pdf" data-id="${inv.id}">PDF</button>
            <button type="button" class="calc-remove" data-action="delete" data-id="${inv.id}">Delete</button>
          </div>
        </div>`
      )
      .join('');
  };

  // Recomputes prices, badges, cutting lists and totals in place, without
  // touching the inputs — so typing is never interrupted by a re-render.
  const refreshFrames = () => {
    frames.forEach((f, i) => {
      const article = framesEl.querySelector(`article[data-index="${i}"]`);
      if (!article) return;
      const overrides = Object.keys(DEFAULTS).filter((field) => f[field] !== defaults[field]).length;

      const priceEl = article.querySelector('.calc-frame-price');
      if (priceEl) priceEl.textContent = formatNaira(framePrice(f));

      const badgeEl = article.querySelector('.calc-badge');
      if (badgeEl) badgeEl.textContent = f.frame_type;

      const summary = article.querySelector('.calc-specs-wrap > summary');
      if (summary) {
        summary.textContent = `Edit frame specs${overrides > 0 ? ` (${overrides} override${overrides > 1 ? 's' : ''})` : ''}`;
      }

      const breakdown = article.querySelector('.calc-breakdown');
      if (breakdown) {
        breakdown.querySelector('ul').innerHTML = generateCuttingList(f)
          .map((m) => `<li>${m.material_name}: ${m.quantity} × ${m.cut_length} <span>${m.notes}</span></li>`)
          .join('');
      }
    });
    renderTotals();
  };

  const renderFrames = () => {
    frameCountEl.textContent = String(frames.length);
    framesEl.innerHTML = frames
      .map((f, i) => {
        const overrides = Object.keys(DEFAULTS).filter((field) => f[field] !== defaults[field]).length;
        return `
        <article class="calc-frame" data-index="${i}">
          <header class="calc-frame-head">
            <div>
              <strong>Frame ${i + 1}</strong>
              <span class="calc-badge">${f.frame_type}</span>
              ${overrides > 0 ? `<span class="calc-badge calc-badge-warn">${overrides} override${overrides > 1 ? 's' : ''}</span>` : ''}
              <span class="calc-frame-price">${formatNaira(framePrice(f))}</span>
            </div>
            <div class="calc-frame-tools">
              <button type="button" data-action="toggle" data-index="${i}">${expanded === i ? 'Hide' : 'Details'}</button>
              ${frames.length > 1 ? `<button type="button" class="calc-remove" data-action="remove" data-index="${i}">Remove</button>` : ''}
            </div>
          </header>
          <div class="calc-grid">
            <label>Description
              <input type="text" data-field="description" data-index="${i}" value="${escapeHtml(f.description)}" placeholder="e.g. Kitchen Frame">
            </label>
            <label>Width (m) *
              <input type="number" step="0.01" min="0" data-field="width" data-index="${i}" value="${f.width}">
            </label>
            <label>Height (m) *
              <input type="number" step="0.01" min="0" data-field="height" data-index="${i}" value="${f.height}">
            </label>
            <label>Quantity
              <input type="number" step="1" min="1" data-field="quantity" data-index="${i}" value="${f.quantity}">
            </label>
          </div>
          <details class="calc-specs-wrap"${expanded === i ? ' open' : ''}>
            <summary>Edit frame specs${overrides > 0 ? ` (${overrides} override${overrides > 1 ? 's' : ''})` : ''}</summary>
            ${specFieldsHtml(f, `frame-${i}`)}
          </details>
          ${
            expanded === i
              ? `<div class="calc-breakdown">
                  <p class="calc-breakdown-title">Cutting List</p>
                  <ul>${generateCuttingList(f)
                    .map((m) => `<li>${m.material_name}: ${m.quantity} × ${m.cut_length} <span>${m.notes}</span></li>`)
                    .join('')}</ul>
                </div>`
              : ''
          }
        </article>`;
      })
      .join('');
    refreshFrames();
  };

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
    if (!message) errorEl.classList.remove('is-success');
  };

  const resetForm = () => {
    defaults = { ...DEFAULTS };
    frames = [makeFrame(defaults)];
    expanded = 0;
    customer = { name: '', phone: '', email: '', whatsapp: '' };
    notes = '';
    productionDays = '';
    costs = { installation: '', transportation: '' };
    sourceQuoteId = null;
    discountAmount = 0;
    discountFieldEl.hidden = true;
    discountInputEl.value = '0';
    form.querySelector('[data-role="document-number"]').value = nextInvoiceNumber(
      invoices.map((invoice) => invoice.invoice_number)
    );
    form.querySelectorAll('[data-customer]').forEach((el) => {
      el.value = '';
    });
    form.querySelector('[data-role="production-days"]').value = '';
    form.querySelector('[data-role="notes"]').value = '';
    form.querySelectorAll('[data-cost]').forEach((el) => {
      el.value = '';
    });
    form.querySelectorAll('[data-prefix="default"]').forEach((el) => {
      el.value = DEFAULTS[el.dataset.field];
    });
    renderFrames();
  };

  const prefillFromQuote = (quote) => {
    defaults = { ...DEFAULTS, ...(quote.defaults || {}) };
    frames = quote.frames.map((frame) => ({ ...frame }));
    expanded = 0;
    sourceQuoteId = quote.id;
    discountAmount = 0;
    discountFieldEl.hidden = false;
    discountInputEl.value = '0';
    customer = {
      name: quote.customer?.name || '',
      phone: quote.customer?.phone || '',
      email: quote.customer?.email || '',
      whatsapp: quote.customer?.whatsapp || '',
    };
    notes = quote.notes || '';
    productionDays = PRODUCTION_DAYS.includes(quote.production_days) ? quote.production_days : '';
    costs = {
      installation: String(quote.installation_cost || ''),
      transportation: String(quote.transportation_cost || ''),
    };

    form.querySelectorAll('[data-customer]').forEach((input) => {
      input.value = customer[input.dataset.customer];
    });
    form.querySelector('[data-role="production-days"]').value = productionDays;
    form.querySelector('[data-role="notes"]').value = notes;
    form.querySelectorAll('[data-cost]').forEach((input) => {
      input.value = costs[input.dataset.cost];
    });
    form.querySelectorAll('[data-prefix="default"]').forEach((select) => {
      select.value = defaults[select.dataset.field];
    });
    renderFrames();
    showError(`Quote ${quote.quote_number} loaded. Review the details, then generate the invoice.`);
    errorEl.classList.add('is-success');
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const buildInvoice = (invoiceNumber) => {
    const pricedFrames = frames.map((f) => ({
      ...f,
      quantity: quantityOf(f),
      price: calculateFramePrice(f.frame_type, f.width, f.height, f.panel_type, f.number_of_doors, f.finish_type),
    }));
    const { framesTotal, vat, install, transport, grand } = totals();
    return {
      id: `inv-${Date.now()}`,
      invoice_number: invoiceNumber,
      created_at: new Date().toISOString(),
      status: 'draft',
      customer: { ...customer },
      frames: pricedFrames,
      notes: notes || null,
      production_days: productionDays || null,
      installation_cost: install,
      transportation_cost: transport,
      total_amount: framesTotal,
      vat_amount: vat,
      discount_amount: discountAmount,
      amount_paid: 0,
      grand_total: grand,
      source_quote_id: sourceQuoteId,
    };
  };

  form.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset.customer) {
      customer = { ...customer, [el.dataset.customer]: el.value };
      return;
    }
    if (el.dataset.cost) {
      costs = { ...costs, [el.dataset.cost]: el.value };
      renderTotals();
      return;
    }
    if (el.dataset.role === 'discount') {
      discountAmount = Math.max(0, parseFloat(el.value) || 0);
      renderTotals();
      if (discountAmount > totals().gross) {
        showError('Discount cannot be greater than the invoice total.');
      } else {
        showError('');
      }
      return;
    }
    if (el.dataset.role === 'notes') {
      notes = el.value;
      return;
    }
    const field = el.dataset.field;
    if (!field) return;
    if (el.dataset.prefix === 'default') {
      defaults = { ...defaults, [field]: el.value };
      refreshFrames();
      return;
    }
    const index = Number(el.dataset.index);
    if (Number.isNaN(index) || !frames[index]) return;
    frames[index] = { ...frames[index], [field]: el.value };
    refreshFrames();
  });

  form.addEventListener('change', (event) => {
    const el = event.target;
    if (el.dataset.role === 'production-days') {
      productionDays = el.value;
      return;
    }
    if (el.tagName !== 'SELECT' || !el.dataset.field) return;
    if (el.dataset.prefix === 'default') {
      defaults = { ...defaults, [el.dataset.field]: el.value };
      renderFrames();
      return;
    }
    const index = Number(el.dataset.index);
    if (Number.isNaN(index) || !frames[index]) return;
    frames[index] = { ...frames[index], [el.dataset.field]: el.value };
    renderFrames();
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    const index = Number(button.dataset.index);

    if (action === 'add') {
      frames = [...frames, makeFrame(defaults)];
      expanded = frames.length - 1;
      renderFrames();
    } else if (action === 'remove' && frames.length > 1) {
      frames = frames.filter((_, i) => i !== index);
      expanded = null;
      renderFrames();
    } else if (action === 'toggle') {
      expanded = expanded === index ? null : index;
      renderFrames();
    } else if (action === 'apply-all') {
      frames = frames.map((f) => ({ ...f, ...defaults }));
      renderFrames();
    } else if (action === 'pdf') {
      const invoice = invoices.find((i) => i.id === button.dataset.id);
      if (!invoice) return;
      button.disabled = true;
      try {
        await downloadInvoicePdf({
          invoice,
          customer: invoice.customer,
          frames: invoice.frames,
          logoBase64: await readLogoBase64(),
        });
      } catch (err) {
        showError(`Could not generate PDF: ${err.message}`);
      } finally {
        button.disabled = false;
      }
    } else if (action === 'delete') {
      const nextInvoices = invoices.filter((i) => i.id !== button.dataset.id);
      const saveError = saveInvoices(nextInvoices);
      if (saveError) return showError(saveError);
      invoices = nextInvoices;
      renderSaved();
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');

    const invoiceNumber = form.querySelector('[data-role="document-number"]').value.trim();
    if (!invoiceNumber) return showError('Please enter an invoice number.');
    if (invoices.some((invoice) => String(invoice.invoice_number ?? '').trim().toLowerCase() === invoiceNumber.toLowerCase())) {
      return showError('That invoice number is already in use. Please enter a different number.');
    }
    if (!customer.name.trim() || !customer.phone.trim()) return showError('Customer name and phone are required.');
    if (!productionDays) return showError('Please select production days.');
    const incomplete = frames.findIndex((f) => !(parseFloat(f.width) > 0) || !(parseFloat(f.height) > 0));
    if (incomplete !== -1) return showError(`Frame ${incomplete + 1} needs a width and height.`);
    if (discountAmount > totals().gross) return showError('Discount cannot be greater than the invoice total.');

    const invoice = buildInvoice(invoiceNumber);
    const sourceQuoteIdForInvoice = invoice.source_quote_id;
    const nextInvoices = [...invoices, invoice];
    const saveError = saveInvoices(nextInvoices);
    if (saveError) return showError(saveError);
    invoices = nextInvoices;
    renderSaved();
    if (sourceQuoteIdForInvoice) {
      window.dispatchEvent(new CustomEvent('ferese:quote-invoiced', {
        detail: { quoteId: sourceQuoteIdForInvoice, invoiceNumber: invoice.invoice_number },
      }));
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    let message = `Invoice ${invoice.invoice_number} generated.`;
    try {
      await downloadInvoicePdf({
        invoice,
        customer: invoice.customer,
        frames: invoice.frames,
        logoBase64: await readLogoBase64(),
      });
    } catch (err) {
      message = `Invoice ${invoice.invoice_number} saved, but the PDF failed: ${err.message}`;
    } finally {
      submitButton.disabled = false;
    }
    resetForm();
    errorEl.classList.toggle('is-success', !message.includes('failed'));
    showError(message);
  });

  renderFrames();
  renderSaved();
  return { prefillFromQuote };
};
