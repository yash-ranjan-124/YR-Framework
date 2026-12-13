import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { createClientPool } from 'redis';
import { defineModule, MemoryCache, RedisCache, redisPool } from 'yrframework';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { UsersRepository, users, type Profile } from './users.repository.js';

export function usersModule(redisUrl?: string) {
  return defineModule({
    name: 'users',
    deps: [],
    async create(_, { logger }) {
      const pg = new PGlite();
      try {
        // Each run has its own disposable database and matching cache namespace.
        await pg.exec(
          'CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL)',
        );
        const db = drizzle(pg);
        await db.insert(users).values([
          { id: '1', name: 'Yash', email: 'yash@example.test' },
          { id: '2', name: 'Mira', email: 'mira@example.test' },
        ]);
        const pool = redisUrl
          ? await redisPool(createClientPool, redisUrl, 4, () => logger.warn('Redis pool error'))
          : undefined;
        const cache = pool
          ? new RedisCache<Profile>(pool, 'yr_users_' + randomUUID())
          : new MemoryCache<Profile>(100);
        const service = new UsersService(new UsersRepository(db, cache));
        return {
          service,
          controllers: [new UsersController(service)],
          async close() {
            try {
              await pool?.close();
            } finally {
              await pg.close();
            }
          },
        };
      } catch (error) {
        await pg.close();
        throw error;
      }
    },
  });
}
