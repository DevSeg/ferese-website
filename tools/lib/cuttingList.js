// Material cutting list generator for pleated net frames.
// Ported from dayshef-invoicing-app/backend/utils/cuttingListGenerator.js

import { panelCount } from './pricing.js';

const round3 = (n) => Math.round(n * 1000) / 1000;

export function generateCuttingList(frame) {
  const w = parseFloat(frame.width) || 0;
  const h = parseFloat(frame.height) || 0;
  const doors = panelCount(frame.panel_type, frame.number_of_doors);
  let finalDoors = doors;

  const allowance = frame.frame_type === 'big' ? 0.06 : 0.04;
  const innerAllowance = frame.frame_type === 'big' ? 0.065 : 0.045;
  const netHeightAllowance = frame.frame_type === 'big' ? 0.015 : 0.005;

  const cutW = round3(Math.max(0, w - allowance));
  const cutH = round3(Math.max(0, h - allowance));

  let cutHInner;
  let netWidth;

  // The divisor differs between big and small frames.
  const divisor = frame.finish_type === 'Blind Only' ? 7 : 26;

  if (frame.opening_direction === 'sliding') {
    cutHInner = round3(Math.max(0, h - innerAllowance));
    netWidth = Math.round(Math.max(0, (w - allowance) / divisor) * 1000);
    if (netWidth > 50) {
      netWidth = netWidth - 5;
      finalDoors = 2;
    }
  } else {
    cutHInner = round3(Math.max(0, w - innerAllowance));
    netWidth = Math.round(Math.max(0, (h - allowance) / divisor) * 1000);
    if (netWidth > 50) {
      netWidth = netWidth - 5;
      finalDoors = 2;
    }
  }
  const netHeight = round3(Math.max(0, h - netHeightAllowance));

  const qty = Math.max(1, parseInt(frame.quantity, 10) || 1);

  return [
    { material_name: 'Top Rail', quantity: qty, cut_length: `${cutW} m`, notes: 'Cut exactly to width' },
    { material_name: 'Bottom Rail', quantity: qty, cut_length: `${cutW} m`, notes: 'Cut exactly to width' },
    { material_name: 'Left Outer', quantity: qty, cut_length: `${cutH} m`, notes: 'Cut exactly to height' },
    { material_name: 'Right Outer', quantity: qty, cut_length: `${cutH} m`, notes: 'Cut exactly to height' },
    {
      material_name: 'Inner',
      quantity: finalDoors * qty,
      cut_length: `${cutHInner} m`,
      notes:
        doors === 2
          ? 'Two sliders for double panel'
          : doors === 1 && netWidth > 50
          ? 'Double Inner Because Fold > 50'
          : 'Single Inner',
    },
    { material_name: 'Netting', quantity: qty, cut_length: `${netWidth} Folds × ${netHeight} m`, notes: 'Exact cut, no margins' },
  ];
}
