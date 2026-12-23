const ROOM = { x: 135, y: 58, width: 450, height: 260 };

const escapeXml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[char]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const renderFramePlanSvg = (frames = []) => {
  const markers = frames
    .map((frame, index) => {
      const rawPosition = Number(frame.layout_position);
      const position = clamp(Number.isFinite(rawPosition) ? rawPosition : 50, 0, 100) / 100;
      const quantity = Math.max(1, parseInt(frame.quantity, 10) || 1);
      const rawName = frame.description?.trim() || `Frame ${index + 1}`;
      const name = escapeXml(`${rawName}${quantity > 1 ? ` × ${quantity}` : ''}`);
      const wall = frame.layout_wall || 'bottom';
      let x;
      let y;
      let line;
      let label;
      let labelAnchor = 'middle';

      if (wall === 'top' || wall === 'bottom') {
        x = ROOM.x + 32 + position * (ROOM.width - 64);
        y = wall === 'top' ? ROOM.y : ROOM.y + ROOM.height;
        line = `<line x1="${x - 30}" y1="${y}" x2="${x + 30}" y2="${y}" stroke="#8fc8d3" stroke-width="8" />`;
        label = wall === 'top' ? `x="${x}" y="${y + 27}"` : `x="${x}" y="${y - 13}"`;
      } else {
        x = wall === 'left' ? ROOM.x : ROOM.x + ROOM.width;
        y = ROOM.y + 28 + position * (ROOM.height - 56);
        line = `<line x1="${x}" y1="${y - 27}" x2="${x}" y2="${y + 27}" stroke="#8fc8d3" stroke-width="8" />`;
        labelAnchor = wall === 'left' ? 'end' : 'start';
        label = wall === 'left' ? `x="${x - 13}" y="${y + 4}"` : `x="${x + 13}" y="${y + 4}"`;
      }

      return `
        <g class="plan-marker" data-frame-index="${index}" role="img" aria-label="${escapeXml(`Frame ${index + 1}: ${rawName}${quantity > 1 ? `, quantity ${quantity}` : ''}, ${wall} wall`)}">
          ${line.replace('<line ', '<line class="plan-frame-line" ')}
          <circle class="plan-frame-number" cx="${x}" cy="${y}" r="12" fill="#bd5837" />
          <text class="plan-frame-number-text" x="${x}" y="${y + 4}" fill="#ffffff" font-size="12" font-weight="bold" text-anchor="middle">${index + 1}</text>
          <text class="plan-frame-label" ${label} fill="#103c3b" font-size="12" font-weight="bold" text-anchor="${labelAnchor}">${name}</text>
        </g>`;
    })
    .join('');

  return `
    <svg class="quote-plan-svg" width="720" height="410" viewBox="0 0 720 410" role="img" aria-label="Top-down room plan showing frame positions">
      <text class="plan-exterior" x="360" y="34" text-anchor="middle" fill="#656c67" font-size="12" font-weight="bold">EXTERIOR WALLS</text>
      <rect x="${ROOM.x}" y="${ROOM.y}" width="${ROOM.width}" height="${ROOM.height}" fill="#f3f6f7" />
      <rect class="plan-room-outline" x="${ROOM.x}" y="${ROOM.y}" width="${ROOM.width}" height="${ROOM.height}" fill="none" stroke="#26363c" stroke-width="8" />
      <text class="plan-interior" x="360" y="194" text-anchor="middle" fill="#aab7bb" font-size="16" font-weight="bold">INTERIOR</text>
      ${markers}
      <g class="plan-legend">
        <line x1="152" y1="366" x2="202" y2="366" stroke="#8fc8d3" stroke-width="8" />
        <text x="210" y="370" fill="#656c67" font-size="12">Net frame</text>
        <line class="plan-legend-wall" x1="328" y1="366" x2="378" y2="366" stroke="#26363c" stroke-width="8" />
        <text x="386" y="370" fill="#656c67" font-size="12">Exterior wall</text>
        <circle cx="533" cy="366" r="10" fill="#bd5837" />
        <text class="plan-legend-number" x="533" y="370" fill="#ffffff" font-size="12" font-weight="bold" text-anchor="middle">#</text>
        <text x="550" y="370" fill="#656c67" font-size="12">Frame number</text>
      </g>
      <text class="plan-scale-note" x="360" y="398" text-anchor="middle" fill="#656c67" font-size="11">Top-down view · indicative, not to scale</text>
    </svg>`;
};
