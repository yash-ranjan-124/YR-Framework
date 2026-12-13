// Optional jose dependency. Configure a trusted tenant origin and API audience.
import { createRemoteJWKSet, jwtVerify, errors } from 'jose';
import { bearer, required } from 'yrframework';

export function auth0(env) {
  const tenant = new URL(required(env, 'AUTH0_ISSUER'));
  if (tenant.protocol !== 'https:' || tenant.href !== tenant.origin + '/') throw Error('Invalid issuer');
  const audience = required(env, 'AUTH0_AUDIENCE');
  const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', tenant));
  return bearer(async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: tenant.href,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub'],
      });
      if (!payload.sub) return;
      const permissions = Array.isArray(payload.permissions)
        ? payload.permissions.filter((p) => typeof p === 'string')
        : [];
      return { id: payload.sub, roles: [], permissions };
    } catch (error) {
      if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) return;
      throw error;
    }
  });
}
