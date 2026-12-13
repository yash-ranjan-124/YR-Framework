import { createApp, defineModule, route, type StandardSchema } from 'yrframework';

const users = defineModule({
  name: 'users',
  deps: [],
  create: async () => ({ service: { find: (id: number) => 'user-' + id } }),
});
const orders = defineModule({
  name: 'orders',
  deps: [users],
  create(deps) {
    const owner: string = deps.users.find(1);
    // @ts-expect-error misspelled/undeclared dependency
    deps.uesrs.find(1);
    // @ts-expect-error provider expects a number
    deps.users.find('1');
    return { service: { owner } };
  },
});
void createApp({ modules: [users, orders] });

declare const schema: StandardSchema<{ id: number }>;
route({
  method: 'POST',
  path: '/orders',
  schema,
  handle(ctx) {
    // @ts-expect-error validated id is a number
    ctx.body.id.toUpperCase();
    return ctx.body.id.toFixed(0);
  },
});
