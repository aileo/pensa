export const localTime = (now: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const part = (key: string) => parts.find(p => p.type === key)!.value;
  return { date: `${part('year')}-${part('month')}-${part('day')}`, hour: Number(part('hour')) };
};

export const quiet = (now: Date, zone: string) => {
  const { hour } = localTime(now, zone);
  return hour < 9 || hour >= 21;
};

export function nextDelivery(now: Date, zone: string) {
  if (!quiet(now, zone)) return now;
  // Stepping through instants rather than offset arithmetic also handles DST changes.
  const candidate = new Date(Math.ceil(now.getTime() / 60_000) * 60_000);
  for (let minute = 0; minute <= 26 * 60; minute++) {
    if (!quiet(candidate, zone)) return candidate;
    candidate.setTime(candidate.getTime() + 60_000);
  }
  throw new Error('Unable to calculate notification delivery time');
}

export const wishlistDue = (first: Date, last: Date) =>
  new Date(Math.min(first.getTime() + 4 * 3_600_000, last.getTime() + 3_600_000));

export function positiveDuration(value: string | undefined, fallback: number, name: string) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number`);
  return parsed;
}
