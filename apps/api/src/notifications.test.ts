import { randomUUID, createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, notifications } from './app.js';
import { pool } from './db.js';
import { emitNotification, emitReservation, type NotificationRow } from './notification-events.js';
import { deliverNotifications } from './notification-delivery.js';
import { notificationTypes, type NotificationPreferences, type NotificationType } from '../../../packages/contracts/src/index.js';
import { generateVAPIDKeys } from 'web-push';
import { pushConfiguration } from './push.js';
import * as push from './push.js';

const homes = Array.from({ length: 4 }, () => randomUUID());
const family = randomUUID();
const duplicateFamily = randomUUID();
const occasion = randomUUID();
const users = Object.fromEntries(['owner', 'actor', 'viewer', 'guest', 'outsider', 'managed'].map(name => [name, randomUUID()]));
const cookies: Record<string, string> = {};
const now = new Date(`${new Date().toISOString().slice(0, 10)}T10:00:00Z`);
let server: Server;
let base: string;
async function call(as: string, path: string, method = 'GET', body?: unknown) {
  return fetch(`${base}/api${path}`, {
    method, headers: { cookie: cookies[as] ?? '', 'content-type': 'application/json', origin: 'http://localhost:5173', 'accept-language': 'en' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function emit(type: NotificationType, wishIds: string[] = []) {
  await notifications.transaction(client => emitNotification(client, type, users.actor,
    { ownerId: users.owner, wishIds }, [users.viewer, users.owner, users.actor, users.managed], now));
}
async function wish() {
  return (await pool.query<{ id: string }>("INSERT INTO wishes(owner_id,title,url) VALUES($1,'Notification test wish','https://example.com') RETURNING id", [users.owner])).rows[0].id;
}
async function reservation() {
  const response = await call('actor', '/reservations', 'POST', {
    wishId: await wish(), occasionIds: [{ id: occasion, year: 2027 }], participantIds: [users.viewer], openToContributions: true,
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}
async function device(user = 'viewer') {
  return (await pool.query<{ id: string }>(`INSERT INTO push_subscriptions(user_id,session_hash,endpoint,p256dh,auth,created_at)
    VALUES($1,$2,$3,'test-key','test-auth','2020-01-01') RETURNING id`, [
    users[user], createHash('sha256').update(cookies[user].slice(8)).digest('hex'),
    `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
  ])).rows[0].id;
}
beforeAll(async () => {
  for (const id of homes) await pool.query("INSERT INTO households(id,name) VALUES($1,'Notifications fixture')", [id]);
  for (const [name, id] of Object.entries(users)) {
    const home = name === 'owner' || name === 'managed' ? homes[0] : name === 'outsider' ? homes[3] : name === 'guest' ? homes[2] : homes[1];
    await pool.query(`INSERT INTO users(id,household_id,first_name,last_name,email,password_hash,birth_date,household_admin)
      VALUES($1,$2,$3,'Notification fixture',$4,$5,'2000-06-01',true)`,
    [id, home, name, name === 'managed' ? null : `${id}@example.test`, name === 'managed' ? null : 'unused']);
    if (name !== 'managed') {
      const token = randomUUID();
      cookies[name] = `session=${token}`;
      await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 year')",
        [createHash('sha256').update(token).digest('hex'), id]);
    }
  }
  for (const id of [family, duplicateFamily]) {
    await pool.query("INSERT INTO families(id,name) VALUES($1,'Notification fixture')", [id]);
    for (const home of homes.slice(0, 3)) await pool.query('INSERT INTO memberships VALUES($1,$2)', [id, home]);
    await pool.query("INSERT INTO occasions(family_id,name,kind,month,day) VALUES($1,'January test','fixed',1,15)", [id]);
  }
  await pool.query("INSERT INTO occasions(id,family_id,name,kind,month,day) VALUES($1,$2,'Christmas test','fixed',12,25)", [occasion, family]);
  server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  base = `http://127.0.0.1:${address.port}`;
});
beforeEach(async () => {
  const ids = Object.values(users);
  await pool.query('DELETE FROM notifications WHERE user_id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM notification_preferences WHERE user_id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM notification_occurrences WHERE user_id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM push_subscriptions WHERE user_id=ANY($1::uuid[])', [ids]);
  for (const id of ids) await notifications.updatePreferences(id, { locale: 'en', timeZone: 'UTC' });
});
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.query('DELETE FROM history WHERE recipient_id=ANY($1::uuid[])', [Object.values(users)]);
  const reservations = 'SELECT r.id FROM reservations r JOIN wishes w ON w.id=r.wish_id WHERE w.owner_id=ANY($1::uuid[])';
  for (const table of ['requests', 'participants', 'reservation_occasions']) {
    await pool.query(`DELETE FROM ${table} WHERE reservation_id IN (${reservations})`, [Object.values(users)]);
  }
  await pool.query(`DELETE FROM reservations WHERE id IN (${reservations})`, [Object.values(users)]);
  await pool.query('DELETE FROM wishes WHERE owner_id=ANY($1::uuid[])', [Object.values(users)]);
  await pool.query('DELETE FROM occasions WHERE family_id=ANY($1::uuid[])', [[family, duplicateFamily]]);
  await pool.query('DELETE FROM memberships WHERE family_id=ANY($1::uuid[])', [[family, duplicateFamily]]);
  await pool.query('DELETE FROM families WHERE id=ANY($1::uuid[])', [[family, duplicateFamily]]);
  await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [Object.values(users)]);
  await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [Object.values(users)]);
  await pool.query('DELETE FROM households WHERE id=ANY($1::uuid[])', [homes]);
  await pool.end();
});

describe('independent notification preferences', () => {
  it('creates one persistent push identity across concurrent starts and exposes only its public key', async () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', '');
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    vi.stubEnv('VAPID_SUBJECT', '');
    try {
      const configurations = await Promise.all(Array.from({ length: 6 }, () => pushConfiguration()));
      for (const configuration of configurations) expect(configuration).toEqual(configurations[0]);
      const stored = await pool.query<{ public_key: string; private_key: string }>('SELECT * FROM push_configuration');
      expect(stored.rows).toHaveLength(1);
      expect(stored.rows[0].public_key).toBe(configurations[0].publicKey);
      expect(stored.rows[0].private_key).toBe(configurations[0].privateKey);
      const response = await call('viewer', '/notifications/push');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ configured: true, publicKey: configurations[0].publicKey });
    } finally { vi.unstubAllEnvs(); }
  });
  it('supports explicit push keys without changing the automatic identity and rejects incomplete or mismatched overrides', async () => {
    const keys = generateVAPIDKeys();
    vi.stubEnv('VAPID_PUBLIC_KEY', '');
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    vi.stubEnv('VAPID_SUBJECT', '');
    try {
      const automatic = (await pushConfiguration()).publicKey;
      vi.stubEnv('VAPID_PUBLIC_KEY', keys.publicKey);
      vi.stubEnv('VAPID_PRIVATE_KEY', keys.privateKey);
      vi.stubEnv('VAPID_SUBJECT', 'mailto:operator@example.test');
      expect(await pushConfiguration()).toEqual({ ...keys, subject: 'mailto:operator@example.test' });
      expect((await pool.query('SELECT public_key FROM push_configuration')).rows[0].public_key).toBe(automatic);
      vi.stubEnv('VAPID_PRIVATE_KEY', '');
      await expect(pushConfiguration()).rejects.toThrow('Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY');
      vi.stubEnv('VAPID_PRIVATE_KEY', generateVAPIDKeys().privateKey);
      await expect(pushConfiguration()).rejects.toThrow('Invalid VAPID key pair');
      vi.stubEnv('VAPID_PRIVATE_KEY', keys.privateKey);
      vi.stubEnv('VAPID_SUBJECT', 'http://example.test');
      await expect(pushConfiguration()).rejects.toThrow('VAPID_SUBJECT');
    } finally { vi.unstubAllEnvs(); }
  });
  it('refreshes an existing device after session expiry without transferring ownership or enabling any type', async () => {
    const originalCookie = cookies.viewer;
    const originalHash = createHash('sha256').update(originalCookie.slice(8)).digest('hex');
    const token = randomUUID();
    const refreshedHash = createHash('sha256').update(token).digest('hex');
    const subscription = {
      endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
      keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
    };
    try {
      expect((await call('viewer', '/notifications/subscriptions', 'POST', subscription)).status).toBe(201);
      const original = (await pool.query('SELECT id FROM push_subscriptions WHERE endpoint=$1', [subscription.endpoint])).rows[0];
      await pool.query("UPDATE sessions SET expires_at=now()-interval '1 hour' WHERE token_hash=$1", [originalHash]);
      await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 year')", [refreshedHash, users.viewer]);
      cookies.viewer = `session=${token}`;
      expect((await call('viewer', '/notifications/subscriptions', 'POST', subscription)).status).toBe(201);
      expect((await pool.query('SELECT id,session_hash FROM push_subscriptions WHERE endpoint=$1', [subscription.endpoint])).rows[0])
        .toEqual({ id: original.id, session_hash: refreshedHash });
      expect((await call('outsider', '/notifications/subscriptions', 'POST', subscription)).status).toBe(409);
      const prefs = await notifications.getPreferences(users.viewer);
      expect(notificationTypes.every(type => !prefs.types[type].push)).toBe(true);
    } finally {
      cookies.viewer = originalCookie;
      await pool.query("UPDATE sessions SET expires_at=now()+interval '1 year' WHERE token_hash=$1", [originalHash]);
      await pool.query('DELETE FROM sessions WHERE token_hash=$1', [refreshedHash]);
    }
  });
  it('accepts standard browser subscriptions and sends a test only to the current session device', async () => {
    const subscription = {
      endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomUUID()}`,
      expirationTime: null,
      keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
    };
    const sender = vi.spyOn(push, 'sendPush').mockResolvedValue({} as never);
    try {
      expect((await call('viewer', '/notifications/subscriptions', 'POST', subscription)).status).toBe(201);
      const status = await call('viewer', '/notifications/subscriptions/status', 'POST', { endpoint: subscription.endpoint });
      expect(await status.json()).toEqual({ registered: true });
      expect((await call('outsider', '/notifications/test', 'POST', { endpoint: subscription.endpoint })).status).toBe(404);
      expect((await call('viewer', '/notifications/test', 'POST', { endpoint: subscription.endpoint })).status).toBe(200);
      expect(sender).toHaveBeenCalledOnce();
      expect(sender).toHaveBeenCalledWith(expect.objectContaining({ endpoint: subscription.endpoint }),
        JSON.stringify({ kind: 'test', userId: users.viewer, locale: 'en' }), 60);
      sender.mockRejectedValueOnce(new Error('Provider failed'));
      expect((await call('viewer', '/notifications/test', 'POST', { endpoint: subscription.endpoint })).status).toBe(502);
      const prefs = await notifications.getPreferences(users.viewer);
      expect(notificationTypes.every(type => !prefs.types[type].push)).toBe(true);
    } finally { sender.mockRestore(); }
  });
  it('supports all four channel combinations for every type without affecting anyone else', async () => {
    for (const type of notificationTypes) {
      for (const in_app of [false, true]) for (const push of [false, true]) {
        const response = await call('viewer', '/notifications/preferences', 'PATCH', { types: { [type]: { in_app, push } } });
        expect(response.status).toBe(200);
        const saved = await response.json() as NotificationPreferences;
        expect(saved.types[type]).toEqual({ in_app, push });
      }
    }
    expect((await notifications.getPreferences(users.owner)).types.wishlist_additions).toEqual({ in_app: true, push: false });
    expect((await call('outsider', '/notifications/preferences', 'PATCH', { types: { imaginary: { push: true } } })).status).toBe(400);
    expect((await call('viewer', '/notifications/preferences', 'PATCH', { timeZone: 'Not/AZone' })).status).toBe(400);
    expect((await call('', '/notifications')).status).toBe(401);
  });
  it('hides retained items and unread counts, restores read state, and never resurrects cancelled pending work', async () => {
    await emit('wishlist_additions', [await wish()]);
    await notifications.materialize(new Date(now.getTime() + 3_600_000));
    const first = await notifications.inbox(users.viewer);
    expect(first.unreadCount).toBe(1);
    await notifications.markRead(users.viewer, first.items[0].id);
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { in_app: false } } });
    expect(await notifications.inbox(users.viewer)).toMatchObject({ items: [], unreadCount: 0 });
    await emit('wishlist_additions', [await wish()]);
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { in_app: true } } });
    expect((await notifications.inbox(users.viewer)).items).toMatchObject([{ read: true }]);
    await emit('wishlist_additions', [await wish()]);
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { in_app: false } } });
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { in_app: true } } });
    await notifications.materialize(new Date(now.getTime() + 5 * 3_600_000));
    expect((await notifications.inbox(users.viewer)).items).toHaveLength(1);
  });
  it('supports push-only, cancels opted-out delivery, and rechecks access before reading or sending', async () => {
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { in_app: false, push: true } } });
    await device();
    await emit('wishlist_additions', [await wish()]);
    const due = new Date(now.getTime() + 3_600_000);
    await notifications.materialize(due);
    expect((await notifications.inbox(users.viewer)).unreadCount).toBe(0);
    const row = (await pool.query<NotificationRow>('SELECT * FROM notifications WHERE user_id=$1', [users.viewer])).rows[0];
    expect((await notifications.open(users.viewer, row.id)).body).toContain('new idea');
    expect((await call('owner', `/notifications/${row.id}`)).status).toBe(404);
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { push: false } } });
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { push: true } } });
    const sender = vi.fn(async () => {});
    await deliverNotifications(notifications, due, sender);
    expect(sender).not.toHaveBeenCalled();
    await emit('wishlist_additions', [await wish()]);
    await notifications.materialize(due);
    await pool.query('DELETE FROM memberships WHERE household_id=$1', [homes[1]]);
    try {
      expect((await notifications.inbox(users.viewer)).items).toEqual([]);
      await deliverNotifications(notifications, due, sender);
      expect(sender).not.toHaveBeenCalled();
    } finally {
      for (const id of [family, duplicateFamily]) await pool.query('INSERT INTO memberships VALUES($1,$2)', [id, homes[1]]);
    }
  });
});

describe('durable triggers and scheduling', () => {
  it('schedules future reminders for existing accounts before their first notification visit', async () => {
    await pool.query('DELETE FROM notification_settings WHERE user_id=ANY($1::uuid[])', [[users.viewer, users.managed]]);
    await notifications.schedule(new Date('2027-01-01T09:00:00Z'));
    await notifications.materialize(new Date('2027-01-01T09:00:00Z'));
    expect((await notifications.inbox(users.viewer)).items).toHaveLength(1);
    expect((await pool.query('SELECT 1 FROM notification_settings WHERE user_id=$1', [users.managed])).rowCount).toBe(0);
  });
  it('prunes configurable retention and expires pending push without deleting the retained inbox', async () => {
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { push: true } } });
    await device();
    await emit('wishlist_additions', [await wish()]);
    const due = new Date(now.getTime() + 3_600_000);
    await notifications.materialize(due);
    vi.stubEnv('NOTIFICATION_RETENTION_DAYS', '2');
    vi.stubEnv('NOTIFICATION_PUSH_EXPIRY_HOURS', '1');
    try {
      await notifications.prune(new Date(due.getTime() + 2 * 3_600_000));
      const delivery = (await pool.query<{ outcome: string }>(`SELECT d.outcome FROM notification_deliveries d
        JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1`, [users.viewer])).rows[0];
      expect(delivery.outcome).toBe('expired');
      expect((await notifications.inbox(users.viewer)).items).toHaveLength(1);
      await notifications.prune(new Date(now.getTime() + 3 * 86_400_000));
      expect((await notifications.inbox(users.viewer)).items).toHaveLength(0);
    } finally { vi.unstubAllEnvs(); }
  });
  it('aggregates concurrent additions, enforces the cap and suppresses owner/actor/managed recipients', async () => {
    const ids = await Promise.all([wish(), wish()]);
    await Promise.all(ids.map(id => emit('wishlist_additions', [id])));
    let rows = (await pool.query<NotificationRow>('SELECT * FROM notifications WHERE user_id=ANY($1::uuid[])', [Object.values(users)])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].payload.wishIds?.sort()).toEqual(ids.sort());
    for (let hour = 1; hour <= 3; hour++) await notifications.transaction(client =>
      emitNotification(client, 'wishlist_additions', users.actor, { ownerId: users.owner, wishIds: [ids[0]] },
        [users.viewer], new Date(now.getTime() + hour * 3_600_000 - 60_000)));
    rows = (await pool.query<NotificationRow>('SELECT * FROM notifications WHERE user_id=$1', [users.viewer])).rows;
    expect(rows[0].due_at.getTime()).toBeLessThanOrEqual(now.getTime() + 4 * 3_600_000);
    await pool.query('UPDATE wishes SET deleted_at=now() WHERE id=ANY($1::uuid[])', [ids]);
    await notifications.materialize(new Date(now.getTime() + 4 * 3_600_000));
    expect((await notifications.inbox(users.viewer)).items).toEqual([]);
  });
  it('emits domain events transactionally and distinguishes repeated, forward and backward status changes', async () => {
    const id = await reservation();
    expect((await pool.query("SELECT 1 FROM notifications WHERE user_id=$1 AND type='participant_added'", [users.viewer])).rowCount).toBe(1);
    for (const status of ['purchased', 'purchased', 'reserved']) expect((await call('actor', `/reservations/${id}`, 'PATCH', { status })).status).toBe(200);
    expect((await call('actor', `/reservations/${id}`, 'PATCH', { status: 'gifted' })).status).toBe(409);
    expect((await pool.query("SELECT 1 FROM notifications WHERE user_id=$1 AND type='reservation_progress'", [users.viewer])).rowCount).toBe(2);
    expect((await pool.query('SELECT 1 FROM notifications WHERE user_id=$1', [users.owner])).rowCount).toBe(0);
    await notifications.transaction(async client => {
      await client.query('SAVEPOINT mutation');
      await emitReservation(client, 'reservation_cancelled', users.actor, id);
      await client.query('ROLLBACK TO SAVEPOINT mutation');
    });
    expect((await pool.query("SELECT 1 FROM notifications WHERE type='reservation_cancelled' AND user_id=$1", [users.viewer])).rowCount).toBe(0);
    expect((await call('actor', `/reservations/${id}`, 'DELETE')).status).toBe(200);
    expect((await pool.query("SELECT 1 FROM notifications WHERE type='reservation_cancelled' AND user_id=$1", [users.viewer])).rowCount).toBe(1);
  });
  it('deduplicates requests and notifies acceptance only once', async () => {
    const id = await reservation();
    const first = await call('guest', `/reservations/${id}/requests`, 'POST', {});
    expect(first.status).toBe(201);
    const request = await first.json() as { id: string };
    expect((await call('guest', `/reservations/${id}/requests`, 'POST', {})).status).toBe(201);
    expect((await pool.query("SELECT 1 FROM notifications WHERE user_id=$1 AND type='participation_requested'", [users.actor])).rowCount).toBe(1);
    expect((await call('actor', `/reservations/${id}/requests/${request.id}`, 'PATCH', { status: 'accepted' })).status).toBe(200);
    const guest = (await pool.query<{ type: string }>('SELECT type FROM notifications WHERE user_id=$1', [users.guest])).rows;
    expect(guest.map(row => row.type)).toEqual(['participation_accepted']);
  });
  it('creates one type-filtered daily digest per channel and never repeats a scanned day', async () => {
    await notifications.updatePreferences(users.owner, { types: {
      occasion_reminder: { in_app: false, push: false }, managed_list_empty: { in_app: true, push: true },
    } });
    await device('owner');
    await notifications.schedule(new Date('2027-01-01T09:00:00Z'));
    await notifications.materialize(new Date('2027-01-01T09:00:00Z'));
    const page = await notifications.inbox(users.owner);
    expect(page.items).toHaveLength(1);
    expect(page.items[0].body).toContain('managed');
    expect(page.items[0].body).not.toContain('actor');
    expect(page.items[0].links).toHaveLength(1);
    await notifications.updatePreferences(users.owner, { types: { occasion_reminder: { in_app: true } } });
    await notifications.schedule(new Date('2027-01-01T10:00:00Z'));
    expect((await notifications.inbox(users.owner)).items[0].links).toHaveLength(1);
    await notifications.schedule(new Date('2027-01-12T09:00:00Z'));
    await notifications.materialize(new Date('2027-01-12T09:00:00Z'));
    expect((await notifications.inbox(users.owner)).items).toHaveLength(2);
  });
  it('retries transient failures and removes expired subscriptions without duplicate concurrent sends', async () => {
    await notifications.updatePreferences(users.viewer, { types: { wishlist_additions: { push: true } } });
    const subscriptionId = await device();
    await emit('wishlist_additions', [await wish()]);
    const due = new Date(now.getTime() + 3_600_000);
    await notifications.materialize(due);
    const sender = vi.fn(async () => { throw { statusCode: 503, headers: { 'retry-after': '120' } }; });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await Promise.all([deliverNotifications(notifications, due, sender), deliverNotifications(notifications, due, sender)]);
    expect(sender).toHaveBeenCalledTimes(1);
    const delivery = (await pool.query<{ attempts: number; due_at: Date; outcome: string }>(
      'SELECT * FROM notification_deliveries WHERE subscription_id=$1', [subscriptionId])).rows[0];
    expect(delivery.attempts).toBe(1);
    expect(delivery.due_at.getTime()).toBeGreaterThanOrEqual(due.getTime() + 120_000);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await deliverNotifications(notifications, delivery.due_at, async () => { throw { statusCode: 410 }; });
    expect((await pool.query('SELECT 1 FROM push_subscriptions WHERE id=$1', [subscriptionId])).rowCount).toBe(0);
    log.mockRestore(); warn.mockRestore();
    expect((await notifications.inbox(users.viewer)).items).toHaveLength(1);
  });
});
