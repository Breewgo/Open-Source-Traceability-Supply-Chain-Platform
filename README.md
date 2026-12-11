<div align="center">

# Complete Traceability from Raw Resources to Product

A web application that provides complete traceability from raw resources to the final product, ensuring transparency and accountability in the supply chain. Provides Consumer, Employee, and Administrator unique dashboards to manage the whole process requiring no additional applications.

</div>

## Overview

Many farm companies utilize spreadsheets, clipboards, and other crude ways to manage their production cycle. As you scale up production managing raw resources, intermediary products, and final products can prove to be a nightmare. Manual entries can be prone to human error and other small issues that employees may waste a great deal of time fixing.

The project utilizes Next.js for the frontend and Supabase for the backend and database. We use Expo to get UI elements for mobile devices and both Next.js and Expo uses react. We will use a PWA (serwist worker) for Next.js to port these to mobile devices.

### Goals

The goal of this traceability system is to develop a web application that farm companies utilize to manage their production cycle from raw resources to the final project. As well as creating foolproof ways to check and finalize inputted data on the go to ensure that the data is accurate and up to date.

### Features

- [x] User Account Creation
- [ ] Employee Login and Password Reset
- [ ] Friendly UI for Administrator to Create Traceability
- [ ] Role-Based Data Access
- [ ] View and Search for Users
- [x] Local Cache
- [x] Offline Scanning and Syncing
- [x] Item Registration and QR Generation
- [ ] Linking of Items
- [x] Customer Trace Lookup

- [ ] Status Page for Administrators
- [ ] Employee Help Button
- [ ] Product Timeline Lookup
- [ ] Data Export

- [ ] Product Issue Report
- [ ] Administrator Product Form Viewer

### Software Stack / Technologies Used

- Language: JavaScript/TypeScript
- Framework: React 19, Next.js 16 (App Router), TypeScript
- Styling: Tailwind CSS 4
- Database: PostgreSQL (vis Supabase)
- Backend/Authentication: Supabase
- Local Storage: IndexedDB
- Service Worker: Serwist
- Map Data: OpenStreetMap
- Routing: OSRM
- Map Rendering: Leaflet
- Geocoding: Nominatim

## Quickstart

Prerequisites: Node 22+ and, from Sprint 1's backend PR on, a free Supabase project.
The app lives in `traceability-system/`; run every `npm` command from there.

```bash
git clone https://github.com/cse120-ucm/F26-CSE-407.git
cd F26-CSE-407/traceability-system
npm ci
cp .env.example .env.local   # then paste your Supabase project URL and anon key
```

Set up the database once, in the Supabase dashboard:

1. **SQL Editor** → run `traceability-system/supabase/schema.sql`.
2. **Authentication → Users → Add user** (tick *Auto Confirm User*):
   `admin@test.com` and `employee@test.com`, with any passwords.
3. **SQL Editor** → run `traceability-system/supabase/seed.sql` (company, profiles, item types, one test Bin).
4. Optional: run `supabase/verify_scans.sql` to check the scans table and public trace function (it rolls back).

Print a test QR code for the seeded Bin (`00000000-0000-0000-0000-0000000b1001`):

```bash
npm run qr -- http://<your-laptop-LAN-IP>:3000   # or your deployed URL; writes qr-<id>.svg
```

Then:

```bash
npm run dev        # http://localhost:3000
```

`NEXT_PUBLIC_*` values are built into the browser code, so set them before `npm run build`
(on Vercel: Project → Settings → Environment Variables).

### Deployment notes for existing databases

Before deploying an app version with Trace Data’s **Edit** and **Delete** actions, follow
these steps in the existing project’s Supabase **SQL Editor**.

1. If **Offline link sync** is missing, apply that section first.
2. If **Trace Instance Deletion** is missing, run that complete section of
   [`schema.sql`](traceability-system/supabase/schema.sql) once, including `begin` and `commit`.
3. Run the complete **Trace Instance Editing** section, including `begin` and `commit`.

The migration installs the delete operation and reserves deleted trace IDs so delayed
offline uploads cannot recreate those traces. Keep the `deleted_trace_instances` table
and the insert trigger in place if you roll back the application.
Keep the editing functions in place on an app rollback. They recognize a device's
original submission after an admin corrects the trace. The editing migration uses the
existing tables and columns.

For the **Address** field type, run the complete **Address fields** section of
`schema.sql` before deploying. It extends the allowed field types. For an existing
Truck type, add an Address field and fill it in on the Truck records you use for new
shipments. Previously recorded stops keep their saved names and coordinates.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |
| `npm run lint` | ESLint, warnings fail |
| `npm run typecheck` | Generates Next.js route types, then `tsc --noEmit` |
| `npm test` | Jest unit, component and database tests |
| `npm run test:ci` | Tests with coverage; fails if a new file drops below 70% |
| `npm run test:concurrency` | Link concurrency checks using PostgreSQL 18.6; requires Docker |
| `npm run qr -- <app-url>` | Printable QR code for the seeded test Bin |

