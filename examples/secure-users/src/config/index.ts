import { configure, type Env } from 'yrframework';

export function settings(env: Env = process.env) {
  // The example issues local credentials. Never expose its listener on a public interface.
  return {
    http: configure({ host: '127.0.0.1', port: Number(env.PORT ?? '3100') }),
    redisUrl: env.REDIS_URL,
  };
}
