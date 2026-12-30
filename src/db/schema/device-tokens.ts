import { pgTable, uuid, text, timestamp, uniqueIndex, index, pgEnum } from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const devicePlatformEnum = pgEnum('device_platform', ['android', 'ios', 'web']);

/**
 * Expo push tokens of the phones a user is logged in on (student app).
 * A token belongs to one user at a time: logging in as someone else on the same
 * phone moves it.
 */
export const deviceTokens = pgTable(
  'device_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    platform: devicePlatformEnum('platform').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('device_tokens_token_unique_idx').on(table.token),
    index('device_tokens_user_id_idx').on(table.userId),
  ],
);

export type DeviceToken = typeof deviceTokens.$inferSelect;
