import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { app } from './app.js';
import { pool } from './db.js';

let server: Server;
let base: string;
const cookies: Record<string, string> = {};
// A client address can be supplied so a test that signs in and out repeatedly gets its own
// rate-limit budget instead of spending the one shared by the whole suite.
const wishCreation = /^\/(users\/[^/]+\/)?wishes$/;
const call = async (as: string, path: string, method = 'GET', body?: unknown, language?: string, ip?: string) => {
  // The suite reuses titles and links on every run against the same database, so list
  // additions skip the duplicate warning unless a test sets allowDuplicate itself.
  if (method === 'POST' && wishCreation.test(path) && body && typeof body === 'object' && !('allowDuplicate' in body)) {
    body = { ...body, allowDuplicate: true };
  }
  const response = await fetch(`${base}/api${path}`, {
    method, headers: { 'content-type': 'application/json', cookie: cookies[as] ?? '', origin: 'http://localhost:5173',
      ...(language ? { 'accept-language': language } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() as Record<string, any>, cookie: response.headers.get('set-cookie') };
};
beforeAll(async () => {
  server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Port manquant');
  base = `http://127.0.0.1:${address.port}`;
  for (const name of ['alice', 'bob', 'charlie', 'david', 'eloise']) {
    const login = await call('', '/auth/login', 'POST', { email: `${name}@example.test`, password: 'PensaDemo2026!' });
    if (login.status !== 200) throw new Error('Exécuter le seed avant les tests');
    cookies[name] = login.cookie!.split(';')[0];
  }
});
const regressionCall = call;
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.end();
});
describe('permissions métier sur l’API', () => {
  it.each([false, true])('lets household participants co-manage a gift without transferring ownership (off-list: %s)', async (offList) => {
    const alice = (await call('alice', '/auth/me')).data;
    const bob = (await call('bob', '/auth/me')).data;
    const charlie = (await call('charlie', '/auth/me')).data;
    const child = (await pool.query<{ id: string }>("SELECT id FROM users WHERE first_name='Lucie' AND household_id=$1", [alice.householdId])).rows[0];
    const occasion = (await call('alice', `/occasions?recipientId=${child.id}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
    const wish = offList ? undefined : await call('alice', `/users/${child.id}/wishes`, 'POST', { title: 'Household co-management', url: 'https://example.com' });
    const created = await call('alice', offList ? '/reservations/off-list' : '/reservations', 'POST', {
      ...(offList ? { recipientId: child.id, title: 'Household off-list co-management' } : { wishId: wish!.data.id }),
      occasionIds, participantIds: [charlie.id], openToContributions: true,
    });
    expect(created.status).toBe(201);
    const id = created.data.id;
    const path = `/reservations/${id}`;
    try {
      // Sharing a household without participating does not grant management.
      expect((await call('bob', path)).data.canManage).toBe(false);
      for (const actor of ['bob', 'charlie']) {
        expect((await call(actor, path, 'PATCH', { status: 'purchased' })).status).toBe(403);
        expect((await call(actor, path, 'DELETE')).status).toBe(403);
        expect((await call(actor, `${path}/requests`)).status).toBe(403);
        expect((await call(actor, `${path}/requests/not-a-uuid`, 'PATCH', { status: 'accepted' })).status).toBe(403);
      }
      expect((await call('alice', path, 'PATCH', { participantIds: [bob.id, charlie.id] })).status).toBe(200);
      expect((await call('bob', path)).data.canManage).toBe(true);
      expect((await call('bob', '/reservations')).data.find((r: { id: string }) => r.id === id).canManage).toBe(true);
      expect((await call('bob', '/dashboard')).data.todos.some((todo: { type: string; reservation?: { id: string } }) =>
        todo.type === 'reservation_to_buy' && todo.reservation?.id === id)).toBe(true);
      if (wish) expect((await call('bob', `/wishes/${wish.data.id}`)).data.reservation.canManage).toBe(true);
      else expect((await call('bob', `/users/${child.id}/off-list`)).data.find((r: { id: string }) => r.id === id).canManage).toBe(true);

      const request = await call('david', `${path}/requests`, 'POST', {});
      expect(request.status).toBe(201);
      expect((await call('bob', '/dashboard')).data.todos.some((todo: { type: string; reservation?: { id: string } }) =>
        todo.type === 'pending_requests' && todo.reservation?.id === id)).toBe(true);
      expect((await call('bob', `${path}/requests`)).data).toEqual(expect.arrayContaining([expect.objectContaining({ id: request.data.id })]));
      expect((await call('bob', `${path}/requests/${request.data.id}`, 'PATCH', { status: 'refused' })).status).toBe(200);
      expect((await call('david', `${path}/requests`, 'POST', {})).status).toBe(201);
      expect((await call('bob', `${path}/requests/${request.data.id}`, 'PATCH', { status: 'accepted' })).status).toBe(200);

      const updatedOccasions = [{ ...occasionIds[0], year: occasionIds[0].year + 1 }];
      const edited = await call('bob', path, 'PATCH', {
        occasionIds: updatedOccasions, participantIds: [bob.id, charlie.id], openToContributions: false,
        ...(offList ? { gift: { title: 'Edited by the other parent', description: 'Still a surprise', price: 42, url: 'https://example.com/gift', image: null } } : {}),
      });
      expect(edited.status).toBe(200);
      expect(edited.data.creator.id).toBe(alice.id);
      expect(edited.data.participants.map((p: { id: string }) => p.id).sort()).toEqual([alice.id, bob.id, charlie.id].sort());
      const details = (await call('bob', path)).data;
      expect(details.openToContributions).toBe(false);
      expect(details.occasions).toEqual(expect.arrayContaining([expect.objectContaining(updatedOccasions[0])]));
      if (offList) expect(details.wish).toMatchObject({ title: 'Edited by the other parent', description: 'Still a surprise', price: '42.00', url: 'https://example.com/gift' });

      // Household membership is checked live, not taken from reservation creation or the session.
      try {
        await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [charlie.householdId, bob.id]);
        expect((await call('bob', path)).data.canManage).toBe(false);
        expect((await call('bob', path, 'PATCH', { status: 'purchased' })).status).toBe(403);
        expect((await call('bob', path, 'DELETE')).status).toBe(403);
        expect((await call('bob', `${path}/requests`)).status).toBe(403);
      } finally {
        await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [bob.householdId, bob.id]);
      }
      // Co-managers may leave participation, but that immediately revokes management.
      expect((await call('bob', path, 'PATCH', { participantIds: [charlie.id] })).status).toBe(200);
      expect((await call('bob', path)).status).toBe(offList ? 404 : 200);
      expect((await call('bob', path, 'PATCH', { status: 'purchased' })).status).toBe(offList ? 404 : 403);
      expect((await call('bob', path, 'DELETE')).status).toBe(offList ? 404 : 403);
      expect((await call('bob', `${path}/requests`)).status).toBe(offList ? 404 : 403);
      expect((await call('alice', path, 'PATCH', { participantIds: [bob.id, charlie.id] })).status).toBe(200);

      for (const status of ['purchased', 'reserved', 'purchased', 'wrapped', 'gifted']) {
        expect((await call('bob', path, 'PATCH', { status })).status).toBe(200);
      }
      expect((await call('bob', path, 'PATCH', { status: 'reserved' })).status).toBe(409);
      expect((await call('bob', path, 'DELETE')).status).toBe(409);
      expect((await call('bob', `${path}/requests/${request.data.id}`, 'PATCH', { status: 'refused' })).status).toBe(409);
      const history = (await pool.query<{ snapshot: { creatorId: string; participants: { id: string }[] } }>('SELECT snapshot FROM history WHERE reservation_id=$1', [id])).rows[0].snapshot;
      expect(history.creatorId).toBe(alice.id);
      expect(history.participants.map(p => p.id)).toContain(alice.id);
    } finally {
      for (const table of ['history', 'requests', 'participants', 'reservation_occasions']) {
        await pool.query(`DELETE FROM ${table} WHERE reservation_id=$1`, [id]);
      }
      await pool.query('DELETE FROM reservations WHERE id=$1', [id]);
      await pool.query('DELETE FROM wishes WHERE id=$1', [created.data.wishId]);
    }
  });

  it.each([false, true])('lets a household participant cancel but never reveals a gift to its recipient (off-list: %s)', async (offList) => {
    const alice = (await call('alice', '/auth/me')).data;
    const bob = (await call('bob', '/auth/me')).data;
    const charlie = (await call('charlie', '/auth/me')).data;
    const occasion = (await call('alice', `/occasions?recipientId=${charlie.id}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
    const wish = offList ? undefined : await call('charlie', '/wishes', 'POST', { title: 'Household cancellation', url: 'https://example.com' });
    const created = await call('alice', offList ? '/reservations/off-list' : '/reservations', 'POST', {
      ...(offList ? { recipientId: charlie.id, title: 'Household private cancellation' } : { wishId: wish!.data.id }),
      occasionIds, participantIds: [bob.id],
    });
    expect(created.status).toBe(201);
    const id = created.data.id;
    const path = `/reservations/${id}`;
    try {
      expect((await call('bob', path)).data.canManage).toBe(true);
      // Even if a recipient is also a household participant, privacy takes precedence.
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [alice.householdId, charlie.id]);
      await pool.query('INSERT INTO participants VALUES($1,$2)', [id, charlie.id]);
      await pool.query('INSERT INTO requests(reservation_id,user_id) VALUES($1,$2)', [id, bob.id]);
      expect((await call('charlie', path)).status).toBe(404);
      expect((await call('charlie', path, 'PATCH', { status: 'purchased' })).status).toBe(404);
      expect((await call('charlie', path, 'DELETE')).status).toBe(404);
      expect((await call('charlie', `${path}/requests`)).status).toBe(404);
      expect((await call('charlie', `${path}/requests/not-a-uuid`, 'PATCH', { status: 'accepted' })).status).toBe(404);
      expect((await call('charlie', '/reservations')).data.some((r: { id: string }) => r.id === id)).toBe(false);
      const dashboard = (await call('charlie', '/dashboard')).data;
      expect([...dashboard.reservations, ...dashboard.participating].some((r: { id: string }) => r.id === id)).toBe(false);
      expect(dashboard.todos.some((todo: { reservation?: { id: string } }) => todo.reservation?.id === id)).toBe(false);
      expect((await call('bob', path, 'DELETE')).status).toBe(200);
      expect((await call('bob', path, 'PATCH', { status: 'purchased' })).status).toBe(409);
      expect((await call('bob', path, 'DELETE')).status).toBe(409);
      if (offList) expect((await call('bob', `/users/${charlie.id}/off-list`)).data.some((r: { id: string }) => r.id === id)).toBe(false);
    } finally {
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [charlie.householdId, charlie.id]);
      for (const table of ['requests', 'participants', 'reservation_occasions']) {
        await pool.query(`DELETE FROM ${table} WHERE reservation_id=$1`, [id]);
      }
      await pool.query('DELETE FROM reservations WHERE id=$1', [id]);
      await pool.query('DELETE FROM wishes WHERE id=$1', [created.data.wishId]);
    }
  });

  it('uses the recipient family circle for candidates and participant validation without revealing gifts', async () => {
    const alice = (await call('alice', '/auth/me')).data;
    const charlie = (await call('charlie', '/auth/me')).data;
    const david = (await call('david', '/auth/me')).data;
    const eloise = (await call('eloise', '/auth/me')).data;
    const familyC = (await pool.query<{ family_id: string }>('SELECT family_id FROM memberships WHERE household_id=$1', [eloise.householdId])).rows[0].family_id;
    const extraFamily = (await pool.query<{ id: string }>("INSERT INTO families(name) VALUES('Candidate regression') RETURNING id")).rows[0].id;
    try {
      await pool.query('INSERT INTO memberships(family_id,household_id) VALUES($1,$2),($3,$2),($3,$4)',
        [familyC, charlie.householdId, extraFamily, alice.householdId]);
      const candidates = await call('alice', `/users/${charlie.id}/participant-candidates`);
      expect(candidates.status).toBe(200);
      const ids = candidates.data.map((person: { id: string }) => person.id);
      expect(ids).toContain(alice.id);
      expect(ids).toContain(eloise.id);
      expect(ids).not.toContain(charlie.id);
      expect(ids).not.toContain(david.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect((await call('charlie', `/users/${charlie.id}/participant-candidates`)).status).toBe(403);
      expect((await call('david', `/users/${charlie.id}/participant-candidates`)).status).toBe(403);
      const occasion = (await call('alice', `/occasions?recipientId=${charlie.id}`)).data.find((o: { nextDate?: string }) => o.nextDate);
      const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
      const wish = await call('charlie', '/wishes', 'POST', { title: 'Family candidate regression', url: 'https://example.com' });
      expect(wish.status).toBe(201);
      for (const participantId of [david.id, charlie.id]) {
        expect((await call('alice', '/reservations', 'POST', { wishId: wish.data.id, occasionIds, participantIds: [participantId] })).status).toBe(403);
        expect((await call('alice', '/reservations/off-list', 'POST', { recipientId: charlie.id, title: 'Hidden candidate gift', occasionIds, participantIds: [participantId] })).status).toBe(403);
      }
      const reservation = await call('alice', '/reservations', 'POST', { wishId: wish.data.id, occasionIds, participantIds: [alice.id, eloise.id, eloise.id] });
      expect(reservation.status).toBe(201);
      expect(reservation.data.participants.map((p: { id: string }) => p.id).sort()).toEqual([alice.id, eloise.id].sort());
      const offList = await call('alice', '/reservations/off-list', 'POST', { recipientId: charlie.id, title: 'Hidden candidate gift', occasionIds, participantIds: [eloise.id] });
      expect(offList.status).toBe(201);
      for (const gift of [reservation, offList]) {
        expect((await call('alice', `/reservations/${gift.data.id}`, 'PATCH', { participantIds: [david.id] })).status).toBe(403);
        expect((await call('alice', `/reservations/${gift.data.id}`, 'PATCH', { participantIds: [charlie.id] })).status).toBe(403);
        expect((await call('alice', `/reservations/${gift.data.id}`, 'PATCH', { participantIds: [eloise.id] })).status).toBe(200);
        expect((await call('charlie', `/reservations/${gift.data.id}`)).status).toBe(404);
        expect((await call('charlie', `/reservations/${gift.data.id}/requests`)).status).toBe(404);
        expect((await call('charlie', '/reservations')).data.some((r: { id: string }) => r.id === gift.data.id)).toBe(false);
        expect((await call('alice', `/reservations/${gift.data.id}`, 'DELETE')).status).toBe(200);
      }
    } finally {
      await pool.query('DELETE FROM memberships WHERE family_id=$1 AND household_id=$2', [familyC, charlie.householdId]);
      await pool.query('DELETE FROM memberships WHERE family_id=$1', [extraFamily]);
      await pool.query('DELETE FROM families WHERE id=$1', [extraFamily]);
    }
  });
  it('identifies wish owners in search without exposing hidden gifts or beneficiary reservations', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.10');
    const bobId = (await call('bob', '/auth/me')).data.id;
    const wish = await call('bob', '/wishes', 'POST', { title: 'Search context regression', url: 'https://example.com', tags: [] });
    expect(wish.status).toBe(201);
    const occasion = (await call('alice', `/occasions?recipientId=${bobId}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
    const reservation = await call('alice', '/reservations', 'POST', { wishId: wish.data.id, occasionIds });
    expect(reservation.status).toBe(201);
    const result = (await call('alice', '/search?q=Search context regression')).data.wishes;
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: wish.data.id, title: 'Search context regression', owner: { id: bobId, firstName: 'Bob' } });
    expect(Object.keys(result[0].owner).sort()).toEqual(['avatar', 'birthDate', 'firstName', 'id', 'lastName', 'managed']);
    expect(result[0].reservation).toEqual((await call('alice', `/wishes/${wish.data.id}`)).data.reservation);
    const ownResult = (await call('bob', '/search?q=Search context regression')).data.wishes;
    expect(ownResult[0].owner.id).toBe(bobId);
    expect(ownResult[0]).not.toHaveProperty('reservation');
    expect((await call('eloise', '/search?q=Search context regression')).data.wishes).toEqual([]);
    for (const status of ['purchased', 'wrapped', 'gifted']) {
      expect((await call('alice', `/reservations/${reservation.data.id}`, 'PATCH', { status })).status).toBe(200);
    }
    expect((await call('alice', `/wishes/${wish.data.id}`)).status).toBe(404);
    expect((await call('bob', '/search?q=Search context regression')).data.wishes).toEqual([]);
    const deleted = await call('bob', '/wishes', 'POST', { title: 'Search context deleted', url: 'https://example.com', tags: [] });
    expect((await call('bob', `/wishes/${deleted.data.id}`, 'DELETE')).status).toBe(200);
    const hidden = await call('alice', '/reservations/off-list', 'POST', {
      recipientId: bobId, title: 'Search context hidden', occasionIds, openToContributions: true,
    });
    expect(hidden.status).toBe(201);
    for (const actor of ['alice', 'bob', 'charlie', 'eloise']) {
      expect((await call(actor, '/search?q=Search context')).data.wishes).toEqual([]);
    }
    expect((await call('alice', `/reservations/${hidden.data.id}`, 'DELETE')).status).toBe(200);
    expect((await call('alice', '/search?q=')).data).toEqual({ people: [], wishes: [], history: [] });
    expect((await call('alice', `/search?q=${'x'.repeat(101)}`, 'GET', undefined, 'en')).status).toBe(400);
  });
  it('warns about a likely duplicate on the same list and lets it be added on purpose', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.15');
    const run = Date.now();
    const bobId = (await call('bob', '/auth/me')).data.id;
    const original = await call('bob', '/wishes', 'POST', {
      title: `Théière ${run}`, url: `https://www.shop.test/teapot-${run}/?utm_source=mail`, allowDuplicate: false,
    });
    expect(original.status).toBe(201);
    const sameTitle = await call('bob', '/wishes', 'POST', { title: `  theiere   ${run} `, url: `https://other.test/${run}`, allowDuplicate: false });
    expect(sameTitle.status).toBe(409);
    expect(sameTitle.data.error).toBe('Envie déjà présente dans la liste');
    expect(sameTitle.data.duplicates).toEqual([expect.objectContaining({ id: original.data.id, title: `Théière ${run}` })]);
    const sameLink = await call('bob', '/wishes', 'POST', { title: `Teapot ${run}`, url: `http://shop.test/teapot-${run}#reviews`, allowDuplicate: false }, 'en');
    expect(sameLink.status).toBe(409);
    expect(sameLink.data.error).toBe('This wish is already on the list');
    expect(sameLink.data.duplicates.map((w: { id: string }) => w.id)).toEqual([original.data.id]);
    const elsewhere = await call('alice', '/wishes', 'POST', { title: `Théière ${run}`, url: `https://shop.test/teapot-${run}`, allowDuplicate: false });
    expect(elsewhere.status).toBe(201);
    const occasion = (await call('alice', `/occasions?recipientId=${bobId}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const hidden = await call('alice', '/reservations/off-list', 'POST', {
      recipientId: bobId, title: `Secret ${run}`, occasionIds: [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }],
    });
    expect(hidden.status).toBe(201);
    const notSecret = await call('bob', '/wishes', 'POST', { title: `Secret ${run}`, url: `https://secret.test/${run}`, allowDuplicate: false });
    expect(notSecret.status).toBe(201);
    expect(notSecret.data).not.toHaveProperty('duplicates');
    const forced = await call('bob', '/wishes', 'POST', { title: `Théière ${run}`, url: `https://shop.test/teapot-${run}`, allowDuplicate: true });
    expect(forced.status).toBe(201);
    for (const id of [original.data.id, forced.data.id]) expect((await call('bob', `/wishes/${id}`, 'DELETE')).status).toBe(200);
    expect((await call('bob', '/wishes', 'POST', { title: `Théière ${run}`, url: `https://shop.test/teapot-${run}`, allowDuplicate: false })).status).toBe(201);
    expect((await call('alice', `/reservations/${hidden.data.id}`, 'DELETE')).status).toBe(200);
  });
  it('finds past gifts in search with the same visibility as the history page', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.16');
    const seeded = (await call('bob', '/search?q=appareil')).data.history
      .find((h: { snapshot: { title: string } }) => h.snapshot.title === 'Appareil photo');
    expect(seeded).toEqual((await call('bob', '/history')).data.find((h: { id: string }) => h.id === seeded.id));
    for (const q of ['Appareil', 'alice', 'David', 'Noël']) {
      for (const actor of ['bob', 'charlie', 'david']) {
        expect((await call(actor, `/search?q=${encodeURIComponent(q)}`)).data.history.some((h: { id: string }) => h.id === seeded.id)).toBe(true);
      }
      for (const actor of ['alice', 'eloise']) {
        expect((await call(actor, `/search?q=${encodeURIComponent(q)}`)).data.history.some((h: { id: string }) => h.id === seeded.id)).toBe(false);
      }
    }
    expect((await call('bob', '/search?q=example.test')).data.history).toEqual([]);
    const run = Date.now();
    const bobId = (await call('bob', '/auth/me')).data.id;
    const occasion = (await call('alice', `/occasions?recipientId=${bobId}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const gift = await call('alice', '/reservations/off-list', 'POST', {
      recipientId: bobId, title: `History search ${run}`, occasionIds: [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }],
    });
    expect(gift.status).toBe(201);
    const found = async (actor: string) => (await call(actor, `/search?q=History search ${run}`)).data.history.length;
    for (const actor of ['alice', 'bob', 'charlie', 'david', 'eloise']) expect(await found(actor)).toBe(0);
    for (const status of ['purchased', 'wrapped', 'gifted']) {
      expect((await call('alice', `/reservations/${gift.data.id}`, 'PATCH', { status })).status).toBe(200);
    }
    for (const actor of ['alice', 'charlie', 'david']) expect(await found(actor)).toBe(1);
    for (const actor of ['bob', 'eloise']) expect(await found(actor)).toBe(0);
  });
  it('returns contextual history to current family members but never to the recipient', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.11');
    const entry = (await call('bob', '/history')).data.find((h: { snapshot: { title: string } }) => h.snapshot.title === 'Appareil photo');
    expect(entry).toMatchObject({
      snapshot: { title: 'Appareil photo', recipient: { firstName: 'Alice' }, creator: { firstName: 'Bob' },
        occasions: [{ name: 'Noël', year: 2025 }] },
    });
    expect(entry.snapshot.participants.map((p: { firstName: string }) => p.firstName).sort()).toEqual(['Bob', 'David']);
    expect(entry.snapshot.giftedAt).toBeTruthy();
    expect(entry.recipientId).toBe(entry.snapshot.recipient.id);
    expect((await call('bob', '/history')).data.some((h: { id: string }) => h.id === entry.id)).toBe(true);
    expect((await call('david', '/history')).data.some((h: { id: string }) => h.id === entry.id)).toBe(true);
    expect((await call('charlie', '/history')).data.some((h: { id: string }) => h.id === entry.id)).toBe(true);
    expect((await call('alice', '/history?recipient=ignored&sort=oldest')).data.some((h: { id: string }) => h.id === entry.id)).toBe(false);
    expect((await call('eloise', '/history')).data).toEqual([]);
    for (const person of [entry.snapshot.recipient, entry.snapshot.creator, ...entry.snapshot.participants]) {
      expect(Object.keys(person).sort()).toEqual(person.birthDate ? ['birthDate', 'firstName', 'id', 'lastName'] : ['firstName', 'id', 'lastName']);
    }
  });
  it('shares formerly private completed gifts across occurrences without exposing active gifts', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.14');
    const bob = (await call('bob', '/auth/me')).data;
    const occasion = (await call('alice', `/occasions?recipientId=${bob.id}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const giftIds: string[] = [];
    for (const offset of [0, 1]) {
      const created = await call('alice', '/reservations/off-list', 'POST', {
        recipientId: bob.id, title: `History private occurrence ${offset}`,
        occasionIds: [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) + offset }],
      });
      expect(created.status).toBe(201);
      expect(created.data.openToContributions).toBe(false);
      giftIds.push(created.data.wishId);
      for (const actor of ['bob', 'charlie', 'david', 'eloise']) {
        expect((await call(actor, `/reservations/${created.data.id}`)).status).toBe(404);
        expect((await call(actor, '/history')).data.some((h: { snapshot: { id: string } }) => h.snapshot.id === created.data.wishId)).toBe(false);
      }
      for (const status of ['purchased', 'wrapped', 'gifted']) {
        expect((await call('alice', `/reservations/${created.data.id}`, 'PATCH', { status })).status).toBe(200);
      }
      expect((await call('david', `/reservations/${created.data.id}`)).status).toBe(404);
    }
    for (const actor of ['alice', 'charlie', 'david']) {
      const entries = (await call(actor, `/history?recipient=${bob.id}&sort=oldest`)).data
        .filter((h: { snapshot: { id: string } }) => giftIds.includes(h.snapshot.id));
      expect(entries).toHaveLength(2);
      expect(entries.map((h: { snapshot: { occasions: { year: number }[] } }) => h.snapshot.occasions[0].year).sort())
        .toEqual([Number(occasion.nextDate.slice(0, 4)), Number(occasion.nextDate.slice(0, 4)) + 1]);
    }
    for (const actor of ['bob', 'eloise']) {
      expect((await call(actor, `/history?recipient=${bob.id}&sort=recipient`)).data
        .some((h: { snapshot: { id: string } }) => giftIds.includes(h.snapshot.id))).toBe(false);
    }
  });
  it('rechecks viewer and recipient household membership even for completed-gift participants', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.15');
    const family = (await call('alice', '/families')).data.find((f: { name: string }) => f.name === 'Famille A');
    const account = await call('', '/auth/register', 'POST', {
      firstName: 'History', lastName: 'Viewer', email: `history-${Date.now()}@example.test`,
      password: 'LongSecret2026!', birthDate: '2000-01-01',
    });
    expect(account.status).toBe(201);
    cookies.historyViewer = account.cookie!.split(';')[0];
    expect((await call('historyViewer', '/history')).data).toEqual([]);
    const invitation = await call('alice', `/families/${family.id}/invitations`, 'POST', {});
    expect((await call('historyViewer', '/families/join', 'POST', { code: invitation.data.code })).status).toBe(201);
    const bob = (await call('bob', '/auth/me')).data;
    const eloise = (await call('eloise', '/auth/me')).data;
    const occasion = (await call('alice', `/occasions?recipientId=${bob.id}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const created = await call('alice', '/reservations/off-list', 'POST', {
      recipientId: bob.id, title: 'History membership revocation', participantIds: [account.data.id],
      occasionIds: [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }],
    });
    expect(created.status).toBe(201);
    for (const status of ['purchased', 'wrapped', 'gifted']) {
      expect((await call('alice', `/reservations/${created.data.id}`, 'PATCH', { status })).status).toBe(200);
    }
    const containsGift = async (actor: string) => (await call(actor, `/history?recipient=${bob.id}&sort=oldest`)).data
      .some((h: { snapshot: { id: string } }) => h.snapshot.id === created.data.wishId);
    expect(await containsGift('historyViewer')).toBe(true);
    try {
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [eloise.householdId, account.data.id]);
      expect(await containsGift('historyViewer')).toBe(false);
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [account.data.householdId, account.data.id]);
      expect(await containsGift('historyViewer')).toBe(true);
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [eloise.householdId, bob.id]);
      expect(await containsGift('historyViewer')).toBe(false);
      expect(await containsGift('alice')).toBe(false);
      expect(await containsGift('bob')).toBe(false);
    } finally {
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [account.data.householdId, account.data.id]);
      await pool.query('UPDATE users SET household_id=$1 WHERE id=$2', [bob.householdId, bob.id]);
    }
    expect(await containsGift('historyViewer')).toBe(true);
    expect((await call('alice', `/families/${family.id}/households/${account.data.householdId}`, 'DELETE')).status).toBe(200);
    expect((await call('historyViewer', '/history')).data).toEqual([]);
    expect(await containsGift('historyViewer')).toBe(false);
  });
  it('grants and removes only family-admin rights and protects the last administrator', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.3');
    const family = (await call('alice', '/families')).data.find((f: { name: string }) => f.name === 'Famille A');
    const alice = (await call('alice', '/auth/me')).data;
    const bob = (await call('bob', '/auth/me')).data;
    const david = (await call('david', '/auth/me')).data;
    const memberships = (await pool.query('SELECT * FROM memberships ORDER BY family_id, household_id')).rows;
    expect((await call('bob', `/families/${family.id}/admins`, 'POST', { userId: bob.id })).status).toBe(403);
    expect((await call('bob', `/families/${family.id}/admins/${alice.id}`, 'DELETE')).status).toBe(403);
    expect((await call('alice', `/families/${family.id}/admins`, 'POST', { userId: david.id })).status).toBe(403);
    expect((await call('alice', `/families/${family.id}/admins/${david.id}`, 'DELETE')).status).toBe(403);
    const managed = await call('alice', `/households/${alice.householdId}/members`, 'POST', {
      firstName: 'Managed', lastName: 'Admin eligibility', birthDate: '2015-01-01',
    });
    expect(managed.status).toBe(201);
    const managedId = managed.data.members.find((p: { lastName: string }) => p.lastName === 'Admin eligibility').id;
    expect((await call('alice', `/families/${family.id}/admins`, 'POST', { userId: managedId })).status).toBe(409);
    expect((await call('alice', `/households/${alice.householdId}/members/${managedId}`, 'DELETE')).status).toBe(200);
    expect((await call('alice', `/families/${family.id}/admins/${alice.id}`, 'DELETE')).status).toBe(409);
    expect((await call('alice', `/families/${family.id}/admins`, 'POST', { userId: bob.id })).status).toBe(201);
    expect((await call('bob', '/auth/me')).data).toMatchObject({ householdId: bob.householdId, householdAdmin: bob.householdAdmin });
    expect((await call('bob', '/families')).data.find((f: { id: string }) => f.id === family.id).admin).toBe(true);
    expect((await call('bob', `/families/${family.id}/invitations`, 'POST', {})).status).toBe(201);
    expect((await call('bob', `/families/${family.id}`, 'PATCH', { name: family.name })).status).toBe(200);
    const demotions = await Promise.all([
      call('alice', `/families/${family.id}/admins/${alice.id}`, 'DELETE'),
      call('bob', `/families/${family.id}/admins/${bob.id}`, 'DELETE'),
    ]);
    expect(demotions.map(result => result.status).sort()).toEqual([200, 409]);
    const current = (await call('alice', '/families')).data.find((f: { id: string }) => f.id === family.id);
    expect(current.members.filter((p: { familyAdmin: boolean }) => p.familyAdmin)).toHaveLength(1);
    if (!current.admin) expect((await call('bob', `/families/${family.id}/admins`, 'POST', { userId: alice.id })).status).toBe(201);
    expect((await call('alice', `/families/${family.id}/admins/${bob.id}`, 'DELETE')).status).toBe(200);
    expect((await call('bob', `/families/${family.id}/invitations`, 'POST', {})).status).toBe(403);
    expect((await call('bob', `/families/${family.id}`, 'PATCH', { name: family.name })).status).toBe(403);
    expect((await call('bob', '/auth/me')).data).toMatchObject({ householdId: bob.householdId, householdAdmin: bob.householdAdmin });
    expect((await pool.query('SELECT * FROM memberships ORDER BY family_id, household_id')).rows).toEqual(memberships);
  });
  it('converts a deleted wish into a private, actionable off-list gift', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.1');
    const bobId = (await call('bob', '/auth/me')).data.id;
    const charlieId = (await call('charlie', '/auth/me')).data.id;
    const wish = await call('bob', '/wishes', 'POST', {
      title: 'Preserved commitment', description: 'Keep this description', price: 47,
      url: 'https://example.com/preserved', image: 'https://example.com/preserved.png', tags: ['preserved'],
    });
    const occasion = (await call('alice', `/occasions?recipientId=${bobId}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
    const reservation = await call('alice', '/reservations', 'POST', {
      wishId: wish.data.id, occasionIds, participantIds: [charlieId], openToContributions: true,
    });
    expect(reservation.status).toBe(201);
    const id = reservation.data.id;
    const request = await call('david', `/reservations/${id}/requests`, 'POST', {});
    expect(request.status).toBe(201);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'purchased' })).status).toBe(200);
    expect((await call('bob', `/wishes/${wish.data.id}`, 'DELETE')).status).toBe(200);
    const converted = await call('alice', `/reservations/${id}`);
    expect(converted.status).toBe(200);
    expect(converted.data).toMatchObject({
      id, offList: true, wishDeleted: false, status: 'purchased', openToContributions: false,
      wish: { title: 'Preserved commitment', description: 'Keep this description', price: '47.00',
        url: 'https://example.com/preserved', image: 'https://example.com/preserved.png' },
      recipient: { id: bobId },
    });
    expect(converted.data.wishId).not.toBe(wish.data.id);
    expect(converted.data.occasions.map((o: { id: string; year: number }) => ({ id: o.id, year: o.year }))).toEqual(occasionIds);
    expect(converted.data.participants.map((p: { id: string }) => p.id)).toContain(charlieId);
    expect((await call('alice', `/reservations/${id}/requests`)).data.some((r: { id: string }) => r.id === request.data.id)).toBe(true);
    for (const actor of ['bob', 'david', 'eloise']) {
      expect((await call(actor, `/reservations/${id}`)).status).toBe(404);
      expect((await call(actor, `/reservations/${id}`, 'PATCH', { status: 'wrapped' })).status).toBe(404);
      expect((await call(actor, `/reservations/${id}/requests`, 'POST', {})).status).toBe(404);
      expect((await call(actor, `/reservations/${id}/requests`)).status).toBe(404);
      expect((await call(actor, `/reservations/${id}`, 'DELETE')).status).toBe(404);
    }
    expect((await call('charlie', `/reservations/${id}`)).status).toBe(200);
    expect((await call('charlie', `/reservations/${id}`, 'PATCH', { status: 'wrapped' })).status).toBe(403);
    expect((await call('david', `/users/${bobId}/off-list`)).data.some((r: { id: string }) => r.id === id)).toBe(false);
    expect((await call('alice', `/users/${bobId}/off-list`)).data.some((r: { id: string }) => r.id === id)).toBe(true);
    expect((await call('charlie', `/users/${bobId}/off-list`)).data.some((r: { id: string }) => r.id === id)).toBe(true);
    expect((await call('david', '/dashboard')).data.openGifts.some((r: { id: string }) => r.id === id)).toBe(false);
    expect((await call('bob', `/wishes/${wish.data.id}`)).status).toBe(404);
    expect((await call('bob', `/wishes/${converted.data.wishId}`)).status).toBe(404);
    expect((await call('alice', '/search?q=Preserved commitment')).data.wishes).toHaveLength(0);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { gift: { title: 'Preserved gift edited', price: 49 } })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'wrapped' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'gifted' })).status).toBe(200);
    const completed = (await call('david', '/history')).data.find((h: { snapshot: { id: string } }) => h.snapshot.id === converted.data.wishId);
    expect(completed).toMatchObject({ recipientId: bobId, snapshot: { title: 'Preserved gift edited', recipient: { firstName: 'Bob' } } });
    expect((await call('alice', '/history')).data.some((h: { id: string }) => h.id === completed.id)).toBe(true);
    expect((await call('charlie', '/history')).data.some((h: { id: string }) => h.id === completed.id)).toBe(true);
    expect((await call('bob', '/history')).data.some((h: { id: string }) => h.id === completed.id)).toBe(false);
    expect((await call('eloise', '/history')).data.some((h: { id: string }) => h.id === completed.id)).toBe(false);
  });
  it('repairs legacy deleted wishes without changing reservation identity or progress', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.2');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const bobId = (await call('bob', '/auth/me')).data.id;
      const aliceId = (await call('alice', '/auth/me')).data.id;
      const wish = (await client.query<{ id: string }>(
        "INSERT INTO wishes(owner_id,title,description,deleted_at) VALUES($1,'Legacy gift','Legacy detail',now()) RETURNING id", [bobId],
      )).rows[0];
      const reservation = (await client.query<{ id: string }>(
        "INSERT INTO reservations(wish_id,creator_id,status,open_to_contributions) VALUES($1,$2,'wrapped',true) RETURNING id", [wish.id, aliceId],
      )).rows[0];
      await client.query(await readFile(new URL('../drizzle/0005_deleted_wish_private_gifts.sql', import.meta.url), 'utf8'));
      const fixed = (await client.query(
        'SELECT r.*,w.title,w.description,w.off_list,w.deleted_at FROM reservations r JOIN wishes w ON w.id=r.wish_id WHERE r.id=$1',
        [reservation.id],
      )).rows[0];
      expect(fixed).toMatchObject({ id: reservation.id, status: 'wrapped', open_to_contributions: false,
        title: 'Legacy gift', description: 'Legacy detail', off_list: true, deleted_at: null });
      expect(fixed.wish_id).not.toBe(wish.id);
      await client.query(await readFile(new URL('../drizzle/0005_deleted_wish_private_gifts.sql', import.meta.url), 'utf8'));
      expect((await client.query('SELECT wish_id FROM reservations WHERE id=$1', [reservation.id])).rows[0].wish_id).toBe(fixed.wish_id);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
  it('does not orphan gifts when deletion races with reservation creation or completion', async () => {
    const call: typeof regressionCall = (as, path, method, body, language) =>
      regressionCall(as, path, method, body, language, '127.0.1.5');
    const bobId = (await call('bob', '/auth/me')).data.id;
    const occasion = (await call('alice', `/occasions?recipientId=${bobId}`)).data.find((o: { nextDate?: string }) => o.nextDate);
    const occasionIds = [{ id: occasion.id, year: Number(occasion.nextDate.slice(0, 4)) }];
    for (let i = 0; i < 3; i++) {
      const wish = await call('bob', '/wishes', 'POST', { title: `Deletion creation race ${i}`, url: 'https://example.com', tags: [] });
      const [created, deleted] = await Promise.all([
        call('alice', '/reservations', 'POST', { wishId: wish.data.id, occasionIds, openToContributions: true }),
        call('bob', `/wishes/${wish.data.id}`, 'DELETE'),
      ]);
      expect(deleted.status).toBe(200);
      expect([201, 404]).toContain(created.status);
      if (created.status === 201) {
        const current = await call('alice', `/reservations/${created.data.id}`);
        expect(current.data).toMatchObject({ offList: true, wishDeleted: false, openToContributions: false });
        expect((await call('alice', `/reservations/${created.data.id}`, 'DELETE')).status).toBe(200);
      }
    }
    for (let i = 0; i < 3; i++) {
      const wish = await call('bob', '/wishes', 'POST', { title: `Deletion completion race ${i}`, url: 'https://example.com', tags: [] });
      const created = await call('alice', '/reservations', 'POST', { wishId: wish.data.id, occasionIds });
      expect(created.status).toBe(201);
      expect((await call('alice', `/reservations/${created.data.id}`, 'PATCH', { status: 'purchased' })).status).toBe(200);
      expect((await call('alice', `/reservations/${created.data.id}`, 'PATCH', { status: 'wrapped' })).status).toBe(200);
      const [gifted, deleted] = await Promise.all([
        call('alice', `/reservations/${created.data.id}`, 'PATCH', { status: 'gifted' }),
        call('bob', `/wishes/${wish.data.id}`, 'DELETE'),
      ]);
      expect(gifted.status).toBe(200);
      expect([200, 404]).toContain(deleted.status);
      expect((await call('alice', `/reservations/${created.data.id}`)).data.status).toBe('gifted');
    }
  });
  it('localise les erreurs d’authentification et de validation selon Accept-Language', async () => {
    expect(await call('', '/auth/me', 'GET', undefined, 'en-US,en;q=0.9,fr;q=0.5'))
      .toMatchObject({ status: 401, data: { error: 'Authentication required' } });
    expect(await call('', '/auth/me'))
      .toMatchObject({ status: 401, data: { error: 'Connexion requise' } });
    expect(await call('', '/auth/me', 'GET', undefined, 'de,es;q=0.8'))
      .toMatchObject({ status: 401, data: { error: 'Connexion requise' } });
    expect(await call('', '/auth/me', 'GET', undefined, 'fr-CA, en;q=0.4'))
      .toMatchObject({ status: 401, data: { error: 'Connexion requise' } });
    expect(await call('', '/auth/me', 'GET', undefined, 'fr;q=0.2,en-GB;q=0.9'))
      .toMatchObject({ status: 401, data: { error: 'Authentication required' } });
    expect(await call('', '/auth/login', 'POST', { email: 'alice@example.test', password: 'wrong' }, 'en'))
      .toMatchObject({ status: 401, data: { error: 'Invalid credentials' } });
    expect(await call('', '/auth/register', 'POST', { email: 'bad' }, 'en'))
      .toMatchObject({ status: 400, data: { error: 'Invalid data' } });
    expect(await call('', '/auth/register', 'POST', {
      firstName: 'Duplicate', lastName: 'User', email: 'alice@example.test',
      password: 'LongSecret2026!', birthDate: '2000-01-02',
    }, 'en')).toMatchObject({ status: 409, data: { error: 'Conflict' } });
    const malformed = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'accept-language': 'en',
        origin: 'http://localhost:5173' }, body: '{broken',
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'Invalid data' });
  });
  it('localise les refus SSRF, les URL invalides et les ressources inconnues en JSON', async () => {
    expect(await call('bob', '/wishes/preview', 'POST', { url: 'http://127.0.0.1/' }, 'en'))
      .toMatchObject({ status: 400, data: { error: 'Address not allowed' } });
    expect(await call('bob', '/wishes/preview', 'POST', { url: 'http://127.0.0.1/' }))
      .toMatchObject({ status: 400, data: { error: 'Adresse non autorisée' } });
    expect(await call('bob', '/wishes/preview', 'POST', { url: 'not-an-url' }, 'en'))
      .toMatchObject({ status: 400, data: { error: 'Invalid data' } });
    expect(await call('bob', '/no-such-route', 'GET', undefined, 'en'))
      .toMatchObject({ status: 404, data: { error: 'Resource not found' } });
  });
  it('renvoie 400 pour un JSON malformé', async () => {
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: '{broken',
    });
    expect(response.status).toBe(400);
  });
  it('inscrit, authentifie et protège les foyers invités', async () => {
    const email = `new-${Date.now()}@example.test`;
    const registered = await call('', '/auth/register', 'POST', {
      firstName: 'New', lastName: 'User', email, password: 'LongSecret2026!', birthDate: '2000-01-02',
    });
    expect(registered.status).toBe(201);
    cookies.new = registered.cookie!.split(';')[0];
    expect((await call('new', '/auth/me')).data.email).toBe(email);
    expect((await call('new', '/wishes')).status).toBe(200);
    expect((await call('new', '/users')).data).toHaveLength(0);
    expect((await call('new', '/families', 'POST', { name: 'Nouvelle famille' })).status).toBe(201);
    expect((await call('new', '/users')).data).toHaveLength(1);
    expect((await call('new', '/profile', 'PATCH', { firstName: 'New', lastName: 'User', nameDay: '99-99' })).status).toBe(400);
    expect((await call('new', '/profile', 'PATCH', { firstName: 'New', lastName: 'User', nameDay: '11-12' })).status).toBe(200);
    expect((await call('new', '/occasions')).data.some((o: {kind:string;nextDate:string}) =>
      o.kind === 'name_day' && o.nextDate.endsWith('11-12'))).toBe(true);
  });
  it('calcule le prochain anniversaire du 29 février sur une année bissextile', async () => {
    const registered = await call('', '/auth/register', 'POST', {
      firstName: 'Leap', lastName: 'Year', email: `leap-${Date.now()}@example.test`,
      password: 'LongSecret2026!', birthDate: '2000-02-29',
    });
    cookies.leap = registered.cookie!.split(';')[0];
    await call('leap', '/families', 'POST', { name: 'Famille bissextile' });
    const birthday = (await call('leap', '/occasions')).data.find((o: {kind:string}) => o.kind === 'birthday');
    expect(birthday.nextDate).toMatch(/^\d{4}-02-29$/);
  });
  it('isole les familles, les réservations du bénéficiaire et les demandes', async () => {
    const bob = await call('bob', '/auth/me');
    const bobId = bob.data.id;
    const aliceWishes = await call('alice', `/users/${bobId}/wishes`);
    const bobWishes = await call('bob', `/users/${bobId}/wishes`);
    const eloiseWishes = await call('eloise', `/users/${bobId}/wishes`);
    expect(aliceWishes.status).toBe(200);
    expect(eloiseWishes.status).toBe(403);
    const reserved = aliceWishes.data.find((w: {reservation?: object}) => w.reservation);
    expect(reserved.reservation.creator.firstName).toBe('Alice');
    const own = bobWishes.data.find((w: {id:string}) => w.id === reserved.id);
    expect(own).not.toHaveProperty('reservation');
    const direct = await call('bob', `/reservations/${reserved.reservation.id}`);
    expect(direct.status).toBe(404);
    expect(await call('bob', `/reservations/${reserved.reservation.id}/requests`)).toMatchObject({ status: 404 });
    expect(await call('charlie', `/reservations/${reserved.reservation.id}/requests`)).toMatchObject({ status: 403 });
  });
  it('ne propage jamais les droits administrateur entre familles', async () => {
    const families = (await call('alice', '/families')).data;
    const familyA = families.find((f: {name:string}) => f.name === 'Famille A');
    const familyB = families.find((f: {name:string}) => f.name === 'Famille B');
    expect(familyA.admin).toBe(true);
    expect(familyB.admin).toBe(false);
    expect(familyA.members.map((p: {firstName:string}) => p.firstName)).toContain('Charlie');
    expect(familyA.members.map((p: {firstName:string}) => p.firstName)).not.toContain('David');
    expect(familyB.members.map((p: {firstName:string}) => p.firstName)).toContain('David');
    expect(familyB.members.map((p: {firstName:string}) => p.firstName)).not.toContain('Charlie');
    expect((await call('alice', `/families/${familyB.id}`, 'PATCH', { name: 'Intrusion' })).status).toBe(403);
    expect((await call('alice', `/families/${familyA.id}`, 'PATCH', { name: 'Famille A' })).status).toBe(200);
  });
  it('exige le consentement du foyer avant rattachement et empêche une révocation qui orphelinerait un cadeau', async () => {
    const familyA = (await call('alice', '/families')).data.find((f: {name:string}) => f.name === 'Famille A');
    const registered = await call('', '/auth/register', 'POST', {
      firstName: 'Guest', lastName: 'Family', email: `family-${Date.now()}@example.test`,
      password: 'LongSecret2026!', birthDate: '1995-07-10',
    });
    cookies.guest = registered.cookie!.split(';')[0];
    const householdId = registered.data.householdId;
    expect((await call('alice', `/families/${familyA.id}/households`, 'POST', { householdId })).status).toBe(404);
    expect((await call('bob', `/families/${familyA.id}/invitations`, 'POST', {})).status).toBe(403);
    const invite = await call('alice', `/families/${familyA.id}/invitations`, 'POST', {});
    expect(invite.status).toBe(201);
    expect((await call('guest', '/families/join', 'POST', { code: invite.data.code })).status).toBe(201);
    expect((await call('guest', '/families/join', 'POST', { code: invite.data.code })).status).toBe(403);
    const bobId = (await call('bob', '/auth/me')).data.id;
    const wish = await call('bob', '/wishes', 'POST', {
      title: 'Cadeau accès révoqué', url: 'https://example.com', image: 'https://example.com/image.png',
    });
    const event = (await call('guest', `/occasions?recipientId=${bobId}`)).data
      .find((o: {family_id:string;nextDate:string|null}) => o.family_id === familyA.id && o.nextDate);
    const booking = await call('guest', '/reservations', 'POST', {
      wishId: wish.data.id, occasionIds: [{ id: event.id, year: Number(event.nextDate.slice(0, 4)) }],
    });
    expect(booking.status).toBe(201);
    expect((await call('alice', `/families/${familyA.id}/households/${householdId}`, 'DELETE')).status).toBe(409);
    expect((await call('guest', `/reservations/${booking.data.id}`, 'DELETE')).status).toBe(200);
    expect((await call('alice', `/families/${familyA.id}/households/${householdId}`, 'DELETE')).status).toBe(200);
    expect((await call('guest', '/reservations')).data.some((r: {id:string}) => r.id === booking.data.id)).toBe(false);
    expect((await call('guest', `/reservations/${booking.data.id}`)).status).toBe(404);
    await call('bob', `/wishes/${wish.data.id}`, 'DELETE');
  });
  it('refuse une demande en attente après retrait du foyer et cache la réservation du dashboard', async () => {
    const familyA = (await call('alice', '/families')).data.find((f: {name:string}) => f.name === 'Famille A');
    const registered = await call('', '/auth/register', 'POST', {
      firstName: 'Pending', lastName: 'Guest', email: `pending-${Date.now()}@example.test`,
      password: 'LongSecret2026!', birthDate: '1995-07-10',
    });
    expect(registered.status).toBe(201);
    cookies.pending = registered.cookie!.split(';')[0];
    const invite = await call('alice', `/families/${familyA.id}/invitations`, 'POST', {});
    expect((await call('pending', '/families/join', 'POST', { code: invite.data.code })).status).toBe(201);
    const bobId = (await call('bob', '/auth/me')).data.id;
    const wish = (await call('alice', `/users/${bobId}/wishes`)).data
      .find((w: {reservation?: {openToContributions?: boolean}}) => w.reservation?.openToContributions);
    expect(wish.reservation.creator.firstName).toBe('Alice');
    const requested = await call('pending', `/reservations/${wish.reservation.id}/requests`, 'POST', {});
    expect(requested.status).toBe(201);
    expect((await call('alice', `/families/${familyA.id}/households/${registered.data.householdId}`, 'DELETE')).status).toBe(200);
    expect((await call('alice', `/reservations/${wish.reservation.id}/requests/${requested.data.id}`, 'PATCH',
      { status: 'accepted' })).status).toBe(403);
    await pool.query('INSERT INTO participants(reservation_id,user_id) VALUES($1,$2)',
      [wish.reservation.id, registered.data.id]);
    try {
      const dashboard = await call('pending', '/dashboard');
      expect(dashboard.data.participating.some((r: {id:string}) => r.id === wish.reservation.id)).toBe(false);
      expect((await call('pending', '/reservations')).data.some((r: {id:string}) => r.id === wish.reservation.id)).toBe(false);
    } finally {
      await pool.query('DELETE FROM participants WHERE reservation_id=$1 AND user_id=$2',
        [wish.reservation.id, registered.data.id]);
    }
  });
  it('ne retourne aucun souhait inaccessible dans la recherche et les filtres', async () => {
    const isolated = await call('eloise', '/search?q=Console');
    expect(isolated.data.wishes).toHaveLength(0);
    const shared = await call('alice', '/search?q=Console');
    expect(shared.data.wishes.some((w: {title:string}) => w.title === 'Console de jeux')).toBe(true);
    const bobId = (await call('bob', '/auth/me')).data.id;
    const filtered = await call('alice', `/users/${bobId}/wishes?availability=reserved&maxPrice=400`);
    expect(filtered.data.some((w: {title:string}) => w.title === 'Console de jeux')).toBe(true);
    expect(filtered.data.every((w: {reservation?:object}) => !!w.reservation)).toBe(true);
    expect((await call('alice', `/users/${bobId}/wishes?maxPrice=invalid`)).status).toBe(400);
    const tagged = await call('bob', '/wishes', 'POST', {
      title: 'Test recherche', url: 'https://example.com', image: 'https://example.com/image.png',
      tags: ['unique-search-tag'], price: 12,
    });
    expect((await call('alice', '/search?q=unique-search-tag')).data.wishes.some((w: {id:string}) => w.id === tagged.data.id)).toBe(true);
    expect((await call('alice', `/users/${bobId}/wishes?tag=unique-search-tag&minPrice=10&maxPrice=20`)).data)
      .toHaveLength(1);
    await call('bob', `/wishes/${tagged.data.id}`, 'DELETE');
  });
  it('utilise une invitation de foyer une seule fois', async () => {
    const householdId = (await call('alice', '/auth/me')).data.householdId;
    expect((await call('charlie', `/households/${householdId}/invitations`, 'POST', {})).status).toBe(403);
    const invite = await call('alice', `/households/${householdId}/invitations`, 'POST', {});
    expect(invite.status).toBe(201);
    const register = (email: string) => call('', '/auth/register', 'POST', {
      firstName: 'Invité', lastName: 'Test', email, password: 'Invitation2026!', birthDate: '1999-02-01',
      invitation: invite.data.code,
    });
    const joined = await register(`invite-${Date.now()}@example.test`);
    expect(joined.status).toBe(201);
    expect(joined.data.householdId).toBe(householdId);
    expect((await register(`replay-${Date.now()}@example.test`)).status).toBe(403);
  });
  it('refuse les modifications principales et les souhaits incomplets', async () => {
    const withoutImage = await call('bob', '/wishes', 'POST', { title: 'Sans image', url: 'https://example.com' });
    expect(withoutImage.status).toBe(201);
    expect(withoutImage.data).toMatchObject({ title: 'Sans image', image: null });
    expect((await call('bob', '/wishes', 'POST', { title: 'Image invalide', url: 'https://example.com', image: 'ftp://example.com/i.png' })).status).toBe(400);
    expect((await call('bob', '/wishes/preview', 'POST', { url: 'http://127.0.0.1/' })).status).toBe(400);
    expect((await call('bob', '/wishes/preview', 'POST', { url: 'not-an-url' })).status).toBe(400);
    const wishes = await call('bob', '/wishes');
    const wish = wishes.data[0];
    expect((await call('bob', `/wishes/${wish.id}`, 'PATCH', { title: 'Changé', tags: ['test'] })).status).toBe(400);
    expect((await call('bob', `/wishes/${wish.id}`, 'PATCH', { tags: ['test'] })).status).toBe(200);
    await call('bob', `/wishes/${wish.id}`, 'PATCH', { tags: wish.tags });
  });
  it('empêche une double réservation concurrente et conserve la confidentialité après suppression', async () => {
    const created = await call('bob', '/wishes', 'POST', {
      title: 'Test concurrent', url: 'https://example.com', image: 'https://example.com/image.png', tags: [],
    });
    expect(created.status).toBe(201);
    const wishId = created.data.id;
    const occasions = await call('charlie', `/occasions?recipientId=${(await call('bob', '/auth/me')).data.id}`);
    const choices = occasions.data.filter((o: {nextDate:string|null}) => o.nextDate).slice(0, 2)
      .map((o: {id:string;nextDate:string}) => ({ id: o.id, year: Number(o.nextDate.slice(0, 4)) }));
    expect(choices.length).toBe(2);
    const [one, two] = await Promise.all([
      call('alice', '/reservations', 'POST', { wishId, occasionIds: choices, participantIds: [], openToContributions: true }),
      call('charlie', '/reservations', 'POST', { wishId, occasionIds: choices, participantIds: [] }),
    ]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);
    const winner = one.status === 201 ? 'alice' : 'charlie';
    const loser = winner === 'alice' ? 'charlie' : 'alice';
    const reservation = one.status === 201 ? one.data : two.data;
    expect(reservation.occasions).toHaveLength(2);
    expect((await call('bob', `/users/${(await call('bob', '/auth/me')).data.id}/wishes`)).data
      .find((w: {id:string}) => w.id === wishId)).not.toHaveProperty('reservation');
    expect((await call('bob', `/reservations/${reservation.id}`)).status).toBe(404);
    expect((await call(loser, `/reservations/${reservation.id}/requests`, 'POST')).status).toBe(winner === 'alice' ? 201 : 409);
    expect((await call('bob', `/wishes/${wishId}`, 'DELETE')).status).toBe(200);
    expect((await call(winner, '/reservations')).data.find((r: {id:string}) => r.id === reservation.id))
      .toMatchObject({ wishDeleted: false, offList: true, openToContributions: false });
    expect((await call(loser, '/reservations', 'POST', { wishId, occasionIds: choices })).status).toBe(404);
    expect((await call(winner, `/reservations/${reservation.id}`, 'DELETE')).status).toBe(200);
    expect((await call(loser, `/reservations/${reservation.id}/requests`, 'POST')).status).toBe(404);
  });
  it('dédoublonne les occasions identiques et exclut celles de l’utilisateur connecté du dashboard', async () => {
    const aliceId = (await call('alice', '/auth/me')).data.id;
    const bobId = (await call('bob', '/auth/me')).data.id;
    const keys = (rows: {name:string;kind:string;month:number|null;day:number|null}[]) => rows.map(o => JSON.stringify([o.name, o.kind, o.month, o.day]));
    const bobOccasions = keys((await call('alice', `/occasions?recipientId=${bobId}`)).data as never);
    expect(new Set(bobOccasions).size).toBe(bobOccasions.length);
    expect(bobOccasions.length).toBeGreaterThan(0);
    const dashboard = (await call('alice', '/dashboard')).data.occasions as {name:string;kind:string;nextDate:string;person:{id:string}}[];
    expect(dashboard.some(o => o.person.id === aliceId)).toBe(false);
    const dashboardKeys = dashboard.map(o => JSON.stringify([o.person.id, o.name, o.kind, o.nextDate]));
    expect(new Set(dashboardKeys).size).toBe(dashboardKeys.length);
  });
  it('couvre une occasion dont le cadeau lié a été offert avant la date, sans dissimuler les autres', async () => {
    // Every recipient here gets a birthday within the next 30 days so the dashboard would flag
    // it, unless a correctly-matched linked gift says otherwise. Recipients are managed
    // household members (not separate accounts) to stay well under the registration rate
    // limit; only the accounts that must log in themselves (the organizer and the privacy
    // check) are real registrations.
    const futureBirth = (daysAhead: number) => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + daysAhead);
      if (d.getUTCMonth() === 1 && d.getUTCDate() === 29) d.setUTCDate(d.getUTCDate() + 1);
      return `1990-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    };
    // Registrations use a dedicated simulated client address so this test spends its own
    // rate-limit budget instead of the one shared by the rest of the suite.
    const testIp = '10.11.12.13';
    const orgEmail = `early-org-${Date.now()}@example.test`;
    const org = await call('', '/auth/register', 'POST', {
      firstName: 'EgOrg', lastName: 'EarlyGift', email: orgEmail, password: 'LongSecret2026!', birthDate: futureBirth(90),
    }, undefined, testIp);
    cookies.egOrg = org.cookie!.split(';')[0];
    const orgHouseholdId = org.data.householdId as string;
    const family1 = await call('egOrg', '/families', 'POST', { name: 'Famille Cadeau Anticipé' });
    expect(family1.status).toBe(201);
    const familyId = family1.data.id as string;
    // Creating a second family under the same organizer household means every managed member
    // automatically gets a duplicated-but-identical "Anniversaire" occasion row per family,
    // which is exactly the shared-family dedup scenario the fix must match semantically.
    const family2 = await call('egOrg', '/families', 'POST', { name: 'Famille Cadeau Anticipé bis' });
    expect(family2.status).toBe(201);
    const familyId2 = family2.data.id as string;
    // The dashboard emits only the first uncovered occasion per person. Keep a second
    // occasion after every birthday while removing season-dependent default occasions.
    await pool.query("DELETE FROM occasions WHERE family_id=ANY($1::uuid[]) AND kind='fixed'", [[familyId, familyId2]]);
    const later = new Date();
    later.setUTCDate(later.getUTCDate() + 29);
    if (later.getUTCMonth() === 1 && later.getUTCDate() === 29) later.setUTCDate(later.getUTCDate() + 1);
    const otherOccasion = await call('egOrg', `/families/${familyId}/occasions`, 'POST', {
      name: 'Other upcoming occasion', kind: 'fixed', month: later.getUTCMonth() + 1, day: later.getUTCDate(),
    });
    expect(otherOccasion.status).toBe(201);

    const createManaged = async (firstName: string, daysAhead: number) => {
      const created = await call('egOrg', `/households/${orgHouseholdId}/members`, 'POST',
        { firstName, lastName: 'EarlyGift', birthDate: futureBirth(daysAhead) });
      expect(created.status).toBe(201);
      return created.data.members.find((m: { firstName: string }) => m.firstName === firstName) as { id: string };
    };
    const birthdayOf = async (recipientId: string) =>
      (await call('egOrg', `/occasions?recipientId=${recipientId}`)).data
        .find((o: { kind: string }) => o.kind === 'birthday') as { id: string; kind: string; name: string; nextDate: string; family_id: string };
    const giveGift = async (recipientId: string, occasionId: string, year: number, finalStatus: 'reserved' | 'purchased' | 'wrapped' | 'gifted') => {
      const created = await call('egOrg', '/reservations/off-list', 'POST', {
        recipientId, title: 'Cadeau anticipé', occasionIds: [{ id: occasionId, year }],
      });
      expect(created.status).toBe(201);
      const moves: ('purchased' | 'wrapped' | 'gifted')[] = ['purchased', 'wrapped', 'gifted'];
      const target = moves.indexOf(finalStatus as 'purchased' | 'wrapped' | 'gifted');
      for (const status of moves) {
        if (moves.indexOf(status) > target) break;
        expect((await call('egOrg', `/reservations/${created.data.id}`, 'PATCH', { status })).status).toBe(200);
      }
      return created.data.id as string;
    };

    // Early gifted coverage: a birthday gift marked "given" well before the date still covers it.
    const earlyGifted = await createManaged('EgEarly', 10);
    const earlyBirthday = await birthdayOf(earlyGifted.id);
    await giveGift(earlyGifted.id, earlyBirthday.id, Number(earlyBirthday.nextDate.slice(0, 4)), 'gifted');

    // Duplicate family birthdays: another member born the same day must not borrow coverage
    // from someone else's gift — matching is keyed by recipient, not just date.
    const duplicateDate = await createManaged('EgDuplicate', 10);
    const duplicateBirthday = await birthdayOf(duplicateDate.id);

    // Active (non-gifted) matching still covers the occasion.
    const active = await createManaged('EgActive', 12);
    const activeBirthday = await birthdayOf(active.id);
    await giveGift(active.id, activeBirthday.id, Number(activeBirthday.nextDate.slice(0, 4)), 'purchased');

    // Wrong year: a gift linked to the wrong occurrence must not cover this year's birthday.
    const wrongYear = await createManaged('EgWrongYear', 14);
    const wrongYearBirthday = await birthdayOf(wrongYear.id);
    await giveGift(wrongYear.id, wrongYearBirthday.id, Number(wrongYearBirthday.nextDate.slice(0, 4)) + 1, 'reserved');

    // Wrong occasion: a gift linked to the name day must not cover the birthday.
    const wrongOccasion = await createManaged('EgWrongOccasion', 16);
    const wrongOccasionBirthday = await birthdayOf(wrongOccasion.id);
    const nameDayOccasion = (await call('egOrg', `/occasions?recipientId=${wrongOccasion.id}`)).data
      .find((o: { kind: string }) => o.kind === 'name_day') as { id: string };
    await giveGift(wrongOccasion.id, nameDayOccasion.id, new Date().getUTCFullYear(), 'reserved');

    // Cancellation: a cancelled reservation must not count as a covering gift.
    const cancelled = await createManaged('EgCancelled', 18);
    const cancelledBirthday = await birthdayOf(cancelled.id);
    const cancelledId = await giveGift(cancelled.id, cancelledBirthday.id, Number(cancelledBirthday.nextDate.slice(0, 4)), 'reserved');
    expect((await call('egOrg', `/reservations/${cancelledId}`, 'DELETE')).status).toBe(200);

    // Shared-family dedup: the gift is linked through the family whose occasion row the
    // deduplicated dashboard view does *not* surface, so coverage must be matched semantically
    // (recipient + name + kind + year), not by occasion id.
    const dedup = await createManaged('EgDedup', 22);
    const dedupShown = await birthdayOf(dedup.id);
    const otherFamilyOccasion = (await pool.query<{ id: string }>(
      'SELECT id FROM occasions WHERE family_id=$1 AND kind=$2',
      [dedupShown.family_id === familyId ? familyId2 : familyId, 'birthday'],
    )).rows[0];
    await giveGift(dedup.id, otherFamilyOccasion.id, Number(dedupShown.nextDate.slice(0, 4)), 'gifted');

    // Removed access: once the household leaves the family it must vanish entirely, not just
    // lose its coverage. This also doubles as the beneficiary-privacy account, since managed
    // members have no login of their own — this is the only other real registration needed.
    const removedEmail = `early-removed-${Date.now()}@example.test`;
    const removed = await call('', '/auth/register', 'POST', {
      firstName: 'EgRemoved', lastName: 'EarlyGift', email: removedEmail, password: 'LongSecret2026!', birthDate: futureBirth(20),
    }, undefined, testIp);
    cookies.egRemoved = removed.cookie!.split(';')[0];
    const removedHouseholdId = removed.data.householdId as string;
    const removedId = removed.data.id as string;
    const invite = await call('egOrg', `/families/${familyId}/invitations`, 'POST', {});
    expect((await call('egRemoved', '/families/join', 'POST', { code: invite.data.code })).status).toBe(201);
    const removedBirthday = await birthdayOf(removedId);
    await giveGift(removedId, removedBirthday.id, Number(removedBirthday.nextDate.slice(0, 4)), 'gifted');

    // Beneficiary privacy: nothing about their own occasion, plans or completion leaks to them,
    // even though their birthday is covered by a gift.
    const own = (await call('egRemoved', '/dashboard')).data;
    expect(own.todos.some((t: { person?: { id: string } }) => t.person?.id === removedId)).toBe(false);
    expect(own.occasions.some((o: { person: { id: string } }) => o.person.id === removedId)).toBe(false);
    expect(own.reservations).toHaveLength(0);
    expect(own.participating).toHaveLength(0);

    expect((await call('egOrg', `/families/${familyId}/households/${removedHouseholdId}`, 'DELETE')).status).toBe(200);

    const dashboard = (await call('egOrg', '/dashboard')).data;
    const uncoveredTodos = dashboard.todos.filter((t: { type: string }) => t.type === 'occasion_without_gift') as
      { person: { id: string }; occasion: string; date: string }[];
    const hasUncovered = (personId: string, occasion: { name: string; nextDate: string }) =>
      uncoveredTodos.some(t => t.person.id === personId && t.occasion === occasion.name && t.date === occasion.nextDate);
    expect(hasUncovered(duplicateDate.id, duplicateBirthday)).toBe(true);
    expect(hasUncovered(wrongYear.id, wrongYearBirthday)).toBe(true);
    expect(hasUncovered(wrongOccasion.id, wrongOccasionBirthday)).toBe(true);
    expect(hasUncovered(cancelled.id, cancelledBirthday)).toBe(true);
    expect(hasUncovered(earlyGifted.id, earlyBirthday)).toBe(false);
    expect(hasUncovered(active.id, activeBirthday)).toBe(false);
    expect(hasUncovered(dedup.id, dedupShown)).toBe(false);
    expect(uncoveredTodos.some(t => t.person.id === earlyGifted.id && t.occasion === 'Other upcoming occasion')).toBe(true);
    expect(uncoveredTodos.some(t => t.person.id === removedId)).toBe(false);
    expect(dashboard.occasions.some((o: { person: { id: string } }) => o.person.id === removedId)).toBe(false);
    expect(dashboard.reservations.some((r: { recipient: { id: string } }) => r.recipient.id === earlyGifted.id)).toBe(false);
  });
  it('ne confond pas deux occasions fixes de même nom et de même type à des dates différentes', async () => {
    // Fixed occasions (like "Noël") are shared by the whole family rather than being
    // per-recipient, so this scenario needs its own isolated organizer and family: two
    // occasions sharing a name and kind, but a different date, must still be matched
    // separately by the coverage key (recipient + name + kind + month/day + year).
    const testIp = '10.11.12.14';
    const orgEmail = `same-name-org-${Date.now()}@example.test`;
    const futureDate = (daysAhead: number) => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + daysAhead);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    };
    const org = await call('', '/auth/register', 'POST', {
      firstName: 'SnOrg', lastName: 'SameName', email: orgEmail, password: 'LongSecret2026!', birthDate: '1990-06-15',
    }, undefined, testIp);
    cookies.snOrg = org.cookie!.split(';')[0];
    const orgHouseholdId = org.data.householdId as string;
    const family = await call('snOrg', '/families', 'POST', { name: 'Famille Occasions Homonymes' });
    expect(family.status).toBe(201);
    const familyId = family.data.id as string;
    await pool.query('DELETE FROM occasions WHERE family_id=$1', [familyId]);
    const member = await call('snOrg', `/households/${orgHouseholdId}/members`, 'POST',
      { firstName: 'SnMember', lastName: 'SameName', birthDate: '1995-03-10' });
    expect(member.status).toBe(201);
    const memberId = (member.data.members.find((m: { firstName: string }) => m.firstName === 'SnMember') as { id: string }).id;
    const dueDate = futureDate(8);
    const laterDate = futureDate(24);
    const dueOccasion = await call('snOrg', `/families/${familyId}/occasions`, 'POST',
      { name: 'Fête commune', kind: 'fixed', month: Number(dueDate.slice(5, 7)), day: Number(dueDate.slice(8, 10)) });
    expect(dueOccasion.status).toBe(201);
    const laterOccasion = await call('snOrg', `/families/${familyId}/occasions`, 'POST',
      { name: 'Fête commune', kind: 'fixed', month: Number(laterDate.slice(5, 7)), day: Number(laterDate.slice(8, 10)) });
    expect(laterOccasion.status).toBe(201);
    const memberOccasions = (await call('snOrg', `/occasions?recipientId=${memberId}`)).data
      .filter((o: { name: string }) => o.name === 'Fête commune') as { id: string; nextDate: string }[];
    const dueNextDate = memberOccasions.find(o => o.id === dueOccasion.data.id)!.nextDate;
    const laterNextDate = memberOccasions.find(o => o.id === laterOccasion.data.id)!.nextDate;
    // Gift only the earlier occurrence, linked to its actual occurrence year (derived from its
    // own nextDate rather than "this calendar year") so the test stays correct across the
    // December/January boundary where a near-term occasion can fall in the next year.
    const created = await call('snOrg', '/reservations/off-list', 'POST', {
      recipientId: memberId, title: 'Cadeau homonyme', occasionIds: [{ id: dueOccasion.data.id, year: Number(dueNextDate.slice(0, 4)) }],
    });
    expect(created.status).toBe(201);
    for (const status of ['purchased', 'wrapped', 'gifted'] as const)
      expect((await call('snOrg', `/reservations/${created.data.id}`, 'PATCH', { status })).status).toBe(200);
    const snDashboard = (await call('snOrg', '/dashboard')).data;
    const snUncovered = (snDashboard.todos as { type: string; person: { id: string }; occasion: string; date: string }[])
      .filter(t => t.type === 'occasion_without_gift' && t.person.id === memberId);
    // The later occurrence, sharing the same name/kind as the gifted one, must still show up as
    // uncovered — specifically it, not the earlier (now gifted) one — rather than borrowing
    // coverage from the other occasion's linked gift.
    expect(snUncovered.some(t => t.occasion === 'Fête commune' && t.date === laterNextDate)).toBe(true);
    expect(snUncovered.some(t => t.date === dueNextDate)).toBe(false);
  });
  it('expose l’envie et le bénéficiaire dans les réservations', async () => {
    const reservation = (await call('alice', '/reservations')).data.find((r: {wish?:{title:string}}) => r.wish?.title === 'Console de jeux');
    expect(reservation).toMatchObject({ wish: { title: 'Console de jeux' }, recipient: { firstName: 'Bob' } });
  });
  it('guide l’utilisateur avec une liste de démarrage et des actions à faire', async () => {
    const alice = (await call('alice', '/dashboard')).data;
    expect(alice.onboarding).toEqual({ hasWishes: true, hasSharedFamily: true, hasNameDay: true, hasReservation: true });
    const pending = alice.todos.find((t: {type:string}) => t.type === 'pending_requests');
    expect(pending.count).toBeGreaterThanOrEqual(1);
    expect(typeof pending.reservation.wishTitle).toBe('string');
    const aliceId = (await call('alice', '/auth/me')).data.id;
    expect(alice.todos.some((t: {person?:{id:string}}) => t.person?.id === aliceId)).toBe(false);
    const buy = alice.todos.find((t: {type:string;reservation?:{wishTitle:string}}) => t.type === 'reservation_to_buy' && t.reservation?.wishTitle === 'Console de jeux');
    expect(buy).toMatchObject({ person: { firstName: 'Bob' }, reservation: { status: 'reserved' } });
    expect(typeof buy.urgent).toBe('boolean');
    const charlie = (await call('charlie', '/dashboard')).data.todos as {type:string;reservation?:{wishTitle:string}}[];
    expect(charlie.some(t => t.type === 'reservation_to_wrap' && t.reservation?.wishTitle === 'Roman illustré')).toBe(true);
    expect(charlie.some(t => t.reservation?.wishTitle === 'Console de jeux' && t.type !== 'pending_requests')).toBe(false);
    const bob = (await call('bob', '/dashboard')).data.todos as {type:string}[];
    expect(bob.some(t => t.type.startsWith('reservation_to_'))).toBe(false);
    expect((await call('leap', '/dashboard')).data).toMatchObject({
      todos: [], onboarding: { hasWishes: false, hasSharedFamily: false, hasNameDay: false, hasReservation: false },
    });
  });
  it('réserve la gestion du foyer et le rattachement aux familles aux admins du foyer', async () => {
    cookies.owner = cookies.leap;
    const owner = await call('owner', '/auth/me');
    expect(owner.data.householdAdmin).toBe(true);
    const householdId = owner.data.householdId;
    const invite = await call('owner', `/households/${householdId}/invitations`, 'POST', {});
    const member = await call('', '/auth/register', 'POST', {
      firstName: 'Member', lastName: 'Home', email: `member-${Date.now()}@example.test`, password: 'LongSecret2026!',
      birthDate: '1982-01-01', invitation: invite.data.code,
    });
    cookies.member = member.cookie!.split(';')[0];
    expect(member.data.householdAdmin).toBe(false);
    const mine = (await call('member', '/households/mine')).data;
    expect(mine.id).toBe(householdId);
    expect(mine.members.map((m: {firstName:string;householdAdmin:boolean}) => [m.firstName, m.householdAdmin]))
      .toEqual([['Leap', true], ['Member', false]]);
    expect((await call('member', '/families', 'POST', { name: 'Interdit' })).status).toBe(403);
    const familyA = (await call('alice', '/families')).data.find((f: {name:string}) => f.name === 'Famille A');
    const familyInvite = await call('alice', `/families/${familyA.id}/invitations`, 'POST', {});
    expect((await call('member', '/families/join', 'POST', { code: familyInvite.data.code })).status).toBe(403);
    expect((await call('member', `/households/${householdId}/members/${member.data.id}`, 'PATCH', { admin: true })).status).toBe(403);
    expect((await call('member', `/households/${householdId}/members/${member.data.id}`, 'PATCH', { admin: 'true' })).status).toBe(403);
    expect((await call('charlie', `/households/${householdId}/members/${member.data.id}`, 'PATCH', { admin: true })).status).toBe(403);
    expect((await call('owner', `/households/${householdId}/members/${owner.data.id}`, 'PATCH', { admin: false }, 'en')))
      .toMatchObject({ status: 409, data: { error: 'A household must retain an administrator' } });
    expect((await call('owner', `/households/${householdId}/members/${member.data.id}`, 'PATCH', { admin: true })).status).toBe(200);
    expect((await call('member', '/auth/me')).data.householdAdmin).toBe(true);
    expect((await call('member', `/households/${householdId}/members/${owner.data.id}`, 'PATCH', { admin: false })).status).toBe(200);
    expect((await call('owner', '/families', 'POST', { name: 'Refusé' })).status).toBe(403);
    expect((await call('member', '/families/join', 'POST', { code: familyInvite.data.code })).status).toBe(201);
    const family = (await call('alice', '/families')).data.find((f: {id:string}) => f.id === familyA.id);
    const home = family.households.find((h: {id:string}) => h.id === householdId);
    expect(home.members.map((m: {firstName:string;householdAdmin:boolean;familyAdmin:boolean}) => [m.firstName, m.householdAdmin, m.familyAdmin]))
      .toEqual([['Leap', false, false], ['Member', true, false]]);
    const aliceEntry = family.households.flatMap((h: {members:{firstName:string;familyAdmin:boolean}[]}) => h.members)
      .find((m: {firstName:string}) => m.firstName === 'Alice');
    expect(aliceEntry.familyAdmin).toBe(true);
    const visible = (await call('alice', '/households')).data;
    expect(visible.find((h: {id:string}) => h.id === householdId).members).toHaveLength(2);
    expect(visible.filter((h: {mine:boolean}) => h.mine)).toHaveLength(1);
    await call('alice', `/families/${familyA.id}/households/${householdId}`, 'DELETE');
  });
  it('rend le statut offert irréversible et protège l’historique', async () => {
    const history = await call('bob', '/history');
    expect(history.data.length).toBeGreaterThan(0);
    expect((await call('eloise', '/history')).data).toHaveLength(0);
    const bobReservations = await call('bob', '/reservations');
    const gifted = bobReservations.data.find((r: {status:string}) => r.status === 'gifted');
    expect(gifted).toBeTruthy();
    expect((await call('alice', `/reservations/${gifted.id}`)).status).toBe(404);
    expect((await call('bob', `/reservations/${gifted.id}`, 'PATCH', { status: 'wrapped' })).status).toBe(409);
  });
  it('gère demandes, occasions et transitions jusqu’au snapshot offert', async () => {
    const wish = await call('bob', '/wishes', 'POST', {
      title: 'Cadeau final', url: 'https://example.com', image: 'https://example.com/image.png', tags: ['test'],
    });
    const bobId = (await call('bob', '/auth/me')).data.id;
    const occasions = (await call('alice', `/occasions?recipientId=${bobId}`)).data
      .filter((o: {nextDate:string|null}) => o.nextDate).slice(0, 2)
      .map((o: {id:string;nextDate:string}) => ({ id: o.id, year: Number(o.nextDate.slice(0, 4)) }));
    const created = await call('alice', '/reservations', 'POST', {
      wishId: wish.data.id, occasionIds: occasions, openToContributions: true,
    });
    expect(created.status).toBe(201);
    const id = created.data.id;
    const asked = await call('charlie', `/reservations/${id}/requests`, 'POST');
    expect(asked.status).toBe(201);
    const declined = await call('david', `/reservations/${id}/requests`, 'POST');
    expect(declined.status).toBe(201);
    expect((await call('bob', `/reservations/${id}/requests`)).status).toBe(404);
    expect((await call('alice', `/reservations/${id}/requests/${asked.data.id}`, 'PATCH', { status: 'accepted' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}/requests/${declined.data.id}`, 'PATCH', { status: 'refused' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', {
      occasionIds: [occasions[0], { ...occasions[1], year: occasions[1].year + 1 }],
    })).data.occasions).toHaveLength(2);
    const dated = (await call('alice', `/occasions?recipientId=${bobId}`)).data
      .filter((o: {nextDate:string|null}) => o.nextDate) as {id:string;nextDate:string}[];
    const choices = dated.flatMap(o => [0, 1].map(offset => ({ id: o.id, year: Number(o.nextDate.slice(0, 4)) + offset, date: `${Number(o.nextDate.slice(0, 4)) + offset}${o.nextDate.slice(4)}` })));
    const ordered = (await call('alice', `/reservations/${id}`, 'PATCH', {
      occasionIds: [...choices].reverse().map(({ id: occasionId, year }) => ({ id: occasionId, year })),
    })).data.occasions as {id:string;year:number;kind:string}[];
    expect(ordered.map(o => `${o.id}-${o.year}`)).toEqual([...choices].sort((a, b) => a.date.localeCompare(b.date)).map(o => `${o.id}-${o.year}`));
    expect(ordered.every(o => o.kind)).toBe(true);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { occasionIds: occasions.slice(0, 1) })).data.occasions).toHaveLength(1);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'gifted' })).status).toBe(409);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'purchased' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'reserved' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'purchased' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'wrapped' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'gifted' })).status).toBe(200);
    expect((await call('alice', `/reservations/${id}`, 'PATCH', { status: 'reserved' })).status).toBe(409);
    expect((await call('bob', '/wishes')).data.some((w: {id:string}) => w.id === wish.data.id)).toBe(false);
    expect((await call('bob', '/history')).data.some((h: {snapshot:{id:string}}) => h.snapshot.id === wish.data.id)).toBe(false);
    expect((await call('alice', '/history')).data.find((h: {snapshot:{id:string}}) => h.snapshot.id === wish.data.id)
      .snapshot.recipient.firstName).toBe('Bob');
    expect((await call('charlie', '/history')).data.some((h: {snapshot:{id:string}}) => h.snapshot.id === wish.data.id)).toBe(true);
    expect((await call('david', '/history')).data.some((h: {snapshot:{id:string}}) => h.snapshot.id === wish.data.id)).toBe(true);
  });
  it('gère les cadeaux hors liste sans les révéler au bénéficiaire', async () => {
    const bobId = (await call('bob', '/auth/me')).data.id;
    const occasions = (await call('alice', `/occasions?recipientId=${bobId}`)).data
      .filter((o: {nextDate:string|null}) => o.nextDate).slice(0, 1)
      .map((o: {id:string;nextDate:string}) => ({ id: o.id, year: Number(o.nextDate.slice(0, 4)) }));
    expect((await call('alice', '/reservations/off-list', 'POST', { recipientId: bobId, occasionIds: occasions })).status).toBe(400);
    expect((await call('bob', '/reservations/off-list', 'POST', { recipientId: bobId, title: 'Moi', occasionIds: occasions })).status).toBe(403);
    expect((await call('eloise', '/reservations/off-list', 'POST', { recipientId: bobId, title: 'X', occasionIds: occasions })).status).toBe(403);
    const hidden = await call('alice', '/reservations/off-list', 'POST', { recipientId: bobId, title: 'Surprise privée', occasionIds: occasions });
    expect(hidden.status).toBe(201);
    expect(hidden.data).toMatchObject({ offList: true, openToContributions: false, wish: { title: 'Surprise privée', url: null, image: null } });
    const open = await call('alice', '/reservations/off-list', 'POST', {
      recipientId: bobId, title: 'Cadeau commun', description: 'À plusieurs', price: 120, url: 'https://example.com/gift',
      occasionIds: occasions, openToContributions: true,
    });
    expect(open.status).toBe(201);
    const wishIds = [hidden.data.wish.id, open.data.wish.id];
    expect((await call('bob', '/wishes')).data.some((w: {id:string}) => wishIds.includes(w.id))).toBe(false);
    expect((await call('charlie', `/users/${bobId}/wishes`)).data.some((w: {id:string}) => wishIds.includes(w.id))).toBe(false);
    expect((await call('bob', `/wishes/${open.data.wish.id}`)).status).toBe(404);
    expect((await call('charlie', `/wishes/${open.data.wish.id}`)).status).toBe(404);
    expect((await call('charlie', '/search?q=Cadeau commun')).data.wishes).toHaveLength(0);
    expect((await call('bob', `/users/${bobId}/off-list`)).data).toEqual([]);
    expect((await call('bob', `/reservations/${open.data.id}`)).status).toBe(404);
    expect((await call('bob', `/wishes/${open.data.wish.id}`, 'DELETE')).status).toBe(404);
    expect((await call('alice', '/reservations', 'POST', { wishId: open.data.wish.id, occasionIds: occasions })).status).toBe(404);
    const charlieView = (await call('charlie', `/users/${bobId}/off-list`)).data as {id:string;requestStatus:string|null}[];
    expect(charlieView.some(g => g.id === open.data.id)).toBe(true);
    expect(charlieView.some(g => g.id === hidden.data.id)).toBe(false);
    expect((await call('alice', `/users/${bobId}/off-list`)).data.some((g: {id:string}) => g.id === hidden.data.id)).toBe(true);
    const dashboard = (await call('charlie', '/dashboard')).data.openGifts as {id:string}[];
    expect(dashboard.some(g => g.id === open.data.id)).toBe(true);
    expect(dashboard.some(g => g.id === hidden.data.id)).toBe(false);
    expect((await call('alice', '/dashboard')).data.openGifts.some((g: {id:string}) => g.id === open.data.id)).toBe(false);
    expect((await call('charlie', `/reservations/${open.data.id}/requests`, 'POST')).status).toBe(201);
    expect((await call('charlie', `/users/${bobId}/off-list`)).data.find((g: {id:string}) => g.id === open.data.id).requestStatus).toBe('pending');
    expect((await call('charlie', `/reservations/${hidden.data.id}/requests`, 'POST')).status).toBe(404);
    const edited = await call('alice', `/reservations/${open.data.id}`, 'PATCH', { gift: { title: 'Cadeau commun XL', price: 150 } });
    expect(edited.data.wish).toMatchObject({ title: 'Cadeau commun XL', price: '150.00', url: null });
    const consoleRes = (await call('alice', '/reservations')).data.find((r: {wish?:{title:string}}) => r.wish?.title === 'Console de jeux');
    expect((await call('alice', `/reservations/${consoleRes.id}`, 'PATCH', { gift: { title: 'Nope' } })).status).toBe(409);
    expect((await call('alice', `/reservations/${hidden.data.id}`, 'DELETE')).status).toBe(200);
    expect((await call('alice', `/users/${bobId}/off-list`)).data.some((g: {id:string}) => g.id === hidden.data.id)).toBe(false);
    expect((await call('alice', `/reservations/${open.data.id}`, 'DELETE')).status).toBe(200);
  });
  it('accepte l’origine reconstituée derrière un proxy et refuse les autres', async () => {
    // Exactly what nginx sends when the site is served over HTTPS on its own domain: the
    // browser's Origin is the public address, which the API never had configured anywhere.
    const proxied = async (origin: string, forwardedHost: string) => (await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin,
        'x-forwarded-proto': 'https, http', 'x-forwarded-host': forwardedHost },
      body: JSON.stringify({ email: 'alice@example.test', password: 'wrong' }),
    })).status;
    expect(await proxied('https://pensa.example.test', 'pensa.example.test')).toBe(401);
    expect(await proxied('https://attaquant.example.test', 'pensa.example.test')).toBe(403);
    // Without forwarded headers the Host header is the fallback, and WEB_ORIGIN still works.
    expect((await call('', '/auth/login', 'POST', { email: 'alice@example.test', password: 'wrong' })).status).toBe(401);
  });
  it('n’ouvre l’inscription libre que si la configuration l’autorise', async () => {
    expect(await (await fetch(`${base}/api/config`)).json()).toEqual({ openRegistration: true });
    const signUp = (invitation?: string) => call('', '/auth/register', 'POST', {
      firstName: 'Closed', lastName: 'Door', email: `closed-${Date.now()}-${Math.random()}@example.test`,
      password: 'LongSecret2026!', birthDate: '1990-03-04', ...(invitation ? { invitation } : {}),
    }, 'en');
    const familyA = (await call('alice', '/families')).data.find((f: {name:string}) => f.name === 'Famille A');
    const invite = await call('alice', `/families/${familyA.id}/invitations`, 'POST', {});
    process.env.OPEN_REGISTRATION = 'false';
    try {
      // The seeded database is not empty, so the bootstrap exception does not apply.
      expect(await (await fetch(`${base}/api/config`)).json()).toEqual({ openRegistration: false });
      expect(await signUp()).toMatchObject({ status: 403, data: { error: 'Registration is by invitation only' } });
      expect(await signUp('code-inexistant')).toMatchObject({ status: 403, data: { error: 'Invalid or expired invitation' } });
      // A family code still gets someone in, with a household of their own attached to the family.
      const joined = await signUp(invite.data.code);
      expect(joined.status).toBe(201);
      expect(joined.data).toMatchObject({ householdAdmin: true });
      cookies.familyGuest = joined.cookie!.split(';')[0];
      expect((await call('familyGuest', '/families')).data.some((f: {id:string}) => f.id === familyA.id)).toBe(true);
      expect((await call('familyGuest', '/households/mine')).data.name).toBe('Foyer de Closed');
      await call('alice', `/families/${familyA.id}/households/${joined.data.householdId}`, 'DELETE');
    } finally { process.env.OPEN_REGISTRATION = 'true'; }
  });
  it('confie la liste d’un membre géré aux administrateurs du foyer', async () => {
    // Test people are named uniquely per run, because the suite runs against a database that
    // keeps whatever an earlier failed run left behind.
    const name = (label: string) => `${label}${Date.now().toString(36)}`;
    const ninaName = name('Nina');
    const mine = (await call('alice', '/households/mine')).data;
    const created = await call('alice', `/households/${mine.id}/members`, 'POST',
      { firstName: ninaName, lastName: 'Martin', birthDate: '2015-02-09', nameDay: '01-21' });
    expect(created.status).toBe(201);
    const nina = created.data.members.find((m: {firstName:string}) => m.firstName === ninaName);
    expect(nina).toMatchObject({ managed: true, householdAdmin: false, nameDay: '01-21' });
    // A name day stays inside the household: relatives reading the family never receive it.
    const charlieView = (await call('charlie', '/families')).data
      .flatMap((f: {households?:{members:{id:string;nameDay?:string}[]}[]}) => f.households ?? [])
      .flatMap((h: {members:{id:string;nameDay?:string}[]}) => h.members)
      .find((m: {id:string}) => m.id === nina.id);
    expect(charlieView).toBeTruthy();
    expect(charlieView).not.toHaveProperty('nameDay');
    expect((await call('charlie', '/households')).data
      .flatMap((h: {mine:boolean;members:{id:string}[]}) => h.mine ? [] : h.members)
      .find((m: {id:string}) => m.id === nina.id)).not.toHaveProperty('nameDay');
    // Both parents curate the list; nobody outside the household can.
    const wish = await call('bob', `/users/${nina.id}/wishes`, 'POST',
      { title: 'Patins à roulettes', url: 'https://example.com/patins', price: 55, tags: ['sport'] });
    expect(wish.status).toBe(201);
    expect((await call('charlie', `/users/${nina.id}/wishes`, 'POST',
      { title: 'Interdit', url: 'https://example.com/non' }, 'en')).data.error).toBe('Person not accessible');
    expect((await call('charlie', `/wishes/${wish.data.id}`, 'PATCH', { tags: ['autre'] })).status).toBe(404);
    expect((await call('alice', `/wishes/${wish.data.id}`, 'PATCH', { tags: ['roulettes'] })).status).toBe(200);
    const second = await call('alice', `/users/${nina.id}/wishes`, 'POST',
      { title: 'Casque', url: 'https://example.com/casque', price: 30 });
    expect((await call('alice', `/users/${nina.id}/wishes/order`, 'PATCH',
      { ids: [second.data.id, wish.data.id] })).status).toBe(200);
    expect((await call('alice', `/users/${nina.id}/wishes`)).data.map((w: {title:string}) => w.title))
      .toEqual(['Casque', 'Patins à roulettes']);
    // A filtered subset can never be saved as the new order: the hidden wishes would
    // silently lose their place, so the whole list must be sent back.
    expect((await call('alice', `/users/${nina.id}/wishes/order`, 'PATCH',
      { ids: [wish.data.id] }, 'en')).data.error).toBe('Incomplete list');
    expect((await call('alice', `/users/${nina.id}/wishes`)).data.map((w: {title:string}) => w.title))
      .toEqual(['Casque', 'Patins à roulettes']);
    // Relatives see the list like any other, through the family they share.
    expect((await call('charlie', `/users/${nina.id}/wishes`)).data).toHaveLength(2);
    // Administration needs someone who can sign in.
    expect((await call('alice', `/households/${mine.id}/members/${nina.id}`, 'PATCH', { admin: true }, 'en')).data.error)
      .toBe('A managed member cannot administrate');
    const familyA = (await call('alice', '/families')).data.find((f: {name:string}) => f.name === 'Famille A');
    expect((await call('alice', `/families/${familyA.id}/admins`, 'POST', { userId: nina.id }, 'en')).data.error)
      .toBe('A managed member cannot administrate');
    // Profile edits are reserved for managed members.
    expect((await call('alice', `/households/${mine.id}/members/${nina.id}`, 'PATCH', { firstName: `${ninaName}lle` })).status).toBe(200);
    // The whole record, name day included, stays editable afterwards.
    expect((await call('alice', `/households/${mine.id}/members/${nina.id}`, 'PATCH', { nameDay: '99-99' })).status).toBe(400);
    const edited = await call('alice', `/households/${mine.id}/members/${nina.id}`, 'PATCH',
      { birthDate: '2015-03-08', nameDay: '05-30' });
    expect(edited.data.members.find((m: {id:string}) => m.id === nina.id))
      .toMatchObject({ birthDate: '2015-03-08', nameDay: '05-30' });
    expect((await call('alice', '/households/mine')).data.members.find((m: {id:string}) => m.id === nina.id).nameDay).toBe('05-30');
    expect((await call('alice', `/households/${mine.id}/members/${nina.id}`, 'PATCH', { nameDay: null })).data
      .members.find((m: {id:string}) => m.id === nina.id).nameDay).toBeNull();
    const bobId = (await call('alice', '/households/mine')).data.members.find((m: {firstName:string}) => m.firstName === 'Bob').id;
    expect((await call('alice', `/households/${mine.id}/members/${bobId}`, 'PATCH', { firstName: 'Bobby' }, 'en')).data.error)
      .toBe('This member manages their own account');
    await call('alice', `/wishes/${wish.data.id}`, 'DELETE');
    await call('alice', `/wishes/${second.data.id}`, 'DELETE');
    expect((await call('alice', `/households/${mine.id}/members/${nina.id}`, 'DELETE')).status).toBe(200);
  });
  it('convertit un membre géré en compte indépendant puis le laisse partir', async () => {
    const name = (label: string) => `${label}${Date.now().toString(36)}`;
    const mine = (await call('alice', '/households/mine')).data;
    const add = async (firstName: string) => (await call('alice', `/households/${mine.id}/members`, 'POST',
      { firstName, lastName: 'Martin', birthDate: '2008-07-03' }))
      .data.members.find((m: {firstName:string}) => m.firstName === firstName);
    const theoName = name('Theo');
    const theo = await add(theoName);
    const invitation = await call('alice', `/households/${mine.id}/members/${theo.id}/invitations`, 'POST', {});
    expect(invitation.status).toBe(201);
    // A claim code attaches credentials to a person who already exists; it never creates one.
    expect((await call('', '/auth/register', 'POST', { firstName: 'Faux', lastName: 'Compte',
      email: `faux-${Date.now()}@example.test`, password: 'LongSecret2026!', birthDate: '1990-01-01',
      invitation: invitation.data.code }, 'en', '10.9.0.1')).data.error).toBe('Invalid or expired invitation');
    const claim = await call('', '/auth/claim', 'POST',
      { code: invitation.data.code, email: `theo-${Date.now()}@example.test`, password: 'LongSecret2026!' }, undefined, '10.9.0.1');
    expect(claim.status).toBe(200);
    expect(claim.data).toMatchObject({ id: theo.id, firstName: theoName, managed: false, householdAdmin: false });
    cookies.theo = claim.cookie!.split(';')[0];
    expect((await call('', '/auth/claim', 'POST',
      { code: invitation.data.code, email: `autre-${Date.now()}@example.test`, password: 'LongSecret2026!' }, 'en', '10.9.0.1')).data.error)
      .toBe('Invalid or expired claim code');
    // Once independent the list belongs to them, and nobody else may write in it.
    expect((await call('alice', `/users/${theo.id}/wishes`, 'POST',
      { title: 'Interdit', url: 'https://example.com/non' }, 'en')).data.error).toBe('Person not accessible');
    // The direct route covers the case where the administrator sets the password themselves.
    const jadeId = (await add(name('Jade'))).id;
    const jadeEmail = `jade-${Date.now()}@example.test`;
    expect((await call('alice', `/households/${mine.id}/members/${jadeId}/account`, 'POST',
      { email: jadeEmail, password: 'LongSecret2026!' })).status).toBe(200);
    expect((await call('alice', `/households/${mine.id}/members/${jadeId}/account`, 'POST',
      { email: `encore-${Date.now()}@example.test`, password: 'LongSecret2026!' }, 'en')).data.error)
      .toBe('This member manages their own account');
    const jade = await call('', '/auth/login', 'POST', { email: jadeEmail, password: 'LongSecret2026!' }, undefined, '10.9.0.1');
    expect(jade.status).toBe(200);
    cookies.jade = jade.cookie!.split(';')[0];
    // Moving out needs an account, so it is refused while the person is still managed.
    const enzoId = (await add(name('Enzo'))).id;
    expect((await call('alice', `/households/${mine.id}/members/${enzoId}/move-out`, 'POST', {}, 'en')).data.error)
      .toBe('An independent account is required');
    expect((await call('alice', `/households/${mine.id}/members/${enzoId}`, 'DELETE')).status).toBe(200);
    // Either the person or an administrator can trigger it; the new household keeps the families.
    const families = (await call('theo', '/families')).data.map((f: {id:string}) => f.id).sort();
    const moved = await call('theo', `/households/${mine.id}/members/${theo.id}/move-out`, 'POST', {});
    expect(moved.status).toBe(200);
    expect(moved.data.householdId).not.toBe(mine.id);
    const own = await call('theo', '/households/mine');
    expect(own.data.name).toBe(`Foyer de ${theoName}`);
    expect(own.data.members.map((m: {id:string}) => m.id)).toEqual([theo.id]);
    expect((await call('theo', '/auth/me')).data.householdAdmin).toBe(true);
    expect((await call('theo', '/families')).data.map((f: {id:string}) => f.id).sort()).toEqual(families);
    // Alice still sees him, because both households belong to the same families.
    expect((await call('alice', '/users')).data.some((p: {id:string}) => p.id === theo.id)).toBe(true);
    const jadeHousehold = (await call('alice', `/households/${mine.id}/members/${jadeId}/move-out`, 'POST', {})).data.householdId;
    expect(jadeHousehold).toBeTruthy();
    for (const family of (await call('jade', '/families')).data as unknown as {id: string}[])
      await call('alice', `/families/${family.id}/households/${jadeHousehold}`, 'DELETE');
    for (const family of (await call('theo', '/families')).data as unknown as {id: string}[])
      await call('alice', `/families/${family.id}/households/${moved.data.householdId}`, 'DELETE');
  });
  it('édite les champs optionnels d’un souhait, réservé ou non, sans jamais toucher au titre ni à la réservation', async () => {
    // Dedicated rate-limit budget: this test alone makes well over a dozen calls, enough to
    // threaten the shared suite-wide budget once combined with every other test file.
    const editIp = '10.9.0.2';
    const bobId = (await call('bob', '/auth/me', 'GET', undefined, undefined, editIp)).data.id;
    // Unreserved: every optional field can be added, updated and cleared; a partial call only
    // ever touches the keys it sends, and the title is never one of them.
    const created = await call('bob', '/wishes', 'POST', {
      title: 'Edition libre', url: 'https://example.com/a', image: 'https://example.com/a.png',
      description: 'Avant', price: 10, tags: ['un'],
    }, undefined, editIp);
    expect(created.status).toBe(201);
    const wishId = created.data.id;
    const priceOnly = await call('bob', `/wishes/${wishId}`, 'PATCH', { price: 20 }, undefined, editIp);
    expect(priceOnly.status).toBe(200);
    expect(priceOnly.data).toMatchObject({
      title: 'Edition libre', url: 'https://example.com/a', image: 'https://example.com/a.png',
      description: 'Avant', price: '20.00', tags: ['un'],
    });
    const cleared = await call('bob', `/wishes/${wishId}`, 'PATCH', { url: '', image: null, description: null, price: null }, undefined, editIp);
    expect(cleared.status).toBe(200);
    expect(cleared.data).toMatchObject({ title: 'Edition libre', url: null, image: null, description: null, price: null, tags: ['un'] });
    const restored = await call('bob', `/wishes/${wishId}`, 'PATCH', {
      url: 'https://example.com/b', image: 'https://example.com/b.png', description: 'Après', price: 30, tags: ['deux'],
    }, undefined, editIp);
    expect(restored.status).toBe(200);
    expect(restored.data).toMatchObject({
      url: 'https://example.com/b', image: 'https://example.com/b.png', description: 'Après', price: '30.00', tags: ['deux'],
    });
    // Invalid values are rejected and leave the wish untouched.
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { price: -1 }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { price: '20' }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { price: '' }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { url: 'ftp://example.com/x' }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { title: 'Jamais' }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'PATCH', { somethingElse: true }, undefined, editIp)).status).toBe(400);
    expect((await call('bob', `/wishes/${wishId}`, 'GET', undefined, undefined, editIp)).data).toMatchObject({ url: 'https://example.com/b', price: '30.00' });
    // A family member who neither owns nor curates the list cannot edit it: the privacy rule
    // answers 404, the same as an unknown wish.
    expect((await call('charlie', `/wishes/${wishId}`, 'PATCH', { price: 99 }, undefined, editIp)).status).toBe(404);
    // Reserved: editing optional fields never detaches, cancels or alters the reservation.
    const occasions = await call('alice', `/occasions?recipientId=${bobId}`, 'GET', undefined, undefined, editIp);
    const choice = occasions.data.find((o: {nextDate:string|null}) => o.nextDate);
    const reservation = await call('alice', '/reservations', 'POST', {
      wishId, occasionIds: [{ id: choice.id, year: Number(choice.nextDate.slice(0, 4)) }],
    }, undefined, editIp);
    expect(reservation.status).toBe(201);
    const editedWhileReserved = await call('bob', `/wishes/${wishId}`, 'PATCH', { description: 'Pendant la réservation' }, undefined, editIp);
    expect(editedWhileReserved.status).toBe(200);
    expect(editedWhileReserved.data.description).toBe('Pendant la réservation');
    expect(editedWhileReserved.data.title).toBe('Edition libre');
    const stillReserved = await call('alice', `/reservations/${reservation.data.id}`, 'GET', undefined, undefined, editIp);
    expect(stillReserved.status).toBe(200);
    expect(stillReserved.data.cancelled).toBe(false);
    expect(stillReserved.data.wishId).toBe(wishId);
    await call('alice', `/reservations/${reservation.data.id}`, 'DELETE', undefined, undefined, editIp);
    await call('bob', `/wishes/${wishId}`, 'DELETE', undefined, undefined, editIp);
    // Managed member: the curating administrators can edit a reserved wish on the child's list
    // the same way, and someone outside the household still cannot.
    const mine = (await call('bob', '/households/mine', 'GET', undefined, undefined, editIp)).data;
    const member = await call('bob', `/households/${mine.id}/members`, 'POST',
      { firstName: `Kid${Date.now().toString(36)}`, lastName: 'Martin', birthDate: '2017-01-01' }, undefined, editIp);
    expect(member.status).toBe(201);
    const kidId = member.data.members.find((m: {firstName:string}) => m.firstName.startsWith('Kid')).id;
    const kidWish = await call('bob', `/users/${kidId}/wishes`, 'POST',
      { title: 'Jouet', url: 'https://example.com/jouet', price: 15, tags: [] }, undefined, editIp);
    expect(kidWish.status).toBe(201);
    const kidOccasions = await call('alice', `/occasions?recipientId=${kidId}`, 'GET', undefined, undefined, editIp);
    const kidChoice = kidOccasions.data.find((o: {nextDate:string|null}) => o.nextDate);
    const kidReservation = await call('alice', '/reservations', 'POST', {
      wishId: kidWish.data.id, occasionIds: [{ id: kidChoice.id, year: Number(kidChoice.nextDate.slice(0, 4)) }],
    }, undefined, editIp);
    expect(kidReservation.status).toBe(201);
    expect((await call('charlie', `/wishes/${kidWish.data.id}`, 'PATCH', { price: 1 }, undefined, editIp)).status).toBe(404);
    const curatorEdit = await call('alice', `/wishes/${kidWish.data.id}`, 'PATCH', { price: 18, url: '' }, undefined, editIp);
    expect(curatorEdit.status).toBe(200);
    expect(curatorEdit.data).toMatchObject({ title: 'Jouet', price: '18.00', url: null });
    const kidStillReserved = await call('alice', `/reservations/${kidReservation.data.id}`, 'GET', undefined, undefined, editIp);
    expect(kidStillReserved.data.cancelled).toBe(false);
    await call('alice', `/reservations/${kidReservation.data.id}`, 'DELETE', undefined, undefined, editIp);
    await call('alice', `/wishes/${kidWish.data.id}`, 'DELETE', undefined, undefined, editIp);
    await call('bob', `/households/${mine.id}/members/${kidId}`, 'DELETE', undefined, undefined, editIp);
  });
});
