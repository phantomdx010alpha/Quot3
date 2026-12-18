import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { SWAP_MAP } from '../shims/swapMap'
import { NOT_IN_EDITION, notInEdition } from '../shims/stubs/notAvailable'
import { openFintrayDb } from '../shims/stubs/fintray/dbOpen'
import { createFintrayService } from '../shims/stubs/fintray/service'
import { createFintraySync } from '../shims/stubs/fintray/sync'
import { createPushSender, createFcmAuth, fetchHttpPort, signServiceAccountJwt, FcmAuthError } from '../shims/stubs/fintray/push'
import { createFintrayConfigStore } from '../shims/stubs/fintray/settingsStore'
import { createFintrayVault, VAULT_UNAVAILABLE } from '../shims/stubs/fintray/vault'
import { createAlertCardManager, cardHtml } from '../shims/stubs/fintray/alertCard'
import { createElectronFintrayPorts } from '../shims/stubs/fintray/electronPorts'
import { createAiService } from '../shims/stubs/ai/aiService'
import { createSuggestService, toHistoryLine } from '../shims/stubs/ai/suggestService'
import { createGroupSuggestService } from '../shims/stubs/ai/groupSuggestService'
import { createSentenceSearchService, similarityScore } from '../shims/stubs/ai/sentenceSearchService'
import { createIndexer, modelCacheKey } from '../shims/stubs/ai/indexer'
import { modelFilesBytes, modelFilesPresent } from '../shims/stubs/ai/modelFiles'
import { createAiVectorRepo, createBillNameSource, stripAiVectorsFromFile } from '../shims/stubs/db/aiVectorRepo'
import { createUtilitySpawner } from '../shims/stubs/ai/spawnUtility'
import { createGameCatalog } from '../shims/stubs/games/gameCatalog'
import { installGameHost, registerGameScheme } from '../shims/stubs/games/gameProtocolElectron'
import { aiHandlers, AI_CHANNELS } from '../shims/stubs/ipc/ai'
import { fintrayHandlers } from '../shims/stubs/ipc/fintray'
import { gamesHandlers, GAMES_CHANNELS } from '../shims/stubs/ipc/games'
import { FINTRAY_CHANNELS } from '../../src/shared/fintray/channels'

const root = resolve(__dirname, '..', '..')
const any = undefined as never

describe('swap map', () => {
  it('lists the 21 Phase 331 modules, the 2 Phase 332 renderer modules plus edition, and every target file exists', () => {
    expect(Object.keys(SWAP_MAP).filter((k) => k !== 'src/shared/edition' && k !== 'src/main/db/migrate' && k !== 'src/main/window' && k !== 'src/main/clipboardCompat' && !k.startsWith('src/renderer/'))).toHaveLength(21) // Phase 333 added db/migrate (schemaGuard.test.ts); Phase 335 added window + clipboardCompat (windowShim.test.ts)
    expect(Object.keys(SWAP_MAP).filter((k) => k.startsWith('src/renderer/') && !k.endsWith('/TitleBar'))).toHaveLength(2) // Phase 335 added layout/TitleBar
    for (const [from, to] of Object.entries(SWAP_MAP)) {
      expect(existsSync(resolve(root, to))).toBe(true)
      expect(existsSync(resolve(root, `${from}.ts`)) || existsSync(resolve(root, `${from}.tsx`))).toBe(true)
    }
  })
})

describe('FinTray stubs are inert', () => {
  it('opening the database throws once, only when called (index.ts catches it: FinTray stays off)', () => {
    expect(() => openFintrayDb(':memory:')).toThrow(NOT_IN_EDITION)
  })
  it('service answers off and never starts anything', async () => {
    const s = createFintrayService(any)
    await expect(s.start()).resolves.toBeUndefined()
    await expect(s.stop()).resolves.toBeUndefined()
    expect(s.isOn()).toBe(false)
    expect(s.backgroundForce()).toEqual({ keepRunning: false, startWithWindows: false })
    expect(s.status().state).toBe('stopped')
    await expect(s.call('fintray:settings:get', {})).rejects.toThrow(NOT_IN_EDITION)
    expect(() => { s.wake('resume'); s.cardClicked(null) }).not.toThrow()
  })
  it('sync, push, config, vault, card and ports are no-ops', async () => {
    const sy = createFintraySync(any)
    expect(sy.encode('x', any)).toBeNull()
    await expect(sy.pull(any)).resolves.toBeUndefined()
    expect(sy.status().signedIn).toBe(false)
    const ps = createPushSender(any)
    await expect(ps.notifyTxn('r')).resolves.toBeUndefined()
    expect(ps.status().state).toBe('off')
    await expect(createFcmAuth(any).token(any)).rejects.toBeInstanceOf(FcmAuthError)
    await expect(fetchHttpPort().post('https://fcm.googleapis.com/x', { headers: {}, body: '' })).rejects.toThrow(NOT_IN_EDITION)
    expect(signServiceAccountJwt(any, 0)).toBe('')
    const cfg = createFintrayConfigStore({ file: 'never-read.json' })
    expect(cfg.exists()).toBe(false)
    expect(cfg.get()).toBeTruthy()
    expect(cfg.set({}).errors).toEqual([NOT_IN_EDITION])
    const v = createFintrayVault({ file: 'never.json', secrets: null })
    expect(v.available()).toBe(false)
    expect(v.get('appPassword')).toBeNull()
    expect(() => v.set('x')).toThrow(VAULT_UNAVAILABLE)
    expect(cardHtml()).toBe('')
    expect(() => createAlertCardManager(any).show([], any)).not.toThrow()
    const ports = createElectronFintrayPorts({})
    await expect(ports.chooseCsvPath('a.csv')).resolves.toBeNull()
    await expect(ports.chooseFolder()).resolves.toBeNull()
  })
})

