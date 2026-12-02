// Who may open a rep's page and who may act on it. Pure.
import { hasRole } from './roles.ts';

export type RepRef = { id: number; manager_id: number | null };
type Viewer = { id: number; roles: readonly string[] };

/** A manager manages the reps whose manager_id is them; top management manages everyone. */
export function canManageRep(user: Viewer | null | undefined, rep: RepRef | null | undefined): boolean {
  if (!user || !rep) return false;
  if (hasRole(user, 'exec')) return true;
  return hasRole(user, 'manager') && rep.manager_id === user.id;
}

/** A rep may read their own records; nobody else's. */
export function canViewRep(user: Viewer | null | undefined, rep: RepRef | null | undefined): boolean {
  if (!user || !rep) return false;
  return rep.id === user.id || canManageRep(user, rep);
}
