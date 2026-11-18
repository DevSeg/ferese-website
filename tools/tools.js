// Entry point for tools.html — mounts the standalone modules.

import { mountFrameCalculator } from './frame-calculator.js';
import { mountInvoiceGenerator } from './invoice-generator.js';

const tabs = Array.from(document.querySelectorAll('.tools-tab'));
const panels = {
  calculator: document.getElementById('panel-calculator'),
  invoice: document.getElementById('panel-invoice'),
};

const mounted = new Set();

const activate = (name) => {
  tabs.forEach((tab) => {
    const isActive = tab.id === `tab-${name}`;
    tab.setAttribute('aria-selected', String(isActive));
  });
  Object.entries(panels).forEach(([key, panel]) => {
    panel.hidden = key !== name;
  });

  if (mounted.has(name)) return;
  mounted.add(name);
  if (name === 'calculator') mountFrameCalculator(document.getElementById('frame-calculator'));
  if (name === 'invoice') mountInvoiceGenerator(document.getElementById('invoice-generator'));
};

tabs.forEach((tab) => {
  tab.addEventListener('click', () => activate(tab.id.replace('tab-', '')));
});

const initial = window.location.hash === '#invoice' ? 'invoice' : 'calculator';
activate(initial);
