export const jwt = {
  algorithm: 'ES256',
  issuer: 'https://issuer.example.test',
  audience: 'yr-users-api',
  type: 'at+jwt',
  lifetime: 300,
} as const;

export const readProfile = {
  roles: ['member'],
  permissions: ['users:read:self'],
} as const;

export const profileTtlSeconds = 60;
