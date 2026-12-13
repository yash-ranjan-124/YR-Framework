import type { Config } from '../config/index.js';
import type { Logger } from '../observability/logger.js';
import type { Metrics } from '../observability/metrics.js';
import type { Route } from '../http/types.js';
import { order, type Graph } from '../dependencies/graph.js';

export abstract class Controller<S> {
  constructor(protected readonly service: S) {}
  abstract routes(): readonly Route[];
}
export abstract class Service<R> {
  constructor(protected readonly repository: R) {}
}
export abstract class Repository<D> {
  constructor(protected readonly db: D) {}
}

export interface Resources {
  config: Config;
  logger: Logger;
  metrics: Metrics;
}
export interface Scope extends Resources {
  get<T>(moduleName: string): T;
}
export interface Module {
  service: unknown;
  controllers?: readonly { routes(): readonly Route[] }[];
  close?(): void | Promise<void>;
}
export type Factory = (scope: Scope) => Module | Promise<Module>;
export type Factories = Readonly<Record<string, Factory>>;

export async function assemble(graph: Graph, factories: Factories, resources: Resources) {
  const names = order(graph);
  if (
    names.length !== Object.keys(factories).length ||
    names.some((n) => !Object.hasOwn(factories, n) || typeof factories[n] !== 'function')
  )
    throw new Error('Graph and module factories must match');
  const modules = new Map<string, Module>();
  const routes: Route[] = [];
  async function close() {
    const errors: unknown[] = [];
    for (const mod of [...modules.values()].reverse()) {
      try {
        await mod.close?.();
      } catch (error) {
        errors.push(error);
      }
    }
    modules.clear();
    if (errors.length) throw new AggregateError(errors, 'Shutdown failed');
  }
  try {
    for (const name of names) {
      const allowed = new Set(graph[name]);
      const mod = await factories[name]!({
        ...resources,
        get<T>(target: string): T {
          if (!allowed.has(target)) throw new Error(`Undeclared dependency: ${name} -> ${target}`);
          const dependency = modules.get(target);
          if (!dependency) throw new Error(`Unavailable module: ${target}`);
          return dependency.service as T;
        },
      });
      modules.set(name, mod);
      for (const controller of mod.controllers ?? []) routes.push(...controller.routes());
    }
    return { routes, close };
  } catch (cause) {
    try {
      await close();
    } catch (error) {
      throw new AggregateError([cause, error], 'Startup failed');
    }
    throw cause;
  }
}
