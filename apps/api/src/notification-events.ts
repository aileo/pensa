import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { notificationTypes, type NotificationChannel, type NotificationPreferences, type NotificationType } from '../../../packages/contracts/src/index.js';
import { wishlistDue } from './notification-time.js';

export type DigestEntry = {
  type: 'occasion_reminder' | 'managed_list_empty';
  personId: string; identity: string; name: string; kind: string; date: string; days: number;
};
export type NotificationPayload = {
  ownerId?: string; actorId?: string; reservationId?: string; requestId?: string;
  status?: string; wishIds?: string[]; entries?: DigestEntry[];
};
export type NotificationRow = {
  id: string; user_id: string; type: NotificationType | 'daily_digest'; channel: NotificationChannel;
  event_key: string; group_key: string; payload: NotificationPayload;
  due_at: Date; ready_at: Date | null; read_at: Date | null; completed_at: Date | null; created_at: Date;
};
export type DbClient = Pick<PoolClient, 'query'>;
export const channels = ['in_app', 'push'] as const;

export async function lockNotificationRecipients(client: DbClient, ids: string[]) {
  const accounts = (await client.query<{ id: string }>(
    'SELECT id FROM users WHERE id=ANY($1::uuid[]) AND password_hash IS NOT NULL ORDER BY id', [ids],
  )).rows;
  for (const { id } of accounts) await preferences(client, id, true);
}

export async function preferences(client: DbClient, userId: string, lock = false): Promise<NotificationPreferences> {
  await client.query('INSERT INTO notification_settings(user_id) VALUES($1) ON CONFLICT DO NOTHING', [userId]);
  const settings = (await client.query<{ locale: 'fr' | 'en'; time_zone: string }>(
    `SELECT locale,time_zone FROM notification_settings WHERE user_id=$1${lock ? ' FOR UPDATE' : ''}`, [userId],
  )).rows[0];
  const types = Object.fromEntries(notificationTypes.map(type => [type, { in_app: true, push: false }])) as NotificationPreferences['types'];
  const rows = (await client.query<{ type: NotificationType; in_app: boolean; push: boolean }>(
    'SELECT type,in_app,push FROM notification_preferences WHERE user_id=$1', [userId],
  )).rows;
  for (const row of rows) types[row.type] = { in_app: row.in_app, push: row.push };
  return { locale: settings.locale, timeZone: settings.time_zone, types };
}

export async function insertNotice(
  client: DbClient, userId: string, type: NotificationRow['type'], channel: NotificationChannel,
  key: string, group: string, payload: NotificationPayload, due: Date, now: Date,
) {
  await client.query(`INSERT INTO notifications(user_id,type,channel,event_key,group_key,payload,due_at,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,channel,event_key) DO NOTHING`,
  [userId, type, channel, key, group, JSON.stringify(payload), due, now]);
}

export async function emitNotification(
  client: DbClient, type: NotificationType, actorId: string, payload: NotificationPayload,
  candidateIds: string[], now = new Date(),
) {
  const key = randomUUID();
  const accounts = (await client.query<{ id: string }>(
    'SELECT id FROM users WHERE id=ANY($1::uuid[]) AND id<>$2 AND password_hash IS NOT NULL ORDER BY id',
    [[...new Set(candidateIds)].filter(id => id !== payload.ownerId), actorId],
  )).rows;
  for (const { id } of accounts) {
    const prefs = await preferences(client, id, true);
    for (const channel of channels) {
      if (!prefs.types[type][channel]) continue;
      const group = type === 'wishlist_additions' ? `wishlist:${payload.ownerId}` : `reservation:${payload.reservationId}`;
      if (type === 'wishlist_additions') {
        const batch = (await client.query<NotificationRow>(
          `SELECT * FROM notifications WHERE user_id=$1 AND channel=$2 AND type=$3 AND group_key=$4
          AND ready_at IS NULL AND due_at>$5 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [id, channel, type, group, now],
        )).rows[0];
        if (batch) {
          await client.query('UPDATE notifications SET payload=$2,due_at=$3 WHERE id=$1',
            [batch.id, JSON.stringify({ ...batch.payload, wishIds: [...new Set([...(batch.payload.wishIds ?? []), ...(payload.wishIds ?? [])])] }),
              wishlistDue(batch.created_at, now)]);
          continue;
        }
      }
      await insertNotice(client, id, type, channel, key, group, { ...payload, actorId },
        type === 'wishlist_additions' ? wishlistDue(now, now) : now, now);
    }
  }
}

export async function emitReservation(
  client: DbClient, type: NotificationType, actorId: string, reservationId: string,
  extra: Pick<NotificationPayload, 'status' | 'requestId'> = {}, audience?: string[],
) {
  const row = (await client.query<{ owner_id: string }>(
    'SELECT w.owner_id FROM reservations r JOIN wishes w ON w.id=r.wish_id WHERE r.id=$1', [reservationId],
  )).rows[0];
  const ids = audience ?? (await client.query<{ user_id: string }>(
    'SELECT user_id FROM participants WHERE reservation_id=$1 ORDER BY user_id', [reservationId],
  )).rows.map(p => p.user_id);
  await emitNotification(client, type, actorId, { ...extra, ownerId: row.owner_id, reservationId }, ids);
}
