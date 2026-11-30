import type { z } from 'zod';
import type { Person, Wish, Reservation, RouteDeps } from '../app.js';
import { emitReservation, lockNotificationRecipients } from '../notification-events.js';

type Actor = Pick<Person, 'id' | 'household_id'>;
type OccasionSelection = z.infer<RouteDeps['occasionInput']>;
type GiftInput = z.infer<z.ZodObject<RouteDeps['giftFields']>>;

type ReservationServiceDeps = Pick<
  RouteDeps,
  | 'query'
  | 'first'
  | 'fail'
  | 'pool'
  | 'setOccasions'
  | 'setParticipants'
  | 'reservationDetails'
  | 'getReservation'
  | 'canManageReservation'
  | 'reservationManagement'
  | 'withRequestStatus'
  | 'offListVisibility'
  | 'visible'
  | 'publicPerson'
>;

export type CreateReservationInput = {
  wishId: string;
  occasionIds: OccasionSelection;
  participantIds: string[];
  openToContributions: boolean;
};

export type CreateOffListReservationInput = GiftInput & {
  recipientId: string;
  occasionIds: OccasionSelection;
  participantIds: string[];
  openToContributions: boolean;
};

export type UpdateReservationInput = {
  occasionIds?: OccasionSelection;
  participantIds?: string[];
  openToContributions?: boolean;
  status?: 'reserved' | 'purchased' | 'wrapped' | 'gifted';
  gift?: GiftInput;
};

