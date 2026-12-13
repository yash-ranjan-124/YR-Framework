import type { Factory, Module, Resources } from './modules.js';
import { checkName, order } from '../dependencies/graph.js';

type Instance<S> = Omit<Module, 'service'> & { service: S };
export interface Definition<Name extends string = string, S = unknown> {
  readonly name: Name;
  readonly deps: readonly Definition[];
  readonly factory: (scope: Parameters<Factory>[0]) => Instance<S> | Promise<Instance<S>>;
}
type Services<D extends readonly Definition[]> = {
  readonly [M in D[number] as M['name']]: Awaited<ReturnType<M['factory']>>['service'];
};

/** Capture the provider identities and service types together. No factories run here. */
export function defineModule<const N extends string, const D extends readonly Definition[], S>(spec: {
  name: N;
  deps: D;
  create: (deps: Services<D>, resources: Resources) => Instance<S> | Promise<Instance<S>>;
}): Definition<N, S> {
  checkName(spec.name);
  const deps = Object.freeze([...spec.deps]);
  const { create } = spec;
  return Object.freeze({
    name: spec.name,
    deps,
    factory({ get, config, metrics, logger }: Parameters<Factory>[0]) {
      const services = Object.fromEntries(deps.map((dep) => [dep.name, get(dep.name)]));
      return create(Object.freeze(services) as Services<D>, { config, metrics, logger });
    },
  });
}

export function compileModules(modules: readonly Definition[]) {
  const providers = new Map<string, Definition>();
  for (const mod of modules) {
    checkName(mod.name);
    if (providers.has(mod.name)) throw new Error(`Duplicate module: ${mod.name}`);
    providers.set(mod.name, mod);
  }
  const graph = Object.fromEntries(
    modules.map((mod) => [
      mod.name,
      mod.deps.map((dep) => {
        if (providers.get(dep.name) !== dep)
          throw new Error(`Missing or mismatched provider: ${dep.name}`);
        return dep.name;
      }),
    ]),
  );
  order(graph);
  return { graph, modules: Object.fromEntries(modules.map((mod) => [mod.name, mod.factory])) };
}
