import { describe, expect, it } from 'vitest';
import { localTime, nextDelivery, positiveDuration, wishlistDue } from './notification-time.js';
import { validPushEndpoint } from './push.js';

describe('notification scheduling boundaries', () => {
  it('debounces additions without exceeding four hours', () => {
    const first = new Date('2027-01-01T10:00:00Z');
    expect(wishlistDue(first, first).toISOString()).toBe('2027-01-01T11:00:00.000Z');
    expect(wishlistDue(first, new Date('2027-01-01T13:59:00Z')).toISOString()).toBe('2027-01-01T14:00:00.000Z');
  });
  it.each([
    ['2027-03-27T23:00:00Z', 'Europe/Paris', '2027-03-28T07:00:00.000Z'],
    ['2027-10-30T23:00:00Z', 'Europe/Paris', '2027-10-31T08:00:00.000Z'],
    ['2027-01-01T20:00:00Z', 'Europe/Paris', '2027-01-02T08:00:00.000Z'],
    ['2027-01-01T08:00:00Z', 'Europe/Paris', '2027-01-01T08:00:00.000Z'],
  ])('defers quiet-hour delivery across DST: %s', (instant, zone, expected) => {
    expect(nextDelivery(new Date(instant), zone).toISOString()).toBe(expected);
  });
  it('uses the user calendar date and validates configurable durations', () => {
    expect(localTime(new Date('2027-01-01T02:00:00Z'), 'America/New_York')).toEqual({ date: '2026-12-31', hour: 21 });
    expect(positiveDuration(undefined, 90, 'retention')).toBe(90);
    expect(positiveDuration('12', 90, 'retention')).toBe(12);
    for (const invalid of ['-1', '0', 'NaN', 'Infinity']) expect(() => positiveDuration(invalid, 90, 'retention')).toThrow();
  });
  it('rejects internal, lookalike and arbitrary push endpoints', () => {
    expect(validPushEndpoint('https://fcm.googleapis.com/fcm/send/test')).toBe(true);
    expect(validPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/test')).toBe(true);
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://127.0.0.1/x',
      'https://fcm.googleapis.com.attacker.test/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:444/x']) {
      expect(validPushEndpoint(endpoint)).toBe(false);
    }
  });
});