Database tests run the real `supabase/schema.sql` and `seed.sql` in PGlite (Postgres compiled to
WebAssembly) with a small shim for Supabase's `auth` schema and roles, so RLS rules are tested in CI
without Docker or a Supabase project.

## Pages

| Route | Who | What |
|---|---|---|
| `/` | everyone | Sends you to login or your role's home |
| `/login` | everyone | Email/password login; admins go to `/admin`, employees to `/employee` |
| `/employee` | signed-in users | Pick a trace type, scan one parent and many children, then review and submit the batch. History shows pending batches and errors; Settings has sync status and logout |
| `/items/new` | signed-in users | Register an item by picking a type and filling in its fields. Admins can also print QR labels |
| `/admin` | admin | Manager dashboard. Sidebar sections: **Trace Data** (trace types and linking events, live updates, CSV export and child QR labels), **Object Data** (item types and their registered items), **Reports**, **Users** (the team). `?section=trace\|objects\|reports\|users` opens a section; the account menu has Settings and Log out, and the sidebar opens the field app |
| `/admin/scans` | admin | Redirects to **Trace Data** on the dashboard. Use a record's three-dot menu to view details or confirm deletion. |
| `/admin/item-types` | admin | Redirects to **Object Records** on the dashboard. **Add Object**, **Edit Object**, **Delete Object**, and **Create Instance** open centered dialogs. The form builder includes a live registration preview, and newly registered objects display a printable QR label in the dialog. |
| `/admin/team` | admin | Redirects to **Users** on the dashboard: the team list and **Invite someone** (name, email, role). Supabase emails them a link to set their password. People who haven't accepted show **Pending**, with **Resend** and **Cancel invite**; others can be **Removed** (after a confirm) |
| `/set-password` | invited / resetting | Where invite and reset emails land: choose a password, then open the app (only works from a fresh email link) |
| `/forgot-password` | anyone | Sends a password reset link (same answer whether or not the email has an account) |
| `/trace/[itemId]` | anyone, no login | Consumer page the QR code opens: the item, its public details and every scan |

## Configure Object Records columns

In Admin → Object Records, choose any object type and open **Columns**. The table starts
with the type's name field or its first configured fields, plus the creation time. You can
show the short ID, UUID, or any other configured field. Column choices are saved in the
browser for each account and object type.

The three-dot menu on each row lets you edit the instance or confirm deletion.
Instances used by a trace record are protected from deletion.

To add names to an existing Bin type, use **Edit Object** to add a text field called
**Bin Name**. Use **Edit** in each instance's three-dot menu to enter its name. The same
workflow works for other object types with a **Name** or type-specific name field. The
demo Bin already has a sample name.

## Choose fields for QR labels

Select rows in **Object Records** or **Trace Data** and click **Print QR**. You can also
choose **Print label** after registering an object as an admin. Check the fields you want
printed below the code, then click **Print**. The short ID and UUID are optional. Leaving
all fields unchecked prints just the QR code. Each code still opens the object's trace page.

## Try batch linking

1. In Admin → Trace Data, create a trace type such as Harvesting (Field → Bin).
2. In Admin → Object Records, register a Field and several Bins and print their QR labels.
3. In the employee QR tab, choose that trace type, scan the parent, then scan the children.
4. Press **Proceed**, review the batch and confirm **Submit**. The link appears in Admin Trace Data.

## Offline linking

Drafts and submitted batches are saved in IndexedDB, scoped to the user and company.
The Summary stays above the batch table. Duplicate scans are ignored; unknown offline codes
are marked **Awaiting verification** until the server checks them. Reconnect, app startup,
the 30-second timer, or submission triggers sync. Retries preserve the batch ID and time.
Rejected batches stay in History with the error and a retry action.

## Item linking backend

The backend supports linking parent and child items, saving locations, and reading
item link history through `src/lib/links.ts`. Admin Dashboard → Trace Data lets admins
add/remove named traces and create instances from registered parent and child items,
with optional locations and notes. Search, export CSV, view details, and print child QR labels there.

To correct a record, open its three-dot menu and choose **Edit**. The form shows the
current **Parent Item**, **Linked Items**, location, and notes. Search and check a
registered item to add it, or uncheck an item to remove it. **Save changes** keeps the
same trace ID, original recorder, and event time.

To delete an instance, open its three-dot menu, choose **Delete**, and confirm. This
permanently removes that trace and the relationships it recorded. After the last
instance is deleted, use **Remove Trace** to remove the trace type.

