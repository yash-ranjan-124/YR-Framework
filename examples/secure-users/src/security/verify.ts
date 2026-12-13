import { errors, jwtVerify } from 'jose';
import { bearer } from 'yrframework';
import { jwt } from '../constants/index.js';

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function authenticate(publicKey: CryptoKey) {
  return bearer(async (token) => {
    try {
      const { payload } = await jwtVerify(token, publicKey, {
        algorithms: [jwt.algorithm],
        typ: jwt.type,
        issuer: jwt.issuer,
        audience: jwt.audience,
        requiredClaims: ['sub', 'exp', 'iat'],
        maxTokenAge: jwt.lifetime,
      });
      const { sub, roles, permissions } = payload;
      if (typeof sub !== 'string' || !/^[1-9]\d{0,8}$/.test(sub)) return;
      if (!strings(roles) || !strings(permissions)) return;
      return { id: sub, roles, permissions };
    } catch (error) {
      // Invalid credentials become 401. Surface unexpected verifier failures to YR.
      if (error instanceof errors.JOSEError) return;
      throw error;
    }
  });
}
