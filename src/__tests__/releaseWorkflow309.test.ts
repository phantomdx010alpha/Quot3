import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Phase 309 (M26-9). The YAML is never run here (GitHub runs it); these tests read the text and pin what must not drift. */
const wf = readFileSync('.github/workflows/release.yml', 'utf8').replace(/\r\n/g, '\n')

function job(name: string): string {
  const m = new RegExp(`^  ${name}:\\n`, 'm').exec(wf)
  if (!m) throw new Error(`job ${name} not found`)
  const rest = wf.slice(m.index + m[0].length)
  const next = /^ {2}[a-z][\w-]*:\n/m.exec(rest)
  return rest.slice(0, next ? next.index : undefined)
}
const jobNames = [...wf.slice(wf.indexOf('\njobs:\n')).matchAll(/^ {2}([a-z][\w-]*):\n/gm)].map((m) => m[1])
const lineOf = (text: string, needle: string) => text.indexOf(needle)

/** The desktop steps exactly as they were before Phase 309 (the "create the release first" step moved to release-notes). */
const DESKTOP_UNCHANGED = [
  `      - uses: actions/checkout@v4\n\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n          cache: npm\n`,
  `      - name: Check the tag matches package.json version\n        shell: bash\n        run: |\n          PKG="v$(node -p "require('./package.json').version")"\n          if [ "$GITHUB_REF_NAME" != "$PKG" ]; then\n            echo "Tag $GITHUB_REF_NAME does not match package.json version $PKG"\n            exit 1\n          fi\n`,
  `      # electron-builder takes owner/repo for the update address from package.json \`repository\`.\n      - name: Point package.json repository at this repo\n        shell: bash\n        run: npm pkg set repository.type=git repository.url="https://github.com/\${GITHUB_REPOSITORY}.git"\n\n      - run: npm ci\n`,
  `      - name: Cache the AI model\n        uses: actions/cache@v4\n        with:\n          path: resources/ai-models\n          key: ai-model-\${{ hashFiles('src/shared/ai/modelConfig.ts') }}\n      - name: Fetch the AI model\n        shell: bash\n        run: node --experimental-strip-types tools/fetch-ai-model.mjs --skip-if-unpinned\n`,
  `      - run: npm run release\n        env:\n          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}\n`
]

