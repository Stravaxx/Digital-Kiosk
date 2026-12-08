const { DateTime } = require('luxon');

function parseInstant(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = DateTime.fromISO(value, { setZone: true });
  return parsed.isValid ? parsed.toMillis() : null;
}

function parseLocalDate(value, timeZone, fieldName) {
  const parsed = DateTime.fromISO(String(value || ''), { zone: timeZone });
  if (!parsed.isValid || parsed.toISODate() !== value) {
    throw new TypeError(`${fieldName} must be a valid ISO date`);
  }
  return parsed.startOf('day');
}

function findRoomSnapshot(snapshots, roomId, eventStart) {
  const roomSnapshots = snapshots
    .filter((snapshot) => snapshot.roomId === roomId)
    .map((snapshot) => ({
      snapshot,
      capturedAt: parseInstant(snapshot.capturedAt)
    }))
    .filter((item) => item.capturedAt !== null)
    .sort((left, right) => left.capturedAt - right.capturedAt);

  const preceding = roomSnapshots.filter((item) => item.capturedAt <= eventStart);
  return preceding.at(-1)?.snapshot || roomSnapshots[0]?.snapshot || null;
}

function mergeIntervalDuration(intervals) {
  if (intervals.length === 0) return 0;
  intervals.sort((left, right) => left[0] - right[0]);

  let durationMs = 0;
  let currentStart = intervals[0][0];
  let currentEnd = intervals[0][1];

  for (const [start, end] of intervals.slice(1)) {
    if (start > currentEnd) {
      durationMs += currentEnd - currentStart;
      currentStart = start;
      currentEnd = end;
    } else {
      currentEnd = Math.max(currentEnd, end);
    }
  }

  durationMs += currentEnd - currentStart;
  return Math.round(durationMs / 60000);
}

function aggregateRoomUsageByDay({
  events = [],
  rooms = [],
  roomSnapshots = [],
  from,
  to,
  timeZone
} = {}) {
  if (!timeZone || !DateTime.now().setZone(timeZone).isValid) {
    throw new TypeError('timeZone must be a valid IANA timezone');
  }

  const rangeStart = parseLocalDate(from, timeZone, 'from');
  const rangeEnd = parseLocalDate(to, timeZone, 'to').plus({ days: 1 });
  if (rangeEnd <= rangeStart) {
    throw new RangeError('to must be on or after from');
  }

  const rangeStartMs = rangeStart.toMillis();
  const rangeEndMs = rangeEnd.toMillis();
  const roomsById = new Map(rooms.map((room) => [room.id, room]));
  const intervalsByRoomDay = new Map();
  const identityByRoomDay = new Map();

  for (const event of events) {
    const roomId = String(event.roomId || '').trim();
    const status = String(event.status || '').trim().toLowerCase();
    if (!roomId || status === 'cancelled' || status === 'canceled' || event.cancelled === true) continue;

    const eventStart = parseInstant(event.startAt || event.start);
    const eventEnd = parseInstant(event.endAt || event.end);
    if (eventStart === null || eventEnd === null || eventEnd <= eventStart) continue;
    if (eventEnd <= rangeStartMs || eventStart >= rangeEndMs) continue;

    const room = roomsById.get(roomId) || null;
    const snapshot = findRoomSnapshot(roomSnapshots, roomId, eventStart);
    const roomName = String(snapshot?.roomName || room?.name || event.roomName || roomId);
    const roomStatus = room
      ? (room.deletedAt || ['deleted', 'archived'].includes(String(room.status || '').toLowerCase()) ? 'deleted' : 'active')
      : (snapshot ? 'deleted' : 'unknown');

    let cursor = DateTime.fromMillis(Math.max(eventStart, rangeStartMs), { zone: timeZone });
    const clippedEnd = Math.min(eventEnd, rangeEndMs);

    while (cursor.toMillis() < clippedEnd) {
      const dayStart = cursor.startOf('day');
      const dayEnd = dayStart.plus({ days: 1 });
      const start = Math.max(cursor.toMillis(), dayStart.toMillis());
      const end = Math.min(clippedEnd, dayEnd.toMillis());
      const dateKey = dayStart.toISODate();
      const key = `${roomId}\u0000${dateKey}`;
      const intervals = intervalsByRoomDay.get(key) || [];
      intervals.push([start, end]);
      intervalsByRoomDay.set(key, intervals);
      identityByRoomDay.set(key, { roomId, roomName, roomStatus, dateKey });
      cursor = dayEnd;
    }
  }

  return [...intervalsByRoomDay.entries()]
    .map(([key, intervals]) => ({
      ...identityByRoomDay.get(key),
      minutesUsed: mergeIntervalDuration(intervals)
    }))
    .filter((record) => record.minutesUsed > 0)
    .sort((left, right) => left.dateKey.localeCompare(right.dateKey) || left.roomId.localeCompare(right.roomId));
}

module.exports = { aggregateRoomUsageByDay };