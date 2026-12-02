// Roles and what each may see. Pure: no database or framework imports.

export const ROLES = ['setter', 'closer', 'manager', 'exec'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  setter: 'Setter',
  closer: 'Closer',
  manager: 'Manager',
  exec: 'Top management',
};

/** The minimum a role check needs to know about a user. */
export type WithRoles = { roles: readonly string[] };

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Keep only valid roles, without duplicates, in the canonical order. */
export function normaliseRoles(values: readonly unknown[]): Role[] {
  return ROLES.filter((role) => values.includes(role));
}

/** True when the user holds at least one of the given roles. */
export function hasRole(user: WithRoles | null | undefined, ...roles: Role[]): boolean {
  if (!user) return false;
  return roles.some((role) => user.roles.includes(role));
}

export const isExec = (user: WithRoles | null | undefined) => hasRole(user, 'exec');
export const isManager = (user: WithRoles | null | undefined) => hasRole(user, 'manager');
/** Manager or top management. */
export const isLeader = (user: WithRoles | null | undefined) => hasRole(user, 'manager', 'exec');
/** Setter or closer. */
export const isRep = (user: WithRoles | null | undefined) => hasRole(user, 'setter', 'closer');

export function roleLabels(roles: readonly string[]): string {
  return normaliseRoles(roles)
    .map((role) => ROLE_LABELS[role])
    .join(', ');
}

const ALL: readonly Role[] = ROLES;

/**
 * Playbook chapters by role (ARCHITECTURE.md, access rules).
 * 00 and 12 for everyone; setter 03; closer 04 to 06; manager adds 01, 02, 07, 09, 10, 11;
 * chapter 08 (pay) is top management only, as is 13 (rollout), which no other role is granted.
 */
export const CHAPTER_ROLES: Record<string, readonly Role[]> = {
  '00': ALL,
  '01': ['manager', 'exec'],
  '02': ['manager', 'exec'],
  '03': ['setter', 'manager', 'exec'],
  '04': ['closer', 'manager', 'exec'],
  '05': ['closer', 'manager', 'exec'],
  '06': ['closer', 'manager', 'exec'],
  '07': ['manager', 'exec'],
  '08': ['exec'],
  '09': ['manager', 'exec'],
  '10': ['manager', 'exec'],
  '11': ['manager', 'exec'],
  '12': ALL,
  '13': ['exec'],
};

/** Two-digit chapter key: 3, '3', '03' and '03-leads-contact-book' all give '03'. Null when not a chapter. */
export function chapterKey(chapter: string | number): string | null {
  const text = String(chapter).trim();
  const match = /^(\d{1,2})(?:-.*)?$/.exec(text);
  if (!match) return null;
  return match[1].padStart(2, '0');
}

/** May this user open this playbook chapter? Unknown chapters are top management only. */
export function canSee(user: WithRoles | null | undefined, chapter: string | number): boolean {
  if (!user) return false;
  const key = chapterKey(chapter);
  if (!key) return false;
  const allowed = CHAPTER_ROLES[key] ?? ['exec'];
  return hasRole(user, ...allowed);
}

/** The chapter keys this user may open, in order. */
export function visibleChapters(user: WithRoles | null | undefined): string[] {
  return Object.keys(CHAPTER_ROLES)
    .sort()
    .filter((key) => canSee(user, key));
}
