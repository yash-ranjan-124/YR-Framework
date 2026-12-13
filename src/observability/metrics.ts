import { createServer } from 'node:http';

const bounds = [0.005, 0.025, 0.1, 0.25, 0.5, 1, 5, Infinity];
function sample() {
  return { count: 0, sum: 0, buckets: bounds.map(() => 0) };
}

export class Metrics {
  private readonly requests = new Map<string, ReturnType<typeof sample>>();
  private readonly gauges = new Map<string, number>();
  private active = 0;

  gauge(name: string, value: number): void {
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name) || !Number.isFinite(value))
      throw new Error('Invalid gauge');
    this.gauges.set(name, value);
  }

  /** Use registered templates. Raw URLs cause unbounded cardinality. */
  start(route: string) {
    const start = performance.now();
    this.active++;
    let ended = false;
    return (status: number, matchedRoute = route) => {
      if (ended) return;
      ended = true;
      this.active--;
      const escaped = matchedRoute
        .replaceAll('\\', '\\\\')
        .replaceAll('"', '\\"')
        .replaceAll('\n', '\\n');
      const key = `route="${escaped}",status="${status}"`;
      const data = this.requests.get(key) ?? sample();
      const seconds = (performance.now() - start) / 1000;
      data.count++;
      data.sum += seconds;
      bounds.forEach((bound, i) => {
        if (seconds <= bound) data.buckets[i]!++;
      });
      this.requests.set(key, data);
    };
  }

  render(): string {
    const lines = ['# TYPE yr_http_in_flight gauge', `yr_http_in_flight ${this.active}`];
    for (const [key, val] of this.gauges)
      lines.push(`# TYPE yr_app_${key} gauge`, `yr_app_${key} ${val}`);
    lines.push('# TYPE yr_http_requests_total counter');
    for (const [key, data] of this.requests) lines.push(`yr_http_requests_total{${key}} ${data.count}`);
    lines.push('# TYPE yr_http_duration_seconds histogram');
    for (const [key, data] of this.requests) {
      bounds.forEach((bound, i) =>
        lines.push(
          `yr_http_duration_seconds_bucket{${key},le="${bound === Infinity ? '+Inf' : bound}"} ${data.buckets[i]}`,
        ),
      );
      lines.push(
        `yr_http_duration_seconds_count{${key}} ${data.count}`,
        `yr_http_duration_seconds_sum{${key}} ${data.sum}`,
      );
    }
    return lines.join('\n') + '\n';
  }
}
/** Mount separately on a private interface, outside the public API. */
export function metricsServer(metrics: Metrics) {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(metrics.render());
  });
}
