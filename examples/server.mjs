import { createApp, loadConfig, Controller, Service, Repository } from 'yrframework';

class UsersRepository extends Repository {
  find(id) {
    return this.db.get(id);
  }
}
class UsersService extends Service {
  name(id) {
    return this.repository.find(id) ?? 'guest';
  }
}
class HelloController extends Controller {
  routes() {
    return [
      {
        method: 'GET',
        path: '/hello/:id',
        handle: ({ params }) => ({ hello: this.service.name(params.id) }),
      },
    ];
  }
}

const app = await createApp({
  config: loadConfig(),
  graph: { hello: ['users'], users: [] },
  modules: {
    users: () => ({ service: new UsersService(new UsersRepository(new Map([['1', 'Yash']]))) }),
    hello: ({ get }) => {
      const users = get('users');
      return {
        service: { greeting: (id) => users.name(id) },
        controllers: [new HelloController(users)],
      };
    },
  },
});
const port = await app.listen();
app.logger.info('listening', { port });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close());
