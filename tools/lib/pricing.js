// Shared pricing + panel definitions for pleated net frames.
// Ported from dayshef-invoicing-app/backend/utils/{panels,priceCalculator}.js

export const PANEL_TYPES = {
  single: { key: 'single', label: 'Single Panel', surcharge: 0, panels: 1 },
  double: { key: 'double', label: 'Double Panel', surcharge: 15000, panels: 1 },
  double_magnet: { key: 'double_magnet', label: 'Double Panel + Magnet', surcharge: 20000, panels: 2 },
  double_woolpie: { key: 'double_woolpie', label: 'Double panel + Woolpie', surcharge: 15000, panels: 2 },
};

export const FINISH_TYPES = ['Nets Only', 'Blind Only', 'Blind and Net'];

// Rate (₦) per square metre, keyed by finish type then frame type.
export const FINISH_PRICING = {
  'Nets Only': { small: 35000, big: 40000 },
  'Blind Only': { small: 60000, big: 70000 },
  'Blind and Net': { small: 75000, big: 85000 },
};

export const DEFAULT_FINISH = 'Nets Only';

export const FRAME_TYPES = ['small', 'big'];
export const OPENING_TYPES = ['sliding', 'up_down'];
export const FRAME_COLOURS = ['black', 'white', 'grey'];
export const NET_COLOURS = ['black', 'grey', 'any', 'n/a'];

export const panelLabel = (panelType, numberOfDoors) => {
  if (panelType && PANEL_TYPES[panelType]) return PANEL_TYPES[panelType].label;
  return Number(numberOfDoors) === 2 ? PANEL_TYPES.double_magnet.label : PANEL_TYPES.single.label;
};

export const panelCount = (panelType, numberOfDoors) => {
  if (panelType && PANEL_TYPES[panelType]) return PANEL_TYPES[panelType].panels;
  return Number(numberOfDoors) === 2 ? 2 : 1;
};

export const rateFor = (finishType, frameType) => {
  const finish = FINISH_PRICING[finishType] ? finishType : DEFAULT_FINISH;
  return FINISH_PRICING[finish][frameType] || 0;
};

// Billing: the AREA is floored at 1 m² (not each side).
export const billableArea = (width, height) =>
  Math.max(1, (parseFloat(width) || 0) * (parseFloat(height) || 0));

export const panelSurcharge = (panelType, numberOfDoors) => {
  if (panelType && PANEL_TYPES[panelType]) return PANEL_TYPES[panelType].surcharge;
  return Number(numberOfDoors) === 2 ? PANEL_TYPES.double_magnet.surcharge : 0;
};

export const calculateFramePrice = (frameType, width, height, panelType, numberOfDoors, finishType) => {
  const rate = rateFor(finishType, frameType);
  if (!rate) throw new Error(`Invalid frame type: ${frameType}`);
  const base = billableArea(width, height) * rate;
  return Math.round((base + panelSurcharge(panelType, numberOfDoors)) * 100) / 100;
};

export const quantityOf = (frame) => Math.max(1, parseInt(frame.quantity, 10) || 1);

export const calculateTotalAmount = (frames) =>
  frames.reduce(
    (total, f) =>
      total +
      calculateFramePrice(f.frame_type, f.width, f.height, f.panel_type, f.number_of_doors, f.finish_type) *
        quantityOf(f),
    0
  );

export const formatNaira = (value) =>
  '₦' + (parseFloat(value) || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// VAT is charged on the frames subtotal only (not installation/transportation).
export const VAT_RATE = 0.075;

export const vatFor = (framesTotal) => Math.round((parseFloat(framesTotal) || 0) * VAT_RATE * 100) / 100;
