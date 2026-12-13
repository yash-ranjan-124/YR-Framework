import { Service } from 'yrframework';
import type { UsersRepository } from './users.repository.js';

export class UsersService extends Service<Pick<UsersRepository, 'find'>> {
  async profile(actorId: string, requestedId: string) {
    // Permission to read your own profile never grants access to a different account.
    if (actorId !== requestedId) return;
    return this.repository.find(requestedId);
  }
}
