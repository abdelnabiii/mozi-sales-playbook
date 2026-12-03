# Sales system (app)

A Next.js web app that runs the sales playbook in `../playbook/`. The fixed decisions, data model, access rules and conventions are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); read that before changing anything.

Every module in the navigation is built: sign-in, invites and roles; leads, the setter queue and the closer list; the daily checklist and report; the manager tools and dashboards; hiring, training and the top-management calculators.

## Requirements

- Node.js 22.18 or later (the tests run TypeScript files directly with `node --test`).
- PostgreSQL 14 or later. Locally: `service postgresql start` if it is not running.
- Playwright installed globally, for the smoke script only.

## Run it locally

```bash
cd app
npm install
cp .env.example .env.local      # then set SESSION_SECRET to a long random string
npm run db:migrate              # create or update the tables
npm run db:seed                 # development users (local database only)
npm run dev                     # http://localhost:3000
```

Development users, all with the password `devpassword1`:

| Email | Roles |
| --- | --- |
| `exec@example.test` | top management |
| `manager@example.test` | manager |
| `setter@example.test` | setter |
| `closer@example.test` | closer |
| `both@example.test` | setter and closer |

The setter, the closer and the setter-closer report to the manager.

## Environment variables

| Name | Required | What it is |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. TLS is used automatically when the host is not `localhost` (Neon). |
| `SESSION_SECRET` | no | Optional. If set (16 characters or more), keys the hashes of session, invite and reset tokens. Adding or changing it signs everyone out and voids open links. |
| `SETUP_EMAIL` | first run only | The email address allowed to create the first top-management account at `/setup`. The page exists only while the users table is empty. |
| `APP_URL` | no | Public origin, for example `https://sales.example.com`. Used when building invite links and the intake URL. Without it the origin is taken from the request. |
| `RESEND_API_KEY` | no | Optional. An API key for [Resend](https://resend.com). Email is sent only when this and `EMAIL_FROM` are both set. |
| `EMAIL_FROM` | no | Optional. The sender, for example `Sales system <sales@your-domain.example>`. The domain must be verified with Resend. |

Email is optional. When both `RESEND_API_KEY` and `EMAIL_FROM` are set, an invite link, a password reset link and (when the manager asks) a bootcamp survey link are emailed to the person through the Resend HTTP API, using `fetch`; no email package is installed. The link is still shown on screen to copy, with a line saying whether the email was sent. When either variable is missing nothing is sent, and when a message fails the screen says "The email could not be sent, copy the link and send it yourself"; the action itself never fails because of email. Message bodies and links are never logged. Admin, Settings shows whether email is configured, as yes or no only.

`.env.local` is not committed. `.env.example` is.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server. |
| `npm run build` | Production build, including the type check. |
| `npm run start` | Serve the production build. |
| `npm test` | Tests for the logic in `src/lib` (`node --test`). All but one file need no database. `src/lib/test-leads.db.test.ts` checks the shared metric queries against the local test database (`TEST_DATABASE_URL`, default `salesapp_test` on localhost, migrated with the command below); it is skipped, saying why, when that database is not there. |
| `npm run db:migrate` | Apply pending files from `db/migrations/` in order, each in a transaction, recorded in `schema_migrations`. Works against any `DATABASE_URL`. |
| `npm run db:seed` | Insert the development users. Refuses to run when `NODE_ENV` is `production` or the database host is not `localhost`. |
| `npm run content:sync` | Copy `../playbook/NN-*.md` into `content/`. Run it after the playbook changes and commit the copies. |

To run a command against another database, set `DATABASE_URL` for that command:

```bash
DATABASE_URL=postgres://salesapp:salesapp@localhost:5432/salesapp_test npm run db:migrate
```

## Smoke tests

One Playwright script per stage, in `e2e/`. Each needs a migrated and freshly seeded development database and a running server. Every script changes seed data, so re-seed before each one; the server caches settings for ten seconds, so wait that long after a seed before starting a script.

```bash
npm run db:migrate
npm run build && PORT=3100 npm run start &
for script in stage1-foundation stage1-leads stage1-closer stage2-manager stage3-hiring stage4-gaps; do
  npm run db:seed && sleep 11 && BASE_URL=http://localhost:3100 node e2e/$script.mjs || break
done
```

`stage4-gaps.mjs` expects email not to be configured (no `RESEND_API_KEY`). The scripts create users, leads and applicants with addresses starting `e2e` at `example.test`. Each script removes them when it finishes, and the seed removes any that are left (`scripts/lib/e2e-cleanup.mjs`), so repeated runs do not pile up deactivated users.

## First production user

There is no public sign-up, and the seed script will not run against a hosted database. Create the first top-management user by hand, then invite everyone else from the app:

```bash
node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 12))" 'a-long-password'
psql "$DATABASE_URL" -c "insert into users (email, name, password_hash, roles) values ('you@example.com', 'Your Name', '<the hash>', '{exec}')"
```

## Layout

```
db/migrations/       plain SQL, applied in order; never edit an applied file, add a new one
scripts/             migrate.mjs, seed-dev.mjs, sync-content.mjs
content/             copies of the playbook chapters (committed)
src/lib/             db, auth, roles, settings, content, time, nav, plus one module per rule, each with its test
src/components/      shared UI: PageHeader, Table, Field, Button, Badge, Card, EmptyState, ScriptPanel ...
src/app/             routes: one folder per section in the navigation, plus /login, /invite, /reset, /apply and /api/intake
e2e/                 one Playwright smoke script per stage
```

## Adding a feature

1. **Route.** Add `src/app/<name>/page.tsx` as an async Server Component. `params` and `searchParams` are promises in this version of Next.js: `const { id } = await params`.
2. **Guard it.** The first line of every page and every Server Action is `const user = await requireUser()` or `await requireRole('manager', 'exec')` from `@/lib/auth`. `requireUser` sends a signed-out visitor to `/login`; `requireRole` shows the 403 page (with a real 403 status) to a signed-in user without one of the roles. Hiding a link is never the check. For a rule that depends on the record (a rep may see only their own lead), load the record, test it, and call `forbidden()` from `next/navigation`.
3. **Navigation.** The sections are listed once in `src/lib/nav.ts`, each with the roles that see it. To add a module, add an item there and build the route at its `href`: the link and the home page card then appear for those roles.
4. **Actions.** Put them in `actions.ts` beside the page with `'use server'` at the top. Check the role, validate with zod, then write with parameterised SQL through `query()` or `withTransaction()` from `@/lib/db`. Return an `ActionState` from `@/lib/action-state` (`invalid(parsed.error)` turns a zod error into per-field messages) and show it with `useActionState`, `<FormMessage>` and the `error` prop of `<Field>`. `src/app/admin/users/` is the pattern to copy.
5. **Playbook text.** Never retype it. Show a section beside a form with `<ScriptPanel chapter="03" heading="The booking script" values={{ 'REP NAME': user.name, BUYER: lead.name }} />`. `heading` is the text of a `## ` heading in the chapter (a `### ` heading also works).
6. **Settings.** Read numbers and the cadence with `getNumber('booking_max_days')`, `getCadence()`, `getTimezone()` from `@/lib/settings`; do not hard-code them.
7. **Dates.** Store UTC; show with `formatDateTime(value, await getTimezone())` from `@/lib/time`.
8. **Tests.** Pure logic goes in `src/lib/<name>.ts` with `src/lib/<name>.test.ts` beside it. So that `node --test` can load them without a bundler, files in `src/lib` import each other with a relative path ending in `.ts`, use `import type` for types, and avoid enums. Add a step to the stage's script in `e2e/`.

Ids come back from `pg` as JavaScript numbers. UI text uses British spelling and the plain labels setter, closer, manager and top management.
