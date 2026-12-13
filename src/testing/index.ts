import { createApp, type AppOptions, type Application } from '../http/app.js';
import type { Factories } from '../core/modules.js';

export function override(modules: Factories, name: string, service: unknown): Factories {
  if (!Object.hasOwn(modules, name)) throw new Error(`Unknown module: ${name}`);
  return { ...modules, [name]: () => ({ service }) };
}

/** A real ephemeral loopback server, usable with node:test, Jest and Mocha. */
export async function withApp<T>(
  options: AppOptions,
  run: (base: string, app: Application) => Promise<T>,
): Promise<T> {
  const app = await createApp({ ...options, config: { logLevel: 'silent', ...options.config } });
  try {
    const port = await app.listen(0, '127.0.0.1');
    return await run(`http://127.0.0.1:${port}`, app);
  } finally {
    await app.close();
  }
}
