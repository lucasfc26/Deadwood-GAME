import { ABILITIES_BY_ID, ROLES, ROLES_BY_ID, TOWN_EVENTS_BY_ID } from '@deadwood/game-data';
import { ROLE_IDS, type AbilityDef, type RoleDef, type RoleId, type TownEventId } from '@deadwood/shared';

/** Read access to the shared catalogue, so screens do not each reach into game-data. */
export const roleDef = (id: RoleId): RoleDef => ROLES_BY_ID[id];
export const abilityDef = (id: string): AbilityDef | undefined => ABILITIES_BY_ID.get(id);
export const allRoles = (): readonly RoleDef[] => ROLES;
export const eventIcon = (id: TownEventId): string => TOWN_EVENTS_BY_ID.get(id)?.icon ?? 'bell';
/** Roles are drawn with their own emblem rather than the simpler ability icon named in the data. */
export const roleIcon = (id: RoleId): string => id;
export const isRoleId = (v: string): v is RoleId => (ROLE_IDS as readonly string[]).includes(v);
/** 'item.sole.3' -> 'sole', 'item.lantern' -> 'lantern'. */
export const itemIcon = (itemKey: string): string => itemKey.split('.')[1] ?? 'satchel';
