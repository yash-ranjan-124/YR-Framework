# <img src="assets/yr.svg" alt="" width="32"> From a generated module to an application

[Guides](README.md) · [Users API](secure-users.md) · [Examples](../examples/README.md) · [API reference](api.md) · [Security](../SECURITY.md)

The generated layout has a single composition root in `src/app.ts`. `src/main.ts` handles listening and process signals. Environment reads belong in `src/config/`. Domain constants go in `src/constants/`. Each folder under `src/modules/` contains a controller, service, repository and a module factory.

## Add an explicit dependency

Start from the generated project in the README. Run `npx yr g module users` then `npx yr link orders users`. Running `npx yr graph` prints Mermaid. The arrow points from the consumer to the provider.

```mermaid
flowchart TD
  orders["Orders"] --> users["Users"]
  orders --> health["Health"]
```

The CLI updates `src/dependencies/graph.json` and regenerates `src/dependencies/index.ts`. Commit both. For hand-edited graph JSON run `npx yr sync`. The graph describes the allowed calls in one process. It does not monitor live network traffic.

In `orders.service.ts` define only the contracts the consumer needs.

```ts
import { Service } from 'yrframework';

interface Reader { read(): string | undefined }
interface Users { describe(): { module: string | undefined } }

export class OrdersService extends Service<Reader> {
  constructor(repository: Reader, private readonly users: Users) {
    super(repository);
  }
  describe() {
    return { module: this.repository.read(), source: this.users.describe().module };
  }
}
```

In `orders.module.ts` keep the generated imports, replace the factory and let the controller handle HTTP.

```ts
export const factory: Factory = (scope) => {
  const repository = new OrdersRepository(new Map([['name', 'orders']]));
  const service = new OrdersService(repository, scope.get('users'));
  return { service, controllers: [new OrdersController(service)] };
};
```

Run `npx yr build`, then `npm start`. The response at `/orders` now includes `"source":"users"`. An undeclared edge throws during resolution. A graph with a cycle fails before any factory runs. The generic type of `scope.get<T>` is a promise made by the caller. Write a contract test for each provider. Dynamic service shapes are not runtime validated.

## CLI reference

| Command | Effect |
| --- | --- |
| `yr new <name>` | Create a private strict TypeScript app and health test in a new directory |
| `yr g module <name>` | Create all four files, register a factory and add an empty edge list |
| `yr g controller orders history` | Generate a second controller, then wire it explicitly in the factory |
| `yr g service orders pricing` | Generate a service against a reader interface |
| `yr g repository orders archive` | Generate another repository |
| `yr link orders users` / `yr unlink orders users` | Change an allowed dependency after checking the resulting graph |
| `yr graph` / `yr graph --json` | Print Mermaid or JSON |
| `yr sync` / `yr check` | Rebuild the registry or check conventions without changing source |
| `yr build` / `yr test` / `yr coverage` | Run the project's npm scripts and propagate failure status |
| `yr --help` / `yr --version` | Show commands or the installed package version |

Use lowercase kebab-case names beginning with a letter. `generate` is the long spelling of `g`. Use npm for third-party dependency installation. Run the CLI in a trusted project because build and test execute project scripts.

## What the checks enforce

New projects pin TypeScript 7.0.2 because the AST API is unstable. The checker also supports the classic createSourceFile API on earlier projects. To migrate, install `typescript@7.0.2` and `@types/node` as dev dependencies, add `"types": ["node"]` to compilerOptions and include all checked src files in tsconfig.json.

The starter build checks for missing layers, registry drift, unregistered modules, direct `process.env` access outside config, direct relative imports across modules and forbidden layer imports. Cross-module runtime resolution is restricted to immediate graph edges. A transitive dependency remains private.

| Principle | Design rule | Review check |
| --- | --- | --- |
| Single responsibility | Controllers map transport, services implement business rules, repositories perform I/O | Can the service run without HTTP? |
| Open/closed | Swap implementations at the factory | Does adding a storage driver require edits to the router? |
| Liskov substitution | Keep behavior consistent across implementations | Run the same contract against the fake and real adapter |
| Interface segregation | Define a small consumer-owned interface | Does the consumer need every method it receives? |
| Dependency inversion | Inject ports through constructors | Can the service be tested using a plain object? |

Static checks cover conventional source imports. It also checks process.env destructuring, bracket notation and literal relative paths in import() or require(). Aliases, computed paths, barrel re-exports and behavior require code review. The graph is an architectural control for cooperating application code. It cannot isolate hostile code running inside the same Node process.

## Typed modules

For new code, register module definitions directly. Consumers get only their declared services. TypeScript infers names, methods and argument types from the provider, including async factories.

```ts
import { createApp, compileModules, defineModule, mermaid } from 'yrframework';

const users = defineModule({
  name: 'users',
  deps: [],
  create: () => ({ service: { name: (id: number) => 'user-' + id } })
});
const orders = defineModule({
  name: 'orders',
  deps: [users],
  create: ({ users }, { logger }) => {
    const service = { owner: (id: number) => users.name(id) };
    logger.info('orders ready');
    return { service };
  }
});

const modules = [orders, users];
const { graph } = compileModules(modules);
console.log(mermaid(graph));
const app = await createApp({ modules });
await app.close();
```

Register every provider exactly once. The framework checks provider identity and rejects missing, duplicate or cyclic definitions before calling factories. Avoid circular file imports because the JavaScript loader may fail before startup. Place composition in a central file to avoid cross-module imports. Typed definitions need no separate registry or manually maintained graph.

For CI, serialize the output of compileModules to a JSON file, for example with `writeFileSync('build-graph.json', JSON.stringify(graph))` from node:fs. Run `yr graph --file build-graph.json` for Mermaid or `yr graph --file build-graph.json --json` for JSON. The CLI reads data without executing application code. In a project following the four-layer layout, `yr check --file build-graph.json` checks the same boundaries without requiring a generated registry. Regenerate the snapshot before checking. The existing starter and link, unlink and sync commands continue to use the original JSON workflow.
