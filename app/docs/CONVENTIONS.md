# Conventions for adding features

Written after the foundation was built. Read with ARCHITECTURE.md.

- Next 16: `params`, `searchParams`, `cookies()` and `headers()` are async only. No middleware/proxy is used; auth is checked in each page and action. `forbidden()` from `next/navigation` gives a real 403 (enabled by `experimental.authInterrupts`); it cannot be called in the root layout.
- Add a route: `src/app/<name>/page.tsx` as an async Server Component, typed `{ params: Promise<{ id: string }> }` with `await params`.
- Guard it: the first line of every page and every action is `const user = await requireUser()` or `await requireRole('manager', 'exec')` from `@/lib/auth`. For per-record rules, load the record and call `forbidden()`. `user` is `{ id, email, name, roles, managerId }`. Helpers `hasRole`, `isRep`, `isLeader`, `isExec`, `canSee(user, chapter)` are in `@/lib/roles`.
- Nav: `src/lib/nav.ts` lists `/leads`, `/setter`, `/closer`, `/daily`, `/team` with `enabled: false`. Build the route at that `href` and set `enabled: true`; the nav link and home card then appear for the listed roles. Admin sub-pages go in `TABS` in `src/app/admin/AdminTabs.tsx`.
- Actions: `actions.ts` beside the page with `'use server'`: role check, zod, then SQL. Return `ActionState` from `@/lib/action-state` (`invalid(parsed.error)`, `fail(message, errors)`). Render with `useActionState`, `<FormMessage state>`, `<Field error>` and `<SubmitButton>`. Copy the pattern in `src/app/admin/users/`.
- Database: `query`, `queryOne` and `withTransaction(client => ...)` from `@/lib/db`. `bigint` ids come back as JS numbers. Never edit an applied migration; add `003_...sql` and so on.
- ScriptPanel: `<ScriptPanel chapter="03" heading="The booking script" values={{ 'REP NAME': user.name, BUYER: lead.name }} open />`. `heading` is the text of a `## ` or `### ` heading, case-insensitive. It renders nothing if the user cannot see that chapter; pass `enforceChapterAccess={false}` to show a single section from a chapter outside the user's list, but never for chapters 07 or 08.
- Content: `getChapter(num, extra?)`, `getSection(num, heading, extra?)`, `listChapters()`, `renderMarkdown(md, values)` from `@/lib/content`. Placeholder spans are `ph-set`, `ph-unset` and `ph-open`.
- Settings: `getCadence()` returns `{ callsPerDay, textOnOptIn, emailDays, textDays, totalCalls, days }`. Also `getNumber('booking_max_days' | 'conversation_min_seconds' | 'pipeline_days')`, `getTimezone()`, `placeholders()`, `setSettings({...})`, `getIntakeToken()`. The intake URL shown in settings is `{origin}/api/intake?token=...` (`INTAKE_PATH` in `settings.ts`).
- Time: `formatDate`, `formatTime`, `formatDateTime(value, zone)` and `dayKey(value, zone)` from `@/lib/time`.
- Imports inside `src/lib` use relative paths ending in `.ts` and `import type`, with no enums, so `node --test` can load them without a bundler. Code outside `src/lib` uses `@/lib/...`.
- CSS: one file, `src/app/globals.css`. Reuse `.form`, `.form-grid`, `.stack`, `.row`, `.section-title`, `.cell-actions`, `.muted`.
- E2E: use labels that are unique on the page. Scripts take `BASE_URL` and assume a migrated, seeded dev database and a running server. Seed users: exec@, manager@, setter@, closer@, both@example.test, password `devpassword1`.
- Extend `scripts/seed-dev.mjs` when a module needs sample data.
