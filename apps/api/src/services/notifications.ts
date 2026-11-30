import type { PoolClient } from 'pg';
import type { RouteDeps } from '../app.js';
import type { NotificationChannel, NotificationItem, NotificationPage, NotificationPreferences, NotificationType } from '../../../../packages/contracts/src/index.js';
import { channels, insertNotice, preferences, type DigestEntry, type NotificationRow } from '../notification-events.js';
import { localTime, nextDelivery, positiveDuration } from '../notification-time.js';

type Deps = Pick<RouteDeps, 'pool' | 'visible' | 'canManageReservation' | 'upcoming' | 'fail'>;
type PersonName = { first_name: string; last_name: string };
const personName = (p?: PersonName) => p ? `${p.first_name} ${p.last_name}`.trim() : 'Pensa';
const word = (locale: 'fr' | 'en', fr: string, en: string) => locale === 'fr' ? fr : en;
export const retentionDays = () => positiveDuration(process.env.NOTIFICATION_RETENTION_DAYS, 90, 'NOTIFICATION_RETENTION_DAYS');
export const pushExpiryHours = () => positiveDuration(process.env.NOTIFICATION_PUSH_EXPIRY_HOURS, 24, 'NOTIFICATION_PUSH_EXPIRY_HOURS');

export const createNotificationService = ({ pool, visible, canManageReservation, upcoming, fail }: Deps) => {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  const getPreferences = (userId: string) => preferences(pool, userId);

  const updatePreferences = (
    userId: string, patch: { locale?: 'fr' | 'en'; timeZone?: string; types?: Partial<Record<NotificationType, Partial<Record<NotificationChannel, boolean>>>> },
    initialize = false,
  ) => transaction(async client => {
    const previous = await preferences(client, userId, true);
    if (initialize && (await client.query<{ initialized: boolean }>(
      'SELECT initialized FROM notification_settings WHERE user_id=$1', [userId],
    )).rows[0].initialized) return previous;
    await client.query('UPDATE notification_settings SET locale=$2,time_zone=$3,initialized=true WHERE user_id=$1',
      [userId, patch.locale ?? previous.locale, patch.timeZone ?? previous.timeZone]);
    for (const [type, value] of Object.entries(patch.types ?? {})) {
      const key = type as NotificationType;
      const next = { ...previous.types[key], ...value };
      await client.query(`INSERT INTO notification_preferences(user_id,type,in_app,push) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id,type) DO UPDATE SET in_app=$3,push=$4`, [userId, type, next.in_app, next.push]);
      for (const channel of channels) {
        if (next[channel]) continue;
        // Existing inbox rows stay retained, but pending work is removed permanently.
        await client.query(`DELETE FROM notifications WHERE user_id=$1 AND channel=$2 AND type=$3
          AND (ready_at IS NULL OR channel='push' AND completed_at IS NULL)`, [userId, channel, type]);
        await client.query(`UPDATE notifications SET payload=jsonb_set(payload,'{entries}',
          COALESCE((SELECT jsonb_agg(entry) FROM jsonb_array_elements(payload->'entries') entry
            WHERE entry->>'type'<>$3),'[]'::jsonb))
          WHERE user_id=$1 AND channel=$2 AND type='daily_digest'
          AND (ready_at IS NULL OR channel='push' AND completed_at IS NULL)`, [userId, channel, type]);
      }
    }
    return preferences(client, userId);
  });

  async function render(row: NotificationRow, prefs: NotificationPreferences): Promise<NotificationItem | null> {
    const { user_id: viewer, payload: data, channel } = row;
    if (row.type !== 'daily_digest' && !prefs.types[row.type][channel]) return null;
    const locale = prefs.locale;
    const links: NotificationItem['links'] = [];
    let title: string;
    let body: string;
    if (row.type === 'daily_digest') {
      const entries: string[] = [];
      const viewerRow = (await pool.query<{ id: string; household_id: string }>(
        'SELECT id,household_id FROM users WHERE id=$1', [viewer],
      )).rows[0];
      if (!viewerRow) return null;
      for (const entry of data.entries ?? []) {
        if (!prefs.types[entry.type][channel] || !(await visible(viewer, entry.personId)) || entry.personId === viewer) continue;
        const person = (await pool.query<PersonName & { household_id: string; password_hash: string | null }>(
          'SELECT first_name,last_name,household_id,password_hash FROM users WHERE id=$1', [entry.personId],
        )).rows[0];
        if (!person) continue;
        const reference = new Date(Date.parse(`${entry.date}T00:00:00Z`) - entry.days * 86_400_000);
        const current = await upcoming(viewerRow, entry.personId, reference);
        if (!current.some(occasion => {
          if (!occasion.nextDate || occasion.nextDate !== entry.date) return false;
          const identity = JSON.stringify([entry.personId, occasion.name, occasion.kind, occasion.month, occasion.day, occasion.nextDate.slice(0, 4), entry.days]);
          return entry.identity === `${entry.type === 'managed_list_empty' ? 'managed' : 'occasion'}:${identity}`;
        })) continue;
        if (entry.type === 'managed_list_empty') {
          if (person.password_hash !== null || !(await pool.query(`SELECT 1 FROM users WHERE id=$1 AND household_admin
            AND household_id=$2`, [viewer, person.household_id])).rowCount) continue;
          if ((await pool.query(`SELECT 1 FROM wishes WHERE owner_id=$1 AND NOT off_list AND deleted_at IS NULL
            AND gifted_at IS NULL LIMIT 1`, [entry.personId])).rowCount) continue;
        }
        const label = entry.kind === 'birthday' ? word(locale, 'Anniversaire', 'Birthday')
          : entry.kind === 'name_day' ? word(locale, 'Fête', 'Name day') : entry.name;
        const description = entry.type === 'managed_list_empty'
          ? word(locale, 'liste vide', 'empty wishlist') : `${entry.days} ${word(locale, 'jours', 'days')}`;
        const text = `${personName(person)} · ${label} · ${description}`;
        entries.push(text);
        links.push({ label: text, path: `/users/${encodeURIComponent(entry.personId)}/wishes` });
      }
      if (!entries.length) return null;
      title = word(locale, 'Les prochaines occasions', 'Upcoming occasions');
      body = entries.join('\n');
    } else {
      if (!data.ownerId || data.ownerId === viewer || !(await visible(viewer, data.ownerId))) return null;
      const owner = (await pool.query<PersonName>('SELECT first_name,last_name FROM users WHERE id=$1', [data.ownerId])).rows[0];
      if (!owner) return null;
      if (row.type === 'wishlist_additions') {
        const wishes = (await pool.query<{ id: string }>(`SELECT id FROM wishes WHERE id=ANY($1::uuid[]) AND owner_id=$2
          AND NOT off_list AND deleted_at IS NULL AND gifted_at IS NULL`, [data.wishIds ?? [], data.ownerId])).rows;
        if (!wishes.length) return null;
        title = word(locale, 'De nouvelles envies', 'New wishlist ideas');
        const label = wishes.length === 1 ? word(locale, 'nouvelle envie', 'new idea') : word(locale, 'nouvelles envies', 'new ideas');
        body = `${personName(owner)} · ${wishes.length} ${label}`;
        links.push({ label: personName(owner), path: `/users/${encodeURIComponent(data.ownerId)}/wishes` });
      } else {
        const reservation = (await pool.query<{
          creator_id: string; status: string; title: string; off_list: boolean; open_to_contributions: boolean;
          cancelled_at: Date | null; participant: boolean; history_id: string | null;
        }>(`SELECT r.creator_id,r.status,r.cancelled_at,r.open_to_contributions,w.title,w.off_list,
          EXISTS(SELECT 1 FROM participants p WHERE p.reservation_id=r.id AND p.user_id=$2) AS participant,
          h.id AS history_id FROM reservations r JOIN wishes w ON w.id=r.wish_id
          LEFT JOIN history h ON h.reservation_id=r.id WHERE r.id=$1 AND w.owner_id=$3`,
        [data.reservationId, viewer, data.ownerId])).rows[0];
        if (!reservation) return null;
        const actor = (await pool.query<PersonName>('SELECT first_name,last_name FROM users WHERE id=$1', [data.actorId])).rows[0];
        const isParticipant = reservation.participant || reservation.creator_id === viewer;
        const decision = row.type === 'participation_accepted' || row.type === 'participation_refused';
        if (decision) {
          if (!(await pool.query('SELECT 1 FROM requests WHERE id=$1 AND reservation_id=$2 AND user_id=$3 AND status=$4',
            [data.requestId, data.reservationId, viewer, row.type === 'participation_accepted' ? 'accepted' : 'refused'])).rowCount) return null;
        } else if (row.type === 'participation_requested') {
          if (!(await canManageReservation(data.reservationId!, viewer)) || reservation.cancelled_at || reservation.status === 'gifted') return null;
          if (!(await pool.query("SELECT 1 FROM requests WHERE id=$1 AND reservation_id=$2 AND status='pending'",
            [data.requestId, data.reservationId])).rowCount) return null;
        } else if (!isParticipant) return null;
        const canSeeGift = !reservation.off_list || reservation.open_to_contributions || isParticipant || reservation.status === 'gifted';
        const labels: Record<Exclude<NotificationType, 'wishlist_additions' | 'occasion_reminder' | 'managed_list_empty'>, [string, string]> = {
          reservation_progress: ['Le cadeau avance', 'Gift progress updated'],
          participation_requested: ['Demande de participation', 'Participation requested'],
          participation_accepted: ['Participation acceptée', 'Participation accepted'],
          participation_refused: ['Participation refusée', 'Participation declined'],
          participant_added: ['Vous participez à un cadeau', 'You were added to a gift'],
          reservation_cancelled: ['Cadeau annulé', 'Gift cancelled'],
        };
        const label = labels[row.type as keyof typeof labels];
        if (!label) return null;
        title = word(locale, ...label);
        const statuses: Record<string, [string, string]> = {
          reserved: ['réservé', 'reserved'], purchased: ['acheté', 'purchased'],
          wrapped: ['emballé', 'wrapped'], gifted: ['offert', 'given'],
        };
        const step = data.status && statuses[data.status];
        body = canSeeGift ? `${reservation.title} · ${personName(actor)}${step ? ` · ${word(locale, ...step)}` : ''}` : title;
        const path = !canSeeGift ? '/notifications'
          : reservation.status === 'gifted' && reservation.history_id
            ? `/history?${new URLSearchParams({ recipient: data.ownerId, entry: reservation.history_id })}`
            : reservation.cancelled_at ? '/reservations' : `/reservations/${encodeURIComponent(data.reservationId!)}`;
        links.push({ label: canSeeGift ? reservation.title : title, path });
      }
    }
    return { id: row.id, type: row.type, title, body, links, createdAt: row.created_at.toISOString(), read: !!row.read_at };
  }

  async function inbox(userId: string, cursor?: string, unreadOnly = false): Promise<NotificationPage> {
    const prefs = await getPreferences(userId);
    const rows = (await pool.query<NotificationRow>(`SELECT * FROM notifications WHERE user_id=$1 AND channel='in_app'
      AND ready_at IS NOT NULL AND created_at>now()-($2 * interval '1 day') ORDER BY created_at DESC,id DESC`,
    [userId, retentionDays()])).rows;
    const visibleItems = (await Promise.all(rows.map(row => render(row, prefs)))).filter((item): item is NotificationItem => item !== null);
    const unreadCount = visibleItems.filter(item => !item.read).length;
    const filtered = visibleItems.filter(item => !unreadOnly || !item.read);
    const index = cursor ? filtered.findIndex(item => item.id === cursor) : -1;
    // A cursor may have been hidden since the previous read: restart safely.
    const items = filtered.slice(index + 1, index + 51);
    return { items, unreadCount, nextCursor: index + 51 < filtered.length ? items.at(-1)!.id : null };
  }

  async function open(userId: string, id: string) {
    const row = (await pool.query<NotificationRow>(`SELECT * FROM notifications WHERE id=$1 AND user_id=$2
      AND ready_at IS NOT NULL AND created_at>now()-($3 * interval '1 day')`, [id, userId, retentionDays()])).rows[0];
    if (!row) return fail(404, 'Notification introuvable');
    const item = await render(row, await getPreferences(userId));
    if (!item) return fail(404, 'Notification introuvable');
    return item;
  }

  async function markRead(userId: string, id?: string) {
    if (id) {
      await open(userId, id);
      await pool.query(`UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=$1
        AND event_key=(SELECT event_key FROM notifications WHERE id=$2 AND user_id=$1)`, [userId, id]);
    } else {
      const prefs = await getPreferences(userId);
      const rows = (await pool.query<NotificationRow>(`SELECT * FROM notifications
        WHERE user_id=$1 AND channel='in_app' AND ready_at IS NOT NULL AND read_at IS NULL
        AND created_at>now()-($2 * interval '1 day')`, [userId, retentionDays()])).rows;
      const ids: string[] = [];
      for (const row of rows) if (await render(row, prefs)) ids.push(row.id);
      await pool.query('UPDATE notifications SET read_at=now() WHERE id=ANY($1::uuid[]) AND user_id=$2', [ids, userId]);
    }
  }

  async function schedule(now: Date) {
    await pool.query(`INSERT INTO notification_settings(user_id)
      SELECT id FROM users WHERE password_hash IS NOT NULL ON CONFLICT DO NOTHING`);
    const accounts = (await pool.query<{
      id: string; household_id: string; household_admin: boolean; time_zone: string; created_at: Date;
    }>(`SELECT u.id,u.household_id,u.household_admin,s.time_zone,s.created_at
      FROM users u JOIN notification_settings s ON s.user_id=u.id WHERE u.password_hash IS NOT NULL`)).rows;
    for (const account of accounts) {
      const local = localTime(now, account.time_zone);
      if (local.hour < 9 || local.hour >= 21) continue;
      await transaction(async client => {
        const prefs = await preferences(client, account.id, true);
        const scan = await client.query(`INSERT INTO notification_occurrences(user_id,channel,identity,created_at)
          VALUES($1,'in_app',$2,$3) ON CONFLICT DO NOTHING RETURNING identity`,
        [account.id, `scan:${local.date}`, now]);
        if (!scan.rowCount) return;
        const dayStart = new Date(`${local.date}T00:00:00Z`);
        const people = (await client.query<{ id: string; managed_empty: boolean }>(`SELECT DISTINCT person.id,
          (person.password_hash IS NULL AND person.household_id=$2 AND $3::boolean AND NOT EXISTS(
            SELECT 1 FROM wishes w WHERE w.owner_id=person.id AND NOT w.off_list
            AND w.deleted_at IS NULL AND w.gifted_at IS NULL)) AS managed_empty
          FROM users person JOIN memberships theirs ON theirs.household_id=person.household_id
          JOIN memberships mine ON mine.family_id=theirs.family_id AND mine.household_id=$2
          WHERE person.id<>$1`, [account.id, account.household_id, account.household_admin])).rows;
        const allEntries: DigestEntry[] = [];
        for (const person of people) {
          const occasions = await upcoming(account, person.id, dayStart);
          for (const occasion of occasions) {
            if (!occasion.nextDate) continue;
            const days = Math.round((Date.parse(`${occasion.nextDate}T00:00:00Z`) - dayStart.getTime()) / 86_400_000);
            if (days !== 14 && days !== 3) continue;
            const identity = JSON.stringify([person.id, occasion.name, occasion.kind, occasion.month, occasion.day, occasion.nextDate.slice(0, 4), days]);
            allEntries.push({ type: 'occasion_reminder', personId: person.id, name: occasion.name, kind: occasion.kind,
              date: occasion.nextDate, days, identity: `occasion:${identity}` });
            if (person.managed_empty) allEntries.push({ type: 'managed_list_empty', personId: person.id,
              name: occasion.name, kind: occasion.kind, date: occasion.nextDate, days, identity: `managed:${identity}` });
          }
        }
        for (const channel of channels) {
          const entries: DigestEntry[] = [];
          for (const entry of allEntries) {
            if (!prefs.types[entry.type][channel]) continue;
            const inserted = await client.query(`INSERT INTO notification_occurrences(user_id,channel,identity,created_at)
              VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING identity`, [account.id, channel, entry.identity, now]);
            if (inserted.rowCount) entries.push(entry);
          }
          if (!entries.length) continue;
          const key = `digest:${local.date}`;
          // Later changes on the same day extend the one existing digest, never send it twice.
          const existing = (await client.query<NotificationRow>(
            'SELECT * FROM notifications WHERE user_id=$1 AND channel=$2 AND event_key=$3 FOR UPDATE',
            [account.id, channel, key],
          )).rows[0];
          if (!existing) await insertNotice(client, account.id, 'daily_digest', channel, key, key, { entries }, now, now);
          else if (!existing.ready_at) await client.query('UPDATE notifications SET payload=$2 WHERE id=$1',
            [existing.id, JSON.stringify({ entries: [...(existing.payload.entries ?? []), ...entries] })]);
        }
      });
    }
  }

  async function materialize(now: Date) {
    // Short transactions release rows before external delivery. Crashes roll back claims.
    const candidates = (await pool.query<NotificationRow>(`SELECT * FROM notifications WHERE ready_at IS NULL AND due_at<=$1
      ORDER BY due_at,id LIMIT 100`, [now])).rows;
    for (const candidate of candidates) {
      await transaction(async client => {
        const prefs = await preferences(client, candidate.user_id, true);
        const row = (await client.query<NotificationRow>(`SELECT * FROM notifications
          WHERE id=$1 AND ready_at IS NULL FOR UPDATE SKIP LOCKED`, [candidate.id])).rows[0];
        if (!row) return;
        if (!(await render(row, prefs))) {
          await client.query('DELETE FROM notifications WHERE id=$1', [row.id]);
          return;
        }
        await client.query('UPDATE notifications SET ready_at=$2 WHERE id=$1', [row.id, now]);
        if (row.channel === 'push') {
          const due = nextDelivery(now, prefs.timeZone);
          await client.query(`INSERT INTO notification_deliveries(notification_id,subscription_id,due_at)
            SELECT $1,id,$3 FROM push_subscriptions WHERE user_id=$2 AND created_at<=$4 ON CONFLICT DO NOTHING`,
          [row.id, row.user_id, due, row.created_at]);
        }
      });
    }
  }

  async function prune(now: Date) {
    await pool.query(`DELETE FROM notifications WHERE created_at<$1::timestamptz-($2 * interval '1 day')`, [now, retentionDays()]);
    await pool.query(`UPDATE notification_deliveries d SET completed_at=$1,outcome='expired' FROM notifications n
      WHERE n.id=d.notification_id AND d.completed_at IS NULL AND n.due_at<$1::timestamptz-($2 * interval '1 hour')`,
    [now, pushExpiryHours()]);
    await pool.query(`DELETE FROM notification_occurrences WHERE created_at<$1::timestamptz-interval '2 years'`, [now]);
    await pool.query(`DELETE FROM push_subscriptions s USING sessions session
      WHERE session.token_hash=s.session_hash AND session.expires_at<=$1`, [now]);
  }

  return { transaction, getPreferences, updatePreferences, render, inbox, open, markRead, schedule, materialize, prune };
};
