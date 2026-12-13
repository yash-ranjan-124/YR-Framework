export type Driver = 'postgres' | 'mysql' | 'sqlite';
export type Value = string | number | null | Uint8Array;
export interface Statement {
  text: string;
  values: Value[];
}
export interface Connection {
  execute(statement: Statement): Promise<unknown>;
  release(discard: boolean): void | Promise<void>;
}
export type Acquire = () => Promise<Connection>;
export interface Session {
  execute(statement: Statement): Promise<unknown>;
  rows<T extends object>(statement: Statement): Promise<T[]>;
}

function identifier(name: string, driver: Driver) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error('Invalid identifier');
  const quote = driver === 'mysql' ? String.fromCharCode(96) : '"';
  return quote + name + quote;
}

/** Only trusted schema identifiers should enter this builder. All values are bound. */
export function select(
  driver: Driver,
  table: string,
  columns: readonly string[],
  where: Record<string, Value> = {},
  limit = 100,
): Statement {
  if (!columns.length || !Number.isInteger(limit) || limit < 1 || limit > 10000)
    throw new Error('Invalid select');
  const id = (name: string) => identifier(name, driver);
  const values: Value[] = [];
  const bind = (value: Value) => {
    values.push(value);
    return driver === 'postgres' ? `$${values.length}` : '?';
  };
  const predicates = Object.entries(where).map(
    ([name, value]) => id(name) + (value === null ? ' IS NULL' : ' = ' + bind(value)),
  );
  // mysql2 encodes JS numbers as DOUBLE, which some servers reject for LIMIT.
  const clause = predicates.length ? ' WHERE ' + predicates.join(' AND ') : '';
  return {
    text: `SELECT ${columns.map(id).join(', ')} FROM ${id(table)}${clause} LIMIT ${bind(driver === 'mysql' ? String(limit) : limit)}`,
    values,
  };
}

export class Database {
  constructor(private readonly acquire: Acquire) {}
  use<T>(work: (session: Session) => Promise<T>) {
    return this.run(work, false);
  }
  transaction<T>(work: (session: Session) => Promise<T>) {
    return this.run(work, true);
  }

  private async run<T>(work: (session: Session) => Promise<T>, transactional: boolean) {
    const connection = await this.acquire();
    let active = true;
    let discard = false;
    const command = (text: string) => connection.execute({ text, values: [] });
    const execute = async (statement: Statement) => {
      if (!active) throw new Error('Session closed');
      return connection.execute(statement);
    };
    const session: Session = {
      execute,
      async rows<T extends object>(statement: Statement) {
        const rows = await execute(statement);
        if (!Array.isArray(rows)) throw new Error('Expected rows');
        return rows as T[];
      },
    };
    try {
      if (transactional) {
        try {
          await command('BEGIN');
        } catch (error) {
          discard = true;
          throw error;
        }
      }
      try {
        const result = await work(session);
        if (transactional) await command('COMMIT');
        return result;
      } catch (error) {
        if (transactional) {
          try {
            await command('ROLLBACK');
          } catch (rollback) {
            discard = true;
            throw new AggregateError([error, rollback], 'Rollback failed');
          }
        }
        throw error;
      }
    } finally {
      active = false;
      await connection.release(discard);
    }
  }
}

export function postgres(pool: {
  connect(): Promise<{
    query(text: string, values: Value[]): Promise<{ rows: unknown[] }>;
    release(discard?: boolean): void;
  }>;
}) {
  return new Database(async () => {
    const client = await pool.connect();
    return {
      execute: async ({ text, values }) => (await client.query(text, values)).rows,
      release: (discard) => client.release(discard),
    };
  });
}

export function mysql(pool: {
  getConnection(): Promise<{
    execute(text: string, values: (string | number | null | Buffer)[]): Promise<[unknown, unknown]>;
    beginTransaction(): Promise<void>;
    commit(): Promise<void>;
    rollback(): Promise<void>;
    release(): void;
    destroy(): void;
  }>;
}) {
  return new Database(async () => {
    const client = await pool.getConnection();
    return {
      execute: async ({ text, values }) => {
        // MySQL 8.4 rejects BEGIN over the prepared-statement protocol.
        if (!values.length) {
          if (text === 'BEGIN') return client.beginTransaction();
          if (text === 'COMMIT') return client.commit();
          if (text === 'ROLLBACK') return client.rollback();
        }
        return (
          await client.execute(
            text,
            values.map((v) => (v instanceof Uint8Array ? Buffer.from(v) : v)),
          )
        )[0];
      },
      release: (discard) => (discard ? client.destroy() : client.release()),
    };
  });
}

/** Single-handle SQLite access is serialized across async transactions. */
export function sqlite(db: { prepare(text: string): { all(...values: Value[]): unknown[] } }) {
  let tail = Promise.resolve();
  let broken = false;
  return new Database(async () => {
    const previous = tail;
    let unlock!: () => void;
    tail = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    if (broken) {
      unlock();
      throw new Error('Unusable SQLite connection');
    }
    return {
      execute: async ({ text, values }) => db.prepare(text).all(...values),
      release(discard) {
        broken = discard;
        unlock();
      },
    };
  });
}

/** Delegate lifecycle and transactions to an ORM (e.g. TypeORM or Prisma). */
export class Orm<Client, Tx = Client> {
  constructor(
    readonly client: Client,
    readonly transaction: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>,
    readonly close: () => Promise<void>,
  ) {}
}
