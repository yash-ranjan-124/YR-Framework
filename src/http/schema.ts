import type { Route, Context } from './types.js';
import { HttpError } from '../core/errors.js';

type Result<T> = { value: T; issues?: undefined } | { issues: readonly unknown[] };
/** Structural subset of Standard Schema v1. */
export interface StandardSchema<T = unknown> {
  readonly '~standard': {
    readonly version: 1;
    readonly validate: (input: unknown) => Result<T> | Promise<Result<T>>;
    readonly jsonSchema?: { input(options: { target: 'draft-2020-12' }): Record<string, unknown> };
  };
}
export function route<T>(
  spec: Omit<Route, 'handle' | 'schema'> & {
    schema: StandardSchema<T>;
    handle: (ctx: Context<NoInfer<T>>) => unknown;
  },
): Route {
  return spec;
}
export async function parseBody(schema: StandardSchema, body: unknown) {
  const result = await schema['~standard'].validate(body);
  if (result.issues) throw new HttpError(400, 'Invalid body');
  return result.value;
}

/** Generate transport metadata. Schemas without a JSON Schema converter remain unconstrained. */
export function openApi(routes: readonly Route[], info: { title: string; version: string }) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const parameters: { name: string; in: string; required: boolean; schema: { type: string } }[] = [];
    const path = r.path.replace(/:(\w+)/g, (_, name: string) => {
      parameters.push({ name, in: 'path', required: true, schema: { type: 'string' } });
      return '{' + name + '}';
    });
    const op: Record<string, unknown> = {
      parameters,
      responses: { [r.status ?? '2XX']: { description: 'Success' } },
    };
    if (r.schema)
      op.requestBody = {
        content: {
          'application/json': {
            schema: r.schema['~standard'].jsonSchema?.input({ target: 'draft-2020-12' }) ?? {},
          },
        },
      };
    if (r.policy) op.security = [{ bearerAuth: [] }];
    (paths[path] ??= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.1.0',
    info,
    paths,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  };
}
