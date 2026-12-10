import { UserRole } from 'src/database/schemas/enums';

export interface RoleActorLike {
  role?: UserRole | string | null;
  roles?: Array<UserRole | string> | null;
}

export function getEffectiveRoles(actor?: RoleActorLike | null): UserRole[] {
  if (!actor) {
    return [];
  }
  const validRoles = Array.isArray(actor.roles)
    ? (actor.roles.filter(Boolean) as UserRole[])
    : [];
  if (validRoles.length > 0) {
    return validRoles;
  }
  return actor.role ? [actor.role as UserRole] : [];
}

export function hasRole(actor: RoleActorLike | null | undefined, role: UserRole): boolean {
  return getEffectiveRoles(actor).includes(role);
}

export function isAdminActor(actor?: RoleActorLike | null): boolean {
  return hasRole(actor, UserRole.ADMIN);
}
