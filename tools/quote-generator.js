// Quote Generator — separate quote records and PDFs, sharing frame pricing.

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
import { PRODUCTION_DAYS, formatDate } from './lib/invoice.js';
import { QUOTE_VALIDITY_DAYS, nextQuoteNumber } from './lib/quote.js';
import { downloadQuotePdf } from './lib/pdf.js';
import { renderFramePlanSvg } from './lib/framePlan.js';

const STORAGE_KEY = 'ferese.quotes.v1';
const LOGO_URL = new URL('./assets/ferese-logo.png', import.meta.url).href;
const DEFAULTS = {
  finish_type: 'Nets Only',
  frame_type: 'small',
  panel_type: 'single',
  colour: 'black',
  net_colour: 'black',
  opening_direction: 'sliding',
};
const WALLS = [
  { value: 'top', label: 'Top wall' },
  { value: 'right', label: 'Right wall' },
  { value: 'bottom', label: 'Bottom wall' },
  { value: 'left', label: 'Left wall' },
];

const makeFrame = (defaults, index = 0, count = 1) => ({
  ...defaults,
  width: '',
  height: '',
  description: '',
  quantity: 1,
  layout_wall: 'bottom',
  layout_position: Math.round(((index + 1) / (count + 1)) * 100),
});

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);

const titleCase = (value) => value.charAt(0).toUpperCase() + value.slice(1);

const selectOptions = (values, selected, labelFn = titleCase) =>
  values
    .map((value) => `<option value="${value}"${value === selected ? ' selected' : ''}>${labelFn(value)}</option>`)
    .join('');

const panelOptions = (selected) =>
  Object.values(PANEL_TYPES)
    .map(
      (panel) =>
        `<option value="${panel.key}"${panel.key === selected ? ' selected' : ''}>${panel.label}${
          panel.surcharge > 0 ? ` (+${formatNaira(panel.surcharge)})` : ''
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
        (value) => (value === 'sliding' ? 'Sliding' : 'Up/Down')
      )}</select>
    </label>
  </div>`;

const loadQuotes = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return { quotes: Array.isArray(parsed) ? parsed : [], error: '' };
  } catch (error) {
    return { quotes: [], error: `Saved quotes could not be loaded: ${error.message}` };
  }
};

const saveQuotes = (quotes) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(quotes));
    return '';
  } catch (error) {
    return `Could not save quotes in this browser: ${error.message}`;
  }
};

const readLogoBase64 = async () => {
  try {
    const response = await fetch(LOGO_URL);
    if (!response.ok) return '';
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  } catch {
    return '';
  }
};

