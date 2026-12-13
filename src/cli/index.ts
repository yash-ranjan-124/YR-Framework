#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkName, mermaid, order, type Graph } from '../dependencies/graph.js';
import { component, framework, json, registry, starter } from './templates.js';
import { check } from './check.js';

const help = `yr ${framework.version}
  yr new <project>
  yr generate module <name>
  yr generate <controller|service|repository> <module> <name>
  yr link <consumer> <provider> | yr unlink <consumer> <provider>
  yr graph [--json] [--file graph.json] | yr sync | yr check [--file graph.json]
  yr build | yr test | yr coverage`;
const graphPath = 'src/dependencies/graph.json';
const kinds = ['controller', 'service', 'repository'];
function write(file: string, source: string, overwrite = false) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source, { flag: overwrite ? 'w' : 'wx' });
}
function sync(root: string, graph: Graph) {
  order(graph);
  write(join(root, graphPath), json(graph), true);
  write(join(root, 'src/dependencies/index.ts'), registry(Object.keys(graph)), true);
}
function addModule(root: string, name: string, graph: Graph) {
  checkName(name);
  const dir = join(root, 'src/modules', name);
  if (Object.hasOwn(graph, name) || existsSync(dir)) throw new Error('Module already exists');
  for (const kind of [...kinds, 'module'])
    write(join(dir, `${name}.${kind}.ts`), component(kind, name, name));
  sync(root, { ...graph, [name]: [] });
}

function main([action, ...args]: string[]) {
  if (!action || action === '--help' || action === 'help') return console.log(help);
  if (action === '--version') return console.log(framework.version);
  const [first, second, third] = args;
  if (action === 'new' && first && args.length === 1) {
    checkName(first);
    mkdirSync(first);
    for (const [file, source] of Object.entries(starter(first))) write(join(first, file), source);
    addModule(first, 'health', {});
    return console.log(`cd ${first} && npm install && npm test && npm start`);
  }
  if (['test', 'build', 'coverage'].includes(action) && !args.length) {
    const npm = process.env.npm_execpath;
    const result =
      npm && npm.endsWith('npm-cli.js')
        ? spawnSync(process.execPath, [npm, 'run', action], { stdio: 'inherit' })
        : spawnSync('npm', ['run', action], { stdio: 'inherit', shell: process.platform === 'win32' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }
  const custom = (action === 'graph' || action === 'check') && args.includes('--file');
  const source = custom ? args[args.indexOf('--file') + 1] : graphPath;
  if (!source || !existsSync(source)) throw new Error('Run from a YR project root. See yr --help.');
  const graph: Record<string, string[]> = JSON.parse(readFileSync(source, 'utf8'));
  order(graph);
  if (action === 'graph') return console.log(args.includes('--json') ? json(graph) : mermaid(graph));
  if (action === 'check') return check(graph, !custom);
  if (action === 'sync') return sync('.', graph);
  if (['link', 'unlink'].includes(action) && first && second && args.length === 2) {
    if (!Object.hasOwn(graph, first) || !Object.hasOwn(graph, second)) throw new Error('Unknown module');
    graph[first] = graph[first]!.filter((n) => n !== second);
    if (action === 'link') graph[first].push(second);
    return sync('.', graph);
  }
  if ((action === 'generate' || action === 'g') && first && second) {
    if (first === 'module' && args.length === 2) return addModule('.', second, graph);
    if (kinds.includes(first) && third && args.length === 3) {
      if (!Object.hasOwn(graph, second)) throw new Error('Unknown module');
      checkName(third);
      write(`src/modules/${second}/${third}.${first}.ts`, component(first, second, third));
      return console.log(`Register the new component in ${second}.module.ts`);
    }
  }
  throw new Error(help);
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'CLI error');
  process.exitCode = 1;
}
