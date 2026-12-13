import { HttpError } from '../core/errors.js';
import type { Route } from './types.js';

interface Entry {
  route: Route;
  names: string[];
}
class Branch {
  fixed = new Map<string, Branch>();
  variable?: Branch;
  entry?: Entry;
}

export class Router {
  private readonly roots = new Map<string, Branch>();
  private readonly exact = new Map<string, Entry>();
  constructor(routes: readonly Route[]) {
    for (const route of routes) {
      if (
        !/^\/(?:[a-zA-Z0-9._~-]+|:[a-zA-Z]\w*)(?:\/(?:[a-zA-Z0-9._~-]+|:[a-zA-Z]\w*))*$/.test(
          route.path,
        ) &&
        route.path !== '/'
      )
        throw new Error(`Invalid route: ${route.path}`);
      if (
        route.status !== undefined &&
        (!Number.isInteger(route.status) || route.status < 200 || route.status > 299)
      )
        throw new Error('Invalid success status');
      let node: Branch = this.roots.get(route.method) ?? new Branch();
      this.roots.set(route.method, node);
      const names: string[] = [];
      for (const piece of route.path.split('/').slice(1)) {
        if (piece.startsWith(':')) {
          const key = piece.slice(1);
          if (names.includes(key)) throw new Error('Duplicate parameter');
          names.push(key);
          node = node.variable ??= new Branch();
        } else {
          const next: Branch = node.fixed.get(piece) ?? new Branch();
          node.fixed.set(piece, next);
          node = next;
        }
      }
      if (node.entry) throw new Error(`Duplicate route: ${route.method} ${route.path}`);
      node.entry = { route, names };
      if (!names.length) this.exact.set(route.method + route.path, node.entry);
    }
  }
  allowed(path: string): string[] {
    const methods = new Set<string>();
    for (const method of this.roots.keys()) {
      if (this.match(method, path)) methods.add(method);
    }
    if (methods.has('GET')) methods.add('HEAD');
    if (methods.size) methods.add('OPTIONS');
    return [...methods];
  }
  match(method: string, path: string) {
    const params: Record<string, string> = Object.create(null);
    const exact = this.exact.get(method + path);
    if (exact) return { route: exact.route, params };
    let node = this.roots.get(method);
    const values: string[] = [];
    // Literal branches reserve their prefix, preventing fallback into a different policy.
    for (const piece of path.split('/').slice(1)) {
      if (!node || !piece) return;
      const fixed: Branch | undefined = node.fixed.get(piece);
      if (fixed) node = fixed;
      else {
        node = node.variable;
        try {
          values.push(decodeURIComponent(piece));
        } catch {
          throw new HttpError(400, 'Invalid path');
        }
      }
    }
    if (!node?.entry) return;
    node.entry.names.forEach((name, i) => {
      params[name] = values[i]!;
    });
    return { route: node.entry.route, params };
  }
}
