import { pgTable, uuid, text, timestamp, date, boolean, integer, numeric, uniqueIndex, index, primaryKey, jsonb, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const id = () => uuid('id').primaryKey().defaultRandom();
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
export const households = pgTable('households', { id: id(), name: text('name').notNull() });
// A member with no credentials is a managed member: a child the household administrators look
// after. The check keeps the two columns in step, so `password_hash IS NULL` is the only test
// the rest of the code ever has to make. Several NULL e-mails coexist under a unique index.
export const users = pgTable('users', {
  id: id(), householdId: uuid('household_id').notNull().references(() => households.id),
  firstName: text('first_name').notNull(), lastName: text('last_name').notNull(),
  email: text('email').unique(), passwordHash: text('password_hash'),
  birthDate: date('birth_date').notNull(), nameDay: text('name_day'), avatar: text('avatar'), householdAdmin: boolean('household_admin').notNull().default(false),
}, t => [check('credentials_together', sql`(${t.email} IS NULL) = (${t.passwordHash} IS NULL)`)]);
export const families = pgTable('families', { id: id(), name: text('name').notNull() });
export const memberships = pgTable('memberships', {
  familyId: uuid('family_id').notNull().references(() => families.id),
  householdId: uuid('household_id').notNull().references(() => households.id),
}, t => [primaryKey({ columns: [t.familyId, t.householdId] })]);
export const familyAdmins = pgTable('family_admins', {
  familyId: uuid('family_id').notNull().references(() => families.id),
  userId: uuid('user_id').notNull().references(() => users.id),
}, t => [primaryKey({ columns: [t.familyId, t.userId] })]);
export const sessions = pgTable('sessions', { tokenHash: text('token_hash').primaryKey(), userId: uuid('user_id').notNull().references(() => users.id), expiresAt: timestamp('expires_at', { withTimezone: true }).notNull() });
export const invitations = pgTable('invitations', {
  tokenHash: text('token_hash').primaryKey(), householdId: uuid('household_id').notNull().references(() => households.id),
  email: text('email'), expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  // Set, this is a claim code for an existing managed member rather than an invitation to join
  // the household as a new person. Registration only ever spends rows where it is NULL.
  userId: uuid('user_id').references(() => users.id),
});
export const familyInvitations = pgTable('family_invitations', {
  tokenHash: text('token_hash').primaryKey(), familyId: uuid('family_id').notNull().references(() => families.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});
export const occasions = pgTable('occasions', {
  id: id(), familyId: uuid('family_id').notNull().references(() => families.id),
  name: text('name').notNull(), kind: text('kind').notNull(),
  month: integer('month'), day: integer('day'),
});
export const wishes = pgTable('wishes', {
  id: id(), ownerId: uuid('owner_id').notNull().references(() => users.id),
  title: text('title').notNull(), description: text('description'), url: text('url'),
  image: text('image'), offList: boolean('off_list').notNull().default(false),
  createdBy: uuid('created_by').references(() => users.id), price: numeric('price', { precision: 12, scale: 2 }),
  tags: text('tags').array().notNull().default([]), position: integer('position').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }), giftedAt: timestamp('gifted_at', { withTimezone: true }),
  createdAt: created(),
});
export const reservations = pgTable('reservations', {
  id: id(), wishId: uuid('wish_id').notNull().references(() => wishes.id), creatorId: uuid('creator_id').notNull().references(() => users.id),
  status: text('status').notNull().default('reserved'), openToContributions: boolean('open_to_contributions').notNull().default(false),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }), createdAt: created(),
}, t => [uniqueIndex('one_active_reservation').on(t.wishId).where(sql`${t.cancelledAt} IS NULL`), index('reservation_creator').on(t.creatorId)]);
export const reservationOccasions = pgTable('reservation_occasions', {
  reservationId: uuid('reservation_id').notNull().references(() => reservations.id),
  occasionId: uuid('occasion_id').notNull().references(() => occasions.id),
  year: integer('year').notNull(),
}, t => [primaryKey({ columns: [t.reservationId, t.occasionId, t.year] })]);
export const participants = pgTable('participants', {
  reservationId: uuid('reservation_id').notNull().references(() => reservations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
}, t => [primaryKey({ columns: [t.reservationId, t.userId] })]);
export const requests = pgTable('requests', {
  id: id(), reservationId: uuid('reservation_id').notNull().references(() => reservations.id),
  userId: uuid('user_id').notNull().references(() => users.id), status: text('status').notNull().default('pending'),
}, t => [uniqueIndex('one_request_per_user').on(t.reservationId, t.userId)]);
export const history = pgTable('history', {
  id: id(), reservationId: uuid('reservation_id').notNull().unique().references(() => reservations.id),
  recipientId: uuid('recipient_id').notNull().references(() => users.id), snapshot: jsonb('snapshot').notNull(), createdAt: created(),
});

export const pushConfiguration = pgTable('push_configuration', {
  id: integer('id').primaryKey().default(1),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: created(),
}, t => [check('push_configuration_singleton', sql`${t.id}=1`)]);

export const notificationSettings = pgTable('notification_settings', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  locale: text('locale').notNull().default('fr'),
  timeZone: text('time_zone').notNull().default('UTC'),
  initialized: boolean('initialized').notNull().default(false),
  createdAt: created(),
});
export const notificationPreferences = pgTable('notification_preferences', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  inApp: boolean('in_app').notNull().default(true),
  push: boolean('push').notNull().default(false),
}, t => [primaryKey({ columns: [t.userId, t.type] })]);
// A channel-specific row is both the durable outbox and, once ready, an inbox item.
export const notifications = pgTable('notifications', {
  id: id(), userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), channel: text('channel').notNull(), eventKey: text('event_key').notNull(),
  groupKey: text('group_key').notNull(), payload: jsonb('payload').notNull(),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: created(),
}, t => [
  uniqueIndex('notification_event_channel').on(t.userId, t.channel, t.eventKey),
  index('notification_due').on(t.dueAt).where(sql`${t.readyAt} IS NULL`),
  index('notification_inbox').on(t.userId, t.createdAt),
]);
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: id(), userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  sessionHash: text('session_hash').notNull().references(() => sessions.tokenHash, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(), p256dh: text('p256dh').notNull(), auth: text('auth').notNull(),
  createdAt: created(),
});
export const notificationDeliveries = pgTable('notification_deliveries', {
  id: id(),
  notificationId: uuid('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  subscriptionId: uuid('subscription_id').notNull().references(() => pushSubscriptions.id, { onDelete: 'cascade' }),
  attempts: integer('attempts').notNull().default(0),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  outcome: text('outcome'),
}, t => [
  uniqueIndex('notification_device_delivery').on(t.notificationId, t.subscriptionId),
  index('notification_delivery_due').on(t.dueAt).where(sql`${t.completedAt} IS NULL`),
]);
export const notificationOccurrences = pgTable('notification_occurrences', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(), identity: text('identity').notNull(), createdAt: created(),
}, t => [primaryKey({ columns: [t.userId, t.channel, t.identity] })]);
