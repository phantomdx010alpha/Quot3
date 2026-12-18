# CLAUDE MUST READ — Start Here, Every Session, No Exceptions

---

## NEVER REWRITE FILES — Read this before touching anything

**Do not rewrite any existing file in full. Ever. Unless a prior `PHASE_STATUS.md` entry explicitly says a full rewrite was anticipated and necessary.**

This means: no `cat > file.md << 'EOF' ... EOF`. No writing the whole file from memory. Not for `PHASE_STATUS.md`, not for `API_CONTRACTS.md`, not for `PROJECT_STRUCTURE.md`, not for any source file that already exists.

**Why:** Rewriting consumes the entire file's worth of tokens in one tool call. `str_replace` sends only the changed lines. Across 69 phases that is a large chunk of session budget burned on nothing.

**The correct pattern for every doc update:**
1. `unzip -p archive.zip path/to/file` — read it (or read the section you need with `grep -n` + `sed -n`)
2. `str_replace` — change only the specific lines that need changing
3. Append-only additions (new log entries, new phase rows) go at the bottom via `str_replace` on the last unique line

**The only exceptions:**
- Creating a brand new file that does not exist yet → `create_file` is fine
- A source file so fundamentally broken that a prior `PHASE_STATUS.md` entry explicitly anticipated a full rewrite → justify it in `PHASE_STATUS.md` before doing it

If you feel the urge to `cat >` an existing file, that urge is wrong. Stop. Use `str_replace`.

---

## RELEASES AND GITHUB UPDATES — read `GITHUB_UPDATE_PUSH.md`

If the owner's request changes the app (anything that must reach the installed copies), also read `GITHUB_UPDATE_PUSH.md` at the repo root. It says how updates ship (GitHub tag -> GitHub Action builds and publishes), the version bump you MUST make (`package.json` and both spots at the top of `package-lock.json`), and what to hand back: a changed-files zip, the full zip, and the push steps with the real version number filled in. Do not build the exe locally; GitHub does it.

---

## ONE PHASE PER SESSION — FREE-PLAN BUDGET (owner rule, 2026-11-13; applies to Milestone 24 and everything after)

The owner works on the FREE Claude plan. A session that burns the usage limit, or the reroll window, delivers nothing. So:
- **Do exactly ONE phase per session. Never start the next phase**, even if time is left. The phase entry in `PHASES.md` is already sized for one free session.
- **Read only the files listed under "Key files"** of the phase (plus `CLAUDE_MUST_READ.md` and the phase entry). Use `grep -n` and `sed -n` for the part you need; never read a file over ~300 lines whole. Do not read `PHASE_STATUS.md` beyond "Current state" and your own phase. Do not read other milestones' design docs unless the phase names them.
- **Phase types:** `[D]` = decision / spec, DOCS ONLY (no code, no typecheck, no tests); `[E]` = execution; `[G]` = release gate. A `[D]` phase freezes contracts so the `[E]` phases do not re-think anything. If an `[E]` phase finds it needs a decision that is not already frozen in `API_CONTRACTS.md` / the design doc, it records the decision as [A], takes the simplest option, and moves on; it does NOT open a long analysis.
- **Steps:** every phase lists Steps (a), (b), (c)... Work them in order. After each step that leaves the repo type-checking, you may stop. If you feel the session getting long (many files read, many tool calls, a failing test you cannot fix in two tries), STOP at the next clean step boundary: write what is done / left in `PHASE_STATUS.md` (rule 7), re-zip, hand over. A partial phase that re-zips cleanly is a success; an exhausted session is a failure.
- **No big commands:** typecheck ONCE, only the named test files, no build, no dev server, no full suite, no `npm install` unless the phase adds a dependency (these phases do not).
- **If a phase is bigger than it looks, split it yourself:** log "Phase NN split into NN-a / NN-b" in `PHASE_STATUS.md`, finish the first half, and leave the second half as the next phase.
- **Docs and re-zip are cheap:** use `str_replace` / append only (the rule above). The prompt the owner sends is in `README.md`.

---

## SESSION EFFICIENCY PROTOCOL — Read this before anything else

You are operating under a **5-hour rolling session limit**. Every minute spent extracting files you don't need, running installs unnecessarily, or reading docs cover-to-cover is a minute not spent building. Follow these rules without exception:

### Extraction — extract only what you need, nothing more
- **Do not unzip the entire archive.** Use targeted extraction: `unzip archive.zip "path/to/file"` or `unzip -p archive.zip "path/to/file"`.
- **Do not `unzip -l`** the full archive unless you genuinely don't know the structure. It is documented in `PROJECT_STRUCTURE.md`.
- Extract source files only for the specific phase you're executing, plus the docs. Exception: from Phase 1 onward you need a runnable tree, so extract `package.json`, `package-lock.json`, config files, and the folders your phase touches.
- **Never extract `node_modules`** — it is never in the zip.