describe('AI stubs are inert', () => {
  it('service, suggestions, indexer, vectors and files answer "off" / empty', async () => {
    const svc = createAiService({ model: { id: 'm', dim: 4 } } as never)
    expect(svc.status()).toMatchObject({ state: 'notInstalled', modelId: 'm', dim: 4, loaded: false, embedded: 0 })
    await expect(svc.embed(['a'], 'query')).resolves.toEqual({ ok: false, reason: 'off' })
    expect(svc.cancel()).toBe(0)
    await expect(createSuggestService(any).suggestForParty(any)).resolves.toEqual({ suggestions: [], embeddingsUsed: false })
    expect(createGroupSuggestService(any).suggestGroups({ groupId: 'g' })).toEqual({ suggestions: [], embeddingsUsed: false })
    await expect(createSentenceSearchService(any).searchSentence(any)).resolves.toEqual({ scores: {}, formats: {}, embeddingsUsed: false })
    const ix = createIndexer(any)
    ix.scan(); ix.notifyBills(['a']); ix.pause(); ix.resume(); ix.stop()
    expect(ix.progress()).toEqual({ state: 'off', total: 0, done: 0, pending: 0 })
    expect(ix.dropAll()).toBe(0)
    expect(ix.onProgress(() => undefined)()).toBeUndefined()
    const repo = createAiVectorRepo(null)
    expect(repo.getMany('m', ['h'])).toEqual([])
    expect(repo.count()).toBe(0)
    expect(createBillNameSource(null).listNames()).toEqual([])
    expect(stripAiVectorsFromFile('nope.db')).toBe(false)
    expect(modelFilesPresent(null, 'x')).toBe(false)
    expect(modelFilesBytes(null, 'x')).toBe(0)
    expect(() => createUtilitySpawner('w.js')()).toThrow(NOT_IN_EDITION)
  })
  it('pure helpers keep the original results', () => {
    expect(modelCacheKey({ id: 'a', revision: '' })).toBe('a@unpinned')
    expect(modelCacheKey({ id: 'a', revision: 'r1' })).toBe('a@r1')
    expect(similarityScore(0.5, 0.6)).toBe(0)
    expect(similarityScore(1, 0.6)).toBe(1)
    expect(toHistoryLine({ billId: 'b', name: 'n', qty: 1, rate: 2, billDate: 'd', createdAt: 'c', gst: true } as never).formatLabel).toBe('GST')
  })
})

describe('games stubs are inert', () => {
  it('empty catalogue, no scheme, no host', () => {
    const c = createGameCatalog({ gamesRoot: 'x' })
    expect(c.list()).toEqual({ games: [], skipped: 0, problems: [] })
    expect(c.get('a')).toBeNull()
    expect(c.credits()).toEqual([])
    expect(c.license('a')).toBeNull()
    expect(() => { registerGameScheme(); installGameHost({ gamesRoot: 'x', frameAncestors: 'file:', warn: () => undefined }) }).not.toThrow()
  })
})

describe('IPC stubs answer plainly, never hang', () => {
  it('ai / games / fintray channels all answer not-in-this-edition, for any payload', async () => {
    const ai = aiHandlers(any); const games = gamesHandlers(any); const ft = fintrayHandlers(any)
    expect(Object.keys(ai).sort()).toEqual([...AI_CHANNELS].sort())
    expect(Object.keys(games).sort()).toEqual([...GAMES_CHANNELS].sort())
    expect(Object.keys(ft).sort()).toEqual([...FINTRAY_CHANNELS].sort())
    for (const h of [...Object.values(ai), ...Object.values(games), ...Object.values(ft)]) {
      expect(await h({ junk: true })).toEqual(notInEdition())
      expect(await h(undefined)).toEqual(notInEdition())
    }
  })
  it('the channel lists match the real handlers (read from the originals)', async () => {
    const { aiHandlers: realAi } = await import('../../src/main/ipc/ai')
    const { gamesHandlers: realGames } = await import('../../src/main/ipc/games')
    const d = {} as never
    const full = realAi({ service: d, admin: d, suggest: d, groupSuggest: d, sentence: d })
    expect(Object.keys(full).sort()).toEqual([...AI_CHANNELS].sort())
    expect(Object.keys(realGames({ catalog: d, readState: () => null, writeState: () => undefined })).sort()).toEqual([...GAMES_CHANNELS].sort())
  })
})
