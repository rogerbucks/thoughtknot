// When a reminder shows (#3498): times in the user's time zone, and quiet time, which holds reminders back until it ends.
// The server and both apps use these, so they always agree.

const DAY = 24 * 60 * 60 * 1000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isClock = (text) => typeof text === 'string' && CLOCK.test(text);
export const isZone = (name) => {
  try {
    return typeof name === 'string' && Boolean(new Intl.DateTimeFormat('en', { timeZone: name }));
  } catch {
    return false;
  }
};

/** Off until the user turns it on. No zone means the one of the device. */
export const FIRST_SETTINGS = Object.freeze({
  isOn: false,
  isQuiet: true,
  from: '21:00',
  to: '08:00',
  zone: null,
  onMac: false,
});

const formats = new Map();
function formatOf(zone) {
  const key = zone || '';
  if (!formats.has(key)) {
    const part = '2-digit';
    const shape = { year: 'numeric', month: part, day: part, hour: part, minute: part, hourCycle: 'h23' };
    formats.set(key, new Intl.DateTimeFormat('en-CA', { ...shape, ...(zone && { timeZone: zone }) }));
  }
  return formats.get(key);
}

/** The day and the time on the clock there, such as `2027-01-05` and `18:00`. */
export function clockAt(instant, zone) {
  const parts = Object.fromEntries(
    formatOf(zone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

const asUtc = ({ day, time }) => Date.parse(`${day}T${time}:00Z`);

/** The instant of a day and a time there. A time that the clocks skip becomes the one just after it. */
export function instantAt(day, time, zone) {
  const wanted = asUtc({ day, time });
  const offset = (at) => asUtc(clockAt(at, zone)) - at;
  const first = wanted - offset(wanted);
  const second = wanted - offset(first);
  return Math.max(second, wanted - offset(second));
}

export const dayAfter = (day, count = 1) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);

/** When the quiet time that is on now ends, or null outside it. */
export function quietUntil({ isQuiet, from, to }, now, zone) {
  if (!isQuiet || from === to) return null;
  const { day, time } = clockAt(now, zone);
  const isOverNight = from > to;
  const isIn = isOverNight ? time >= from || time < to : time >= from && time < to;
  if (!isIn) return null;
  return instantAt(isOverNight && time >= from ? dayAfter(day) : day, to, zone);
}

/** The reminders to show now, the oldest first, and how many wait for quiet time to end. */
export function dueNow(reminders, settings, now, zone = settings.zone) {
  const past = settings.isOn ? reminders.filter((one) => one.due <= now).sort((a, b) => a.due - b.due) : [];
  const until = quietUntil(settings, now, zone);
  return until === null ? { due: past, held: 0, until } : { due: [], held: past.length, until };
}

/** The times that are offered first. This evening is left out once it is near. */
export function offeredTimes(now, zone) {
  const { day, time } = clockAt(now, zone);
  return [
    ['hour', now + 60 * 60 * 1000],
    ...(time < '17:00' ? [['evening', instantAt(day, '18:00', zone)]] : []),
    ['tomorrow', instantAt(dayAfter(day), '09:00', zone)],
    ['week', instantAt(dayAfter(day, 7), '09:00', zone)],
  ];
}
