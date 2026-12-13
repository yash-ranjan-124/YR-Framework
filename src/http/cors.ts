import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from '../core/errors.js';

export interface CorsOptions {
  origins: readonly string[];
  headers?: readonly string[];
  credentials?: boolean;
}
export function applyOrigin(req: IncomingMessage, res: ServerResponse, config?: CorsOptions) {
  if (!config) return;
  res.setHeader('Vary', 'Origin');
  const origin = req.headers.origin;
  if (!origin || !config.origins.includes(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  if (config.credentials) res.setHeader('Access-Control-Allow-Credentials', 'true');
}
export function preflight(
  req: IncomingMessage,
  res: ServerResponse,
  config: CorsOptions,
  methods: string[],
) {
  const method = req.headers['access-control-request-method'];
  const requested = String(req.headers['access-control-request-headers'] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowed = config.headers?.map((s) => s.toLowerCase()) ?? [];
  res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  if (
    !res.hasHeader('Access-Control-Allow-Origin') ||
    typeof method !== 'string' ||
    !methods.includes(method) ||
    requested.some((header) => !allowed.includes(header))
  )
    throw new HttpError(403, 'Preflight denied');
  res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
  if (requested.length) res.setHeader('Access-Control-Allow-Headers', requested.join(', '));
}
