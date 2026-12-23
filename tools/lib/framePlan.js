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

export const getFramePlanGeometry = (locations = []) => {
  const count = Math.max(1, locations.length);
  const columns = Math.min(2, count);
  const rows = Math.ceil(count / columns);
  const roomWidth = columns === 1 ? ROOM_WIDTH : 320;
  const roomHeight = ROOM_HEIGHT;
  const horizontalGap = columns === 1 ? 0 : 24;
  const horizontalStart = (SVG_WIDTH - (columns * roomWidth + (columns - 1) * horizontalGap)) / 2;
  const top = 56;
  const verticalGap = 44;
  const legendY = top + rows * roomHeight + (rows - 1) * verticalGap + 40;
  const height = legendY + 45;
  const rooms = locations.map((location, index) => ({
    id: location.id,
    name: location.name,
    x: horizontalStart + (index % columns) * (roomWidth + horizontalGap),
    y: top + Math.floor(index / columns) * (roomHeight + verticalGap),
    width: roomWidth,
    height: roomHeight,
  }));
  return { width: SVG_WIDTH, height, rooms, legendY, framePadding: FRAME_PADDING };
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

export const renderFramePlanSvg = (frames = [], suppliedLocations = []) => {
  const locations = normalizeLocations(suppliedLocations);
  const geometry = getFramePlanGeometry(locations);
  const roomById = new Map(geometry.rooms.map((room) => [room.id, room]));
  const roomMarkup = geometry.rooms
    .map(
      (room, index) => `
        <g class="plan-room" data-room-id="${escapeXml(room.id)}">
          <text x="${room.x + room.width / 2}" y="${room.y - 16}" fill="#103c3b" font-size="15" font-weight="bold" text-anchor="middle">${escapeXml(room.name)}</text>
          <rect x="${room.x}" y="${room.y}" width="${room.width}" height="${room.height}" rx="5" fill="#f3f6f7" stroke="#26363c" stroke-width="5" />
          <text x="${room.x + room.width / 2}" y="${room.y + room.height / 2 + 5}" fill="#aab7bb" font-size="15" font-weight="bold" text-anchor="middle">INTERIOR</text>
          <text x="${room.x + 8}" y="${room.y + 16}" fill="#656c67" font-size="9" font-weight="bold">LOCATION ${index + 1}</text>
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
      const divider = doublePanel
        ? `<line x1="${x}" y1="${y - 10}" x2="${x}" y2="${y + 10}" stroke="#bd5837" stroke-width="2" />`
        : '';
      return `
        <g class="plan-marker" data-frame-index="${index}" data-room-id="${escapeXml(room.id)}" role="img" aria-label="${escapeXml(`Frame ${index + 1}: ${rawName}${quantity > 1 ? `, quantity ${quantity}` : ''}, ${room.name}`)}">
          <rect x="${x - 24}" y="${y - 13}" width="48" height="26" rx="3" fill="#ffffff" stroke="#bd5837" stroke-width="3" />
          ${divider}
          <circle cx="${x}" cy="${y}" r="9" fill="#103c3b" />
          <text x="${x}" y="${y + 3.5}" fill="#ffffff" font-size="9" font-weight="bold" text-anchor="middle">${index + 1}</text>
          <text x="${x}" y="${y + 27}" fill="#103c3b" font-size="10" font-weight="bold" text-anchor="middle">${name}</text>
        </g>`;
    })
    .join('');

  return `
    <svg class="quote-plan-svg" width="${geometry.width}" height="${geometry.height}" viewBox="0 0 ${geometry.width} ${geometry.height}" role="img" aria-label="Floor plan showing separate locations and frame positions">
      ${roomMarkup}
      ${markers}
      <g class="plan-legend">
        <line x1="152" y1="${geometry.legendY}" x2="202" y2="${geometry.legendY}" stroke="#8fc8d3" stroke-width="8" />
        <text x="210" y="${geometry.legendY + 4}" fill="#656c67" font-size="12">Frame</text>
        <rect x="328" y="${geometry.legendY - 7}" width="44" height="14" fill="#ffffff" stroke="#bd5837" stroke-width="2" />
        <text x="386" y="${geometry.legendY + 4}" fill="#656c67" font-size="12">Frame position</text>
        <circle cx="533" cy="${geometry.legendY}" r="10" fill="#103c3b" />
        <text x="533" y="${geometry.legendY + 4}" fill="#ffffff" font-size="12" font-weight="bold" text-anchor="middle">#</text>
        <text x="550" y="${geometry.legendY + 4}" fill="#656c67" font-size="12">Frame number</text>
      </g>
      <text x="360" y="${geometry.height - 8}" fill="#656c67" font-size="11" text-anchor="middle">Top-down view · indicative, not to scale</text>
    </svg>`;
};
