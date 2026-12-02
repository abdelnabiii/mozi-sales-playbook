// The one place that lists the app's sections. The navigation and the home page
// cards are both built from it. To switch a module on: add its route, then set
// `enabled: true` here. Hiding a link is never the access check; the page and
// its actions must still call requireRole().
import type { Role, WithRoles } from './roles.ts';
import { hasRole } from './roles.ts';

export type NavItem = {
  key: string;
  href: string;
  label: string;
  /** One line for the home page card. */
  description: string;
  roles: readonly Role[];
  /** False until the module's route exists. */
  enabled: boolean;
};

const EVERYONE: readonly Role[] = ['setter', 'closer', 'manager', 'exec'];

export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'home', href: '/', label: 'Home', description: 'Your starting point.', roles: EVERYONE, enabled: true },
  {
    key: 'leads',
    href: '/leads',
    label: 'Leads',
    description: 'Find a lead, see its history and add a new one.',
    roles: EVERYONE,
    enabled: true,
  },
  {
    key: 'setter',
    href: '/setter',
    label: 'Setter queue',
    description: 'Work new leads in cadence order, qualify them and book appointments.',
    roles: ['setter', 'manager', 'exec'],
    enabled: true,
  },
  {
    key: 'closer',
    href: '/closer',
    label: 'Closer list',
    description: 'Work the priority list: new appointments, follow-ups, then pipeline.',
    roles: ['closer', 'manager', 'exec'],
    enabled: true,
  },
  {
    key: 'daily',
    href: '/daily',
    label: 'Daily',
    description: 'The daily checklist and the end-of-day report.',
    roles: EVERYONE,
    enabled: true,
  },
  {
    key: 'playbook',
    href: '/playbook',
    label: 'Playbook',
    description: "The chapters for your role, with your team's details filled in.",
    roles: EVERYONE,
    enabled: true,
  },
  {
    key: 'team',
    href: '/team',
    label: 'Team',
    description: 'The dashboard, pipeline inspection, call review, one-to-ones, huddles and ramp gates for the people you manage.',
    roles: ['manager', 'exec'],
    enabled: true,
  },
  {
    key: 'leaderboard',
    href: '/leaderboard',
    label: 'Leaderboard',
    description: 'Closes by closer and sets that closed by setter, this week and this month.',
    roles: EVERYONE,
    enabled: true,
  },
  {
    key: 'company',
    href: '/company',
    label: 'Company',
    description: 'The whole funnel by month, targets and your own benchmarks.',
    roles: ['exec'],
    enabled: true,
  },
  {
    key: 'admin',
    href: '/admin',
    label: 'Admin',
    description: "Invite people, set roles and edit the team's settings.",
    roles: ['exec'],
    enabled: true,
  },
];

/** The enabled items this user's roles allow, in order. */
export function navFor(user: WithRoles | null | undefined): NavItem[] {
  if (!user) return [];
  return NAV_ITEMS.filter((item) => item.enabled && hasRole(user, ...item.roles));
}

/** Is this item the current section? `/` matches only itself; others match their sub-paths too. */
export function isActive(item: Pick<NavItem, 'href'>, pathname: string): boolean {
  if (item.href === '/') return pathname === '/';
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
