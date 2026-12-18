# Quot3

Windows desktop quotation app — keyboard-first, local-first, Excel-like grid, GST / non-GST formats, rough and professional printing (A5/A4), one-key copy-as-image for WhatsApp, party autocomplete, history/customers/dashboard, undo/redo, optional multi-branch sync through Supabase (today an encrypted postbox; Milestone 12 replaces it with a shared, versioned notebook).

**Status:** Phases 0–68 and 70–91 built; Milestones 9, 10 and 11 (Phases 92–127: fixes, item sorter, post-Phase-115 bugs/features) built or planned; Milestone 12 (Phases 128–143, shared-notebook sync) and Milestone 13 (Phase 144, print position fix) planned 2026-10-12; Milestone 17 (Phases 173–188, the Android phone PWA on Vercel, docs in `docs/MILESTONE17_DESIGN.md`) planned 2026-10-21; Milestone 18 (Phases 189–196, three new phone layouts switched in phone Settings, classic stays the default, docs in `docs/MILESTONE18_DESIGN.md`) planned 2026-10-22, docs only, nothing built; Milestone 19 (Phases 197–204, a desktop Games page with bundled open-source playable games and chess, no API, plus the "(?)" Dashboard tile, docs in `docs/MILESTONE19_DESIGN.md`) planned 2026-10-29, docs only, nothing built; Milestone 21 (Phases 218-221, page memory and PageUp / PageDown party paging, docs in `docs/MILESTONE21_DESIGN.md`) and Milestone 22 (Phases 222-232, local AI: party purchase history in the billing screen, Items suggestions, plain-sentence search, docs in `docs/MILESTONE22_DESIGN.md`) planned 2026-11-11, docs only, nothing built; then the Phase 69 release gate — see `PHASE_STATUS.md`, `docs/MILESTONE8_DESIGN.md` and `docs/MILESTONE9_DESIGN.md`, `docs/ITEM_SORTER_SPEC.md`, `docs/MILESTONE11_DESIGN.md`, `docs/MILESTONE12_DESIGN.md` and `docs/SYNC_SHARED_STORE_SPEC.md`.

**Milestone 24 (Phases 251-274, planned 2026-11-13):** a master Supabase project so a new phone / PC needs ONE code, seat 1 manages up to 15 seats from the desktop, company logo / name / contact / address are inherited, plus quick fixes (Dashboard, Price List, AI-off). Design: `docs/MILESTONE24_DESIGN.md`. **One phase per free Claude session; the next phase is in `PHASE_STATUS.md` -> Current state.**

**Milestone 25 (Phases 275-297, planned 2026-11-24):** desktop backups keep only the newest 3; the owner's QR page becomes a phone Payments feature (editable banks / UPI synced through the master, QR for a chosen bill as its own image); seat 1 sets per-phone rights (hide customer address / contact, lock the Price List, sales, export and more); phone data protection, one-code restore and a daily self-check against the server; a phone Profile page; phone share image loses the duplicate "Adjustments total" row; the owner's game Country Wars joins the desktop Games. Design: `docs/MILESTONE25_DESIGN.md`. **One phase per free Claude session; the next phase is in `PHASE_STATUS.md` -> Current state.**

**Milestone 26 (Phases 299-313, planned 2026-12-02):** an installable Android app (Capacitor) built from the phone web app, with its own native SQLite database, signed by GitHub Actions with a self-made keystore (no certificate, no Play Store) and attached to the same GitHub Release as the Windows installer, plus a self-update path so a pushed tag reaches the installed app. The PWA (IndexedDB, Vercel), the app (SQLite) and the exe (SQLite) stay independent and meet only through the Supabase sync. Design: `docs/MILESTONE26_DESIGN.md`; owner checklist: `docs/M26_OWNER_CHECKLIST.md`. **One phase per free Claude session; the next phase is Phase 299 (docs only); see `PHASE_STATUS.md` -> Current state.** Nothing in this milestone has been built or run yet.

**Milestone 28 (Phases 329-341, planned 2026-12-18, docs only):** a second, "legacy" Windows 7 edition of the exe (Electron 22) built from the same source in its own `legacy/` folder and published in the SAME GitHub Release beside the current exe, each edition updating only itself (`latest.yml` vs `legacy.yml`). It keeps bills, rates, history, printing, backups and both sync modes; FinTray, local AI, games and 3D theme backgrounds are dropped there. The current Windows 10/11 edition is not changed (additions only). Design: `docs/MILESTONE28_DESIGN.md`; owner checklist: `docs/M28_OWNER_CHECKLIST.md`. **Status 2026-12-18: Phases 329-340 are DONE (the gate, version 0.1.79 [A], no tag); nothing was run on a real Windows 7 PC or on GitHub. Phase 341 runs only on the owner's report (see `PHASE_STATUS.md` -> Current state).**

## For the owner: starting a phase
1. Unzip this project.
2. Open a new Claude.ai session, upload the zip.
3. Send exactly this (replace NN with the next phase number from `PHASE_STATUS.md`):

> Read `CLAUDE_MUST_READ.md` inside the zip first, then `DEPENDENCY_VERSIONS.md`, then commence Phase NN. Don't extract the entire zip — extract only what's required for this phase. Don't list the archive. Read the minimum to understand, write everything from that understanding, extract only what's needed to verify. Skip anything you can skip. Deliver the output zip in this session without exhausting the 5-hour limit. Do not read any skill .md files.

4. Take the returned `quot3_phaseNN.zip` into the next session.

Some phases will ask you for something only you have: the app icon (Phase 63), the party Excel format (Phase 47), Supabase details (Phases 51–52; from Milestone 12 the Supabase project, the generator query's license key and the email/password logins — Phases 129 and 140), sample bills (Phases 33/40), a look at the Professional print layout (Phase 34). They are listed in `PHASE_STATUS.md` → "Awaiting from owner".

## For you, locally (after Phase 1)
Requires Node 22 and Windows 10/11 for the real app.
```
npm install
npm run dev        # launches the Electron app
npm test           # unit tests
npm run typecheck
```
Your data lives in `%LOCALAPPDATA%\Quot3\` (database, backups, themes, logs). Delete `quot3.db` there to start fresh while testing.

## Where things are
Start with `CLAUDE_MUST_READ.md`. Owner rules live in `docs/reference/` (requirements, keyboard/cell rules, undo/redo, paper engine, extra-column units).
