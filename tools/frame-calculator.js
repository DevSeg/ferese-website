// Frame Calculator — standalone module.
// Pure calculation logic lives in ./lib/pricing.js and ./lib/cuttingList.js.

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
  billableArea,
  rateFor,
  panelSurcharge,
} from './lib/pricing.js';
import { generateCuttingList } from './lib/cuttingList.js';

const DEFAULTS = {
  finish_type: 'Nets Only',
  frame_type: 'small',
  panel_type: 'single',
  colour: 'black',
  net_colour: 'black',
  opening_direction: 'sliding',
};

const SPEC_FIELDS = ['finish_type', 'frame_type', 'panel_type', 'colour', 'net_colour', 'opening_direction'];

const makeFrame = (defaults) => ({
  ...defaults,
  width: '',
  height: '',
  description: '',
  quantity: 1,
});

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

const breakdownHtml = (frame) => {
  const price = calculateFramePrice(
    frame.frame_type,
    frame.width,
    frame.height,
    frame.panel_type,
    frame.number_of_doors,
    frame.finish_type
  );
  const qty = quantityOf(frame);
  const area = billableArea(frame.width, frame.height);
  const rate = rateFor(frame.finish_type, frame.frame_type);
  const surcharge = panelSurcharge(frame.panel_type, frame.number_of_doors);
  const cutting = generateCuttingList(frame);

  return `
    <div class="calc-breakdown">
      <p class="calc-breakdown-title">Price Breakdown</p>
      <p>Area: ${area.toFixed(2)} m² × ${formatNaira(rate)}/m²</p>
      ${surcharge > 0 ? `<p>Panel surcharge (${PANEL_TYPES[frame.panel_type].label}): ${formatNaira(surcharge)}</p>` : ''}
      ${qty > 1 ? `<p>Quantity: ${qty} × ${formatNaira(price)} = ${formatNaira(price * qty)}</p>` : ''}
      <p class="calc-breakdown-total">Total: ${formatNaira(price * qty)}</p>
      <div class="calc-cutting">
        <p class="calc-breakdown-title">Cutting List</p>
        <ul>
          ${cutting
            .map((m) => `<li>${m.material_name}: ${m.quantity} × ${m.cut_length} <span>${m.notes}</span></li>`)
            .join('')}
        </ul>
      </div>
    </div>`;
};

