// Entry point for tools.html — mounts the standalone modules.

import { mountFrameCalculator } from './frame-calculator.js';
import { mountQuoteGenerator } from './quote-generator.js';
import { mountInvoiceGenerator } from './invoice-generator.js';

const tabs = Array.from(document.querySelectorAll('.tools-tab'));
const panels = {
  calculator: document.getElementById('panel-calculator'),
  quote: document.getElementById('panel-quote'),
  invoice: document.getElementById('panel-invoice'),
};

const mounted = new Set();
let invoiceApi = null;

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
  if (name === 'quote') {
    mountQuoteGenerator(document.getElementById('quote-generator'), {
      onConvertToInvoice: (quote) => {
        activate('invoice');
        invoiceApi?.prefillFromQuote(quote);
      },
    });
  }
  if (name === 'invoice') invoiceApi = mountInvoiceGenerator(document.getElementById('invoice-generator'));
};

tabs.forEach((tab) => {
  tab.addEventListener('click', () => activate(tab.id.replace('tab-', '')));
});

const initial = ['#invoice', '#quote'].includes(window.location.hash) ? window.location.hash.slice(1) : 'calculator';
activate(initial);
