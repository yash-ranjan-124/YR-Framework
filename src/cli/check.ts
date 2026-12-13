import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, relative, sep } from 'node:path';
import type { Graph } from '../dependencies/graph.js';
import { registry } from './templates.js';

export function check(graph: Graph, generated = true) {
  const names = Object.keys(graph);
  if (
    generated &&
    readFileSync('src/dependencies/index.ts', 'utf8').replaceAll('\r\n', '\n') !== registry(names)
  )
    throw new Error('Registry drift. Run yr sync.');
  for (const name of names) {
    for (const kind of ['controller', 'service', 'repository', 'module']) {
      readFileSync(`src/modules/${name}/${name}.${kind}.ts`);
    }
  }
  // Use the app's compiler so the CLI also works when installed outside the project.
  const require = createRequire(resolve('package.json'));
  // Earlier starters installed the classic compiler. Keep the same AST rules there.
  const classic = require('typescript');
  if (typeof classic.createSourceFile === 'function') {
    return inspectSources(
      names,
      (path) =>
        classic.createSourceFile(path, readFileSync(path, 'utf8'), classic.ScriptTarget.Latest, true),
      classic,
    );
  }
  if (classic.versionMajorMinor !== '7.0')
    throw new Error('Unsupported TypeScript API. Install typescript@7.0.2 for yr check.');
  const { API }: typeof import('typescript/unstable/sync') = require('typescript/unstable/sync');
  const ts: typeof import('typescript/unstable/ast') = require('typescript/unstable/ast');
  const api = new API();
  try {
    const config = resolve('tsconfig.json');
    using snapshot = api.updateSnapshot({ openProjects: [config] });
    const project = snapshot.getProject(config);
    if (!project) throw new Error('Unable to load tsconfig.json');
    inspectSources(names, (path) => project.program.getSourceFile(path), ts);
  } finally {
    api.close();
  }
}

function inspectSources(
  names: string[],
  getSourceFile: (file: string) => import('typescript/unstable/ast').SourceFile | undefined,
  ts: typeof import('typescript/unstable/ast'),
) {
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    const path = resolve('src', file);
    const unit = getSourceFile(path);
    if (!unit) throw new Error(`${file}: missing from tsconfig.json`);
    const [folder, owner] = file.split(sep);
    if (folder === 'modules' && !names.includes(owner!)) throw new Error(`Unregistered module: ${file}`);
    function fail(issue: string): never {
      throw new Error(`${file}: ${issue}`);
    }
    function inspect(node: import('typescript/unstable/ast').Node) {
      if (folder !== 'config') {
        const readsEnv =
          ((ts.isPropertyAccessExpression(node) && node.name.text === 'env') ||
            (ts.isElementAccessExpression(node) &&
              ts.isStringLiteral(node.argumentExpression) &&
              node.argumentExpression.text === 'env')) &&
          node.expression.getText(unit) === 'process';
        const destructures =
          ts.isVariableDeclaration(node) &&
          node.initializer?.getText(unit) === 'process' &&
          ts.isObjectBindingPattern(node.name) &&
          node.name.elements.some((el) => {
            const key = el.propertyName ?? el.name;
            return key && (ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'env';
          });
        if (readsEnv || destructures) fail('Read process.env in config');
      }
      const source =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && ['import', 'require'].includes(node.expression.getText(unit))
            ? node.arguments[0]
            : undefined;
      if (
        folder === 'modules' &&
        source &&
        (ts.isStringLiteral(source) || ts.isNoSubstitutionTemplateLiteral(source))
      ) {
        const spec = source.text;
        if (spec.startsWith('.')) {
          const target = relative(resolve('src'), resolve(path, '..', spec)).split(sep);
          if (target[0] === 'modules' && owner !== target[1])
            fail('Use graph and scope.get for other modules');
          if (!['modules', 'config', 'constants'].includes(target[0]!)) fail('Invalid layer import');
          const kind = file.split('.').at(-2);
          const other = spec.split('.').at(-2);
          if (
            (kind === 'controller' && other === 'repository') ||
            (kind === 'service' && other === 'controller') ||
            (kind === 'repository' && ['controller', 'service'].includes(other!)) ||
            (kind !== 'module' && other === 'module')
          )
            fail('Invalid layer import');
        }
      }
      node.forEachChild(inspect);
    }
    inspect(unit);
  }
}
