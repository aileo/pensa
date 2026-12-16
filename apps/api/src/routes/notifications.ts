import type { Router } from 'express';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import type { createNotificationService } from '../services/notifications.js';
import { notificationTypes } from '../../../../packages/contracts/src/index.js';
import { pushConfiguration, sendPush, validPushEndpoint } from '../push.js';
import { preferences } from '../notification-events.js';

export function registerNotificationRoutes(api: Router, deps: RouteDeps, service: ReturnType<typeof createNotificationService>) {
  const { person, uuid, fail, digest } = deps;
  api.use('/notifications', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const settings = z.strictObject({
    locale: z.enum(['fr', 'en']).optional(),
    timeZone: z.string().max(100).refine(zone => {
      try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(); return true; } catch { return false; }
    }).optional(),
    types: z.partialRecord(z.enum(notificationTypes), z.strictObject({
      in_app: z.boolean().optional(), push: z.boolean().optional(),
    })).optional(),
  });
  api.get('/notifications/preferences', async (req, res) => res.json(await service.getPreferences(person(req).id)));
  api.patch('/notifications/preferences', async (req, res) =>
    res.json(await service.updatePreferences(person(req).id, settings.parse(req.body))));
  api.post('/notifications/preferences/initialize', async (req, res) =>
    res.json(await service.updatePreferences(person(req).id, settings.omit({ types: true }).parse(req.body), true)));
  api.get('/notifications', async (req, res) => {
    const input = z.object({ cursor: uuid.optional(), unread: z.enum(['true', 'false']).optional() }).parse(req.query);
    res.json(await service.inbox(person(req).id, input.cursor, input.unread === 'true'));
  });
  api.post('/notifications/read', async (req, res) => { await service.markRead(person(req).id); res.json({ ok: true }); });
  api.get('/notifications/push', async (_req, res) => {
    const { publicKey } = await pushConfiguration();
    res.json({ configured: true, publicKey });
  });
  const subscription = z.strictObject({
    endpoint: z.string().max(2048).refine(validPushEndpoint),
    expirationTime: z.number().nullable().optional(),
    keys: z.strictObject({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).refine(value => Buffer.from(value, 'base64url').length === 65),
      auth: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).refine(value => Buffer.from(value, 'base64url').length === 16),
    }),
  });
  api.post('/notifications/subscriptions', async (req, res) => {
    await pushConfiguration();
    const input = subscription.parse(req.body);
    const userId = person(req).id;
    const session = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!session) return fail(401, 'Connexion requise');
    await service.transaction(async client => {
      await preferences(client, userId, true);
      const owner = (await client.query<{ user_id: string }>('SELECT user_id FROM push_subscriptions WHERE endpoint=$1', [input.endpoint])).rows[0];
      if (owner && owner.user_id !== userId) fail(409, 'Abonnement déjà utilisé');
      const saved = await client.query(`INSERT INTO push_subscriptions(user_id,session_hash,endpoint,p256dh,auth) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(endpoint) DO UPDATE SET session_hash=$2,p256dh=$4,auth=$5 WHERE push_subscriptions.user_id=$1 RETURNING id`,
      [userId, digest(session), input.endpoint, input.keys.p256dh, input.keys.auth]);
      if (!saved.rowCount) fail(409, 'Abonnement déjà utilisé');
    });
    res.status(201).json({ ok: true });
  });
  const endpointInput = z.strictObject({ endpoint: z.string().max(2048).refine(validPushEndpoint) });
  async function currentDevice(req: Parameters<typeof person>[0], endpoint: string) {
    const session = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!session) return fail(401, 'Connexion requise');
    return (await deps.pool.query<{ endpoint: string; p256dh: string; auth: string }>(
      `SELECT endpoint,p256dh,auth FROM push_subscriptions
       WHERE endpoint=$1 AND user_id=$2 AND session_hash=$3`,
      [endpoint, person(req).id, digest(session)],
    )).rows[0];
  }
  api.post('/notifications/subscriptions/status', async (req, res) => {
    const { endpoint } = endpointInput.parse(req.body);
    res.json({ registered: !!(await currentDevice(req, endpoint)) });
  });
  api.post('/notifications/test', async (req, res) => {
    const { endpoint } = endpointInput.parse(req.body);
    const device = await currentDevice(req, endpoint);
    if (!device) return fail(404, 'Appareil non abonné');
    const prefs = await service.getPreferences(person(req).id);
    try {
      await sendPush(device, JSON.stringify({ kind: 'test', userId: person(req).id, locale: prefs.locale }), 60);
    } catch (error) {
      const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
      console.error('Test push delivery failed', { status: typeof status === 'number' ? status : 'network' });
      return fail(502, 'Impossible d’envoyer la notification de test');
    }
    res.json({ accepted: true });
  });
  api.delete('/notifications/subscriptions', async (req, res) => {
    const { endpoint } = z.strictObject({ endpoint: z.string().max(2048) }).parse(req.body);
    await service.transaction(async client => {
      await preferences(client, person(req).id, true);
      await client.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2', [person(req).id, endpoint]);
    });
    res.json({ ok: true });
  });
  api.get('/notifications/:id', async (req, res) => res.json(await service.open(person(req).id, uuid.parse(req.params.id))));
  api.post('/notifications/:id/read', async (req, res) => {
    await service.markRead(person(req).id, uuid.parse(req.params.id));
    res.json({ ok: true });
  });
}
