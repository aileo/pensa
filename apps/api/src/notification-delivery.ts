import { pool } from './db.js';
import { preferences, type NotificationRow } from './notification-events.js';
import { nextDelivery } from './notification-time.js';
import { pushConfiguration, sendPush, type PushDevice } from './push.js';
import { pushExpiryHours, type createNotificationService } from './services/notifications.js';

type Service = ReturnType<typeof createNotificationService>;
type Sender = (device: PushDevice, payload: string, ttl: number) => Promise<unknown>;
type Device = PushDevice & { id: string; user_id: string };
type Delivery = NotificationRow & { delivery_id: string; attempts: number };

export async function deliverNotifications(service: Service, now = new Date(), sender: Sender = sendPush) {
  if (sender === sendPush) await pushConfiguration();
  const devices = (await pool.query<Device>(`SELECT DISTINCT s.* FROM push_subscriptions s
    JOIN sessions session ON session.token_hash=s.session_hash AND session.expires_at>$1
    JOIN notification_deliveries d ON d.subscription_id=s.id AND d.completed_at IS NULL AND d.due_at<=$1
    ORDER BY s.id LIMIT 100`, [now])).rows;
  for (const candidate of devices) {
    await service.transaction(async client => {
      const prefs = await preferences(client, candidate.user_id, true);
      const device = (await client.query<Device>(`SELECT s.* FROM push_subscriptions s
        JOIN sessions session ON session.token_hash=s.session_hash AND session.expires_at>$2
        WHERE s.id=$1 FOR UPDATE OF s SKIP LOCKED`, [candidate.id, now])).rows[0];
      if (!device) return;
      const due = nextDelivery(now, prefs.timeZone);
      if (due > now) {
        await client.query('UPDATE notification_deliveries SET due_at=$2 WHERE subscription_id=$1 AND completed_at IS NULL',
          [device.id, due]);
        return;
      }
      const first = (await client.query<{ group_key: string }>(`SELECT n.group_key FROM notification_deliveries d
        JOIN notifications n ON n.id=d.notification_id
        WHERE d.subscription_id=$1 AND d.completed_at IS NULL AND d.due_at<=$2 ORDER BY d.due_at,d.id LIMIT 1`,
      [device.id, now])).rows[0];
      if (!first) return;
      const rows = (await client.query<Delivery>(`SELECT n.*,d.id AS delivery_id,d.attempts
        FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id
        WHERE d.subscription_id=$1 AND d.completed_at IS NULL AND d.due_at<=$2 AND n.group_key=$3
        ORDER BY n.created_at DESC,n.id DESC LIMIT 100 FOR UPDATE OF d SKIP LOCKED`, [device.id, now, first.group_key])).rows;
      const ids: string[] = [];
      const notificationIds: string[] = [];
      let chosen: Awaited<ReturnType<Service['render']>> = null;
      let expires = 0;
      for (const row of rows) {
        const remaining = row.due_at.getTime() + pushExpiryHours() * 3_600_000 - now.getTime();
        const item = remaining > 0 ? await service.render(row, prefs) : null;
        if (!item) {
          await client.query("UPDATE notification_deliveries SET completed_at=$2,outcome='suppressed' WHERE id=$1", [row.delivery_id, now]);
          continue;
        }
        ids.push(row.delivery_id);
        notificationIds.push(row.id);
        chosen ??= item;
        expires = Math.max(expires, remaining);
      }
      if (!chosen || !ids.length) return;
      const extra = ids.length > 1 ? ` (+${ids.length - 1})` : '';
      // Only a fixed same-origin route and opaque notification ID cross the push boundary.
      const payload = JSON.stringify({
        title: chosen.title.slice(0, 120), body: `${chosen.body.slice(0, 700)}${extra}`,
        tag: first.group_key, notificationId: chosen.id, userId: device.user_id,
      });
      try {
        await sender(device, payload, expires / 1000);
        await client.query("UPDATE notification_deliveries SET completed_at=$2,outcome='sent' WHERE id=ANY($1::uuid[])", [ids, now]);
      } catch (error) {
        const failure = error as { statusCode?: number; headers?: Record<string, string> };
        const status = failure.statusCode;
        if (status === 404 || status === 410) {
          await client.query('DELETE FROM push_subscriptions WHERE id=$1', [device.id]);
          console.warn('Removed expired push subscription', { subscriptionId: device.id, status });
          return;
        }
        const permanent = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
        const attempt = Math.max(...rows.filter(row => ids.includes(row.delivery_id)).map(row => row.attempts)) + 1;
        const exhausted = permanent || attempt >= 5;
        const retryAfter = failure.headers?.['retry-after'];
        const retryMs = retryAfter ? (/^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - now.getTime()) : 0;
        const backoff = Math.min(3_600_000, 30_000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 10_000);
        const next = new Date(now.getTime() + Math.max(backoff, Number.isFinite(retryMs) ? retryMs : 0));
        await client.query(`UPDATE notification_deliveries SET attempts=attempts+1,due_at=$2,
          completed_at=$3,outcome=$4 WHERE id=ANY($1::uuid[])`,
        [ids, next, exhausted ? now : null, exhausted ? 'failed' : 'retry']);
        console.error('Push delivery failed', { notificationIds, status: status ?? 'network', attempt, terminal: exhausted });
      }
      await client.query(`UPDATE notifications n SET completed_at=$2 WHERE id=ANY($1::uuid[])
        AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.notification_id=n.id AND d.completed_at IS NULL)`,
      [notificationIds, now]);
    });
  }
}