export const createReservationService = (deps: ReservationServiceDeps) => {
  const {
    query,
    fail,
    pool,
    setOccasions,
    setParticipants,
    reservationDetails,
    getReservation,
    canManageReservation,
    reservationManagement,
    withRequestStatus,
    offListVisibility,
    visible,
    publicPerson,
  } = deps;

  const participantCandidates = async (viewer: string, owner: string) => {
    if (owner === viewer || !(await visible(viewer, owner))) fail(403, 'Personne inaccessible');
    const people = await query<Person>(`SELECT DISTINCT u.* FROM users u
      JOIN memberships m ON m.household_id=u.household_id
      JOIN users recipient ON recipient.id=$1
      JOIN memberships rm ON rm.household_id=recipient.household_id AND rm.family_id=m.family_id
      WHERE u.id<>$1 ORDER BY u.first_name,u.last_name,u.id`, [owner]);
    return people.map(publicPerson);
  };

  const create = async (actor: Actor, d: CreateReservationInput) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const wish = (await client.query<Wish>('SELECT * FROM wishes WHERE id=$1 FOR UPDATE', [d.wishId]))
        .rows[0];
      if (!wish || wish.deleted_at || wish.gifted_at || wish.off_list) fail(404, 'Souhait indisponible');
      if (wish.owner_id === actor.id) fail(403, 'Impossible de réserver son propre souhait');
      const common = await client.query(
        `SELECT f.id FROM families f JOIN memberships mine ON mine.family_id=f.id
      JOIN users buyer ON buyer.household_id=mine.household_id
      JOIN users recipient ON recipient.id=$2 JOIN memberships theirs
        ON theirs.family_id=f.id AND theirs.household_id=recipient.household_id
      WHERE buyer.id=$1 ORDER BY f.id FOR SHARE OF f`,
        [actor.id, wish.owner_id],
      );
      if (!common.rowCount) fail(403, 'Personne inaccessible');
      if (
        (
          await client.query('SELECT 1 FROM reservations WHERE wish_id=$1 AND cancelled_at IS NULL', [
            wish.id,
          ])
        ).rowCount
      )
        fail(409, 'Souhait déjà réservé');
      const r = (
        await client.query<Reservation>(
          `INSERT INTO reservations(wish_id,creator_id,open_to_contributions)
      VALUES($1,$2,$3) RETURNING *`,
          [wish.id, actor.id, d.openToContributions],
        )
      ).rows[0];
      await setOccasions(client, r.id, wish.owner_id, actor.household_id, d.occasionIds);
      await setParticipants(client, r.id, wish.owner_id, actor.id, d.participantIds);
      await emitReservation(client, 'participant_added', actor.id, r.id, {}, d.participantIds);
      await client.query('COMMIT');
      return await reservationDetails(
        { ...r, owner_id: wish.owner_id, deleted_at: null, gifted_at: null },
        actor.id,
      );
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  const createOffList = async (actor: Actor, d: CreateOffListReservationInput) => {
    if (d.recipientId === actor.id) fail(403, 'Impossible de prévoir un cadeau pour soi-même');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const common = await client.query(
        `SELECT f.id FROM families f JOIN memberships mine ON mine.family_id=f.id
      JOIN users buyer ON buyer.household_id=mine.household_id
      JOIN users recipient ON recipient.id=$2 JOIN memberships theirs
        ON theirs.family_id=f.id AND theirs.household_id=recipient.household_id
      WHERE buyer.id=$1 ORDER BY f.id FOR SHARE OF f`,
        [actor.id, d.recipientId],
      );
      if (!common.rowCount) fail(403, 'Personne inaccessible');
      const wish = (
        await client.query<Wish>(
          `INSERT INTO wishes(owner_id,title,description,price,url,image,off_list,created_by)
      VALUES($1,$2,$3,$4,$5,$6,true,$7) RETURNING *`,
          [
            d.recipientId,
            d.title,
            d.description ?? null,
            d.price ?? null,
            d.url ?? null,
            d.image ?? null,
            actor.id,
          ],
        )
      ).rows[0];
      const r = (
        await client.query<Reservation>(
          `INSERT INTO reservations(wish_id,creator_id,open_to_contributions)
      VALUES($1,$2,$3) RETURNING *`,
          [wish.id, actor.id, d.openToContributions],
        )
      ).rows[0];
      await setOccasions(client, r.id, d.recipientId, actor.household_id, d.occasionIds);
      await setParticipants(client, r.id, d.recipientId, actor.id, d.participantIds);
      await emitReservation(client, 'participant_added', actor.id, r.id, {}, d.participantIds);
      await client.query('COMMIT');
      return await reservationDetails(
        { ...r, owner_id: d.recipientId, deleted_at: null, gifted_at: null, off_list: true },
        actor.id,
      );
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  const listOffList = async (viewer: string, owner: string) => {
    if (owner === viewer) return [];
    if (!(await visible(viewer, owner))) fail(403, 'Personne inaccessible');
    const rows = await query<Reservation>(
      `SELECT r.*,w.owner_id,w.deleted_at,w.gifted_at,w.off_list FROM reservations r
    JOIN wishes w ON w.id=r.wish_id WHERE w.owner_id=$1 AND ${offListVisibility}
    AND (r.open_to_contributions OR r.creator_id=$2 OR EXISTS(SELECT 1 FROM participants p WHERE p.reservation_id=r.id AND p.user_id=$2))
    ORDER BY r.created_at`,
      [owner, viewer],
    );
    return await Promise.all(rows.map((r) => withRequestStatus(r, viewer)));
  };

  const list = async (actorId: string) => {
    const rows = await query<Reservation>(
      `SELECT r.*,w.owner_id,w.deleted_at,w.gifted_at,w.off_list FROM reservations r
    JOIN wishes w ON w.id=r.wish_id WHERE w.owner_id<>$1 AND
    (r.creator_id=$1 OR EXISTS(SELECT 1 FROM participants p WHERE p.reservation_id=r.id AND p.user_id=$1))
    AND EXISTS(SELECT 1 FROM users viewer JOIN memberships mine ON mine.household_id=viewer.household_id
      JOIN users recipient ON recipient.id=w.owner_id JOIN memberships theirs
        ON theirs.household_id=recipient.household_id AND theirs.family_id=mine.family_id
      WHERE viewer.id=$1)
    ORDER BY r.created_at DESC`,
      [actorId],
    );
    return await Promise.all(rows.map((row) => reservationDetails(row, actorId)));
  };

  const detail = async (actorId: string, id: string) => {
    const r = await getReservation(id, actorId);
    return await reservationDetails(r, actorId);
  };

  const update = async (actor: Actor, id: string, d: UpdateReservationInput) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Match creation/deletion's wish-before-reservation lock order.
      await client.query(
        'SELECT id FROM wishes WHERE id=(SELECT wish_id FROM reservations WHERE id=$1) FOR UPDATE',
        [id],
      );
      const r = (
        await client.query<Reservation>(
          `SELECT r.*,w.owner_id,w.deleted_at,w.gifted_at,w.off_list FROM reservations r
      JOIN wishes w ON w.id=r.wish_id WHERE r.id=$1 AND EXISTS(
        SELECT 1 FROM users viewer JOIN memberships mine ON mine.household_id=viewer.household_id
        JOIN users recipient ON recipient.id=w.owner_id JOIN memberships theirs
          ON theirs.household_id=recipient.household_id AND theirs.family_id=mine.family_id
        WHERE viewer.id=$2) FOR UPDATE OF r,w`,
          [id, actor.id],
        )
      ).rows[0];
      if (!r || r.owner_id === actor.id) fail(404, 'Réservation introuvable');
      if (
        r.off_list &&
        !r.open_to_contributions &&
        r.creator_id !== actor.id &&
        !(
          await client.query('SELECT 1 FROM participants WHERE reservation_id=$1 AND user_id=$2', [
            id,
            actor.id,
          ])
        ).rowCount
      )
        fail(404, 'Réservation introuvable');
      if (!(await canManageReservation(r.id, actor.id, client))) fail(403, 'Gestion de la réservation requise');
      if (r.cancelled_at || r.status === 'gifted') fail(409, 'Réservation terminée');
      if (r.deleted_at && d.status === 'gifted') fail(409, 'Souhait supprimé');
      if (d.status && d.status !== r.status) {
        const moves: Record<string, string[]> = {
          reserved: ['purchased'],
          purchased: ['reserved', 'wrapped'],
          wrapped: ['purchased', 'gifted'],
        };
        if (!moves[r.status]?.includes(d.status)) fail(409, 'Transition de statut interdite');
      }
      if (d.occasionIds) await setOccasions(client, id, r.owner_id, actor.household_id, d.occasionIds);
      if (d.participantIds) {
        const before = (await client.query<{ user_id: string }>(
          'SELECT user_id FROM participants WHERE reservation_id=$1', [id],
        )).rows.map(p => p.user_id);
        await setParticipants(client, id, r.owner_id, r.creator_id, d.participantIds);
        await lockNotificationRecipients(client, [...d.participantIds, r.creator_id]);
        await emitReservation(client, 'participant_added', actor.id, id, {},
          d.participantIds.filter(userId => !before.includes(userId)));
      }
      if (d.gift) {
        if (!r.off_list) fail(409, 'Seul un cadeau hors liste peut être modifié');
        await client.query('UPDATE wishes SET title=$1,description=$2,price=$3,url=$4,image=$5 WHERE id=$6', [
          d.gift.title,
          d.gift.description ?? null,
          d.gift.price ?? null,
          d.gift.url ?? null,
          d.gift.image ?? null,
          r.wish_id,
        ]);
      }
      await client.query(
        'UPDATE reservations SET status=COALESCE($1,status),open_to_contributions=COALESCE($2,open_to_contributions) WHERE id=$3',
        [d.status ?? null, d.openToContributions ?? null, id],
      );
      if (d.status === 'gifted') {
        const wish = (
          await client.query<Wish>('UPDATE wishes SET gifted_at=now() WHERE id=$1 RETURNING *', [r.wish_id])
        ).rows[0];
        const people = (
          await client.query(
            'SELECT u.id,u.first_name,u.last_name FROM users u JOIN participants p ON p.user_id=u.id WHERE p.reservation_id=$1',
            [id],
          )
        ).rows;
        const recipient = (
          await client.query('SELECT id,first_name,last_name,birth_date FROM users WHERE id=$1', [r.owner_id])
        ).rows[0];
        const creator = people.find((p) => p.id === r.creator_id);
        const occ = (
          await client.query(
            'SELECT o.name,o.kind,ro.year FROM reservation_occasions ro JOIN occasions o ON o.id=ro.occasion_id WHERE ro.reservation_id=$1 ORDER BY ro.year',
            [id],
          )
        ).rows;
        await client.query('INSERT INTO history(reservation_id,recipient_id,snapshot) VALUES($1,$2,$3)', [
          id,
          r.owner_id,
          JSON.stringify({
            ...wish,
            recipientId: r.owner_id,
            creatorId: r.creator_id,
            recipient,
            creator,
            participants: people,
            occasions: occ,
            reservedAt: r.created_at,
            giftedAt: wish.gifted_at,
          }),
        ]);
      }
      if (d.status && d.status !== r.status) {
        await emitReservation(client, 'reservation_progress', actor.id, id, { status: d.status });
      }
      await client.query('COMMIT');
      return await reservationDetails({ ...r, status: d.status ?? r.status }, actor.id);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  const cancel = async (actorId: string, id: string) => {
    const r = await getReservation(id, actorId);
    if (!(await canManageReservation(r.id, actorId))) fail(403, 'Gestion de la réservation requise');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM wishes WHERE id=$1 FOR UPDATE', [r.wish_id]);
      const row = (await client.query(
        `UPDATE reservations r SET cancelled_at=now() WHERE r.id=$1 AND ${reservationManagement('$2')}
        AND cancelled_at IS NULL AND status!='gifted' RETURNING id`,
        [r.id, actorId],
      )).rows[0];
      if (!row) fail(409, 'Réservation terminée');
      if (r.off_list)
        await client.query('UPDATE wishes SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL', [r.wish_id]);
      await emitReservation(client, 'reservation_cancelled', actorId, r.id);
      await client.query('COMMIT');
      return { ok: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };

  const createRequest = async (actorId: string, id: string) => {
    const r = await getReservation(id, actorId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<Reservation>('SELECT * FROM reservations WHERE id=$1 FOR UPDATE', [r.id])
      ).rows[0];
      if (
        current.cancelled_at ||
        current.status === 'gifted' ||
        !current.open_to_contributions ||
        current.creator_id === actorId
      )
        fail(409, 'Participation fermée');
      if (
        (
          await client.query('SELECT 1 FROM participants WHERE reservation_id=$1 AND user_id=$2', [
            r.id,
            actorId,
          ])
        ).rowCount
      )
        fail(409, 'Déjà participant');
      const previous = (await client.query<{ status: string }>(
        'SELECT status FROM requests WHERE reservation_id=$1 AND user_id=$2', [r.id, actorId],
      )).rows[0];
      const row = (
        await client.query(
          `INSERT INTO requests(reservation_id,user_id) VALUES($1,$2)
      ON CONFLICT(reservation_id,user_id) DO UPDATE SET status='pending' RETURNING *`,
          [r.id, actorId],
        )
      ).rows[0];
      if (previous?.status !== 'pending') {
        const managers = (await client.query<{ id: string }>(`SELECT u.id FROM users u
          JOIN reservations r ON r.id=$1 WHERE ${reservationManagement('u.id')}`,
        [r.id])).rows.map(p => p.id);
        await emitReservation(client, 'participation_requested', actorId, r.id, { requestId: row.id }, managers);
      }
      await client.query('COMMIT');
      return row;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  const requestReservation = async (actorId: string, id: string) => {
    const r = await getReservation(id, actorId);
    if (!(await canManageReservation(r.id, actorId))) fail(403, 'Gestion de la réservation requise');
    return r;
  };

  const listRequests = async (actorId: string, id: string) => {
    const r = await requestReservation(actorId, id);
    return await query(
      `SELECT q.id,q.status,u.id AS "userId",u.first_name AS "firstName",u.last_name AS "lastName"
    FROM requests q JOIN users u ON u.id=q.user_id WHERE q.reservation_id=$1`,
      [r.id],
    );
  };

  const updateRequest = async (
    actorId: string,
    r: Reservation,
    requestId: z.ZodSafeParseResult<string>,
    status: 'accepted' | 'refused',
  ) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<Reservation>('SELECT * FROM reservations WHERE id=$1 FOR UPDATE', [r.id])
      ).rows[0];
      if (!(await canManageReservation(r.id, actorId, client))) fail(403, 'Gestion de la réservation requise');
      if (current.cancelled_at || current.status === 'gifted') fail(409, 'Réservation terminée');
      // Keep ID validation errors behind authorization and the locked reservation-state check.
      if (!requestId.success) throw requestId.error;
      const q = (
        await client.query<{ user_id: string }>(
          `UPDATE requests SET status=$1 WHERE id=$2 AND reservation_id=$3 AND status='pending' RETURNING user_id`,
          [status, requestId.data, r.id],
        )
      ).rows[0];
      if (!q) fail(404, 'Demande introuvable');
      if (status === 'accepted') {
        const access = await client.query(
          `SELECT f.id FROM families f
        JOIN memberships requester ON requester.family_id=f.id
        JOIN users applicant ON applicant.household_id=requester.household_id AND applicant.id=$1
        JOIN memberships recipient ON recipient.family_id=f.id
        JOIN users beneficiary ON beneficiary.household_id=recipient.household_id AND beneficiary.id=$2
        FOR SHARE OF f`,
          [q.user_id, r.owner_id],
        );
        if (!access.rowCount) fail(403, 'Participant hors des familles du bénéficiaire');
        await client.query('INSERT INTO participants VALUES($1,$2) ON CONFLICT DO NOTHING', [
          r.id,
          q.user_id,
        ]);
      }
      await emitReservation(client, status === 'accepted' ? 'participation_accepted' : 'participation_refused',
        actorId, r.id, { requestId: requestId.data }, [q.user_id]);
      await client.query('COMMIT');
      return { status };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  return {
    participantCandidates,
    create,
    createOffList,
    listOffList,
    list,
    detail,
    update,
    cancel,
    createRequest,
    requestReservation,
    listRequests,
    updateRequest,
  };
};