A child can have a Field and a Truck, but two different Trucks return an
"already linked" error identifying the existing truck. Assignment checks use the
remaining trace records after a deletion.

For an existing database, run the complete **Item linking (System Design 3.1A)**
section in `supabase/schema.sql` once, including `begin` and `commit`. Fresh database
setups already include it.
If the link tables already exist, rerun only the `create_link` function definition to apply this update.

For named traces, run the **Admin Trace Data** section once after Item linking.
It adds trace definitions and an optional type on each link. Existing links stay
uncategorized, and traces with instances cannot be removed.

Device linking batches also need the **Offline link sync** section. It checks
the user and company that captured a queued batch before saving it.

For the trace deletion upgrade, see the [deployment notes](#deployment-notes-for-existing-databases).

## Progressive Web App (PWA)

The application uses Serwist (@serwist/turbopack) to provide PWA functionality.
`src/app/manifest.ts` defines application name, icons, theme color, and standalone display mode.
`src/app/sw.ts` handles resource caching with Serwist's defaultCache, and this service worker is registered through SerwistProvider in `src/app/layout.tsx`.
`src/app/~offline/page.tsx` is an offline page that is displayed by the service worker when there is no internet connection.

To test the PWA with Cloudflare:
1. Install Cloudflare at `https://developers.cloudflare.com/tunnel/downloads/`.
2. In the project directory, go into the traceability-system directory with `cd traceability-system`.
3. Run the program with `npm run start`.
4. In a seperate terminal (ex. with PowerShell), run `cloudflared tunnel --url http://localhost:3000` and a link will be generated.

## Scanning on a phone

The camera (`expo-camera` on react-native-web) needs a secure page: HTTPS, or `localhost` on the same
machine. Over plain `http://<laptop-ip>:3000`, use **Enter bin ID manually**. To test on a phone, deploy
(e.g. Vercel) or run `npx next dev --experimental-https -H 0.0.0.0`, and add your laptop's IP to
`allowedDevOrigins` in `next.config.ts`. On the laptop itself, always use `http://localhost:3000`.

## Security (Row Level Security)

- Users only see rows that belong to their own company.
- Only admins can create or edit item types and field definitions.
- Employees can create items. Only the item's creator or an admin can edit it.
- Scans are append-only: you can record only your own scans of your company's items; nobody can edit or delete them.
- Anonymous visitors can't read any table. The consumer page calls `trace_item(id)`, which returns only
  fields marked *public*, the company name and scan times.

## Accounts: invites and password reset

Accounts are invite-only: an admin adds people under **Users** on the manager dashboard (`/admin?section=users`);
nobody can sign up on their own.
The invite goes through `/api/invites`, a server route that uses the service key, checks the caller is an
admin, creates the person's account and profile in the admin's company, and sends Supabase's invite email.
Invite and reset emails open `/set-password`.

**Removing someone** (`DELETE /api/team/<id>`) blocks their sign-in in Supabase Auth and sets
`profiles.removed_at`. Every RLS policy goes through `my_company_id()` and `is_admin()`, which ignore removed
people, so they lose all access at once, even on a phone that's still signed in. Nothing is deleted: their past
scans still show who made them. Inviting the same email again brings them back with their old password.

One-time setup in the Supabase dashboard:
1. **Email (SMTP).** Supabase's built-in email sends only 2 emails an hour. Under Authentication → Emails →
   SMTP Settings, add your own provider (e.g. Gmail: `smtp.gmail.com`, port 587, your Gmail address, and an
   app password from Google Account → Security → App passwords; needs 2-Step Verification).
2. **Sign-ups off.** Authentication → Sign In / Providers → turn off **Allow new users to sign up**.
3. **Redirect URLs.** Authentication → URL Configuration: set Site URL to the app's address and add
   `http://localhost:3000/set-password` (and the deployed `https://…/set-password`) to Redirect URLs.
   Once deployed, set `NEXT_PUBLIC_SITE_URL` to that address so every email links there, even when an admin
   uses the app from another address (like the laptop's network IP).
4. **Service key.** Project Settings → API Keys → copy the `service_role` (secret) key into `.env.local` as
   `SUPABASE_SERVICE_ROLE_KEY` (and into Vercel's environment variables). Never commit it or give it a
   `NEXT_PUBLIC_` prefix.
5. Run the "Account invites" section of `supabase/schema.sql` in the SQL Editor. It adds `profiles.email`,
   which only admins can see (through `team_members()`), the Pending status, and `profiles.removed_at`.
   It's safe to run again.

## Offline login

The Supabase session is saved in localStorage and the profile (role and company) is cached too.
After one online login, reopening the app with no signal still signs you in.

## Traceability route

1. In **Object Data**, edit the **Truck** object type. Add a field, choose **Address**
   as its type, and give it a label such as **Drop-off**. The route finds the field by
   type, so any label works.
2. Register or edit a Truck item and fill in its address. The optional stop name
   appears on the consumer page. Alternatively, the app uses the city and region
   when available, or the field label.
3. Select a Route item in **Shipping route**, then scan the Truck QR. One populated
   Address is selected automatically. For multiple addresses, choose the one for
   this stop.
4. Scan the items at the stop and finalize the shipment. The public Route page
   shows synced stops using the names, times, and coordinates recorded at scan time.

## Consumer page

Upon scanning the QR code of a unique item ID, the consumer is taken to a page with the traceability route and a description of what happened at each step of the process.
The consumer is able to see and access multiple features which include the following:
1. The consumer is able to view and interact with a map with stops labeled in the order that they traveled and a route that is drawn between each stop. These labels can be clicked on to give the locations name and a time stamp of when the truck arrived at it's location.
2. The consumer can see of a list with a short description of what process happened at each location(To be implemented in a future PR). Within this list includes a timestamp of when said processes ocurred.

## Structure

### Repository Layout

| Folder | What's in it |
|---|---|
| `traceability-system/src/app/` | Routes (App Router): `admin/`, `employee/`, `items/new/`, `login/`, `trace/[itemId]/` |
| `traceability-system/src/components/` | Shared UI (`ui.tsx`, `ButtonMobile.tsx`, `MobileCard.tsx`) and screens |
| `traceability-system/src/lib/` | Supabase client, session, scan queue and sync, trace data (no UI) |
| `traceability-system/lib/` | `database.js`: the IndexedDB store on the device |
| `traceability-system/supabase/` | `schema.sql` (tables, RLS, functions), `seed.sql`, `verify_scans.sql` |
| `traceability-system/scripts/` | Dev tools, e.g. `make-test-qr.mjs` |
| `traceability-system/__tests__/` | Jest tests; `helpers/` has fakes and the PGlite database |
| `.github/workflows/` | CI, PR-title check and release automation |

### Definition of Passing
A pull request is ready to merge when:
- It links and closes at least one Sprint issue (`Closes #<n>` in the description)
- `npm run lint` and `npm run typecheck` pass with no errors
- `npm run build` completes successfully
- All tests pass (`npm test`)
- New features include tests, keeping coverage at or above 70% (enforced per file in `jest.config.mjs`)
- At least two teammates have reviewed and approved it
- No secrets or credentials are committed

## Coding & Collaboration Conventions

- Use semantic commit messages (see `CONTRIBUTING.md` for full details).
- Open an Issue for every distinct unit of work (lab task, feature, bug, refactor, research).
- Create branches from `main` named after the Issue: `<type>/short-kebab` (e.g., `feat/scheduler-phase1`).
- Commit changes incrementally with semantic commit messages.
- Open a Pull Request early (draft) and link the Issue.
- Request peer review (if required) before merging.
- Squash merge or rebase to keep `main` linear (unless told otherwise).
- Use PascalCase for components (TreeDashboard.tsx).
- Use camelCase for variables and functions (getTreeData).
- Use UPPER_SNAKE_CASE for constants (MAX_RETRIES).
- Use functional React components instead of class components.
- Keep components small, reusable, and focused.
- Use React hooks for state management.
- Use Linters for code quality and formatting.
- Separate database logic from UI components.
- Handle loading, errors, and offline states.
- Never commit API secrets or sensitive credentials.

### Pull requests, CI and releases

- Branch from `main`, open a PR, get **two approving reviews**, then **squash-merge**.
- PR titles must be [Conventional Commits](https://www.conventionalcommits.org/) (`feat(scan): ...`, `fix: ...`, `ci: ...`).
  The squash commit uses the PR title, and release-please reads it.
- Every feature PR adds or updates tests.

GitHub Actions, all on runner `arc-runner-cse120`:

- **CI** (`ci.yml`): lint + type check, Jest with the 70% coverage gate, `next build`, and a gitleaks scan of the full git history.
- **PR title** (`pr-title.yml`): rejects non-Conventional-Commit titles.
- **Release** (`release.yml`): release-please keeps a release PR open on `main`; merging it bumps
  `traceability-system/package.json`, writes `CHANGELOG.md`, tags `vX.Y.Z` and publishes a GitHub Release.

One-time repo settings: *Settings → Actions → General → Workflow permissions*: **Read and write**, and tick
**Allow GitHub Actions to create and approve pull requests**. *Settings → General → Pull Requests*: allow
**squash merging**. If branch protection requires status checks, add a fine-grained PAT
(contents + pull requests: read/write) as the `RELEASE_PLEASE_TOKEN` secret so the release PR gets CI runs.
The build downloads the Geist font from Google Fonts, so the runner needs internet access.
