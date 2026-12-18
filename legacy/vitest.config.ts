// Run with the ROOT's vitest (the legacy install has no test runner): npx vitest run --root .. --config legacy/vitest.config.ts
export default { test: { environment: 'node', include: ['legacy/__tests__/**/*.test.ts'] } }
