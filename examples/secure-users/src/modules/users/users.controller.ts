import { Controller, HttpError, reply, type Route } from 'yrframework';
import { readProfile } from '../../constants/index.js';
import type { UsersService } from './users.service.js';

export class UsersController extends Controller<UsersService> {
  routes(): Route[] {
    return [
      {
        method: 'GET',
        path: '/users/:id',
        policy: readProfile,
        handle: async ({ user, params }) => {
          if (!user) throw new HttpError(401, 'Authentication required');
          const id = params.id;
          if (!id || !/^[1-9]\d{0,8}$/.test(id)) throw new HttpError(400, 'Invalid user ID');
          const result = await this.service.profile(user.id, id);
          if (!result) throw new HttpError(404, 'Profile not found');
          return reply({ headers: { 'X-Cache': result.cache }, body: result.profile });
        },
      },
    ];
  }
}
