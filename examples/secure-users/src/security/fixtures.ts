// Local issuer for the tutorial only. The HTTP application receives just the public key.
import { generateKeyPair, SignJWT } from 'jose';
import { jwt, readProfile } from '../constants/index.js';

export async function localIssuer() {
  const { privateKey, publicKey } = await generateKeyPair(jwt.algorithm);
  const sign = (claims: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: jwt.issuer,
      aud: jwt.audience,
      sub: '1',
      iat: now,
      exp: now + jwt.lifetime,
      ...readProfile,
      ...claims,
    })
      .setProtectedHeader({ alg: jwt.algorithm, typ: jwt.type })
      .sign(privateKey);
  };
  return { publicKey, sign };
}
