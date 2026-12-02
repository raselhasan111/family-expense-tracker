# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Use **pnpm** for all commands (the repo has `pnpm-lock.yaml` / `pnpm-workspace.yaml`).

- `pnpm dev` — start the dev server (http://localhost:3000)
- `pnpm build` — production build
- `pnpm start` — serve the production build
- `pnpm lint` — run ESLint (`eslint-config-next`, flat config in [eslint.config.mjs](eslint.config.mjs))
- `pnpm install` — install dependencies

There is no test runner configured.

## Architecture

Next.js 16 App Router + React 19 + Tailwind CSS v4, TypeScript strict mode. The `@/*` import alias maps to the repo root.

This app has **two independent authentication/Google identities** that must not be confused:

1. **NextAuth (user-facing login)** — [auth.ts](auth.ts) configures NextAuth v5 (beta) with **two providers**: Google, and a `Credentials` provider (`id: "email-code"`) for email one-time-code login. The handler is re-exported through [app/api/auth/[...nextauth]/route.ts](app/api/auth/[...nextauth]/route.ts). Users sign in purely for identity; their name/email is attached to each expense. Client components read the session via `useSession()`, which requires the tree to be wrapped in [components/SessionProvider.tsx](components/SessionProvider.tsx) (done in [app/page.tsx](app/page.tsx)).

2. **Google Sheets service account (data store)** — [app/api/expenses/route.ts](app/api/expenses/route.ts) authenticates separately with `googleapis` using a service account (`GOOGLE_CLIENT_EMAIL` / `GOOGLE_PRIVATE_KEY`) to read/write the spreadsheet `GOOGLE_SHEET_ID`. This is the backing database — there is no SQL/ORM. The signed-in user is **not** the identity used to access the sheet. Shared helper: [lib/sheets.ts](lib/sheets.ts).

### Authentication & the allowlist

- **One allowlist gates both login methods.** `ALLOWED_EMAILS` (env var, comma-separated `email` or `email:Display Name` entries) is the single source of truth in [lib/allowlist.ts](lib/allowlist.ts). The NextAuth `signIn` callback rejects any email not on it — for Google **and** email-code — so a random Google account cannot get in.
- **Email-code login (free, no DB):** [components/SignIn.tsx](components/SignIn.tsx) POSTs an email to [app/api/auth/otp/route.ts](app/api/auth/otp/request/route.ts), which (only for allowlisted emails) issues a 6-digit code and emails it via Gmail SMTP ([lib/mailer.ts](lib/mailer.ts)). The user submits the code through `signIn("email-code", …)`; the provider's `authorize` verifies it via [lib/otp.ts](lib/otp.ts). Codes are stored **HMAC-hashed** (keyed with `AUTH_SECRET`), single-use, 10-min expiry, capped at 5 verify attempts and 3 sends / 15-min. The request endpoint always responds generically (no user enumeration).
- **Server-derived identity:** the expenses/emergency API routes take `userName`/`userEmail` from `auth()` (the session), **never** from the request body, and reject unauthenticated or non-allowlisted callers (401/403) on both GET and POST. Forms no longer send identity fields — do not reintroduce them.

### Shared UI layer

The app is **mobile-first** and deliberately small: four shared modules back every screen, so changes
belong in them rather than in a feature component.

- **[lib/format.ts](lib/format.ts)** — the only place sheet dates are parsed or money is formatted:
  `taka`, `ts`, `formatDate`, `toYearMonth`, `monthLabel`, `inMonth`, `monthsOf`. `ts()` returns
  `-Infinity` for an unparseable cell so junk rows sort to the bottom instead of scattering. Do not
  reintroduce local copies of these — they used to exist in both list components.
- **[components/ui.tsx](components/ui.tsx)** — repeated *class strings* (`CARD`, `PANEL`, `H2`,
  `FIELD`, `DATE_FIELD`, `SELECT`, `PILL`, `LINK`, `chevron()`) plus the repeated *structure*
  (`Spinner`, `Loading`, `Notice`, `Field`, `UserBar`, `SubmitButton`, `FormCard`). `SELECT` is the
  base (Emergency) variant; `ExpenseList` appends its own flex sizing. `FormCard` is the whole shell
  both entry forms share — card, user bar, title, `<form>`, submit, notices — so a form file contains
  only its fields.
- **[components/TxList.tsx](components/TxList.tsx)** — the single list used by all four call sites
  (family, personal, emergency cash-in, cash-out). It owns sorting, the total, and pagination:
  - Rows arrive **already filtered**; `TxList` sorts them **newest-first**. Sheet order is append
    order (oldest first), so the sort is required. Its `|| b[1] - a[1]` index tie-break is
    load-bearing: `Array.sort` is stable, so without it same-day rows would read oldest-first.
  - The **total is rendered above the rows** and is computed over **every** row, never the visible
    page. This is why there is no `tfoot` and no separate mobile total card any more.
  - 20 rows show initially, with a `show all` / `show less` toggle. The expanded flag is reset
    during render when `rows` changes, not in an effect.
  - Columns are a **config array**, not boolean flags: `{ header, slot, right?, cell }`. `slot`
    (`lead | body | meta | trail`) places the field on the 2×2 mobile card. Adding a column touches
    no branches inside `TxList`. Only the `body` column wraps; the rest stay on one line.
- **[components/Breakdown.tsx](components/Breakdown.tsx)** — dependency-free ranked CSS bars (no chart
  library). Single series, so every bar shares one fill and no legend is needed; past the top 8 the
  rest fold into `Other`. It is fed from the rows *before* that tab's own filter, so it always shows
  the month's whole picture rather than a one-bar chart of the current selection.

### URL state

**All** view state lives in the query string, via [lib/useFilters.ts](lib/useFilters.ts) — there is no
`useState` for the tab or any filter.

| Param | Values | Absent means |
|---|---|---|
| `book` | `personal` \| `emergency` \| `savings` | `family` |
| `month` | `YYYY-MM` (or absent for `all` on emergency) | expenses → current month; emergency → all time |
| `user` | an email (family only) | all users |
| `tag` | a tag, or `~untagged` (personal only) | all tags |
| `type` | a savings type (savings only) | all types |

- **Defaults are never written** to the URL, so `/` is the default view and "is anything filtered?"
  is just "are any filter params present?" — that drives the **Clear** button.
- Changing **tab** uses `push` (Back returns to the previous tab) and clears every filter; changing a
  **filter** uses `replace`, so Back is not clogged.
- **Every param is validated against the data actually present** and silently falls back. Filters are
  therefore *derived during render*, not stored — which is why `ExpenseList` no longer needs the three
  reset/fallback effects it used to carry. Never trust a param.
- `HomeContent` reads search params, so it **must** stay inside the `<Suspense>` boundary in
  [app/page.tsx](app/page.tsx) or `next build` fails with `missing-suspense-with-csr-bailout` — an
  error `next dev` does **not** show. The hero markup lives in `page.tsx`, outside that boundary, so it
  stays in the prerendered HTML; keep it there.

### Data flow

The spreadsheet is the single source of truth. Sheet columns are fixed and positional, and the two expense tabs differ in width:

- **`Family`** (`A:E`) — **Date | Name | Email | Reason | Amount**
- **`Personal`** (`A:F`) — **Date | Name | Email | Reason | Amount | Tag**

`resolveRange()` in [app/api/expenses/route.ts](app/api/expenses/route.ts) is the single place that maps a book to its range; `resolveTab()` still maps it to the tab name. Any change to this column order/shape must be mirrored in **both** the POST `values` array and the GET row-mapping in that route, and in the `Expense` interface in [components/ExpenseList.tsx](components/ExpenseList.tsx).

- **Write**: [components/ExpenseForm.tsx](components/ExpenseForm.tsx) POSTs `{ reason, amount, date, book }`, plus `tag` when `book === 'personal'`. Identity (`userName`/`userEmail`) is derived **server-side** from the session in the API route, not sent by the client; `date` is generated client-side as `en-US` locale (`M/D/YYYY`). The API appends a row.
- **Read**: [components/ExpenseList.tsx](components/ExpenseList.tsx) GETs all rows, then does all filtering/aggregation **client-side**: filters to the selected month, derives the user filter dropdown (keyed by email, disambiguating duplicate display names), and hands the result to `TxList`, which sorts and totals it. Both GET routes drop the sheet's header row (and any row with an unparseable date) before mapping.
- **Refresh coupling**: [components/HomeContent.tsx](components/HomeContent.tsx) owns a `refreshTrigger` counter passed to `ExpenseList`; `ExpenseForm` calls `onExpenseAdded()` after a successful POST to bump it and force a re-fetch. Keep this wiring intact when adding mutations.

### Tags (personal entries only)

Personal expenses carry exactly one mandatory **tag**; family expenses have none and their form shows no tag field.

- **Vocabulary is derived, not stored separately.** There is no `Tags` tab and no `/api/tags` route. [components/ExpenseList.tsx](components/ExpenseList.tsx) derives the tag list from the rows it already fetched (`collectTags()` — trims, dedupes case-insensitively keeping first-seen casing) and reports it upward via `onTagsChange`; [components/HomeContent.tsx](components/HomeContent.tsx) holds it and passes it down to [components/ExpenseForm.tsx](components/ExpenseForm.tsx) as `existingTags`. This keeps the feature to a single Sheets read — do not add a second fetch. The `onTagsChange` callback must stay wrapped in `useCallback`, or the reporting effect loops.
- **The form** offers a `<select>` of existing tags plus a `+ Add new tag…` option that swaps in a free-text input. A newly typed tag that case-insensitively matches an existing one is snapped to the existing casing before POSTing.
- **Validation is duplicated client- and server-side**: non-empty, ≤ 40 chars, and **must not start with `=`, `+`, `-` or `@`** — rows are written with `valueInputOption: 'USER_ENTERED'`, so such a tag would be stored as a live spreadsheet formula. The server check is the authoritative one.
- **Historical rows are not backfilled.** Pre-tag rows are shorter than column F, so `row[5]` is `undefined` → `''`; they render as `—` and are reachable through the list's `Untagged` filter option.
- The personal list's desktop table gains a Tag column — its `tfoot` `colSpan` is `isPersonal ? 4 : 3`.

### Emergency Fund (third cashbook)

A third sheet tab **`Family-Emergency`** (`A:F`) stores family emergency fund entries with columns **Date | Name | Email | Reason | Amount | Type**, where `Type` is `cashin` (savings/contribution) or `cashout` (emergency spend). This tab must be created manually in the same Google Sheet.

- **API**: [app/api/emergency/route.ts](app/api/emergency/route.ts) — separate route (not the expenses route) because the column shape differs (`A:F` vs `A:E`). POST accepts `{ reason, amount, date, type }` (identity is server-derived from the session); GET returns all entries.
- **UI**: [components/EmergencyForm.tsx](components/EmergencyForm.tsx) + [components/EmergencyList.tsx](components/EmergencyList.tsx), rendered when the "Emergency Fund" tab is selected in [components/HomeContent.tsx](components/HomeContent.tsx).
- **Balance**: All-time Current Balance = Σ cash-in − Σ cash-out (shown in a summary card, never period-filtered). The two entry lists (cash-ins, cash-outs) each have a month/all period selector.
- The fund is **shared across all users** — no per-user filter.

### Personal Savings (fourth cashbook)

A fourth sheet tab **`Personal-Savings`** (`A:G`) stores savings entries with columns
**Date | Name | Email | Note | Amount | Type | Kind**. Like the other extra tabs it must be created by hand.

- **`Kind` is `deposit` or `spend`.** Spending is recorded in its own column rather than as a
  negative amount, so the sheet stays readable and it matches how the emergency book records
  cash-in vs cash-out. A row with an empty `Kind` reads as a **deposit** — rows written before
  spending existed were all deposits, so no backfill is needed.
- **Only `Cash Savings` can be spent from** (`SPENDABLE_TYPES` in [lib/savings.ts](lib/savings.ts)).
  A DPS or provident fund cannot be dipped into, so a withdrawal against one would record a fiction.
  The form only offers the choice for spendable types, and **the route enforces it independently** —
  hiding a control is not a restriction.
- **Balances are net.** A type's tile is deposits minus spends, and the client carries a `signed`
  amount (negative for a spend) so every sum — tiles, grand total and the list total — nets without
  special cases. A tile that goes negative renders amber rather than emerald. Nothing stops a
  balance going negative: that would need a read-before-write and would still race.
- **Private per user.** Unlike Personal expenses (which return every user's rows and filter in the
  client), [app/api/savings/route.ts](app/api/savings/route.ts) filters to the session's own email
  **server-side**, comparing trimmed and lowercased — the sheet stores whatever casing the session
  supplied while the allowlist lowercases, so a strict compare would silently hide a user's rows.
  The GET response omits `userName`/`userEmail` entirely: every row belongs to the caller.
- **Savings types are a closed list**, not a derived vocabulary — `SAVINGS_TYPES` in
  [lib/savings.ts](lib/savings.ts). This is the opposite of how tags work, and deliberately so: the
  server rejects anything off the list, so a type can never reach a `USER_ENTERED` cell as arbitrary
  text and cannot be forked by a typo. Adding an account is one line there.
- The **note** is the only free-text field, so it is the only one carrying the formula guard
  (`checkNote`). Note that `reason` on the expense and emergency routes has **no** such guard — a
  pre-existing gap, not a pattern to copy.
- **The route takes no `book` parameter.** `resolveTab()` in the expenses route falls through to
  `Family` for anything unrecognised, which is safe only while every book it serves is
  family-readable; a private book must not share that route.
- **UI**: [components/SavingsForm.tsx](components/SavingsForm.tsx) (a plain `<select>` of the fixed
  types; the chosen type is kept after a successful submit so repeat installments are quick) and
  [components/SavingsList.tsx](components/SavingsList.tsx) (always-visible all-time balance tiles per
  type, each a toggle filter, then the entries through `TxList` defaulting to All Time).

### Conventions

- `date` strings are parsed **only** through `ts()`/`inMonth()` in [lib/format.ts](lib/format.ts); the write format (`en-US`, `M/D/YYYY`) and that parsing depend on each other — change them together.
- Amounts are Bangladeshi Taka (৳), formatted with `taka()` from [lib/format.ts](lib/format.ts) (`toLocaleString('en-IN')`).
- The app is hardcoded dark — there is no light mode and no `dark:` variant anywhere.
- `pnpm lint` currently reports pre-existing `@typescript-eslint/no-explicit-any` errors from `catch (e: any)` blocks, plus one in `TodayDate.tsx`. These predate the shared-UI refactor.
- API error handling distinguishes config errors (missing env vars / key mismatch → 500, generic message) from input errors (→ 400, surfaced to the user).

## Environment variables

Required in `.env.local` (not committed):
- `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID` — service account for the Sheets API. `GOOGLE_PRIVATE_KEY` has its literal `\n` sequences converted to newlines at runtime, so store it with escaped newlines.
- NextAuth Google OAuth credentials (`AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`) and `AUTH_SECRET` for the user login flow. `AUTH_SECRET` also keys the HMAC used to hash login codes.
- `ALLOWED_EMAILS` — comma-separated allowlist gating **all** logins, e.g. `alice@example.com:Alice,bob@example.com:Bob`. The optional `:Name` suffix sets the display name attributed to that user's expenses (for code login); without it a name is derived from the email.
- `GMAIL_USER`, `GMAIL_APP_PASSWORD` — Gmail address + 16-char [App Password](https://myaccount.google.com/apppasswords) (needs 2FA on that account) used by [lib/mailer.ts](lib/mailer.ts) to send login codes over Gmail SMTP. Free (~500 emails/day); no third-party email service.

### Manual Google Sheet setup

The `Personal` tab's **Tag** column (F) needs no manual setup — Sheets already provides the column and the API writes into it.

Tabs that must be created by hand in the spreadsheet (in addition to `Family` / `Personal` / `Family-Emergency`):
- **`Personal-Savings`** (`A:G`) — header row `Date | Name | Email | Note | Amount | Type | Kind`. A missing tab surfaces through a dedicated message rather than an opaque 500.
- **`Login-Codes`** (`A:F`) — email one-time-code state: `Email | CodeHash | ExpiresAt | Attempts | WindowStart | SentCount`. Managed entirely by [lib/otp.ts](lib/otp.ts); no header row needed. Never contains plaintext codes.
