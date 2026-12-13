import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Cache } from '../data/cache.js';
import { HttpError } from '../core/errors.js';

export interface Principal {
  id: string;
  roles: readonly string[];
  permissions: readonly string[];
}
export type Authenticator = (req: IncomingMessage) => Promise<Principal | undefined>;
export interface Policy {
  roles?: readonly string[];
  permissions?: readonly string[];
}

export function authorize(user: Principal | undefined, policy: Policy): asserts user is Principal {
  if (!user?.id) throw new HttpError(401, 'Authentication required');
  if (
    !Array.isArray(user.roles) ||
    !Array.isArray(user.permissions) ||
    !(policy.roles ?? []).every((role) => user.roles.includes(role)) ||
    !(policy.permissions ?? []).every((p) => user.permissions.includes(p))
  )
    throw new HttpError(403, 'Forbidden');
}

/** Supply a verified identity from an IdP, or use Sessions.authenticate. */
export function bearer(verify: (token: string) => Promise<Principal | undefined>): Authenticator {
  return async (req) => {
    const token = /^Bearer ([^\s,]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    return token ? verify(token) : undefined;
  };
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export class Sessions {
  constructor(
    private readonly store: Cache<Principal>,
    private readonly ttlSeconds = 1800,
    private readonly resolvePrincipal?: (id: string) => Promise<Principal | undefined>,
  ) {}
  async issue(user: Principal): Promise<string> {
    authorize(user, {});
    const token = randomBytes(32).toString('base64url');
    await this.store.set(digest(token), user, this.ttlSeconds);
    return token;
  }
  readonly authenticate = bearer(async (token) => {
    const snapshot = await this.store.get(digest(token));
    if (!snapshot || !this.resolvePrincipal) return snapshot;
    const current = await this.resolvePrincipal(snapshot.id);
    return current?.id === snapshot.id ? current : undefined;
  });
  async revoke(token: string) {
    await this.store.delete(digest(token));
  }
}

/** Bridge a Passport strategy's custom callback mode without installing sessions. */
export function passport(
  strategy: (req: IncomingMessage, done: (error: unknown, user?: Principal | false) => void) => void,
): Authenticator {
  return (req) =>
    new Promise((resolve, reject) =>
      strategy(req, (error, user) => (error ? reject(error) : resolve(user || undefined))),
    );
}
