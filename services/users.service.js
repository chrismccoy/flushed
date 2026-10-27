import { delegateMethods } from '../lib/delegate.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { assertNotEnvAdmin, isEnvAdmin } from '../domain/env-admin.js';
import { ADMIN, isAdmin, isRole } from '../domain/roles.js';
import { OWN_ACCOUNT } from '../domain/accounts.js';

const LAST_ADMIN = 'At least one admin must remain.';


export function createUsersService({ db, users, sessions, invites, queueService, envAdminEmail = null }) {
  const find = (id) => {
    const user = users.byId(id);
    if (!user) throw new NotFoundError('User not found');
    return user;
  };
  const assertManageable = (user) => assertNotEnvAdmin(envAdminEmail, user);
  const isEnabledAdmin = (user) => isAdmin(user) && !user.disabled;
  const guardLastAdmin = (user) => {
    if (isEnabledAdmin(user) && users.countActiveAdmins() <= 1) throw new ValidationError(LAST_ADMIN);
  };
  const removeTx = db.transaction((id) => {
    sessions.removeForUser(id);
    invites.revokePendingBy(id);
    users.remove(id);
  });
  const cutOffAccess = (id) => {
    sessions.removeForUser(id);
    queueService.dropForUser(id);
  };
  const assertNotSelf = (id, actorId, action) => {
    if (actorId !== null && actorId !== undefined && id === actorId) throw new ValidationError(OWN_ACCOUNT[action]);
  };

  return {
    ...delegateMethods(users, ['byId', 'all', 'stats']),
    isEnvAdmin: (user) => isEnvAdmin(envAdminEmail, user),
    assertManageable,
    disable(id, actorId) {
      assertNotSelf(id, actorId, 'disable');
      const user = find(id);
      assertManageable(user);
      guardLastAdmin(user);
      users.setDisabled(id, true);
      cutOffAccess(id);
    },
    enable(id) {
      assertManageable(find(id));
      users.setDisabled(id, false);
    },
    setRole(id, role, actorId) {
      if (!isRole(role)) throw new ValidationError('Choose a valid role.');
      assertNotSelf(id, actorId, 'role');
      const user = find(id);
      assertManageable(user);
      if (role !== ADMIN) guardLastAdmin(user);
      users.setRole(id, role);
    },
    remove(id, actorId) {
      assertNotSelf(id, actorId, 'remove');
      const user = find(id);
      assertManageable(user);
      guardLastAdmin(user);
      queueService.dropForUser(id);
      removeTx(id);
    },
  };
}
