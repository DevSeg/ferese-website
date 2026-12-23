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
import { getFramePlanGeometry, renderFramePlanSvg } from './lib/framePlan.js';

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
const makeFrame = (defaults, locationId, index = 0) => {
  const startingPositions = [
    [50, 50],
    [28, 32],
    [72, 32],
    [28, 68],
    [72, 68],
    [50, 22],
    [50, 78],
    [20, 50],
    [80, 50],
    [38, 50],
    [62, 50],
  ];
  const [layout_x, layout_y] = startingPositions[index % startingPositions.length];
  return {
    ...defaults,
    width: '',
    height: '',
    description: '',
    quantity: 1,
    layout_location_id: locationId,
    layout_x,
    layout_y,
  };
};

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
  let locations = [{ id: 'room-1', name: 'Room 1' }];
  let activeLocationId = locations[0].id;
  let frames = [makeFrame(defaults, activeLocationId)];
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
            <label>Quote Number<input type="text" data-role="document-number" value="${escapeHtml(nextQuoteNumber(quotes.map((quote) => quote.quote_number)))}" autocomplete="off" required></label>
            <label>Name *<input type="text" data-customer="name" autocomplete="name"></label>
            <label>Phone *<input type="tel" data-customer="phone" autocomplete="tel"></label>
            <label>Email<input type="email" data-customer="email" autocomplete="email"></label>
            <label>WhatsApp<input type="tel" data-customer="whatsapp"></label>
          </div>
          <p class="calc-hint">The quote number is generated automatically and can be changed. Each saved quote must have a unique number.</p>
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
          <div class="quote-plan-toolbar">
            <p class="calc-hint">Add a location for each room. Choose a location for every frame, then drag the frame inside its room or use the horizontal and vertical controls. The plan is indicative and not to scale.</p>
            <button type="button" class="calc-add" data-action="add-location">+ Add Location</button>
          </div>
          <div class="quote-plan-location-list" data-role="plan-locations"></div>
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
  const planLocationsEl = root.querySelector('[data-role="plan-locations"]');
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
    planPreviewEl.innerHTML = renderFramePlanSvg(frames, locations);
  };

  const renderPlanLocations = () => {
    planLocationsEl.innerHTML = locations
      .map(
        (location, index) => `
        <div class="quote-plan-location" data-location-id="${escapeHtml(location.id)}">
          <label>Location ${index + 1}
            <input type="text" data-location-name="${escapeHtml(location.id)}" value="${escapeHtml(location.name)}" aria-label="Location ${index + 1} name">
          </label>
          ${
            locations.length > 1
              ? `<button type="button" class="calc-frame-tools calc-remove" data-action="remove-location" data-location-id="${escapeHtml(location.id)}">Remove location</button>`
              : ''
          }
        </div>`
      )
      .join('');
  };

  const renderPlanPositions = () => {
    planPositionsEl.innerHTML = frames
      .map(
        (frame, index) => `
        <div class="quote-plan-position">
          <strong>Frame ${index + 1}${frame.description ? ` · ${escapeHtml(frame.description)}` : ''}${quantityOf(frame) > 1 ? ` · ${quantityOf(frame)} units` : ''}</strong>
          <label>Horizontal position
            <input type="range" min="0" max="100" step="1" value="${frame.layout_x}" data-layout-field="layout_x" data-index="${index}" aria-label="Frame ${index + 1} horizontal position">
          </label>
          <span data-position-value="x" data-index="${index}">${frame.layout_x}%</span>
          <label>Vertical position
            <input type="range" min="0" max="100" step="1" value="${frame.layout_y}" data-layout-field="layout_y" data-index="${index}" aria-label="Frame ${index + 1} vertical position">
          </label>
          <span data-position-value="y" data-index="${index}">${frame.layout_y}%</span>
        </div>`
      )
      .join('');
  };

  const syncPlanPositions = () => {
    frames.forEach((frame, index) => {
      ['x', 'y'].forEach((axis) => {
        const slider = planPositionsEl.querySelector(`[data-layout-field="layout_${axis}"][data-index="${index}"]`);
        const value = planPositionsEl.querySelector(`[data-position-value="${axis}"][data-index="${index}"]`);
        if (slider) slider.value = String(frame[`layout_${axis}`]);
        if (value) value.textContent = `${frame[`layout_${axis}`]}%`;
      });
    });
  };

  const renderPlan = () => {
    renderPlanLocations();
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
            <label>Location
              <select data-field="layout_location_id" data-index="${index}">
                ${locations
                  .map((location) => `<option value="${escapeHtml(location.id)}"${frame.layout_location_id === location.id ? ' selected' : ''}>${escapeHtml(location.name)}</option>`)
                  .join('')}
              </select>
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

  const buildQuote = (quoteNumber) => {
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
      quote_number: quoteNumber,
      created_at: now.toISOString(),
      valid_until: validUntil.toISOString(),
      validity_days: QUOTE_VALIDITY_DAYS,
      status: 'pending',
      customer: { ...customer },
      defaults: { ...defaults },
      locations: locations.map((location) => ({ ...location })),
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
    locations = [{ id: 'room-1', name: 'Room 1' }];
    activeLocationId = locations[0].id;
    frames = [makeFrame(defaults, activeLocationId)];
    customer = { name: '', phone: '', email: '', whatsapp: '' };
    notes = '';
    productionDays = '';
    costs = { installation: '', transportation: '' };
    form.querySelector('[data-role="document-number"]').value = nextQuoteNumber(
      quotes.map((quote) => quote.quote_number)
    );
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
    const marker = event.target.closest('.plan-marker[data-frame-index]');
    if (!marker) return;
    draggingFrame = Number(marker.dataset.frameIndex);
    planPreviewEl.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  planPreviewEl.addEventListener('pointermove', (event) => {
    if (draggingFrame === null || !frames[draggingFrame]) return;
    const svg = planPreviewEl.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    const geometry = getFramePlanGeometry(locations);
    const room = geometry.rooms.find((item) => item.id === frames[draggingFrame].layout_location_id) || geometry.rooms[0];
    const x = ((event.clientX - rect.left) / rect.width) * geometry.width;
    const y = ((event.clientY - rect.top) / rect.height) * geometry.height;
    frames[draggingFrame] = {
      ...frames[draggingFrame],
      layout_x: Math.round(Math.min(100, Math.max(0, ((x - room.x - geometry.framePadding) / (room.width - geometry.framePadding * 2)) * 100))),
      layout_y: Math.round(Math.min(100, Math.max(0, ((y - room.y - geometry.framePadding) / (room.height - geometry.framePadding * 2)) * 100))),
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
    if (element.dataset.locationName) {
      locations = locations.map((location) =>
        location.id === element.dataset.locationName ? { ...location, name: element.value } : location
      );
      renderPlanPreview();
      framesEl.querySelectorAll('select[data-field="layout_location_id"]').forEach((select) => {
        const selected = select.value;
        select.innerHTML = locations
          .map((location) => `<option value="${escapeHtml(location.id)}">${escapeHtml(location.name)}</option>`)
          .join('');
        select.value = selected;
      });
      return;
    }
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
      frames[index] = { ...frames[index], [element.dataset.layoutField]: Number(element.value) };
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
    if (['description', 'quantity', 'width', 'height'].includes(field)) {
      renderPlanPreview();
    }
    if (field === 'description' || field === 'quantity') {
      const heading = planPositionsEl.querySelector(`.quote-plan-position:nth-child(${index + 1}) strong`);
      if (heading) {
        heading.textContent = `Frame ${index + 1}${frames[index].description ? ` · ${frames[index].description}` : ''}${quantityOf(frames[index]) > 1 ? ` · ${quantityOf(frames[index])} units` : ''}`;
      }
    }
    refreshTotals();
  });

  root.addEventListener('change', (event) => {
    const element = event.target;
    if (element.dataset.role === 'production-days') {
      productionDays = element.value;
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
    if (element.dataset.field === 'layout_location_id') activeLocationId = element.value;
    renderFrames();
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    const index = Number(button.dataset.index);

    if (action === 'add') {
      const position = frames.filter((frame) => frame.layout_location_id === activeLocationId).length;
      frames = [...frames, makeFrame(defaults, activeLocationId, position)];
      renderFrames();
    } else if (action === 'add-location') {
      const location = { id: `room-${crypto.randomUUID()}`, name: `Room ${locations.length + 1}` };
      locations = [...locations, location];
      activeLocationId = location.id;
      renderFrames();
    } else if (action === 'remove-location') {
      if (locations.length <= 1) return;
      const remaining = locations.filter((location) => location.id !== button.dataset.locationId);
      const fallbackId = remaining[0].id;
      let nextPosition = frames.filter((frame) => frame.layout_location_id === fallbackId).length;
      frames = frames.map((frame) => {
        if (frame.layout_location_id !== button.dataset.locationId) return frame;
        const position = makeFrame(defaults, fallbackId, nextPosition);
        nextPosition += 1;
        return {
          ...frame,
          layout_location_id: fallbackId,
          layout_x: position.layout_x,
          layout_y: position.layout_y,
        };
      });
      locations = remaining;
      if (activeLocationId === button.dataset.locationId) activeLocationId = fallbackId;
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
          locations: quote.locations,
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
    const quoteNumber = form.querySelector('[data-role="document-number"]').value.trim();
    if (!quoteNumber) return showError('Please enter a quote number.');
    if (quotes.some((quote) => String(quote.quote_number ?? '').trim().toLowerCase() === quoteNumber.toLowerCase())) {
      return showError('That quote number is already in use. Please enter a different number.');
    }
    if (!customer.name.trim() || !customer.phone.trim()) return showError('Customer name and phone are required.');
    if (!productionDays) return showError('Please select a production time.');
    const incomplete = frames.findIndex((frame) => !(parseFloat(frame.width) > 0) || !(parseFloat(frame.height) > 0));
    if (incomplete !== -1) return showError(`Frame ${incomplete + 1} needs a width and height.`);

    const quote = buildQuote(quoteNumber);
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
        locations: quote.locations,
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