describe('release.yml (Phase 309)', () => {
  it('has the three jobs in order, the same trigger and permissions', () => {
    expect(jobNames.filter((n) => n !== 'desktop-legacy')).toEqual(['release-notes', 'desktop', 'android']) // Phase 338: the one additive legacy job is pinned in legacy/__tests__/workflowLegacyJob.test.ts
    expect(wf).toContain("on:\n  push:\n    tags:\n      - 'v*'")
    expect(wf).toContain('permissions:\n  contents: write')
    expect(job('release-notes')).toContain('runs-on: ubuntu-latest')
    expect(job('desktop')).toContain('runs-on: windows-latest')
    expect(job('android')).toContain('runs-on: ubuntu-latest')
  })

  it('release-notes keeps the schema: line and creates the release first', () => {
    const j = job('release-notes')
    expect(wf.match(/--notes "schema: \$\{SCHEMA\}"/g)?.length).toBe(1)
    expect(j).toContain('--notes "schema: ${SCHEMA}" --generate-notes')
    expect(j).toContain('SCHEMA=$(ls src/main/db/migrations/*.sql | wc -l | tr -d \' \')')
    expect(j).toContain('gh release view "$GITHUB_REF_NAME" --repo "$GITHUB_REPOSITORY"')
  })

  it('desktop steps are the old ones, unchanged and in the same order; it no longer creates the release', () => {
    const j = job('desktop')
    expect(j).toContain('needs: release-notes')
    let at = -1
    for (const piece of DESKTOP_UNCHANGED) {
      const i = j.indexOf(piece)
      expect(i, piece.slice(0, 60)).toBeGreaterThan(at)
      at = i
    }
    expect(j).not.toContain('gh release create')
    expect(j).not.toContain('android')
    expect(wf.match(/npm run release/g)?.length).toBe(1)
  })

  it('android runs beside desktop (needs only release-notes) with Node 22 and JDK 21', () => {
    const j = job('android')
    expect(j).toContain('needs: release-notes')
    expect(j).not.toMatch(/needs:.*desktop/)
    expect(j).toContain('node-version: 22')
    expect(j).toContain('java-version: 21')
    expect(j).toContain('distribution: temurin')
    for (const s of ['npm ci', 'npm run build:app', 'npx cap sync android', './gradlew assembleRelease', 'apksigner', 'verify']) expect(j).toContain(s)
    expect(lineOf(j, 'npm run build:app')).toBeLessThan(lineOf(j, 'npx cap sync android'))
    expect(lineOf(j, 'npx cap sync android')).toBeLessThan(lineOf(j, './gradlew assembleRelease'))
    expect(lineOf(j, 'apksigner')).toBeGreaterThan(lineOf(j, './gradlew assembleRelease'))
  })

  it('uses the exact asset names', () => {
    const j = job('android')
    expect(j).toContain('Quot3-${VERSION}.apk')
    expect(j).toContain('quot3-web-${VERSION}.zip')
    expect(j).toContain('quot3-web.json')
    expect(j).toContain('tools/make-web-manifest.mjs')
    expect(j).toContain('cd dist-app && zip -r')
  })

  it('uploads the APK and zip first and the manifest LAST', () => {
    const j = job('android')
    const uploads = [...j.matchAll(/gh release upload [^\n]*/g)].map((m) => m[0])
    expect(uploads).toHaveLength(2)
    expect(uploads[0]).toContain('Quot3-${VERSION}.apk')
    expect(uploads[0]).toContain('quot3-web-${VERSION}.zip')
    expect(uploads[0]).not.toContain('quot3-web.json')
    expect(uploads[0]).toContain('--clobber')
    expect(uploads[1]).toContain('quot3-web.json')
    expect(uploads[1]).not.toContain('.apk')
    expect(uploads[1]).toContain('--clobber')
    expect(j.indexOf(uploads[1]!)).toBeGreaterThan(j.indexOf(uploads[0]!))
    // nothing that publishes may come after the manifest upload except the keystore clean-up
    const after = j.slice(j.indexOf(uploads[1]!) + uploads[1]!.length)
    expect(after).not.toMatch(/gh release|upload/)
    expect(after).toContain('rm -f "$RUNNER_TEMP/quot3.jks"')
    expect(after).toContain('if: always()')
  })

  it('no secret in plain text and none echoed', () => {
    const j = job('android')
    const uses = [...wf.matchAll(/\$\{\{\s*secrets\.([A-Z0-9_]+)\s*\}\}/g)].map((m) => m[1])
    expect(new Set(uses)).toEqual(new Set(['GITHUB_TOKEN', 'GOOGLE_SERVICES_JSON', 'ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']))
    // every secret reference is the value of an env: entry, never inside a run: script or a command line
    for (const line of wf.split('\n')) if (line.includes('secrets.')) expect(line).toMatch(/^\s+[A-Z0-9_]+: \$\{\{ secrets\.[A-Z0-9_]+ \}\}$/)
    // no step prints a secret variable
    const printing = j.split('\n').filter((l) => /^\s*(echo|printf|cat|tee)\b/.test(l) && /\$\{?ANDROID_(KEYSTORE_BASE64|KEYSTORE_PASSWORD|KEY_ALIAS|KEY_PASSWORD)\b/.test(l))
    expect(printing.filter((l) => !l.includes('base64 -d'))).toEqual([])
    expect(j).not.toContain('set -x')
    expect(j).not.toContain('-Pandroid.injected')
    expect(j).not.toMatch(/storePassword|keyPassword|--ks-pass|--ks-key-alias/)
    expect(j).toContain('umask 077')
    // the keystore is a temp file, never a repo path
    expect(j).toContain('$RUNNER_TEMP/quot3.jks')
    expect(wf).not.toContain('quot3-release.jks')
  })

  it('checks versionCode and app-native.json before building', () => {
    const j = job('android')
    expect(j).toContain('fetch-depth: 0')
    expect(j).toContain('--check-native')
    expect(lineOf(j, '--check-native')).toBeLessThan(lineOf(j, 'npm run build:app'))
  })

  it('the files the workflow and Gradle rely on exist as frozen', () => {
    const gradle = readFileSync('android/app/build.gradle', 'utf8')
    expect(gradle).toContain("System.getenv('ANDROID_KEYSTORE_PATH')")
    expect(gradle).toContain("System.getenv('ANDROID_KEYSTORE_PASSWORD')")
    expect(gradle).toContain("System.getenv('ANDROID_KEY_ALIAS')")
    expect(gradle).toContain("System.getenv('ANDROID_KEY_PASSWORD')")
    expect(JSON.parse(readFileSync('app-native.json', 'utf8')).nativeSince).toBeTypeOf('number')
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['build:app']).toContain('--mode app')
    expect(pkg.scripts['release']).toBe('electron-vite build && electron-builder --win nsis --publish always')
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/^\*\.jks$/m)
  })
})
