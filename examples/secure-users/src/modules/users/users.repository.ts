import { eq } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { Repository, type Cache } from 'yrframework';
import { profileTtlSeconds } from '../../constants/index.js';

export const users = pgTable('users', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull(),
});

export type Profile = Pick<typeof users.$inferSelect, 'id' | 'name'>;

export class UsersRepository extends Repository<PgliteDatabase> {
  constructor(
    db: PgliteDatabase,
    private readonly cache: Cache<Profile>,
  ) {
    super(db);
  }

  async find(id: string) {
    const key = 'profile:v1:' + id;
    const cached = await this.cache.get(key);
    if (cached?.id === id && typeof cached.name === 'string') {
      return { profile: { id, name: cached.name }, cache: 'HIT' };
    }

    // The projection keeps email out of both the API response and the cache.
    const [profile] = await this.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!profile) return;
    await this.cache.set(key, profile, profileTtlSeconds);
    return { profile, cache: 'MISS' };
  }
}