export const mountFrameCalculator = (root) => {
  if (!root) return;

  let defaults = { ...DEFAULTS };
  let frames = [makeFrame(defaults)];
  let expanded = 0;

  root.innerHTML = `
    <div class="calc-defaults">
      <div class="calc-defaults-head">
        <h3>Default Frame Specs</h3>
        <button type="button" class="calc-apply" data-action="apply-all">Apply to all frames</button>
      </div>
      <p class="calc-hint">Set once here, then just add each frame's dimensions. Every frame can still be edited individually.</p>
      ${specFieldsHtml(defaults, 'default')}
    </div>
    <div class="calc-frames" data-role="frames"></div>
    <div class="calc-actions">
      <button type="button" class="calc-add" data-action="add">+ Add Frame</button>
    </div>
    <div class="calc-total">
      <span>Frames Total</span>
      <strong data-role="total">${formatNaira(0)}</strong>
    </div>`;

  const framesEl = root.querySelector('[data-role="frames"]');
  const totalEl = root.querySelector('[data-role="total"]');

  // Recomputes prices, badges and the cutting list in place, without touching
  // the inputs — so typing is never interrupted by a re-render.
  const refresh = () => {
    frames.forEach((f, i) => {
      const article = framesEl.querySelector(`article[data-index="${i}"]`);
      if (!article) return;
      const price = calculateFramePrice(
        f.frame_type,
        f.width,
        f.height,
        f.panel_type,
        f.number_of_doors,
        f.finish_type
      );
      const qty = quantityOf(f);
      const overrides = SPEC_FIELDS.filter((field) => f[field] !== defaults[field]).length;

      const priceEl = article.querySelector('.calc-frame-price');
      if (priceEl) priceEl.textContent = formatNaira(price * qty);

      const badgeEl = article.querySelector('.calc-badge');
      if (badgeEl) badgeEl.textContent = f.frame_type;

      const warnEl = article.querySelector('.calc-badge-warn');
      if (warnEl) {
        if (overrides > 0) {
          warnEl.textContent = `${overrides} override${overrides > 1 ? 's' : ''}`;
        } else {
          warnEl.remove();
        }
      } else if (overrides > 0) {
        badgeEl?.insertAdjacentHTML(
          'afterend',
          `<span class="calc-badge calc-badge-warn">${overrides} override${overrides > 1 ? 's' : ''}</span>`
        );
      }

      const summary = article.querySelector('.calc-specs-wrap > summary');
      if (summary) {
        summary.textContent = `Edit frame specs${overrides > 0 ? ` (${overrides} override${overrides > 1 ? 's' : ''})` : ''}`;
      }

      // Replace only the breakdown's contents so the element (and any focus
      // inside it) survives the update.
      const breakdown = article.querySelector('.calc-breakdown');
      if (breakdown) {f
        const template = document.createElement('template');
        template.innerHTML = breakdownHtml(f).trim();
        const next = template.content.firstElementChild;
        if (next) {
          breakdown.replaceChildren(...next.childNodes);
          breakdown.className = next.className;
        }
      }
    });

    const total = frames.reduce(
      (sum, f) =>
        sum +
        calculateFramePrice(f.frame_type, f.width, f.height, f.panel_type, f.number_of_doors, f.finish_type) *
          quantityOf(f),
      0
    );
    totalEl.textContent = formatNaira(total);
  };

  const render = () => {
    framesEl.innerHTML = frames
      .map((f, i) => {
        const price = calculateFramePrice(
          f.frame_type,
          f.width,
          f.height,
          f.panel_type,
          f.number_of_doors,
          f.finish_type
        );
        const qty = quantityOf(f);
        const overrides = SPEC_FIELDS.filter((field) => f[field] !== defaults[field]).length;
        return `
        <article class="calc-frame" data-index="${i}">
          <header class="calc-frame-head">
            <div>
              <strong>Frame ${i + 1}</strong>
              <span class="calc-badge">${f.frame_type}</span>
              ${overrides > 0 ? `<span class="calc-badge calc-badge-warn">${overrides} override${overrides > 1 ? 's' : ''}</span>` : ''}
              <span class="calc-frame-price">${formatNaira(price * qty)}</span>
            </div>
            <div class="calc-frame-tools">
              <button type="button" data-action="toggle" data-index="${i}">${expanded === i ? 'Hide' : 'Details'}</button>
              ${frames.length > 1 ? `<button type="button" class="calc-remove" data-action="remove" data-index="${i}">Remove</button>` : ''}
            </div>
          </header>
          <div class="calc-grid">
            <label>Description
              <input type="text" data-field="description" data-index="${i}" value="${f.description || ''}" placeholder="e.g. Kitchen Frame">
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
          ${expanded === i ? breakdownHtml(f) : ''}
        </article>`;
      })
      .join('');

    refresh();
  };

  root.addEventListener('input', (event) => {
    const el = event.target;
    const field = el.dataset.field;
    if (!field) return;

    if (el.dataset.prefix === 'default') {
      defaults = { ...defaults, [field]: el.value };
      refresh();
      return;
    }

    const index = Number(el.dataset.index);
    if (Number.isNaN(index) || !frames[index]) return;
    frames[index] = { ...frames[index], [field]: el.value };
    refresh();
  });

  root.addEventListener('change', (event) => {
    const el = event.target;
    if (el.tagName !== 'SELECT' || !el.dataset.field) return;
    if (el.dataset.prefix === 'default') {
      defaults = { ...defaults, [el.dataset.field]: el.value };
      render();
      return;
    }
    const index = Number(el.dataset.index);
    if (Number.isNaN(index) || !frames[index]) return;
    frames[index] = { ...frames[index], [el.dataset.field]: el.value };
    render();
  });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    const index = Number(button.dataset.index);

    if (action === 'add') {
      frames = [...frames, makeFrame(defaults)];
      expanded = frames.length - 1;
    } else if (action === 'remove' && frames.length > 1) {
      frames = frames.filter((_, i) => i !== index);
      expanded = null;
    } else if (action === 'toggle') {
      expanded = expanded === index ? null : index;
    } else if (action === 'apply-all') {
      frames = frames.map((f) => ({ ...f, ...defaults }));
    } else {
      return;
    }
    render();
  });

  render();
};
