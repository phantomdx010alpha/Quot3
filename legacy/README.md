# legacy/ - Quot3 for Windows 7 (Milestone 28)

A second edition of Quot3 for Windows 7 / 8 / 8.1 (Electron 22.3.27 = Node 16, Chromium 108). It builds the SAME `src/` as the
modern edition. Nothing in the modern edition (root dependencies, `electron-builder.yml`, `electron.vite.config.ts`, workflows) is edited.

## How it differs
- Own `package.json` + `package-lock.json` here (exact pins in `DEPENDENCY_VERSIONS.md`, "Milestone 28 FINAL PINS"). Install ONLY here, with `npm ci --ignore-scripts`.
- Build-time module swap: `shims/legacySwap.ts` replaces whole source modules by files under `shims/` (map in `shims/swapMap.ts`). `src/shared/edition.ts` becomes `shims/edition.ts` (`IS_LEGACY = true`, every feature off).
- FinTray, local AI, games and 3D theme scenes are stubbed (Phase 331+), never deleted from the repo.
- Targets: main / preload `node16`, renderer `chrome108`. Own data folder and update channel (`legacy.yml`) in later phases.

## Checks
- `npm run typecheck` (inside `legacy/`): compiles `shims/**` and `__tests__/**`; `shims/__conformance.ts` proves each shim fits the module it replaces.
- `npm test`: the legacy-only tests in `__tests__/`.

## CI
GitHub builds the installer (Phase 338 adds the additive `desktop-legacy` job). Do not build or run it locally. "Works on Windows 7" is proven only by `docs/M28_OWNER_CHECKLIST.md`.
Windows 7 and Electron 22 are out of support: this edition is for old PCs and is never described as secure.
