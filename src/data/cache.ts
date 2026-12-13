export interface Cache<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
}
function ttl(seconds: number) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 2_147_483_647)
    throw new RangeError('Invalid TTL');
  return seconds;
}

/** Process-local, bounded store for tests and development. */
export class MemoryCache<T> implements Cache<T> {
  private readonly entries = new Map<string, { value: T; expires: number }>();
  constructor(
    private readonly capacity = 1000,
    private readonly now = Date.now,
    private readonly eviction: 'fifo' | 'lru' = 'fifo',
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Invalid capacity');
  }
  async get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.expires <= this.now()) {
      this.entries.delete(key);
      return;
    }
    if (this.eviction === 'lru') {
      this.entries.delete(key);
      this.entries.set(key, entry);
    }
    return structuredClone(entry.value);
  }
  async set(key: string, value: T, ttlSeconds: number) {
    const entry = { value: structuredClone(value), expires: this.now() + ttl(ttlSeconds) * 1000 };
    this.entries.delete(key);
    if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, entry);
  }
  async delete(key: string) {
    this.entries.delete(key);
  }
}

export interface RedisCommands {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  del(key: string): Promise<unknown>;
}
export interface Codec<T> {
  encode(value: T): string;
  decode(value: string): T;
}
export class RedisCache<T> implements Cache<T> {
  constructor(
    private readonly client: RedisCommands,
    private readonly namespace: string,
    private readonly codec: Codec<T> = { encode: JSON.stringify, decode: JSON.parse },
  ) {
    if (!/^[a-z0-9_-]+$/i.test(namespace)) throw new Error('Invalid Redis namespace');
  }
  async get(key: string) {
    const data = await this.client.get(`${this.namespace}:${key}`);
    return data === null ? undefined : this.codec.decode(data);
  }
  async set(key: string, value: T, ttlSeconds: number) {
    const data = this.codec.encode(value);
    if (typeof data !== 'string') throw new TypeError('Value is not serializable');
    await this.client.set(`${this.namespace}:${key}`, data, { EX: ttl(ttlSeconds) });
  }
  async delete(key: string) {
    await this.client.del(`${this.namespace}:${key}`);
  }
}

/** node-redis v5 pool factory. The owner closes the pool on shutdown. */
export async function redisPool<
  P extends RedisCommands & {
    connect(): Promise<unknown>;
    close(): unknown;
    on?(event: 'error', listener: (error: Error) => void): unknown;
  },
>(
  create: (options: { url: string }, pool: { minimum: number; maximum: number }) => P,
  url: string,
  maximum = 8,
  onError: (error: Error) => void = () => console.error('Redis pool error'),
): Promise<P> {
  if (!Number.isSafeInteger(maximum) || maximum < 1) throw new RangeError('Invalid pool size');
  const pool = create({ url }, { minimum: 1, maximum });
  pool.on?.('error', onError);
  await pool.connect();
  return pool;
}
