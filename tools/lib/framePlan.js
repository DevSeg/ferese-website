const escapeXml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[char]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const ROOM_WIDTH = 320;
const ROOM_HEIGHT = 210;
const FRAME_PADDING = 24;
const SVG_WIDTH = 720;

const normalizeLocations = (locations) => {
  if (Array.isArray(locations) && locations.length) {
    return locations.map((location, index) => ({
      id: String(location.id || `location-${index + 1}`),
      name: String(location.name || `Room ${index + 1}`),
    }));
  }
  return [{ id: 'location-1', name: 'Room 1' }];
};

export const getFramePlanGeometry = (locations = [], { compact = false } = {}) => {
  const count = Math.max(1, locations.length);
  const columns = Math.min(2, count);
  const rows = Math.ceil(count / columns);
  const roomWidth = ROOM_WIDTH;
  const roomHeight = compact ? 80 : ROOM_HEIGHT;
  const horizontalGap = columns === 1 ? 0 : 24;
  const horizontalStart = (SVG_WIDTH - (columns * roomWidth + (columns - 1) * horizontalGap)) / 2;
  const top = compact ? 28 : 56;
  const verticalGap = compact ? 10 : 44;
  const legendY = top + rows * roomHeight + (rows - 1) * verticalGap + (compact ? 18 : 40);
  const height = legendY + (compact ? 36 : 45);
  const rooms = locations.map((location, index) => ({
    id: location.id,
    name: location.name,
    x: horizontalStart + (index % columns) * (roomWidth + horizontalGap),
    y: top + Math.floor(index / columns) * (roomHeight + verticalGap),
    width: roomWidth,
    height: roomHeight,
  }));
  return { width: SVG_WIDTH, height, rooms, legendY, framePadding: compact ? 12 : FRAME_PADDING, compact };
};

const framePosition = (frame) => {
  const legacyPosition = Number(frame.layout_position);
  if (frame.layout_x !== undefined && frame.layout_y !== undefined) {
    const rawX = Number(frame.layout_x);
    const rawY = Number(frame.layout_y);
    return {
      x: clamp(Number.isFinite(rawX) ? rawX : 50, 0, 100),
      y: clamp(Number.isFinite(rawY) ? rawY : 50, 0, 100),
    };
  }
  const legacy = clamp(Number.isFinite(legacyPosition) ? legacyPosition : 50, 0, 100);
  switch (frame.layout_wall) {
    case 'top':
      return { x: legacy, y: 8 };
    case 'left':
      return { x: 8, y: legacy };
    case 'right':
      return { x: 92, y: legacy };
    default:
      return { x: legacy, y: 92 };
  }
};

