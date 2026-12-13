import { createApp, createLogger, HttpError, type LogSink, type Middleware } from 'yrframework';
import { settings } from './config/index.js';
import { usersModule } from './modules/users/users.module.js';
import { authenticate } from './security/verify.js';

export function buildApp(publicKey: CryptoKey, options = settings(), sink?: LogSink) {
  const log = createLogger(options.http.logLevel, sink);
  const timeHandler: Middleware = async ({ requestId, route }, next) => {
    const start = performance.now();
    try {
      return await next();
    } finally {
      log.info('handler', { requestId, route, durationMs: performance.now() - start });
    }
  };

  return createApp({
    config: options.http,
    modules: [usersModule(options.redisUrl)],
    hooks: {
      preAuth({ request }) {
        if ((request.headers.authorization?.length ?? 0) > 4096)
          throw new HttpError(431, 'Authorization header too large');
      },
    },
    authenticate: authenticate(publicKey),
    middleware: [timeHandler],
    sink,
  });
}
