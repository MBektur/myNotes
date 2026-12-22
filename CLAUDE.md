# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Personal notes / kanban / calendar / weekly-schedule app. Uyghur-first (RTL), also English and Turkish. Setup, Supabase, push and deployment steps are in [README.md](README.md), which is mirrored in `README.tr.md` and `README.ug.md` (update all three together).

## Commands

```bash
npm run dev      # dev server at http://localhost:3000
npm run build    # production build
npm run lint     # eslint (flat config)
node --test lib/*.test.ts lib/mcp/*.test.ts lib/server/*.test.ts supabase/functions/send-reminders/*.test.ts   # all tests (Node 22.18+ / 23.6+)
node --test supabase/functions/send-reminders/occurrence.test.ts      # single file; --test-name-pattern="..." for one test
```

Tests cover the reminder dates, MCP logic and safe fetching; the front end has no test runner. `node --test` can't resolve `@/`, so runtime imports in tested files must be relative with `.ts` extensions.

Don't run `tsc` and `next build` at the same time: they share generated types in `.next/`, and `tsc` fails spuriously.

## Stack gotchas

- Next.js 16 App Router (`app/` at repo root, no `src/`). **It has breaking changes versus common training data**: read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code. The [AGENTS.md](AGENTS.md) block is auto-written by `next dev`; leave it in place.
- [next.config.ts](next.config.ts) enables `cacheComponents` and `partialPrefetching`, which change caching/rendering semantics. Check the docs before adding data fetching or dynamic APIs.
- Tailwind v4 runs through a `turbopack.rules` loader, not PostCSS. Styles are in `app/globals.css`.
- shadcn/ui components here are built on **Base UI**, not Radix.
- The app version is `major.minor` from `package.json` plus the git commit count; don't bump it by hand.
- `NEXT_PUBLIC_*` values are inlined at build time, so the Dockerfile takes them as build args.

## Architecture

**Client-only data access (web app).** The MCP endpoint below is the only server code that touches user data. The browser talks to Supabase directly with the anon key (`lib/supabase/client.ts`), and RLS is the only access control. Any new table needs RLS policies (`(select auth.uid())` form, see `0008`). `AuthGate` in the root layout shows login / password recovery / the app, and starts the schedule and workspace stores after sign-in.

**Stores.** Three stores share one design: optimistic local state, diff against the last synced snapshot, serialized write queue, Realtime plus a polling/visibility fallback, and a per-user `localStorage` cache (`lib/cache.ts`) for fast startup.
- `lib/notes-store.tsx`: React context + reducer. Changes are detected by **object identity** against the snapshot, so reducer cases must return the same object for unchanged notes, and server data must be put in both the state and the snapshot.
- `lib/schedule-store.ts`, `lib/workspaces-store.ts`: module-level state with `useSyncExternalStore`.
- `*-repo.ts` files hold the row ↔ object mapping. Adding a note field means touching `lib/types.ts`, `lib/notes-repo.ts`, a new migration, and usually import/export (`lib/export.ts`, `lib/csv.ts`).

**Notes semantics.** The store's `notes` excludes archived ones; use `all` for export/import and workspace cleanup. Deleting is permanent and only offered from the archive. Colour-only and reorder-only changes deliberately don't bump `updatedAt`. There is no foreign key on `notes.workspace_id`, so deleting a workspace must clear it on its notes first. Note bodies are a small Markdown subset stored as plain text (`lib/richtext.ts`).

**Attachments.** `lib/blobs.ts`: files live in the private Storage bucket at `{user_id}/{attachment_id}`, with IndexedDB as a cache; notes store only metadata. Never open a stored file with its stored MIME type: it would run as HTML on our origin. `useBlobUrl` maps it through `lib/blob-type.ts`.

**Reminders.** Account-wide deadline reminders (`due.ts`) and per-note alarms in `notes.reminders` (`occurrence.ts`) are sent by the `supabase/functions/send-reminders` Edge Function (Deno), called every minute by `pg_cron`. `occurrence.ts` is also imported by the client, so keep it import-free. Notification texts are in the function's own `messages.ts`, separate from `lib/i18n`. `public/sw.js` handles push only and intentionally caches nothing.

**MCP endpoint.** `app/mcp/route.ts` serves AI clients (Claude, Gemini, …). Sign-in is Supabase Auth's OAuth 2.1 server; `/oauth/consent` is our consent page and `/connect` the user guide plus connected-apps list.
- `lib/mcp/auth.ts` verifies the token against Supabase's JWKS and requires a `client_id` claim. `lib/mcp/context.ts` then builds a Supabase client **with the user's token**, so RLS applies. Never use a service-role key here.
- OAuth tokens also work directly against the Supabase API, so what AI clients may not do must be enforced in RLS, not in tool code: `0009_mcp_oauth.sql` uses RESTRICTIVE policies on the `client_id` claim. New tables need a decision there too.
- Tools are in `lib/mcp/tools/`. Change notes only through `patchNote` (`lib/mcp/note-patch.ts`): it writes changed columns only and retries on concurrent edits. Throw `ToolError` for messages the model should see; other errors are hidden.
- Edits by OAuth clients are snapshotted to `notes_history` by a trigger (30 days, readable only from the owner's browser session). There is no restore UI yet.
- Any server-side fetch of a user-supplied URL goes through `lib/server/safe-fetch.ts` (SSRF protection).

**Migrations.** `supabase/migrations/` files are run manually, in order, in the Supabase SQL editor. Add a new numbered file rather than editing an existing one.

## UI conventions

- **i18n:** every UI string goes in all of `lib/i18n/{ug,en,tr}.ts`; `ug.ts` defines the `Messages` type. Import `t` from `@/lib/i18n`; it reads the current language at access time and works outside React. Don't capture `t.x` in module-level constants: they won't update when the language changes.
- **RTL:** use logical classes (`ms-*`, `pe-*`, `text-start`), never `left`/`right` variants. An inline script in `app/layout.tsx` sets `lang`/`dir` before first paint.
- **Uyghur text:** user text is normalized with `ug()` (`lib/ug.ts`), Persian ی (U+06CC) → ى (U+0649). Use U+0649 in Uyghur strings.
- **Scroll locking:** `html` always keeps its scrollbar, and `PageScrollGuard` blocks page scrolling while a Base UI popup is open. Don't add other scroll locks.
- View, sort, filter and language preferences stay in `localStorage`, not Supabase.