export const renderFramePlanSvg = (frames = [], suppliedLocations = [], options = {}) => {
  const locations = normalizeLocations(suppliedLocations);
  const geometry = getFramePlanGeometry(locations, options);
  const roomById = new Map(geometry.rooms.map((room) => [room.id, room]));
  const roomMarkup = geometry.rooms
    .map(
      (room, index) => `
        <g class="plan-room" data-room-id="${escapeXml(room.id)}">
          <text x="${room.x + room.width / 2}" y="${room.y - (geometry.compact ? 8 : 16)}" fill="#103c3b" font-size="${geometry.compact ? 11 : 15}" font-weight="bold" text-anchor="middle">${escapeXml(room.name)}</text>
          <rect x="${room.x}" y="${room.y}" width="${room.width}" height="${room.height}" rx="5" fill="#f3f6f7" stroke="#26363c" stroke-width="5" />
          <text x="${room.x + room.width / 2}" y="${room.y + room.height / 2 + 5}" fill="#aab7bb" fill-opacity="0.55" font-size="${geometry.compact ? 10 : 15}" font-weight="bold" text-anchor="middle">INTERIOR</text>
          <text x="${room.x + 8}" y="${room.y + (geometry.compact ? 11 : 16)}" fill="#656c67" font-size="${geometry.compact ? 7 : 9}" font-weight="bold">LOCATION ${index + 1}</text>
        </g>`
    )
    .join('');

  const markers = frames
    .map((frame, index) => {
      const locationId = frame.layout_location_id || locations[0].id;
      const room = roomById.get(locationId) || geometry.rooms[0];
      const position = framePosition(frame);
      const x = room.x + FRAME_PADDING + (position.x / 100) * (room.width - FRAME_PADDING * 2);
      const y = room.y + FRAME_PADDING + (position.y / 100) * (room.height - FRAME_PADDING * 2);
      const quantity = Math.max(1, parseInt(frame.quantity, 10) || 1);
      const rawName = frame.description?.trim() || `Frame ${index + 1}`;
      const name = escapeXml(`${rawName}${quantity > 1 ? ` × ${quantity}` : ''}`);
      const doublePanel = frame.panel_type && frame.panel_type !== 'single';
      const width = parseFloat(frame.width) || 0;
      const height = parseFloat(frame.height) || 0;
      const isHorizontal = !height || width >= height;
      const aspect = isHorizontal ? width / Math.max(height, 0.1) : height / Math.max(width, 0.1);
      const frameLength = geometry.compact
        ? Math.min(48, Math.max(30, 28 + aspect * 5))
        : Math.min(68, Math.max(40, 38 + aspect * 8));
      const frameStart = frameLength / 2;
      const lineCoordinates = isHorizontal
        ? `x1="${x - frameStart}" y1="${y}" x2="${x + frameStart}" y2="${y}"`
        : `x1="${x}" y1="${y - frameStart}" x2="${x}" y2="${y + frameStart}"`;
      const divider = doublePanel
        ? isHorizontal
          ? `<line x1="${x}" y1="${y - (geometry.compact ? 5 : 7)}" x2="${x}" y2="${y + (geometry.compact ? 5 : 7)}" stroke="#bd5837" stroke-width="3" />`
          : `<line x1="${x - (geometry.compact ? 5 : 7)}" y1="${y}" x2="${x + (geometry.compact ? 5 : 7)}" y2="${y}" stroke="#bd5837" stroke-width="3" />`
        : '';
      const labelY = geometry.compact
        ? Math.min(y + frameStart + 15, room.y + room.height - 3)
        : y + frameStart + 15;
      return `
        <g class="plan-marker" data-frame-index="${index}" data-room-id="${escapeXml(room.id)}" role="img" aria-label="${escapeXml(`Frame ${index + 1}: ${rawName}${quantity > 1 ? `, quantity ${quantity}` : ''}, ${room.name}`)}">
          <line class="plan-frame-track" ${lineCoordinates} stroke="#8fc8d3" stroke-width="${geometry.compact ? 6 : 8}" stroke-linecap="round" />
          <line class="plan-frame-accent" ${lineCoordinates} stroke="#bd5837" stroke-width="${geometry.compact ? 2 : 3}" stroke-linecap="round" />
          ${divider}
          <circle class="plan-frame-number" cx="${x}" cy="${y}" r="${geometry.compact ? 8 : 11}" fill="#bd5837" stroke="#ffffff" stroke-width="2" />
          <text x="${x}" y="${y + (geometry.compact ? 3 : 4)}" fill="#ffffff" font-size="${geometry.compact ? 8 : 11}" font-weight="bold" text-anchor="middle">${index + 1}</text>
          <text x="${x}" y="${labelY}" fill="#103c3b" font-size="${geometry.compact ? 7 : 10}" font-weight="bold" text-anchor="middle">${name}</text>
        </g>`;
    })
    .join('');

  return `
    <svg class="quote-plan-svg" width="${geometry.width}" height="${geometry.height}" viewBox="0 0 ${geometry.width} ${geometry.height}" role="img" aria-label="Floor plan showing separate locations and frame positions">
      ${roomMarkup}
      ${markers}
      <g class="plan-legend">
        <line x1="152" y1="${geometry.legendY}" x2="202" y2="${geometry.legendY}" stroke="#8fc8d3" stroke-width="${geometry.compact ? 6 : 8}" stroke-linecap="round" />
        <line x1="152" y1="${geometry.legendY}" x2="202" y2="${geometry.legendY}" stroke="#bd5837" stroke-width="${geometry.compact ? 2 : 3}" stroke-linecap="round" />
        <text x="210" y="${geometry.legendY + 4}" fill="#656c67" font-size="${geometry.compact ? 9 : 12}">Net frame</text>
        <line x1="328" y1="${geometry.legendY}" x2="378" y2="${geometry.legendY}" stroke="#26363c" stroke-width="${geometry.compact ? 6 : 8}" stroke-linecap="round" />
        <text x="386" y="${geometry.legendY + 4}" fill="#656c67" font-size="${geometry.compact ? 9 : 12}">Exterior wall</text>
        <circle cx="533" cy="${geometry.legendY}" r="${geometry.compact ? 8 : 10}" fill="#bd5837" stroke="#ffffff" stroke-width="2" />
        <text x="533" y="${geometry.legendY + (geometry.compact ? 3 : 4)}" fill="#ffffff" font-size="${geometry.compact ? 9 : 12}" font-weight="bold" text-anchor="middle">#</text>
        <text x="550" y="${geometry.legendY + 4}" fill="#656c67" font-size="${geometry.compact ? 9 : 12}">Frame number</text>
      </g>
      <text x="360" y="${geometry.height - 5}" fill="#656c67" font-size="${geometry.compact ? 8 : 11}" text-anchor="middle">Top-down view · indicative, not to scale</text>
    </svg>`;
};
