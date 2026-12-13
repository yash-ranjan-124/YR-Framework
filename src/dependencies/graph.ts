import { MODULE_NAME } from '../constants/index.js';

export type Graph = Readonly<Record<string, readonly string[]>>;

export function checkName(name: string): void {
  if (!MODULE_NAME.test(name) || name === 'constructor') throw new Error(`Invalid module name: ${name}`);
}

/** Topological order. Reject invalid graphs before invoking any user factory. */
export function order(graph: Graph): string[] {
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) throw new Error('Invalid graph');
  const done = new Set<string>();
  const path = new Set<string>();
  function visit(name: string) {
    if (done.has(name)) return;
    if (path.has(name)) throw new Error(`Dependency cycle: ${[...path, name].join(' -> ')}`);
    checkName(name);
    const deps = graph[name];
    if (!Object.hasOwn(graph, name)) throw new Error(`Unknown module: ${name}`);
    if (
      !Array.isArray(deps) ||
      deps.some((d) => typeof d !== 'string') ||
      new Set(deps).size !== deps.length
    )
      throw new Error(`Invalid dependencies: ${name}`);
    path.add(name);
    for (const dep of deps) visit(dep);
    path.delete(name);
    done.add(name);
  }
  for (const name of Object.keys(graph)) visit(name);
  return [...done];
}

export function mermaid(graph: Graph): string {
  const lines = ['flowchart TD'];
  for (const name of order(graph)) {
    lines.push(`  m_${name}["${name}"]`);
    for (const dep of graph[name]!) lines.push(`  m_${name} --> m_${dep}`);
  }
  return lines.join('\n');
}
