/**
 * The fixture graph — kept in sync with `worker/db/fixtures.ts`.
 * Specs import from here instead of hard-coding strings.
 */

export const TEST_PASSWORD = 'password123';

export const USERS = {
  alice: { email: 'alice@test.local', name: 'Alice Chen' },
  bob: { email: 'bob@test.local', name: 'Bob Lee' },
  carol: { email: 'carol@test.local', name: 'Carol Park' },
  dave: { email: 'dave@test.local', name: 'Dave Kim' },
  eve: { email: 'eve@test.local', name: 'Eve Tanaka' },
} as const;

export type UserSlug = keyof typeof USERS;

export const USER_SLUGS = Object.keys(USERS) as UserSlug[];

export const storageStatePath = (slug: UserSlug): string => `e2e/.auth/${slug}.json`;