export const mountQuoteGenerator = (root, { onConvertToInvoice = () => {} } = {}) => {
  if (!root) return;

  const loaded = loadQuotes();
  let quotes = loaded.quotes;
  let defaults = { ...DEFAULTS };
  let frames = [makeFrame(defaults)];
  let customer = { name: '', phone: '', email: '', whatsapp: '' };
  let notes = '';
  let productionDays = '';
  let costs = { installation: '', transportation: '' };
  let draggingFrame = null;

  root.innerHTML = `
    <div class="inv-layout">
      <form class="inv-form quote-form" novalidate>
        <section class="inv-card">
          <h3>Customer</h3>
          <div class="calc-grid">
            <label>Name *<input type="text" data-customer="name" autocomplete="name"></label>
            <label>Phone *<input type="tel" data-customer="phone" autocomplete="tel"></label>
            <label>Email<input type="email" data-customer="email" autocomplete="email"></label>
            <label>WhatsApp<input type="tel" data-customer="whatsapp"></label>
          </div>
        </section>

        <section class="inv-card inv-card-accent">
          <div class="calc-defaults-head">
            <h3>Default Frame Specs</h3>
            <button type="button" class="calc-apply" data-action="apply-all">Apply to all frames</button>
          </div>
          <p class="calc-hint">Set once here, then adjust each frame if needed.</p>
          ${specFieldsHtml(defaults, 'default')}
        </section>

        <section class="inv-frames">
          <h3>Frames (<span data-role="frame-count">1</span>)</h3>
          <div data-role="frames"></div>
          <div class="calc-actions"><button type="button" class="calc-add" data-action="add">+ Add Frame</button></div>
        </section>

        <section class="inv-card quote-plan-card">
          <h3>Frame Layout &amp; Position</h3>
          <p class="calc-hint">Drag a numbered frame to another wall or adjust its position below. A quantity shares one position; add separate frame lines when identical frames belong in different places. The drawing is indicative and not to scale.</p>
          <div class="quote-plan-preview" data-role="plan-preview"></div>
          <div class="quote-plan-position-list" data-role="plan-positions"></div>
        </section>

        <section class="inv-card">
          <h3>Delivery &amp; Additional Costs</h3>
          <div class="calc-grid">
            <label>Production Time
              <select data-role="production-days">
                <option value="">Select production time</option>
                ${PRODUCTION_DAYS.map((days) => `<option value="${days}">${days}</option>`).join('')}
              </select>
            </label>
            <label>Installation Cost (₦)<input type="number" step="0.01" min="0" data-cost="installation"></label>
            <label>Transportation Cost (₦)<input type="number" step="0.01" min="0" data-cost="transportation"></label>
          </div>
          <label class="inv-notes">Notes<textarea rows="2" data-role="notes" placeholder="Notes for this quotation..."></textarea></label>
        </section>

        <section class="inv-card inv-summary">
          <div><span>Frames Total</span><strong data-role="frames-total">${formatNaira(0)}</strong></div>
          <div><span>VAT (${(VAT_RATE * 100).toFixed(1)}%)</span><strong data-role="vat-total">${formatNaira(0)}</strong></div>
          <div data-role="install-row" hidden><span>Installation</span><strong data-role="install-total"></strong></div>
          <div data-role="transport-row" hidden><span>Transportation</span><strong data-role="transport-total"></strong></div>
          <div class="inv-grand"><span>Quoted Total</span><strong data-role="grand-total">${formatNaira(0)}</strong></div>
          <p class="calc-hint">Quotes are valid for ${QUOTE_VALIDITY_DAYS} days. VAT is charged on the frame subtotal.</p>
        </section>

        <p class="inv-error" data-role="error" role="alert" hidden></p>
        <div class="inv-submit">
          <button type="submit" class="button button-dark">Generate Quote <span aria-hidden="true">↗</span></button>
        </div>
      </form>

      <aside class="inv-saved">
        <h3>Saved Quotes</h3>
        <p class="calc-hint">Quotes are stored in this browser only.</p>
        <div data-role="saved-list"></div>
      </aside>
    </div>`;

  const form = root.querySelector('form');
  const framesEl = root.querySelector('[data-role="frames"]');
  const frameCountEl = root.querySelector('[data-role="frame-count"]');
  const savedListEl = root.querySelector('[data-role="saved-list"]');
  const errorEl = root.querySelector('[data-role="error"]');
  const planPreviewEl = root.querySelector('[data-role="plan-preview"]');
  const planPositionsEl = root.querySelector('[data-role="plan-positions"]');

  const framePrice = (frame) =>
    calculateFramePrice(
      frame.frame_type,
      frame.width,
      frame.height,
      frame.panel_type,
      frame.number_of_doors,
      frame.finish_type
    ) * quantityOf(frame);

  const totals = () => {
    const framesTotal = frames.reduce((sum, frame) => sum + framePrice(frame), 0);
    const vat = vatFor(framesTotal);
    const installation = parseFloat(costs.installation) || 0;
    const transportation = parseFloat(costs.transportation) || 0;
    return { framesTotal, vat, installation, transportation, grand: framesTotal + vat + installation + transportation };
  };

  const showError = (message, success = false) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
    errorEl.classList.toggle('is-success', Boolean(message) && success);
  };

  const refreshTotals = () => {
    const { framesTotal, vat, installation, transportation, grand } = totals();
    root.querySelector('[data-role="frames-total"]').textContent = formatNaira(framesTotal);
    root.querySelector('[data-role="vat-total"]').textContent = formatNaira(vat);
    root.querySelector('[data-role="install-row"]').hidden = installation <= 0;
    root.querySelector('[data-role="install-total"]').textContent = formatNaira(installation);
    root.querySelector('[data-role="transport-row"]').hidden = transportation <= 0;
    root.querySelector('[data-role="transport-total"]').textContent = formatNaira(transportation);
    root.querySelector('[data-role="grand-total"]').textContent = formatNaira(grand);
    frames.forEach((frame, index) => {
      const priceEl = framesEl.querySelector(`article[data-index="${index}"] .calc-frame-price`);
      if (priceEl) priceEl.textContent = formatNaira(framePrice(frame));
    });
  };

  const renderPlanPreview = () => {
    planPreviewEl.innerHTML = renderFramePlanSvg(frames);
  };

  const renderPlanPositions = () => {
    planPositionsEl.innerHTML = frames
      .map(
        (frame, index) => `
        <div class="quote-plan-position">
          <strong>Frame ${index + 1}${frame.description ? ` · ${escapeHtml(frame.description)}` : ''}${quantityOf(frame) > 1 ? ` · ${quantityOf(frame)} units` : ''}</strong>
          <label>Wall
            <select data-layout-field="layout_wall" data-index="${index}">
              ${WALLS.map(({ value, label }) => `<option value="${value}"${frame.layout_wall === value ? ' selected' : ''}>${label}</option>`).join('')}
            </select>
          </label>
          <label>Position along wall
            <input type="range" min="0" max="100" step="1" value="${frame.layout_position}" data-layout-field="layout_position" data-index="${index}" aria-label="Frame ${index + 1} position along wall">
          </label>
          <span>${frame.layout_position}%</span>
        </div>`
      )
      .join('');
  };

  const syncPlanPositions = () => {
    frames.forEach((frame, index) => {
      const wallSelect = planPositionsEl.querySelector(`[data-layout-field="layout_wall"][data-index="${index}"]`);
      const positionInput = planPositionsEl.querySelector(`[data-layout-field="layout_position"][data-index="${index}"]`);
      const positionText = positionInput?.parentElement?.nextElementSibling;
      if (wallSelect) wallSelect.value = frame.layout_wall;
      if (positionInput) positionInput.value = String(frame.layout_position);
      if (positionText) positionText.textContent = `${frame.layout_position}%`;
    });
  };

  const renderPlan = () => {
    renderPlanPreview();
    renderPlanPositions();
  };

  const renderFrames = () => {
    frameCountEl.textContent = String(frames.length);
    framesEl.innerHTML = frames
      .map(
        (frame, index) => `
        <article class="calc-frame quote-frame" data-index="${index}">
          <header class="calc-frame-head">
            <div>
              <strong>Frame ${index + 1}</strong>
              <span class="calc-badge">${escapeHtml(frame.frame_type)}</span>
              <span class="calc-frame-price">${formatNaira(framePrice(frame))}</span>
            </div>
            <div class="calc-frame-tools">
              ${frames.length > 1 ? `<button type="button" class="calc-remove" data-action="remove" data-index="${index}">Remove</button>` : ''}
            </div>
          </header>
          <div class="calc-grid">
            <label>Description
              <input type="text" data-field="description" data-index="${index}" value="${escapeHtml(frame.description)}" placeholder="e.g. Living room window">
            </label>
            <label>Width (m) *
              <input type="number" step="0.01" min="0" data-field="width" data-index="${index}" value="${frame.width}">
            </label>
            <label>Height (m) *
              <input type="number" step="0.01" min="0" data-field="height" data-index="${index}" value="${frame.height}">
            </label>
            <label>Quantity
              <input type="number" step="1" min="1" data-field="quantity" data-index="${index}" value="${frame.quantity}">
            </label>
          </div>
          <details class="calc-specs-wrap">
            <summary>Edit frame specs</summary>
            ${specFieldsHtml(frame, `frame-${index}`)}
          </details>
        </article>`
      )
      .join('');
    renderPlan();
    refreshTotals();
  };

  const renderSaved = () => {
    if (!quotes.length) {
      savedListEl.innerHTML = '<p class="calc-hint">No quotes yet.</p>';
      return;
    }
    savedListEl.innerHTML = quotes
      .slice()
      .reverse()
      .map(
        (quote) => `
        <div class="inv-saved-item">
          <div class="quote-saved-details">
            <strong>${escapeHtml(quote.quote_number)}</strong>
            <span>${escapeHtml(quote.customer?.name || 'Unknown')} · ${escapeHtml(formatDate(quote.created_at))}</span>
            <span class="quote-status ${quote.status === 'accepted' || quote.status === 'invoiced' ? 'is-accepted' : ''}">${
              quote.status === 'invoiced'
                ? `Invoiced as ${escapeHtml(quote.invoice_number || '')}`
                : quote.status === 'accepted'
                  ? 'Accepted'
                  : 'Awaiting acceptance'
            }</span>
          </div>
          <div class="inv-saved-tools quote-saved-tools">
            <button type="button" data-action="pdf" data-id="${escapeHtml(quote.id)}">PDF</button>
            ${
              quote.status === 'accepted'
                ? '<button type="button" data-action="convert" data-id="' + escapeHtml(quote.id) + '">Use for invoice</button>'
                : quote.status === 'invoiced'
                  ? ''
                  : '<button type="button" data-action="accept" data-id="' + escapeHtml(quote.id) + '">Mark accepted</button>'
            }
            <button type="button" class="calc-remove" data-action="delete" data-id="${escapeHtml(quote.id)}">Delete</button>
          </div>
        </div>`
      )
      .join('');
  };

  const buildQuote = () => {
    const now = new Date();
    const validUntil = new Date(now);
    validUntil.setDate(validUntil.getDate() + QUOTE_VALIDITY_DAYS);
    const pricedFrames = frames.map((frame) => ({
      ...frame,
      quantity: quantityOf(frame),
      price: calculateFramePrice(
        frame.frame_type,
        frame.width,
        frame.height,
        frame.panel_type,
        frame.number_of_doors,
        frame.finish_type
      ),
    }));
    const { framesTotal, vat, installation, transportation, grand } = totals();
    return {
      id: `quo-${crypto.randomUUID()}`,
      quote_number: nextQuoteNumber(quotes.map((quote) => quote.quote_number)),
      created_at: now.toISOString(),
      valid_until: validUntil.toISOString(),
      validity_days: QUOTE_VALIDITY_DAYS,
      status: 'pending',
      customer: { ...customer },
      defaults: { ...defaults },
      frames: pricedFrames,
      notes: notes || null,
      production_days: productionDays || null,
      location: 'Abuja, Nigeria',
      installation_cost: installation,
      transportation_cost: transportation,
      total_amount: framesTotal,
      vat_amount: vat,
      grand_total: grand,
    };
  };

  const resetForm = () => {
    defaults = { ...DEFAULTS };
    frames = [makeFrame(defaults)];
    customer = { name: '', phone: '', email: '', whatsapp: '' };
    notes = '';
    productionDays = '';
    costs = { installation: '', transportation: '' };
    form.querySelectorAll('[data-customer]').forEach((input) => {
      input.value = '';
    });
    form.querySelector('[data-role="production-days"]').value = '';
    form.querySelector('[data-role="notes"]').value = '';
    form.querySelectorAll('[data-cost]').forEach((input) => {
      input.value = '';
    });
    form.querySelectorAll('[data-prefix="default"]').forEach((select) => {
      select.value = DEFAULTS[select.dataset.field];
    });
    renderFrames();
  };

  planPreviewEl.addEventListener('pointerdown', (event) => {
    const marker = event.target.closest('[data-frame-index]');
    if (!marker) return;
    draggingFrame = Number(marker.dataset.frameIndex);
    planPreviewEl.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  planPreviewEl.addEventListener('pointermove', (event) => {
    if (draggingFrame === null || !frames[draggingFrame]) return;
    const svg = planPreviewEl.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 720;
    const y = ((event.clientY - rect.top) / rect.height) * 410;
    const room = { x: 135, y: 58, width: 450, height: 260 };
    const distances = [
      { wall: 'top', distance: Math.abs(y - room.y), position: ((x - room.x - 32) / (room.width - 64)) * 100 },
      { wall: 'bottom', distance: Math.abs(y - room.y - room.height), position: ((x - room.x - 32) / (room.width - 64)) * 100 },
      { wall: 'left', distance: Math.abs(x - room.x), position: ((y - room.y - 28) / (room.height - 56)) * 100 },
      { wall: 'right', distance: Math.abs(x - room.x - room.width), position: ((y - room.y - 28) / (room.height - 56)) * 100 },
    ].sort((a, b) => a.distance - b.distance)[0];
    frames[draggingFrame] = {
      ...frames[draggingFrame],
      layout_wall: distances.wall,
      layout_position: Math.round(Math.min(100, Math.max(0, distances.position))),
    };
    renderPlanPreview();
    syncPlanPositions();
  });

  const stopDragging = (event) => {
    if (draggingFrame === null) return;
    draggingFrame = null;
    if (planPreviewEl.hasPointerCapture(event.pointerId)) planPreviewEl.releasePointerCapture(event.pointerId);
  };
  planPreviewEl.addEventListener('pointerup', stopDragging);
  planPreviewEl.addEventListener('pointercancel', stopDragging);

  window.addEventListener('ferese:quote-invoiced', (event) => {
    const { quoteId, invoiceNumber } = event.detail || {};
    if (!quoteId) return;
    const nextQuotes = quotes.map((quote) =>
      quote.id === quoteId ? { ...quote, status: 'invoiced', invoice_number: invoiceNumber } : quote
    );
    if (nextQuotes.every((quote, index) => quote === quotes[index])) return;
    const saveError = saveQuotes(nextQuotes);
    if (saveError) return showError(`Invoice created, but the quote status could not be updated: ${saveError}`);
    quotes = nextQuotes;
    renderSaved();
  });

  root.addEventListener('input', (event) => {
    const element = event.target;
    if (element.dataset.customer) {
      customer = { ...customer, [element.dataset.customer]: element.value };
      return;
    }
    if (element.dataset.cost) {
      costs = { ...costs, [element.dataset.cost]: element.value };
      refreshTotals();
      return;
    }
    if (element.dataset.role === 'notes') {
      notes = element.value;
      return;
    }
    if (element.dataset.layoutField) {
      const index = Number(element.dataset.index);
      if (!frames[index]) return;
      frames[index] = { ...frames[index], [element.dataset.layoutField]: element.dataset.layoutField === 'layout_position' ? Number(element.value) : element.value };
      renderPlanPreview();
      syncPlanPositions();
      return;
    }
    const field = element.dataset.field;
    if (!field) return;
    if (element.dataset.prefix === 'default') {
      defaults = { ...defaults, [field]: element.value };
      refreshTotals();
      return;
    }
    const index = Number(element.dataset.index);
    if (!frames[index]) return;
    frames[index] = { ...frames[index], [field]: element.value };
    if (field === 'description' || field === 'quantity') renderPlan();
    refreshTotals();
  });

  root.addEventListener('change', (event) => {
    const element = event.target;
    if (element.dataset.role === 'production-days') {
      productionDays = element.value;
      return;
    }
    if (element.dataset.layoutField) {
      const index = Number(element.dataset.index);
      if (!frames[index]) return;
      frames[index] = {
        ...frames[index],
        [element.dataset.layoutField]: element.dataset.layoutField === 'layout_position' ? Number(element.value) : element.value,
      };
      renderPlan();
      return;
    }
    if (element.tagName !== 'SELECT' || !element.dataset.field) return;
    if (element.dataset.prefix === 'default') {
      defaults = { ...defaults, [element.dataset.field]: element.value };
      return;
    }
    const index = Number(element.closest('.quote-frame')?.dataset.index);
    if (!frames[index]) return;
    frames[index] = { ...frames[index], [element.dataset.field]: element.value };
    renderFrames();
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    const index = Number(button.dataset.index);

    if (action === 'add') {
      frames = [...frames, makeFrame(defaults, frames.length, frames.length + 1)];
      renderFrames();
    } else if (action === 'remove' && frames.length > 1) {
      frames = frames.filter((_, frameIndex) => frameIndex !== index);
      renderFrames();
    } else if (action === 'apply-all') {
      frames = frames.map((frame) => ({ ...frame, ...defaults }));
      renderFrames();
    } else if (action === 'accept') {
      const quote = quotes.find((item) => item.id === button.dataset.id);
      if (!quote) return;
      const nextQuotes = quotes.map((item) => (item.id === quote.id ? { ...item, status: 'accepted' } : item));
      const saveError = saveQuotes(nextQuotes);
      if (saveError) return showError(saveError);
      quotes = nextQuotes;
      renderSaved();
      showError(`${quote.quote_number} marked as accepted.`, true);
    } else if (action === 'convert') {
      const quote = quotes.find((item) => item.id === button.dataset.id);
      if (!quote || quote.status !== 'accepted') return;
      onConvertToInvoice(quote);
    } else if (action === 'pdf') {
      const quote = quotes.find((item) => item.id === button.dataset.id);
      if (!quote) return;
      button.disabled = true;
      try {
        await downloadQuotePdf({
          quote,
          customer: quote.customer,
          frames: quote.frames,
          logoBase64: await readLogoBase64(),
        });
        showError(`${quote.quote_number} PDF downloaded.`, true);
      } catch (error) {
        showError(`Could not generate quote PDF: ${error.message}`);
      } finally {
        button.disabled = false;
      }
    } else if (action === 'delete') {
      const nextQuotes = quotes.filter((item) => item.id !== button.dataset.id);
      const saveError = saveQuotes(nextQuotes);
      if (saveError) return showError(saveError);
      quotes = nextQuotes;
      renderSaved();
      showError('');
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');
    if (!customer.name.trim() || !customer.phone.trim()) return showError('Customer name and phone are required.');
    if (!productionDays) return showError('Please select a production time.');
    const incomplete = frames.findIndex((frame) => !(parseFloat(frame.width) > 0) || !(parseFloat(frame.height) > 0));
    if (incomplete !== -1) return showError(`Frame ${incomplete + 1} needs a width and height.`);

    const quote = buildQuote();
    const nextQuotes = [...quotes, quote];
    const saveError = saveQuotes(nextQuotes);
    if (saveError) return showError(saveError);
    quotes = nextQuotes;
    renderSaved();

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    let message = `${quote.quote_number} generated.`;
    let success = true;
    try {
      await downloadQuotePdf({
        quote,
        customer: quote.customer,
        frames: quote.frames,
        logoBase64: await readLogoBase64(),
      });
    } catch (error) {
      message = `${quote.quote_number} saved, but the PDF failed: ${error.message}`;
      success = false;
    } finally {
      submitButton.disabled = false;
    }
    resetForm();
    showError(message, success);
  });

  renderFrames();
  renderSaved();
  if (loaded.error) showError(loaded.error);
};