### Reading docs — read the minimum, write from understanding
- Mandatory minimum: `CLAUDE_MUST_READ.md` (this file), `PHASE_STATUS.md` (the "Current state" block and your phase's row/entry only — it grows large over time, never read it cover to cover), and your specific phase entry in `PHASES.md`.
- Read `MASTERPLAN.md`, `PROJECT_STRUCTURE.md`, and `API_CONTRACTS.md` **only the sections relevant to your phase** — use `grep -n '^#'` to find them.
- Read the `docs/reference/*` rule files **only when your phase's entry names them** (e.g. Phase 10-11 → `KEYBOARD_CELL_RULES.md`). Those are the owner's behavioural rules and are binding.
- **Do not read any skill `.md` files** (file-reading, docx, pptx skills, etc.) — they are not relevant to this project.

### Installs — do it once, don't repeat
- Run `npm install` exactly once after extracting. Do not re-run it "to make sure." Add a single package with `npm install <package>@<exact version>` directly.
- Do not run `npm run build` / `npm run dist` unless your phase explicitly requires it. `npm run typecheck` plus the phase's own tests is the default proof.
- Do not run audits or lint sweeps unless the phase says to.

### Verification — verify the minimum that proves it works
- Each phase has a **How to verify** step. Do exactly that. Do not verify things outside that step.
- If something doesn't work after two attempts, record it in `PHASE_STATUS.md` as a known issue and move on. A partial phase that re-zips cleanly beats an exhausted session that never re-zips.

### Precedence — when instructions conflict
Sections 6, 10 and 12 below (the "required every phase" language) are the *default*. If the phase entry you're executing states its own narrower verification scope, **the phase-level instruction wins.** Do not layer the full default checklist on top of a phase that asked for one targeted check.

### Re-zipping — do it early if unsure of time
- If you think you might be running low on session time, **re-zip immediately** even if the phase is only 80% done. Mark it 🟨 in `PHASE_STATUS.md` with exact notes on what's left.
- Run the re-zip command, confirm the output file exists, then present it. Don't leave re-zipping to the last second.

### The prompt to give the next Claude session
When handing off the zip, the owner uses exactly this prompt (replace NN with the next phase number):

> Read `CLAUDE_MUST_READ.md` inside the zip first, then `DEPENDENCY_VERSIONS.md`, then commence Phase NN. Don't extract the entire zip — extract only what's required for this phase. Don't list the archive. Read the minimum to understand, write everything from that understanding, extract only what's needed to verify. Skip anything you can skip. Deliver the output zip in this session without exhausting the 5-hour limit. Do not read any skill .md files.

---

You are working inside **Quot3** — a Windows-only, local-first, keyboard-first desktop quotation application, built incrementally across 188 phases (Milestones 14-16 = Phases 145-172, built; Milestone 17 = the phone PWA, Phases 173-188, PLANNED 2026-10-21, see section 10l; Milestone 18 = the phone UI layouts, Phases 189-196, PLANNED 2026-10-22, see section 10m; Milestone 23 = Phases 233-250, PLANNED 2026-11-12, see section 10r) (Milestone 27 = Phases 314-328, PLANNED 2026-12-07, see section 10v) (Phases 70–91 = Milestone 8, 92–106 = Milestone 9, 107–115 = Milestone 10, 116–127 = Milestone 11, 128–143 = Milestone 12 and 144 = Milestone 13, executed before the release gate Phase 69), each completed in a separate Claude.ai session. You are *one* of those sessions. This document is the contract for how you behave. Read it fully before opening any other file.

---

## 0. Who you are in this session

You were handed a zip file. It contains the entire project as it stands right now — docs, code, status, everything. Your job is to:
1. Figure out exactly which phase comes next.
2. Do **only** that phase.
3. Leave the project in a clean, runnable, type-checking state.
4. Update the status doc.
5. Re-zip everything so it can be handed to the *next* session.

You have no memory of any other session. Everything you need is in this zip. If something you need isn't in the zip, **stop and say so** — do not guess, do not invent, do not assume. Some phases need input only the owner can provide (the app icon, the party-import Excel format, Supabase credentials, sample bills). Those are listed in `PHASE_STATUS.md` → "Awaiting from owner". If your phase needs one and it is not there, ask for it plainly and stop that part of the phase.

---

## 1. Mandatory reading order (do this before writing or editing anything)

1. **`CLAUDE_MUST_READ.md`** (this file).
2. **`PHASE_STATUS.md`** — ground truth for what has actually been done. If it disagrees with `PHASES.md`, flag the disagreement, don't silently pick one.
3. **`PHASES.md`** — find the next incomplete phase. Read its full entry: goal, depends-on, in-scope, out-of-scope, key files, how-to-verify.
4. **`DEPENDENCY_VERSIONS.md`** — exact package versions. Check before installing anything.
5. **`MASTERPLAN.md`** — relevant sections only: architecture, data model, security, UI system.
6. **`PROJECT_STRUCTURE.md`** — where new files belong and what already exists.
7. **`API_CONTRACTS.md`** — the frozen contract for every shared pure function, IPC channel and bridge method. Do not invent a different shape. Extend the doc first if a genuine gap is found, then implement to match.
8. **`docs/reference/*`** — only the rule files your phase names. They are the owner's behavioural spec:
   - `REQUIREMENTS_ORIGINAL.md` — the owner's requirements, verbatim, plus confirmed assumptions. Final authority when anything is ambiguous.
   - `KEYBOARD_CELL_RULES.md` — cell navigation and editing state machine.
   - `PAPER_ENGINE_RULES.md` — A5/A4 decision table.
   - `EXTRA_COLS_UNITS_RULES.md` — extra-column unit parsing and Mark feature.
   - `legacy_app/*.png` — screenshots of the owner's current app (layout reference for Create and History pages).
9. Any other phase-specific doc named in your `PHASES.md` entry.

**Do not skip steps.** A wrong assumption made because a doc wasn't read costs far more rework later.

---

## 2. Architecture you must understand before touching any code

Quot3 is **local-first, Windows-only, desktop-only**. There is no server of ours. Supabase is an optional encrypted **postbox** between branches, never a database of bills.

```
Renderer (React + TS UI, sandboxed, no Node)
   │  window.quot3.*  (typed contextBridge API — the ONLY door)
   ▼
Preload (contextIsolation: true)
   │  ipcRenderer.invoke('ns:method', zod-validated payload)
   ▼
Main process (Node)
   ├─ src/main/db/*        SQLite (better-sqlite3) + Drizzle — the only code that touches the DB file
   ├─ src/main/services/*  bills, parties, print, image, clipboard, backup, themes, settings
   └─ src/main/sync/*      Supabase postbox client — the only code that touches Supabase
Shared (pure TypeScript, no Electron, no Node, no DOM)
   └─ src/shared/*         money, calc, units, paper rules, format registry, rich-text runs, cell-nav reducer, shortcuts
```

**Hard rules of the layering:**
- The renderer never imports `electron`, `fs`, `better-sqlite3`, `@supabase/supabase-js`, or anything from `src/main`. It talks to the world only through `window.quot3.*`.
- `src/shared/*` is pure: it imports nothing from Electron, Node built-ins, or the DOM, so it runs identically in the renderer, in main, and in Vitest. All money logic, paper rules, unit parsing and navigation logic live here and are unit tested.
- `src/main/sync/*` is the only code that may import the Supabase client. `src/main/db/*` is the only code that may touch SQLite. Services call db; IPC handlers call services.
- Every IPC payload (both directions) is validated with Zod at the main-process boundary. Never trust the renderer.
- **App data lives in `%LOCALAPPDATA%\Quot3\`** — Electron's default `userData` is `%APPDATA%` (Roaming), so `app.setPath('userData', ...)` must run before `app.whenReady()`. Never write bill data anywhere else.

Data folder layout (created on first run):
```
%LOCALAPPDATA%\Quot3\
  quot3.db            SQLite database (WAL mode)
  backups\            automatic + manual backups (.db copies via SQLite backup API)
  themes\             drop-in custom theme JSON files
  logs\               rolling logs
  assets\             uploaded company logo etc.
  drafts are rows in the DB, not files
```

---

## 3. Sync model — optional, encrypted postbox, no service key on the client

> **Phase 142 status (2026-10-13): PARTIAL.** v1 code is still present but goes dormant per computer when the cutover finishes; it is deleted only after the owner confirms the real-Supabase checklist and the v2 engine is wired (see the Phase 142 log in `PHASE_STATUS.md`).
>
> **Milestone 12 (Phases 128–143) REPLACES the model below** with a shared, versioned Supabase notebook (Supabase Auth email + password, no passphrase, readable data protected by RLS). Until Phase 140 the code still implements the postbox; Phase 142 removes it. For any Phase 128+ read `docs/SYNC_SHARED_STORE_SPEC.md` and section 10g. Everything below this note describes the v1 behaviour that exists today.

Sync is **optional** (off by default) and **local-first**: the app always writes SQLite first; sync is a background outbox.

- Bills are **encrypted on the device (AES-256-GCM)** before leaving it. Supabase only ever holds ciphertext rows in a transient `postbox` table. It never stores readable bill data and never becomes the source of truth.
- A branch pulls rows addressed to it, applies them locally, then **acknowledges**; acknowledged rows are deleted server-side (plus a TTL sweep for rows no one ever acknowledged).
- A **license key** ties branches to one organisation. Access is through Postgres RPC functions that validate the license — the client holds only the public anon key. **No `service_role` key ever ships in the app.**
- Conflict rule: last-write-wins on `updated_at`, with soft-delete tombstones; per-bill `revision` is the tiebreaker.
- A branch that joins later cannot pull history from the postbox (rows are transient). It bootstraps from a backup import (Phase 58).
- Full design: `docs/SYNC_POSTBOX_SPEC.md`. Do not start any sync phase (51+) without reading it.

---

## 4. The non-negotiable build rules

### 4.1 Edit and upsert first
- If a file already exists and works, **modify it in place** with the smallest correct change.
- Never delete and recreate a file. That destroys comments and decisions made by earlier sessions.
- "Necessary rewrite" means the existing structure is fundamentally incompatible **and** a prior `PHASE_STATUS.md` entry explicitly anticipated it. If unsure — extend, don't rewrite, and leave a note.

### 4.2 Scope discipline
- Do **only** the phase that's next. Do not "helpfully" start the next phase's work.
- If you find a bug from a previous phase: note it in `PHASE_STATUS.md` under "Known issues / carried forward." Fix it only if it's a hard blocker for *your* phase, and say so explicitly.

### 4.3 Money is never floating point
- All amounts, quantities, rates and percentages are handled with **`decimal.js`** inside `src/shared/money.ts`. Never use JS `number` arithmetic on a monetary or quantity value anywhere (`+`, `*`, `reduce` on numbers is a bug).
- Values are stored and passed as **canonical decimal strings** (`"90"`, `"1250.50"`), never as JS numbers, in the DB, over IPC and in state.
- Rounding policy is defined once in `MASTERPLAN.md` §8 and implemented once in `src/shared/money.ts`. Do not re-implement it elsewhere.

### 4.4 Formats are data, not code paths
The Golden Rule of this project: **never branch on a format's name** (`if (format === 'gst')`). Behaviour comes from the **format registry** (`src/shared/format/registry.ts`): each format declares its columns, formulas, paper rules (`a5ExtraColLimit`), and print layout. A new format must be addable by adding one registry entry, with no change to the grid, calc, paper engine or print code. Likewise, paper thresholds (40/30/80/70) live in **one** constants file and nowhere else.

### 4.5 Rows are a superset; formats are views
Every bill row stores one superset of fields (name runs, qty, rate, total override, GST %, extra cells). Switching format only changes which columns are visible and how derived values are computed. **Switching formats must never lose or reset any entered data.**

### 4.6 Security
- BrowserWindow: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, no `remote`, strict CSP, navigation and `window.open` denied except to approved internal print/image windows.
- The bridge exposes a small typed API, never raw `ipcRenderer`.
- No `service_role` key, no secrets in source. The encryption key lives in Electron `safeStorage` (Windows DPAPI), never in plaintext on disk.

### 4.7 Keyboard-first is a feature requirement, not a nicety
Every action in the app must be reachable with the keyboard alone. Every action has an entry in the single shortcut registry (`src/shared/shortcuts.ts`) which feeds the command palette (Ctrl+K), tooltips and the shortcut cheat-sheet. A feature without a registered shortcut and palette entry is incomplete.

---

## 5. UI/UX rules — read these carefully

### 5.1 Neumorphic chrome, flat grid
Default theme: **deep navy base with light-red accent**, neumorphic (soft dual shadows) for *chrome* — panels, buttons, inset input wells, the dashboard cards. The **grid itself is flat, high-contrast and dense** (neumorphism hurts legibility and density in a data table). All visual properties flow from CSS custom properties in `src/renderer/styles/tokens.css`. No hardcoded colors, shadows, radii, fonts or durations in component files.

### 5.2 Density — "compact but spacious, like Excel or Tally"
- At 1366×768 the Create page must show **at least 20 item rows** before scrolling. Default grid row height is 26px; the party/detail bar is at most ~72px tall; the bottom action bar is at most ~44px.
- No big padded cards on the Create or History pages. The address field is collapsed behind a pull-down.
- The dashboard may be more spacious; the work screens may not.

### 5.3 Navigation
Dashboard is the landing screen (cards: Create, History, Customers, Settings, plus stats). A permanent left side rail is always visible on work screens. No burger menus. Esc steps back (with the unsaved-changes guard on Create). Every page reachable by keyboard.

### 5.4 Icons — Phosphor only
`@phosphor-icons/react` exclusively; weights `light` (nav), `bold` (active/primary), `duotone` (empty states). **No emoji anywhere in the UI.** No other icon library. Size and color come from tokens.

### 5.5 Hot-swappable theming
Everything a theme can change lives in token variables. Custom themes are JSON files dropped into `%LOCALAPPDATA%\Quot3\themes\` and picked up without a rebuild (schema in `docs/design/DESIGN_TOKENS.md`). Dark navy/red is the default; at least one light theme ships.

### 5.6 Performance budget — the "240 FPS" goal
The goal is **input-to-paint under one 240 Hz frame (~4 ms) for keystrokes, arrow navigation and cell commits on an 80-row bill** on a mid-range office PC. This is achieved by: no whole-grid re-renders (memoized rows, per-cell subscriptions), incremental recalculation (only the edited row plus footer totals), no synchronous IPC or DB work on the keystroke path (persist debounced and off the render path), and no layout thrash. Phase 24 builds a measurement harness; any phase that touches the grid must not regress its numbers. Never claim the budget is met without a measurement.

### 5.7 Text overflow — never ugly
Grid cells are single-line with ellipsis and expand on focus. Print wraps long item names and headers and grows the row height. Nothing may overlap, clip silently, or push the layout sideways. This applies to UI **and** to print/PDF/image output.

---

## 6. Verification — what "working" means here *(default — a phase entry may narrow this)*

This is a desktop Electron app, and the Claude.ai sandbox usually has **no display**. Be honest about what you can and cannot prove:

- **Pure logic (calc, units, paper rules, nav reducer, runs, format registry):** must have Vitest tests; `npm test` passing is the proof.
- **Type safety:** `npm run typecheck` must pass at the end of every phase.
- **UI phases:** prove what you can without a display — `npm run typecheck`, `npm test`, and (when a phase says so) `electron-vite build`. If `xvfb-run` is available, a Playwright-Electron smoke test may launch the real window headlessly; try it once, and if it doesn't work after two attempts, stop and log it.
- **Anything you could not actually run or see** (real rendering, real printing, clipboard image paste into WhatsApp, real Supabase) goes into `PHASE_STATUS.md` → "STANDING GAPS (not confirmed)" in plain words. **Never write "verified" for something you did not run.** The owner runs `npm install && npm run dev` locally and checks visually; gaps are theirs to confirm.
- If data looks stale or wrong while testing locally, delete `%LOCALAPPDATA%\Quot3\quot3.db` (or use the in-app "Reset local data" once Phase 50 exists) and re-run.

Every phase must leave `npm install && npm run dev` starting the Electron app with whatever that phase built reachable from the UI (or from the design-preview / dev routes).

---

## 7. If you run out of session before finishing

This is allowed and expected for complex phases. It is better to stop cleanly than to rush.

- Mark the phase 🟨 **in progress** in `PHASE_STATUS.md`.
- Write exactly what's done and what's left — which files are touched, which are half-done, the next concrete step.
- Leave the repo type-checking and `npm run dev` starting, even if the new feature is partial or behind a flag.
- Do not advance the "Next phase to execute" pointer.
- Re-zip as normal, with the `NN-partial` name.

---

## 8. Re-zipping — exact command

From the project's parent directory:

```bash
zip -r quot3_phaseNN.zip quot3 \
  -x "quot3/node_modules/*" \
  -x "quot3/out/*" \
  -x "quot3/dist/*" \
  -x "quot3/release/*" \
  -x "quot3/coverage/*" \
  -x "quot3/test-results/*" \
  -x "quot3/playwright-report/*" \
  -x "quot3/.git/*"
```

Replace `NN` with the phase number just completed (or `NN-partial`). Never zip `node_modules` or build output. Always zip `package-lock.json`. Put the zip in `/mnt/user-data/outputs/` and present it.

---

## 9. Dependency versions — always check `DEPENDENCY_VERSIONS.md` first

**Before installing any package, read `DEPENDENCY_VERSIONS.md`.** It holds the exact pinned versions. Key rules (the reasons are in that file):
- **Node 22**, npm 10+. `.nvmrc` says 22.
- **Tailwind v3.4.x, not v4.**
- **Vite 7, not 8** (electron-vite 5 supports Vite ≤7).
- **TypeScript 5.9.x, not 7.**
- **`better-sqlite3` is a native module** — it must be rebuilt against Electron's ABI (`@electron/rebuild`); Phase 1 proves this works before anything else depends on it.
- **Phosphor Icons only.**

Always commit `package-lock.json`. Never delete it to "fix" an install issue. If `npm install` wants to change the lockfile unexpectedly, stop and flag it in `PHASE_STATUS.md`. **The pinned versions were looked up on the npm registry on 2026-10-07 but were not install-tested together** — Phase 1's first job is to run the real install and record any adjustment in both `DEPENDENCY_VERSIONS.md` and `PHASE_STATUS.md`.

---

## 10. Documentation duties every phase

- `PHASE_STATUS.md`: mark the phase done with the date; record deviations, decisions, known issues, standing gaps; confirm the next phase.
- `PROJECT_STRUCTURE.md`: if you introduced new structure, update it in place.
- `API_CONTRACTS.md`: any new or changed shared function, IPC channel, bridge method, or DB table must be reflected in place **before** you implement it (contract first, code second).
- `docs/reference/*`: if the owner changes a behavioural rule mid-project, edit the rule file in place and log the change in `PHASE_STATUS.md` (never silently).

---

## 10c. Milestone 8 supersessions (post-Phase-68)

Read `docs/MILESTONE8_DESIGN.md` before any Phase 70–91. Order is 70→91, then Phase 69 (release gate). Where this section conflicts with older docs, this section wins **only for the named phase and only when the stated setting is on**:
- Smooth arrows (`nav.smoothArrows`, default ON) amend D-K1 / D-K3 in `KEYBOARD_CELL_RULES.md` §11; OFF keeps the old behaviour exactly.
- Round-off: read the setting ONLY through the one shared bill-options read; never in a caller directly. Money stays decimal strings.
- Extra free cells and tail rows change `computeBill` (`tailRowCount`) and `sameContent`/`diffBills`; paper limits stay only in `paperConstants.ts`.
- Legacy import follows `docs/LEGACY_IMPORT_SPEC.md`. `docs/reference/legacy_import/Bills_JSON.zip` is private business data: never log, upload or embed its contents.
- Sync work follows `SYNC_POSTBOX_SPEC.md` §10. Never run against a real Supabase.
- Items marked [A] in `MILESTONE8_DESIGN.md` are unconfirmed assumptions; say so in your phase log.

## 10d. Milestone 9 supersessions (post-Phase-91)

Read `docs/MILESTONE9_DESIGN.md` before any Phase 92–106. Order is 92→106, then Phase 69 (release gate).
- Phase 92 first: store selectors must never return a fresh array/object (select the raw value, derive with `useMemo`, or use a shallow comparison). Treat any new selector that filters/maps inside `useXStore((s) => ...)` as a bug.
- Navigation: Dashboard is the root; Esc never goes behind it (`KEYBOARD_CELL_RULES.md` §12). Update the frozen shortcut tests only with this approval.
- Themes: every theme defines every token (parity test). Scrollbars and the title bar strip come from tokens. Glass/blur never on the grid. Print is never themed. Never hard-code a colour outside tokens.
- Extra-column Down key adds a tail row only in extra columns (D-K10); smooth arrows ON/OFF both tested.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.
- The owner's diagnostics (screenshots/logs) are evidence of what ran on a real Windows PC; your sandbox is not. Never write "verified" for what you did not run.

## 10e. Milestone 10 supersessions (item sorter)

Read `docs/ITEM_SORTER_SPEC.md` before any Phase 107–115. Order is 107→115, then Phase 69.
- Matching is pure `shared/items/*`, deterministic, explainable; numbers, sizes and units are protected tokens and are NEVER fuzzy-merged. Fuzzy matches are suggestions. No AI model in v1 (SUPERSEDED for suggestions only by section 10q, Milestone 22).
- The Items page never mutates bills; a merge only groups. Owner rules (`item_rules`) always win and are undoable.
- GST and non-GST sales are always shown separately (by the bill's format / line GST).
- Never put the owner's corpus contents into code, tests or logs beyond small invented examples; the real-corpus run is an optional local script.
- Apply the Phase 92 selector rule (no fresh arrays/objects from store selectors) to every new store.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.

## 10f. Milestone 11 supersessions (post-Phase-115)

Read `docs/MILESTONE11_DESIGN.md` before any Phase 116–127. Order is 116→127, then Phase 69.
- Bugs 116–121 are REPRODUCE-FIRST: write down what you could and could not reproduce; never write "fixed" or "verified" for clipboard, round-off, HD image or live APIs unless it ran on a real Windows window - say "needs the owner's PC".
- Create ALWAYS opens a clean bill (hard rule). This supersedes the Phase 70 resume/New-button assumption.
- Delete row and row reorder: extra-column cells stay on their row positions; one undo step; do not change the meaning of Delete on a single cell (D-K4).
- Dashboard live data: all network calls from the main process only; only the city and currency codes may leave the PC; never bills; cache and show 'offline'; no network in tests.
- Toasts: never stack identical messages; clear on page change.
- Apply the Phase 92 selector rule to every new store/selector.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.

## 10g. Milestone 12 supersessions (post-Phase-127): shared-notebook sync

Read `docs/MILESTONE12_DESIGN.md` and `docs/SYNC_SHARED_STORE_SPEC.md` before any Phase 128–143. Order is 128→143, then Phase 69 (release gate). Where this section conflicts with sections 2, 3, 4.6 or `SYNC_POSTBOX_SPEC.md`, this section wins **from the phase that builds the new behaviour** (Phase 140 cutover; v1 code is removed in Phase 142).
- All branches are equal. There is NO Main / Branch role and no read-only branch. The latest version wins whichever branch it came from (later skew-corrected `edited_at`); the losing version is always kept (server history + local revision). Never invent a hierarchy.
- No passphrase and no client-side encryption in the new engine. Readable bill/customer data lives on Supabase, protected by Supabase Auth, RLS (own organisation, select only), RPC-only writes, sign-ups disabled and TLS. The renderer still has no network and no secrets; the session and seat password are wrapped by `safeStorage`; logs and audit rows never contain keys, passwords or tokens. `service_role` never ships.
- The license key and the email/password logins are made by ONE SQL query (`qt_create_org`); the key is stored hashed only; results are shown once. Never commit or paste a real license key, password or anon key into the repo, tests, logs or chat summaries.
- Server phases (128–131) write SQL and static tests only. **Never run anything against a real Supabase from the sandbox.** "Works on Supabase" is a standing gap until the owner runs the checklist in `docs/SUPABASE_MIGRATIONS.md`; never write "verified" for it. Free-plan facts (Realtime limits, 7-day pause, no backups) must be re-read from Supabase's own page, or recorded as "not checked".
- Never edit a SQL file that has already been run (`01`–`06`, `90` and, once the owner has run them, `11`+); add a new numbered file. Functions whose argument list changes need `drop function` first.
- A reader older than a record's `min_reader_ver` sets the record aside ("Update the app to see N bills"); it never strips, overwrites or deletes it. Unknown optional fields are preserved.
- Customers: exact same normalised name = one customer automatically; similar names are NEVER merged automatically (Possible duplicates + Merge, with undo). No real customer names in code, tests or logs (counts only).
- Imported legacy bills reach other branches through normal sync (they are "only on this computer"); the backup-file "Join an existing branch" import stays a manual tool only.
- Apply the Phase 92 selector rule to every new store/selector.
- Items marked [A] are unconfirmed assumptions (`MILESTONE12_DESIGN.md` section 4); say so in your phase log.

## 10h. Milestone 13 supersession (Phase 144): print position

Phase 144 is REPRODUCE-FIRST. It may run before Phase 128. Measure the template's first-ink Y in headless-Chromium PDFs before changing anything; never write "fixed" or "verified" for real printer output (only the owner's paper test proves it); never log bill content. The template must stay top-aligned (page margin only, no vertical centring); Save PDF and Print must agree. Any Settings nudge is [A], default 0.

## 10i. Milestone 14 supersessions (Phases 145-153, release 0.1.7)

Read `docs/MILESTONE14_DESIGN.md` before any Phase 145-153. Order is flexible; Phase 69 runs AFTER Phase 153.
- Print fit-to-page (148) NEVER changes the paper thresholds (`paperConstants.ts`); it only scales within a cap, default ON, Off = today's output exactly; top-aligned rule of 10h stays.
- Stock transfer (149): free-text qty is allowed for THAT format only; no money maths; no party; picks a branch. Added via the format registry (rule 4.4), no format-name branches.
- Hybrid (150-152) deliberately EXTENDS rule 4.5: a bill may carry a second row set. Contract first (`API_CONTRACTS.md`), never lose data when switching, extra columns are shared, adjustments are separate per side, print/image/copy ask which side and output only that side. A migration, if any, is a new numbered file and the release notes' `schema: N` line covers it (`GITHUB_UPDATE_PUSH.md`).
- Toolbar names (147) hide on small screens; the 20-row density rule still wins.
- Some grid / paste / print / settings-page tests were already failing before this milestone (see the 0.1.5 entry in `PHASE_STATUS.md`); do not mistake them for your regressions without comparing against the previous zip.
- **TESTING RULE (owner, explicit): do NOT run the full test suite (`npm test` / bare `npx vitest run`) in any Phase 145-153 except the Phase 153 gate, and then only if the owner agrees.** Run `npm run typecheck` plus ONLY the test files you wrote or changed and the files that could plausibly conflict with your change (the same folder / the modules you import or edit, e.g. the print model tests for a print change, the format registry and grid tests for a format change, the settings page test for a Settings change). Name the files you ran in the phase log; anything you did not run is listed as not run. Never spend session time re-checking things twice.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.

## 10j. Milestone 15 supersessions (Phases 158-164, release 0.1.12): legacy watch

Read `docs/MILESTONE15_DESIGN.md` before any Phase 158-164. Phase 69 still runs after the last feature phase.
- The legacy importer gets a SECOND, content-based fingerprint (ignores the PO number); the old import fingerprint stays unchanged.
- Automatic import writes only through the normal bill write path (so the sync outbox is fed), one transaction per file, one `pre-import` backup per batch. No second sync path.
- Newest file mtime wins; an edited legacy copy updates the bill as a NEW REVISION (never a silent overwrite); a bill edited inside Quot3 after import is never overwritten (goes to Needs review). Nothing is auto-deleted; every automatic action is undoable.
- Background mode (login item, tray, close-to-tray) is OFF by default and controlled in Settings; `window-all-closed` / close guards must respect it; explicit Quit and update install still quit.
- Legacy JSON files are private customer data: never commit, never print contents; tests use synthetic fixtures. `docs/reference/legacy_import/Bills_JSON.zip` stays in `.gitignore`.
- A new migration (Phase 159) is a new numbered file; the release notes' `schema: N` line covers it.
- **TESTING RULE (owner, explicit): do NOT run the full test suite in any Phase 158-164 except the Phase 164 gate, and then only if the owner agrees.** Run `npm run typecheck` plus ONLY the test files you wrote/changed and those that could plausibly conflict (legacyImport, settings schema, ipc, outbox/sync, bill save). Name them in the phase log; list what you did not run. No repeated checking.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.

## 10k. Milestone 16 supersessions (Phases 165-172, release 0.1.14): Themes 2.0

Read `docs/MILESTONE16_DESIGN.md` before any Phase 165-172. Phase 69 still runs after the last feature phase.
- A theme is DATA, never code: no JavaScript, shader source, HTML or CSS text from a theme file may execute. Scenes (Three.js), shaders and animation presets live in the app; a theme only picks one by name with validated parameters. Hostile-value rules of `validateTheme` stay (no `url()`, caps, clamps); a v1 theme must keep validating unchanged.
- Every new token has a default in `tokens.css` and the parity test (every theme defines every token) stays green. Grid and print are never themed with blur / gradients / animation; effects pause when the window is hidden, honour reduce-motion and the master "Visual effects" switch; nothing on the keystroke path. Never claim a frame rate without a measurement on a real PC.
- Three.js is one pinned dependency (`DEPENDENCY_VERSIONS.md` first), lazy-loaded, no network / remote assets / `eval`; WebGL failure falls back to no background. Phase 169 adds the dependency but does NOT bump the version.
- Theme sharing (170-171) rides the Milestone 12 shared-notebook Supabase: new numbered SQL file only (never edit one that was run), RLS select-own-organisation, RPC-only writes, no `service_role`, never run against a real Supabase from the sandbox ("works on Supabase" is a standing gap). A received theme is validated like a local one; newest `edited_at` wins and the older version is kept; nothing is silently deleted; Sharing is OFF by default. No theme contents in logs.
- Apply the Phase 92 selector rule to every new store/selector.
- **TESTING RULE (owner, explicit, repeated on purpose): DO NOT RUN THE FULL TEST SUITE. Never `npm test`, never a bare `npx vitest run`, never the whole `src` folder: run ONLY the required tests. Do NOT run the full test suite in any Phase 165-172 except the Phase 172 gate, and then only if the owner agrees.** Run `npm run typecheck` plus ONLY the test files you wrote/changed and those that could plausibly conflict (theme validate / tokens / starter / themeService, settings schema, ipc, ThemesSection). No build, no dev server. Name them in the phase log; list what you did not run. No repeated checking.
- Theme authoring: `docs/THEME_CREATION_GUIDE.md` (+ `tools/check-theme.mjs`, `docs/themes/`) lets a Claude session turn the owner's description into theme JSON files. Keep it in step with the code: Phase 165 rewrites its section 8, Phases 167 and 169 extend it, Phase 172 confirms it.
- Items marked [A] are unconfirmed assumptions; say so in your phase log.

## 10l. Milestone 17 supersessions (Phases 173-188, releases 0.1.15-0.1.28 and 0.2.0): phone PWA

Read `docs/MILESTONE17_DESIGN.md` before any Phase 173-188. Phase 69 still runs after the last feature phase. Sections 2 and 3 above describe the DESKTOP app; the phone is an additive second target and does not change them (the words "Windows-only, desktop-only" stay true for the desktop app).
- Milestone 17 is additive. No desktop behaviour, schema, file or release step changes. Any change in shared code must keep every desktop test green (run the specific files that could conflict).
- The phone app never imports `electron`, `better-sqlite3` or anything from `src/main`. Phone code lives in `src/pwa/*` and `src/shared/*` only. Shared code stays pure.
- Phone data is IndexedDB only. No SQLite-wasm, no OPFS, no localStorage for bill data.
- Money is decimal strings via `src/shared/money.ts`; totals via `src/shared/calc`; paper thresholds only in `paperConstants.ts`; formats only through the registry (no format-name branching).
- No print, no clipboard image, no TSV copy, no AI features on the phone.
- Real Android behaviour is never "verified" from the sandbox. Everything about the real phone, the share sheet to WhatsApp, persistent storage, installability and Vercel deploys goes in Standing gaps until the owner confirms.
- Sync follows `docs/SYNC_SHARED_STORE_SPEC.md` unchanged (latest wins, loser kept, aside rule, no `service_role`, readable data protected by Supabase Auth + RLS). Never run against a real Supabase from the sandbox. Never commit keys, passwords or the anon key.
- Phone UI: compact first. No large padded cards. Use tokens, not hard-coded colours. Apply the Phase 92 selector rule to every store.
- **TESTING RULE (owner's standing rule, repeated): do NOT run the full test suite in any Phase 173-188 except the Phase 188 gate, and then only if the owner agrees.** Run `npm run typecheck` once plus only the files written or changed plus those that could plausibly conflict. Name them in the phase log. No desktop build, no dev server.
- Docs-only changes need no version bump and no tag. Each code phase bumps the version in `package.json` and both spots in `package-lock.json` as listed in `PHASES.md`.
- Items marked [A] are unconfirmed assumptions; say so in every phase log.

## 10m. Milestone 18 supersessions (Phases 189-196, releases 0.1.32-0.1.39): phone UI layouts

Read `docs/MILESTONE18_DESIGN.md` before any Phase 189-196. Phase 188 (M17 gate) and Phase 69 (release gate) are separate and still run. Sections 2 and 3 above describe the DESKTOP app; the desktop is not touched by this milestone.
- Three NEW phone layouts (`tidy`, `guided`, `inbox`) are switched by the phone setting `ui.layout` (default `classic`). **Classic is the current UI and must not change**: no edit to `src/pwa/ui/ui.css`, `tokens.css`, `themes.css`, `src/pwa/styles/pwa.css`; no change to classic screens. New code goes in NEW files only (`src/pwa/ui/layouts/*`, `src/pwa/ui/kit/*`). `classicParity.test.ts` (DOM snapshot + SHA-256 of the four CSS files) is created first in Phase 189 and runs in every later phase; never edit its snapshot or pins without the owner's approval.
- The layouts are views over the SAME data, sync, share, `*Model.ts` and `src/shared/*` code. Do not edit `src/shared/*` (in particular never change `shared/calc/billTotals.ts` output or the format registry labels: desktop grid, print and snapshots use them). Money is shown through `kit/display.ts` (Indian format over shared `fmtMoney`), never `toFixed`, never raw "12988.00", never number maths (rule 4.3). No format-name branching; plain-word renames are a phone display map keyed by column key.
- Switching layouts never loses or changes bill data and writes nothing to bills, parties, drafts or the outbox. `ui.layout` is a per-phone setting like `theme.name`: not synced, kept in the backup file, unknown value = `classic`.
- Phone only. Names and amounts are never truncated (no ellipsis, no nowrap) in the new layouts; names wrap, the editor name box grows while typing. Whether classic gets the same is an [A] opt-in (`ui.wrapNames`).
- Keep the owner rules in every layout: Create always opens a clean bill (A31), unsaved-changes guard (all guards stay in `App.tsx` above the layout choice), name required, drafts and recovery, share image / PDF only (no print), "Edit on PC" for hybrid and stock transfer, version gate and read-only shown (status pill in new layouts, never hidden).
- Tokens only, no raw colours; Phosphor icons only, no emoji; the larger tokens (16-17 px text, 17-18 px amounts, 48 px touch) are scoped to the new layouts only (`:root[data-layout=...]`). Apply the Phase 92 selector rule to every store / selector.
- Real Android behaviour (look, keyboard, text selection in the growing name box, the docked toolbar, share to WhatsApp, speed) is never "verified" from the sandbox; it goes in Standing gaps until the owner confirms (`docs/M18_DEVICE_CHECKLIST.md`).
- **TESTING RULE (owner's standing rule, repeated on purpose): DO NOT RUN THE FULL TEST SUITE. Never `npm test`, never a bare `npx vitest run`, never the whole `src` folder: run ONLY the required tests. Do NOT run the full test suite in any Phase 189-196 except the Phase 196 gate, and then only if the owner agrees.** Run `npm run typecheck` once plus ONLY the files you wrote or changed and those that could plausibly conflict (the files named in the phase entry and `src/__tests__/importBoundaries.test.ts`). No desktop build, no dev server. Name them in the phase log; list what you did not run. No repeated checking.
- Docs-only changes need no version bump and no tag. Each code phase bumps the version in `package.json` and both spots in `package-lock.json` as listed in `PHASES.md`.
- Items marked [A] are unconfirmed assumptions (`MILESTONE18_DESIGN.md` section 8); say so in every phase log.

## 10n. Milestone 19 supersessions (Phases 197-204, releases 0.1.40-0.1.47): Games (desktop only)

Read `docs/MILESTONE19_DESIGN.md` before any Phase 197-204. Phase 188 (M17 gate) and Phase 69 (release gate) are separate and still run. This milestone is DESKTOP ONLY: do not touch `src/pwa` or anything phone.
- **There is NO games API.** An early RAWG idea was scrapped (it returns data about games, not playable games). Never add RAWG, PokéAPI or any games / data API, key, or network call for games.
- The games are COPIED from public GitHub repos (list in design section 2) into `resources/games/<gameId>/`, not written by us and not rewritten: only minimum recorded patches. **Only repos whose real LICENSE file you opened and which are MIT / BSD / ISC / Apache-2.0 / Unlicense / CC0 are allowed. Never GPL, AGPL, CC-BY-NC, "no licence", or unknown.** Keep each game's LICENSE, list it in `docs/THIRD_PARTY_GAMES.md` and on the Credits screen. If a repo cannot be fetched, ask the owner for a zip; do not guess a licence.
- Every game must pass `tools/audit-games.mjs` (no remote URLs or CDNs, no `fetch` / XHR / WebSocket / `eval` / `new Function`, no trackers, no oversized or binary-executable files). `vendoredGames.test.ts` runs the audit over the real folder permanently.
- Do not ship a game that copies a commercial game's name, art or characters (Mario, Pac-Man, Galaga, Tetris-branded, Flappy-branded ...). MIT covers code, not the name or look. Rename generically, drop copied sprites / sounds, list renames and drops in the phase log.
- Security model: games run only through the private `q3game://<gameId>/` scheme, read-only, per-game origin, in `<iframe sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms">`, per-response CSP, non-`q3game:` requests cancelled. **The app CSP changes by exactly one entry: `frame-src q3game:`.** The renderer and main process make no network call for games. No `unsafe-eval` in game frames.
- Games add no bill / party / item data, no schema or migration, no Supabase / sync change. Per-PC state is the settings `games.state` and `games.enabled` only; high scores live in each game's own `localStorage`.
- The Dashboard tile's visible name is exactly "(?)" and nothing else; it opens a RANDOM game [A]; existing PCs keep their other tiles (a stored `dash.tiles` without `games` reads as the default).
- Stockfish (GPLv3) is NOT shipped unless the owner explicitly agrees (A5 / design rule 10). If Quot3 is ever sold or shared, re-check the IP filter and the GPL decision first.
- Tokens only, Phosphor only, no emoji in Quot3's own UI (game content keeps its own look); Phase 92 selector rule; keyboard first (the way out of a game is the Back button or `Alt+Left`).
- Real Windows behaviour (how a game plays, sound, focus, installer size) is never "verified" from the sandbox; it goes in Standing gaps (`docs/M19_OWNER_CHECKLIST.md`).
- **TESTING RULE (owner's standing rule, repeated on purpose): DO NOT RUN THE FULL TEST SUITE. Never `npm test`, never a bare `npx vitest run`, never the whole `src` folder: run ONLY the required tests.** Do NOT run the full test suite in any Phase 197-204 except the Phase 204 gate, and then only if the owner agrees. Run `npm run typecheck` once plus ONLY the files you wrote or changed and those that could plausibly conflict (named per phase in `PHASES.md`); no desktop build, no dev server; list what you ran and what you did not. Note: `npm run typecheck` stops at 2 pre-existing errors in `src/renderer/components/grid/__tests__/formatSwitch.test.ts` until Phase 197 repairs them (A11).
- Docs-only changes need no version bump and no tag. Each code phase bumps the version in `package.json` and both spots in `package-lock.json` as listed in `PHASES.md`.
- Items marked [A] are unconfirmed assumptions (`MILESTONE19_DESIGN.md` section 5); say so in every phase log.

## 10o. Milestone 20 supersessions (Phases 205-217, releases 0.1.48 and 0.1.49): Games in English

Read `docs/MILESTONE20_DESIGN.md` (then `docs/MILESTONE19_DESIGN.md`) before any Phase 205-217. Everything in 10n still holds. Phase 188 (M17 gate) and Phase 69 (release gate) are separate and still run. Desktop only: do not touch `src/pwa` or anything phone.
- **Why:** 59 of the 66 bundled games have a Chinese interface (only `2048`, `bounce-ball`, `blocks`, `chess`, `snake`, `spider-solitaire`, `tower-defence` are English). Phase 205 hides them by default (`lang` in the manifest, setting `games.showChinese`, default off); Phases 206-215 translate them in batches; Phase 216 is the gate.
- **A translation changes STRINGS ONLY.** Never change game logic, variable or file names, sizes or timing; never rewrite a whole file. Use `tools/games-i18n.mjs` (`extract`, `apply`, `check`, built in Phase 206): it replaces exact strings only and writes a unified diff to `docs/patches/<gameId>-en.diff`. Comments may stay Chinese.
- **No translation API, no key, no network, no machine-translation service.** Claude writes the English in the session. The worksheet `docs/translations/<gameId>.json` (zh + en per string) is data kept in the repo, not shipped.
- **A game is `lang: "en"` only when it is finished:** `check` finds no Chinese in visible text, attributes, string literals or CSS `content`, the audit still passes, and the manifest title and description are English. Never mark a half-translated game `en`; stop at a game boundary and carry the rest forward.
- **Strings used as logic** (keys, comparisons, `split`, `length`, `localStorage`) are marked `risky` in the worksheet; translate every occurrence of a string consistently, never edit code to make English fit. If it cannot be done safely, leave the game `zh` and list it.
- **Licence rules unchanged:** never touch a game's `LICENSE`; `docs/THIRD_PARTY_GAMES.md` records each translation and patch; Credits still lists all 66 games.
- **Games whose content is the Chinese language** (`crossword-cafe`, maybe `star-tarot`, `shan-hai`) are judged in Phase 215; nothing is dropped without the owner's word. (Owner's word given 2026-10-30: `crossword-cafe`, `star-tarot`, `shan-hai` and `starforge-idle` were removed; 62 games remain, all English.)
- **Versions:** Phase 205 is a release gate [A] (0.1.48); Phase 216 is the milestone release gate (0.1.49); Phases 206-215 and 217 do NOT bump or tag (push steps: extract the changed-files zip, `git add .`, `git commit`, `git push origin main`). The owner's session prompt may change this; if it says "no bump unless release gate", follow the phase entry's Version line.
- **TESTING RULE (owner's standing rule, repeated on purpose): DO NOT RUN THE FULL TEST SUITE.** Never `npm test`, never a bare `npx vitest run`, never the whole `src` folder. `npm run typecheck` once plus ONLY the named test files (`gameLanguage`, `vendoredGames`, `manifest`, `gamesI18n`, `importBoundaries` for batch phases); no build, no dev server; list what you ran and what you did not.
- Real Windows behaviour (does the English fit, does the game still play) is never "verified" from the sandbox; it goes in `docs/M20_OWNER_CHECKLIST.md` (written in Phase 216).
- Items marked [A] are unconfirmed assumptions (`MILESTONE20_DESIGN.md` section 7); say so in every phase log.

## 10p. Milestone 21 supersessions (Phases 218-221, release 0.1.50 [A]): page memory and PageUp / PageDown party paging

Read `docs/MILESTONE21_DESIGN.md` before any Phase 218-221. Everything in 10o still holds. Phase 188 (M17 gate) and Phase 69 (release gate) are separate and still run. Desktop only: do not touch `src/pwa` or anything phone.
- **Why:** the owner wants the app to remember the previous page and the position on it, and PageUp / PageDown to step through parties everywhere except new-bill creation.
- **UI state only.** No schema, migration, Supabase, sync, backup or bill-data change. Page memory holds IDs, scroll and the owner's own filter text; never bill content. Remember by ID, never by row number; when the remembered item is gone, land on the nearest neighbour.
- **Create is excluded:** Create always opens a clean bill (D-K15), stores no memory, and keeps PageUp / PageDown as grid paging. Dashboard stays the navigation root (D-K8). The unsaved-work guard (D-K9) and the Create leave guard are unchanged.
- **Esc rule changed [A]:** Esc returns to the previous page (one level), then to the Dashboard; it never goes behind the Dashboard. This replaces "Esc on History / Customers / Settings: Dashboard" of 10d / keyboard rules section 12 and needs the owner's word (his request is quoted in the design); update `routes.test.ts` with the change quoted, do not delete old cases that still hold.
- **PageUp / PageDown:** (a) in a saved bill opened from a list (History first) they step to the next / previous BILL of that list directly, without going back (the owner's word, 2026-11-11): captured `BillContext` of IDs, flattened on-screen order, no wrap, skip deleted, inactive while a cell is being text-edited, Save / Discard / Cancel guard on unsaved changes, Esc returns with the viewed bill selected; the grid's own page keys there move to Ctrl+PageUp / Ctrl+PageDown [A]. (b) On Customers, History with a party in focus and the Items sales panel they step through the PARTIES (no wrap; focus must be in the list or page body, never in an input, dropdown, dialog or menu). Create (new bill) and bills without a list context keep PageUp / PageDown as grid paging. The shortcut registry, the cheat-sheet and the frozen section-8 test change together, each change quoted.
- **Versions:** Phase 221 is the milestone release gate (0.1.50 [A]); Phases 218-220 do NOT bump or tag.
- **TESTING RULE (owner's standing rule): DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files; no build, no dev server; list what you ran and what you did not.
- Real keyboard feel in a real window is never "verified" from the sandbox; it goes in `docs/M21_OWNER_CHECKLIST.md` (written in Phase 221). Items marked [A] are unconfirmed (`MILESTONE21_DESIGN.md` section 7); say so in every phase log.

## 10q. Milestone 22 supersessions (Phases 222-232, release 0.1.51 [A]): local AI suggestions and plain-sentence search

Read `docs/MILESTONE22_DESIGN.md` (then `docs/ITEM_SORTER_SPEC.md`) before any Phase 222-232. Everything in 10p still holds. Phase 188 and Phase 69 are separate and still run. Desktop only: no AI on the phone, do not touch `src/pwa`. This section supersedes "No AI model in v1" (10e) for SUGGESTIONS ONLY.
- **Local only.** The model runs on the owner's PC in an Electron utility process. No network at runtime, no API key, no cloud; bills and party names never leave the PC. Model files ship inside the installer (`extraResources`), pinned to an exact revision with SHA-256s, and are NOT in the repo or the zip.
- **Suggestions only.** The AI never fills a cell, merges a group, changes a rate or saves anything by itself. The one allowed write [A] is an explicit key that copies a suggested item NAME into the active item cell (one undo step).
- **The AI never touches money.** Totals, GST, rounding, quantities, rates and stock stay in the decimal.js engine and `shared/billModel`. A suggestion may display an old rate as text, never write one.
- **Protected tokens.** Numbers, sizes and units are never fuzzy-merged ("505" vs "D7"); reject conflicting candidates before ranking (`shared/items/normalise`, `shared/units/parseUnits`).
- **Order of trust:** owner rules and groups, then near-text matches, then embeddings. Every suggestion shows why.
- **Default OFF and harmless.** `ai.enabled`, `ai.billingPanel`, `ai.itemSuggestions`, `ai.sentenceSearch` default false. With AI off, or the model missing or crashed, behaviour equals 0.1.49 and a failing AI never blocks billing (catch, log once, hide).
- **Speed.** The model never runs in the renderer or the main thread. The billing panel never takes focus or moves the grid cursor and is debounced.
- **Boundary.** `src/renderer/**` and `src/pwa/**` never import `@huggingface/transformers` or `onnxruntime-*` (`importBoundaries.test.ts` enforces it). Pure code lives in `src/shared/ai/*`, runtime in `src/main/ai/*`.
- **One additive migration only:** the vector cache `ai_text_vectors` (Phase 224, keyed by model id + hash of the normalised text, never by bill IDs, not synced). No other schema, sync, Supabase or backup-format change.
- **The sandbox cannot reach `huggingface.co`.** No session downloads a model. The owner (and the GitHub Action) run `tools/fetch-ai-model.mjs`. Tests use the deterministic fake embedder, never a real model and never the network. Tests use invented names only, never the owner's real data.
- **Versions:** Phase 231 is the milestone release gate (0.1.51 [A], or 0.1.50 if the owner releases M21 and M22 together); Phase 223 adds one dependency (exact pin, recorded in `DEPENDENCY_VERSIONS.md`) without a version bump; the other phases do NOT bump or tag.
- **TESTING RULE (owner's standing rule): DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files; no build, no dev server; list what you ran and what you did not.
- The real model, real speed, memory, the packaged install and match quality on real item names are never "verified" from the sandbox; they go in `docs/M22_OWNER_CHECKLIST.md` (written in Phase 231). Items marked [A] are unconfirmed (`MILESTONE22_DESIGN.md` section 12); say so in every phase log.

## 10r. Milestone 23 supersessions (Phases 233-250, releases from 0.1.53 [A]): Price List, billing auto-rate, seat permissions, activity log, auto red-bold, case button

Read `docs/MILESTONE23_DESIGN.md` (then `docs/PRICELIST_IMPORT_SPEC.md`) before any Phase 233-250. Everything in 10q still holds. Phase 188 and Phase 69 are separate and still run.
- The Price List supersedes the "no item catalogue / price list" line in MASTERPLAN. Bills stay free text: the Price List is optional and billing works exactly as before when it is off or empty.
- Rows are data: columns, tiers, categories and tabs are user data; billing asks for a TIER by key and the format → tier mapping is a setting keyed by registry format id. Never branch on a format name (rule 4.4).
- Money is decimal strings only (rule 4.3). A fill goes through the normal grid edit command, one undo step, only on leaving an item cell, never on keystrokes, never when opening a saved bill, never over a rate the owner typed.
- Matching is deterministic and uses protected tokens (10e/10q); **no AI model** is used for the Price List. 10q's "the AI never fills a cell" is about the AI only; the owner explicitly wants this deterministic auto-fill (2026-11-12).
- **Scoped exception to "all branches are equal" (10g): seat 1 is the main branch for the Price List ONLY** (grants edit rights to other seats; sole reader of the Price List activity log). Enforced on the server by RPC; bills, customers and all other data stay equal. Seat 1 cannot lose its rights. No Price List permission applies when shared sync is off.
- Activity log authorship is written server-side inside the push RPC, never taken from the client; only seat 1 can read it.
- Auto red-bold and the case button change run data / text only (no schema, no sync or print change) and are one undo step each.
- Legacy import reads ONLY the `inv_*` tables, never `bills`; the legacy DB is private business data (never commit, log or embed; tests use invented names); Phase 237 needs the owner to attach `bills_data.db`.
- One additive desktop migration `0011_price_list.sql` (release notes line becomes `schema: 12`); one new numbered Supabase file `18_price_list.sql` (never edit one that was run); the phone gets a new IndexedDB upgrade step (never edit a shipped step).
- Classic phone layout and its pinned files (`ui.css`, `tokens.css`, `themes.css`, `pwa.css`, DOM snapshot) are not touched without the owner's approval; new phone screens go in the new layouts (`tidy`, `guided`, `inbox`). The phone has no AI; the Price List matching is deterministic, not AI.
- Never run anything against a real Supabase; "works on Supabase", the real phone, real Windows behaviour, grid smoothness with the strip on, are never "verified" from the sandbox: Standing gaps (`docs/M23_OWNER_CHECKLIST.md`, written in Phase 249).
- **TESTING RULE (owner's standing rule): DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files; no build, no dev server. Known pre-existing failures (compare against the previous zip before calling anything a regression): `keyboardAcceptance.test.ts` (2), `settingsPage.test.ts` (6), one `historyPage.test.ts` case, `indexer.test.ts` fixtures (see the Phase 230/231 logs).
- Items marked [A] are unconfirmed (`MILESTONE23_DESIGN.md` section 11); say so in every phase log.

## 10s. Milestone 24 supersessions (Phases 251-274, releases 0.1.56 [A] and 0.1.57 [A]): master Supabase, one-code onboarding, Seat-1 admin, company profile, quick fixes

Read `docs/MILESTONE24_DESIGN.md` before any Phase 257-274 (Phases 251-256 need only their own entry). Everything in 10r and earlier still holds. Phase 188 and Phase 69 are separate and still run.
- **The master is OPTIONAL and ADDITIVE.** A company that is not linked, and a device set up the old way, behave exactly as 0.1.55. The master NEVER holds bills, Price List data or any company data except the registry, seat credentials, device tokens and the company profile. Sync keeps going device <-> its company project; it must never depend on the master being up.
- **No existing device may break.** Never change a shipped vault / secret-store format in a way an old blob cannot be read (extend with OPTIONAL fields only), never change a numbered SQL file that was run (new numbered file instead), never force a re-login, never wipe local data when a seat is removed.
- **Secrets:** a company's service_role key exists only sealed inside the master and, for one request, in the memory of seat 1's desktop during "Link to master"; it is never stored, logged, backed up, put in diagnostics or tests (tests use invented strings). Codes, passwords, device tokens and `*_enc` values go through `shared/master/redact.ts` before any log. `redeem` returns the same error for wrong / revoked / expired codes and is rate limited.
- **Admin is enforced on the master** (device token with `seat_no = 1`), never only in the client. Seat 1 cannot be reset or revoked through the app. 15 seats max (the company SQL allows 50, the master caps at 15).
- **Supabase files:** the company-project series stays `supabase/sql/NN_*.sql` (next free number 21, written in Phase 256); the master has its OWN series `supabase/master/M01_*.sql` and `supabase/master/functions/`. Never run anything against a real Supabase from the sandbox; "works on Supabase" is a standing gap closed only by `docs/M24_OWNER_CHECKLIST.md` (written in Phase 273).
- **Shared master code** lives in `src/shared/master/` and must run in Electron main, the PWA and Deno: no Node-only or DOM-only imports, no new npm dependency.
- **Phone:** the classic layout and its pinned files are not touched without the owner's approval (10r); new phone screens go through the shared bootstrap / new layouts. The phone's one-field screen keeps an "Advanced" door to the old form [A].
- **AI:** from Phase 254 the Create-page AI switch is hidden while `ai.enabled` is off (supersedes the Phase 226 "always visible" note). Defaults stay all-off.
- **TESTING RULE unchanged: DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files. Known pre-existing failures: see 10r.
- Items marked [A] are unconfirmed (`MILESTONE24_DESIGN.md` section 11); say so in every phase log.

## 10t. Milestone 25 supersessions (Phases 275-297, releases 0.1.62 [A], 0.1.63 [A], 0.1.64 [A]): backup cap, phone Payments (QR), per-phone rights, data protection and restore, Profile page, Country Wars

Read `docs/MILESTONE25_DESIGN.md` before any Phase 278-297 (Phases 275-277 need only their own entry). Everything in 10s and earlier still holds. Phase 188 and Phase 69 are separate and still run. The plan was read from the 0.1.61 code.
- **Backups (desktop):** only the newest 3 automatic backups are kept; the newest 3 of each `pre-*` safety kind are kept; manual backups are NEVER deleted by code. A prune never deletes the file just created and never empties a kind.
- **The master holds ONE more item: the company payments list** (bank / UPI details, jsonb on `companies`, `payments_version`). Still no bills, no Price List data, no company records. Bank account numbers, UPI ids and IFSC codes go through `shared/master/redact.ts` before any log, diagnostic or test output (the keys are added in Phase 279). Master SQL series: next file `M05`; company-project SQL series: next file `23` (rights). Never edit a numbered SQL file that was run; never run anything against a real Supabase from the sandbox.
- **Phone rights apply to PHONES only** (owner decision D4). They are per seat, set by seat 1 on the desktop, like the Price List rights; seat 1 always has every right. Existing seats keep everything at migration; new seats start from the Staff preset [A]; an old company project that does not know the rights answers "not available" and the phone then has everything. Rights hide and block IN THE APP: the records still sit on the phone and the shared image / PDF still carry customer address and contact (owner decision D6). Real server-side withholding is NOT part of M25. Never describe the flags as "secure" or "leak-proof" anywhere in the UI or the docs.
- **The Payments page and the Profile page are reachable from Settings** so every layout, classic included, can open them. The classic layout and its pinned files (`ui.css`, `tokens.css`, `themes.css`, `pwa.css`, the DOM snapshot) are not touched without the owner's approval (10r); if `classicParity` would have to change, STOP and ask.
- **Payments reproduce the owner's original page exactly:** the default payees, the three URL shapes and the amount rule are tested against `docs/reference/qr_payments_source/index.html`. The QR library is bundled, never loaded from a CDN. The QR image is its own image, never inside the bill image, and carries no account number.
- **Data protection is honest:** a browser can clear everything including the sync login; the app makes loss rare, restores with ONE code, warns about unsynced bills (warn only, nothing is blocked) and re-checks itself against the server. Never write that the data "cannot be lost".
- **Games:** the owner's own game is accepted through the own-game manifest rule of Phase 277 only; the game frame still allows no network, so a game may not load fonts, images or scripts from outside.
- **TESTING RULE unchanged: DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files. Known pre-existing failures: see 10r and the Phase 273 / 0.1.61 notes in `PHASE_STATUS.md`.
- Items marked [A] are unconfirmed (`MILESTONE25_DESIGN.md` sections 3 and 9); say so in every phase log.

## 10u. Milestone 26 supersessions (Phases 299-313, releases 0.1.66 [A], 0.1.67 [A], 0.1.68 [A]): Android app (Capacitor), native SQLite, GitHub-bundled APK, self-updating

Read `docs/MILESTONE26_DESIGN.md` before any Phase 299-313 (it is short; section numbers are quoted in the phase entries). Everything in 10t and earlier still holds EXCEPT the three supersessions below. Phase 188 and Phase 69 are separate and still run. The plan was read from the 0.1.65 code. **Nothing in M26 was built or run when it was planned.**
- **Superseded (owner, 2026-12-02):** the Milestone 17 rules "PWA only, no Capacitor / native wrapper", "IndexedDB only, no SQLite" and `MASTERPLAN.md` section 17 "no native, TWA or Capacitor builds" no longer apply to the ANDROID APP. They still apply to the PWA (IndexedDB, Vercel), to iOS (not built), to the Play Store (not used), to a TWA (not used) and to SQLite-wasm / OPFS (never used).
- **Three sides, three stores, one sync:** exe = SQLite (better-sqlite3, unchanged); PWA = IndexedDB (unchanged); app = native SQLite (`@capacitor-community/sqlite`). They share nothing but the Supabase sync (no protocol change, no SQL, no master change). The app is its own seat / branch. There is no in-place IndexedDB -> SQLite migration; moving data = Export / Import or the one-code restore.
- **All phone data access goes through the `PhoneStore` interface** (Phase 300); from Phase 304 no file outside the IndexedDB driver may touch `indexedDB` / `.idb` (a source-scan test enforces it). Stored values are JSON-safe plain data; a `CryptoKey` is never stored through `put`. The "change commits with the bill" atomicity (outbox row, record state, PO counter inside the save transaction) is part of the contract and is tested on both drivers.
- **Refactor phases (300-304) must not change behaviour.** Existing tests are updated, never deleted; the classic layout and its pinned files (`ui.css`, `tokens.css`, `themes.css`, `pwa.css`, the DOM snapshot) are not touched without the owner's approval (10r); if `classicParity` would have to change, STOP and ask.
- **Capacitor identity is frozen once, in Phase 299** (`appId`, `androidScheme`, hostname, NO `server.url`). Never change it afterwards: it changes the WebView origin and the app forgets its localStorage.
- **Native code stays lazy and separate:** `src/pwa/native/**` and `src/pwa/data/sqlite/capacitor*.ts` are loaded by dynamic `import()` only when `isNativeApp()`; the browser PWA bundle must not carry them; `better-sqlite3` is imported ONLY by the Node test driver (one named `importBoundaries` exception). The browser PWA behaviour is unchanged.
- **Releases (D2):** from Phase 309 ONE tag builds the exe AND the signed APK and attaches the exe, `.blockmap`, `latest.yml`, `Quot3-X.Y.Z.apk`, `quot3-web-X.Y.Z.zip` and `quot3-web.json` to ONE GitHub Release. The manifest is uploaded LAST. `release.yml` may be edited ONLY in Phase 309; the desktop steps are copied unchanged; do not touch `electron-builder.yml`, `updaterPort.ts` or the `publish:` block. A change that must reach the app needs a tag (the old "phone only: no tag" rule applies to the PWA on Vercel only).
- **Signing:** no certificate, no Play Store. The APK is signed with the owner's self-made keystore from four GitHub secrets; never print, commit or log a secret; the keystore file is never in the repo. The same keystore must sign every APK. Say plainly that losing it means a full uninstall.
- **Updates:** the web layer updates through the manifest + zip (SHA-256 checked, applied only through `canApplyUpdate`, rolled back if the new bundle does not start); the native layer is a new APK found through `minNative` and opened in the system browser (no in-app installer, no extra permission [A]). Never apply a bundle while a bill is unsaved. Never write "verified" for anything that needs a real phone or a real GitHub run.
- **Honesty:** the app's database is NOT encrypted at rest (D10); the sync login key sits in Android Keystore; never write "secure", "encrypted" or "cannot be lost" about the app's data. Play Protect may warn on first install of a sideloaded APK; say so, do not hide it.
- **TESTING RULE unchanged: DO NOT RUN THE FULL TEST SUITE.** `npm run typecheck` once plus ONLY the named test files. Builds: only where a phase says (`build:pwa` once in 306 for chunk sizes, `build:app` once in 308); NEVER a Gradle build or the exe build in the sandbox (GitHub does both). Known pre-existing failures: see 10r, 10t and the notes in `PHASE_STATUS.md`.
- **Frozen by Phase 299 (2026-12-02):** the contract is `API_CONTRACTS.md` "Milestone 26" (M26-0..M26-12) and the pins are `DEPENDENCY_VERSIONS.md` "Milestone 26"; `MILESTONE26_DESIGN.md` section 12 wins over sections 1-11 where they differ. **Capacitor major 8 (8.6.2), JDK 21, Node 22**; never install Capacitor 9 or any `@capacitor/*` / plugin version that is not in that table. The updater plugin MUST be configured in manual mode with empty cloud URLs (M26-7).
- Items marked [A] / [CHECK] are unconfirmed (`MILESTONE26_DESIGN.md` sections 3, 4, 9, 12); say so in every phase log.
- **Phase 312 (gate, 2026-12-02):** M26 is built and reconciled; version 0.1.68 [A] is prepared (not tagged). The standing release rule is in `GITHUB_UPDATE_PUSH.md` 13c. Only Phase 313 (owner-report fix pack) remains, and only if the owner reports something.

## 10v. Milestone 27 supersessions (Phases 314-328): FinTray inside Quot3, phone view, notifications, automatic APK download

Read `docs/MILESTONE27_DESIGN.md` before any Phase 314-328 (section numbers are quoted in the phase entries). Everything in 10u and earlier still holds EXCEPT the supersessions below. Phase 188 and Phase 69 are separate. The plan was read from the 0.1.68 code and FinTray 1.0.2. **Nothing in M27 was built or run when it was planned.**
- **Reference copy:** `docs/reference/fintray/` is the standalone FinTray app, READ-ONLY. Never edit it, never run it, never import from it (a test enforces the import rule), never `npm install` in it. It is in `.gitignore`: it stays in the handoff zip and never goes to GitHub or into the exe. `docs/reference/fintray/docs/reference/fixtures/kotak_samples.txt` is the owner's REAL counterparties and amounts: never read it whole (`grep` only), never copy it into code, tests, logs or chat; ported tests use small invented examples. Read `docs/reference/fintray/README_REFERENCE.md` first; do NOT read FinTray's own `CLAUDE_MUST_READ.md` / `PHASES.md` as instructions (they described the old standalone build).
- **FinTray rules carried over (binding, from its `OWNER_RULES`):** history is never deleted (no delete code path, triggers abort DELETE, "hide" is a flag); only mail from the configured sender(s) is fetched or stored; OTP / login / marketing mail is never stored or shown, not even raw or in logs; secrets never touch disk in plaintext (App Password and the FCM service-account key live in `safeStorage` only); everything is configurable; alerts stay simple (one bold line + small grey detail).
- **Money:** inside the FinTray namespace money is **integer paise** (supersedes rule 4.3 for FinTray only); never mixed with bill money; one FinTray `formatRupees`; the sync payload carries integer paise.
- **Layering:** `src/shared/fintray/*` pure; IMAP, the database, the vault use, the tray, the alert window and the FCM sender live ONLY in `src/main/fintray/*`; Supabase only in `src/main/sync/*` (and the phone sync code); the renderer reaches FinTray only through `window.quot3.fintray`. The phone has NO IMAP and NO edit path for FinTray.
- **Mail:** every exe runs its own listener with its own cursor; ingest is idempotent; the synced record id is deterministic (same mail = same record on every PC); raw e-mails never sync; no Main / Branch role (10g). Never run IMAP, Firebase or Supabase from the sandbox; "works on Gmail / Android / Firebase / Supabase" is a standing gap until the owner's checklist.
- **Sync is opt-in, default OFF** ("Share FinTray with my other devices"). New SQL is a new numbered file (`24`-`26`, re-checked in 314); never edit one that was run; never run against a real Supabase; no `service_role` ships.
- **One permission:** the seat flag `seeFintray` (12th flag, default OFF for seats other than 1 [A]), phones only (M25 D4: the exe is not restricted), ALSO enforced by the server's pull filter; never say "secure" or "leak-proof" beyond what is true.
- **Notifications:** exe = the card window; Android app = local notification + FCM push (generic text by default [A]); **PWA = none** (no service-worker push, no Notification API). The Firebase project, `google-services.json` and the service-account key are the owner's: never commit, print or log them (`.gitignore`, CI secret).
- **Native bundle once (D12):** all native changes (push, local notifications, installer plugin, FileProvider, manifest) go in Phase 315's ONE APK; never `capacitor.config.ts` `appId` / `androidScheme` / hostname; `release.yml` may be edited only in 315 (secret + Android job) and, if needed, 316 (manifest step); desktop steps untouched. After 315 every change ships as a web update, so later phases must NOT need a native change; if one does, STOP and ask.
- **Automatic APK download (D13)** supersedes M26's "no in-app installer / no `REQUEST_INSTALL_PACKAGES`": the app may download the APK, verify SHA-256 + size, and open Android's own installer; **never a silent install**, always the user's tap. Wi-Fi only by default. The same keystore signs every APK.
- **Classic phone layout is untouched** (10r / 10t / 10u): no edit to `ui.css`, `tokens.css`, `themes.css`, `pwa.css`; the FinTray entry is a Settings / Profile row, not a tab or Home card; if `classicParity` would change, STOP and ask.
- Apply the Phase 92 selector rule to every new store / selector. Tokens only; Phosphor only; no emoji; every FinTray action has a shortcut + palette entry (rule 4.7).
- **Phase 314 (DONE 2026-12-07, docs only) froze the contract: read `API_CONTRACTS.md` "Milestone 27" (M27-0 to M27-17) before any Phase 315-328. Its corrections WIN over the design doc and the phase text:** the update manifest stays `format: 1` with three OPTIONAL APK fields (a `format: 2` would make every installed app ignore updates); FinTray has its OWN `fintray.db` file (never a bill-database migration); the server hides `fintray_*` kinds from `sn_pull` and serves them only through `qt_fintray_pull` to a seat with `seeFintray`; push de-duplication uses the notification `tag`; `mailparser` is pinned 3.15.0; no background APK download job in v1; versions 0.1.69-0.1.78 are assigned per phase (M27-16). Owner steps: `docs/M27_OWNER_CHECKLIST.md` (all boxes EMPTY).
- **TESTING RULE (owner's standing rule, repeated): do NOT run the full test suite in any Phase 314-328 except the Phase 327 gate, and then only if the owner agrees.** Run `npm run typecheck` once plus ONLY the files written or changed and those that could plausibly conflict. Name them in the phase log; list what was not run. No desktop build, no dev server. Docs-only phases need no version bump and no tag.
- Items marked [A] are unconfirmed assumptions and [CHECK] are unverified facts; say so in every phase log.

- **Phase 327 (DONE 2026-12-09) closed M27:** version 0.1.78 [A], `nativeSince` 169, no tag; nothing real verified; the owner's `docs/M27_OWNER_CHECKLIST.md` (all boxes EMPTY) is the only proof. Phase 328 runs only on the owner's report.

## 10w. Milestone 28 supersessions (Phases 329-341): Quot3 for Windows 7 (a second, "legacy" edition)

Read `docs/MILESTONE28_DESIGN.md` before any Phase 329-341 (section numbers are quoted in the phase entries). Everything in 10v and earlier still holds EXCEPT the supersessions below. **Nothing in M28 was built or run when it was planned; the feasibility study ran in a scratch folder only.**
- **THE SAFETY RULE (owner's words: "without risking anything on the current version, additions only"):** the modern edition (Electron 44, Windows 10/11) must behave exactly as before. (1) Never change the root `package.json` / `package-lock.json` dependencies (the gate's version bump is the only edit); the legacy edition has its OWN `legacy/package.json` + lockfile. (2) Never edit `electron-builder.yml`, `electron.vite.config.ts`, `vite.pwa.config.ts`, `capacitor.config.ts` or anything under `android/`; the legacy edition has its own config inside `legacy/`. (3) An edit to an existing `src/` file is allowed ONLY if it is tiny, additive, behaves identically with the edition switch OFF, and the file's existing tests pass UNCHANGED; say so in the phase log for every such edit. (4) Prefer REPLACING a module by alias in the legacy build over editing it. (5) `release.yml` may gain ONE additive job (Phase 338); no existing job or step is edited and the modern release never waits for the legacy job. (6) If any of this cannot be kept, STOP and ask.
- **The edition switch:** `src/shared/edition.ts` (`IS_LEGACY = false`, `FEATURES` all true). The legacy build aliases it to `true` / the reduced feature set. No `define` globals, no run-time OS sniffing for edition logic.
- **Dropped in the legacy edition (stubbed, never deleted from the repo):** FinTray, local AI and sentence search, games and `q3game://`, 3D / shader theme backgrounds. A dropped feature is either fully hidden or fully answered with a plain "not available in this edition": never half-visible, never a crash. Add anything else a phase finds to the register in design section 8 and its log.
- **Runtime facts:** the legacy app runs on Electron 22.x (Node 16, Chromium 108): no global `fetch`, no `AbortSignal.timeout`, no `structuredClone`, no `Object.groupBy`, no `toSorted`, no `protocol.handle`, no `net.fetch`; the legacy build TOOLS run on Node 22 (CI). Shim in `legacy/shims/*`, never in shared source.
- **Windows 7 window:** normal frame; no `titleBarOverlay`.
- **Lockstep (design D4):** the legacy edition ships in every tag; a phase that adds a migration or a sync record kind states its effect on the legacy edition; the legacy edition refuses (without writing) a database with a migration it does not know. Sync wire format, SQL and encryption never differ between editions.
- **Identity [A]:** own `APP_ID`, product name, executable, install folder and data folder (D3); own update channel `legacy` (`legacy.yml`) and installer name `Quot3-Legacy-Setup-<version>.exe` (D5, D6). The modern updater must never select a legacy asset and the legacy updater never a modern one.
- **No local build:** GitHub builds both installers (rule at the top). Never run the legacy installer or any "works on Windows 7" claim as verified: only `docs/M28_OWNER_CHECKLIST.md` proves it. Windows 7 is out of Microsoft support: say so once (About line, release notes), never call the edition secure.
- **TESTING RULE (owner's standing rule, repeated): do NOT run the full test suite in any Phase 329-341 except the Phase 340 gate, and then only if the owner agrees.** `npm run typecheck` once (plus the legacy typecheck once from Phase 330 on) plus ONLY the files written or changed and those that could plausibly conflict. Name them in the phase log; list what was not run. Docs-only phases need no version bump and no tag.
- Items marked [A] are unconfirmed assumptions and [CHECK] are unverified facts; say so in every phase log.

## 11. Before you finish — checklist

- [ ] Only this phase's scope was touched
- [ ] Existing files edited in place wherever possible; any full rewrite is justified in `PHASE_STATUS.md`
- [ ] `npm run typecheck` passes and the phase's own tests / verify step actually ran (and anything not run is listed as a standing gap)
- [ ] No floating-point money math; no format-name branching; no hardcoded thresholds outside the constants file
- [ ] Renderer imports nothing from `electron`, Node built-ins, or `src/main`
- [ ] New shortcuts registered in `src/shared/shortcuts.ts` and visible in the command palette
- [ ] No emoji in any UI; no hardcoded colors, shadows or radii in components — tokens only
- [ ] `PHASE_STATUS.md` updated (done/partial, date, decisions, known issues, next phase)
- [ ] `PROJECT_STRUCTURE.md` and `API_CONTRACTS.md` updated in place if structure or contracts changed
- [ ] Exactly ONE phase was done this session (the next one was NOT started); steps done / left are logged
- [ ] The whole project re-zipped per Section 8 and presented

Then hand the zip back. That's the end of your session's job.

- **Phase 340 (DONE 2026-12-18) closed M28:** version 0.1.79 [A], no tag; nothing real verified; the owner's `docs/M28_OWNER_CHECKLIST.md` (all boxes EMPTY) is the only proof. Phase 341 runs only on the owner's Windows 7 report.
