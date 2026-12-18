// Type-level conformance (M28-F0.2): each shim's exports must be assignable to the original module's, and back.
// A missing or mistyped export is a compile error here, not a run-time surprise on Windows 7.
import * as editionOrig from '../../src/shared/edition'
import * as editionShim from './edition'

export const _editionShimFitsOriginal: typeof editionOrig = editionShim
export const _editionOriginalFitsShim: typeof editionShim = editionOrig

// Phase 331: every stub's exports must fit the original module's (a missing / mistyped export is a compile error).
import * as fdbO from '../../src/main/fintray/db/open'
import * as fdbS from './stubs/fintray/dbOpen'
import * as fsvO from '../../src/main/fintray/service'
import * as fsvS from './stubs/fintray/service'
import * as fsyO from '../../src/main/fintray/sync'
import * as fsyS from './stubs/fintray/sync'
import * as fpuO from '../../src/main/fintray/push/index'
import * as fpuS from './stubs/fintray/push'
import * as fcfO from '../../src/main/fintray/settingsStore'
import * as fcfS from './stubs/fintray/settingsStore'
import * as fvaO from '../../src/main/fintray/vault'
import * as fvaS from './stubs/fintray/vault'
import * as facO from '../../src/main/fintray/alertCard'
import * as facS from './stubs/fintray/alertCard'
import * as fepO from '../../src/main/fintray/electronPorts'
import * as fepS from './stubs/fintray/electronPorts'
import * as aisO from '../../src/main/ai/aiService'
import * as aisS from './stubs/ai/aiService'
import * as asuO from '../../src/main/ai/suggestService'
import * as asuS from './stubs/ai/suggestService'
import * as agrO from '../../src/main/ai/groupSuggestService'
import * as agrS from './stubs/ai/groupSuggestService'
import * as asnO from '../../src/main/ai/sentenceSearchService'
import * as asnS from './stubs/ai/sentenceSearchService'
import * as aixO from '../../src/main/ai/indexer'
import * as aixS from './stubs/ai/indexer'
import * as aspO from '../../src/main/ai/spawnUtility'
import * as aspS from './stubs/ai/spawnUtility'
import * as amfO from '../../src/main/ai/modelFiles'
import * as amfS from './stubs/ai/modelFiles'
import * as avrO from '../../src/main/db/aiVectorRepo'
import * as avrS from './stubs/db/aiVectorRepo'
import * as gpeO from '../../src/main/games/gameProtocolElectron'
import * as gpeS from './stubs/games/gameProtocolElectron'
import * as gcaO from '../../src/main/games/gameCatalog'
import * as gcaS from './stubs/games/gameCatalog'
import * as iaiO from '../../src/main/ipc/ai'
import * as iaiS from './stubs/ipc/ai'
import * as ifiO from '../../src/main/ipc/fintray'
import * as ifiS from './stubs/ipc/fintray'
import * as igaO from '../../src/main/ipc/games'
import * as igaS from './stubs/ipc/games'

export const _stubsFitOriginals = {
  fdb: fdbS satisfies Pick<typeof fdbO, keyof typeof fdbO>, fsv: fsvS satisfies Pick<typeof fsvO, keyof typeof fsvO>,
  fsy: fsyS satisfies Pick<typeof fsyO, keyof typeof fsyO>, fpu: fpuS satisfies Pick<typeof fpuO, keyof typeof fpuO>,
  fcf: fcfS satisfies Pick<typeof fcfO, keyof typeof fcfO>, fva: fvaS satisfies Pick<typeof fvaO, keyof typeof fvaO>,
  fac: facS satisfies Pick<typeof facO, keyof typeof facO>, fep: fepS satisfies Pick<typeof fepO, keyof typeof fepO>,
  ais: aisS satisfies Pick<typeof aisO, keyof typeof aisO>, asu: asuS satisfies Pick<typeof asuO, keyof typeof asuO>,
  agr: agrS satisfies Pick<typeof agrO, keyof typeof agrO>, asn: asnS satisfies Pick<typeof asnO, keyof typeof asnO>,
  aix: aixS satisfies Pick<typeof aixO, keyof typeof aixO>, asp: aspS satisfies Pick<typeof aspO, keyof typeof aspO>,
  amf: amfS satisfies Pick<typeof amfO, keyof typeof amfO>, avr: avrS satisfies Pick<typeof avrO, keyof typeof avrO>,
  gpe: gpeS satisfies Pick<typeof gpeO, keyof typeof gpeO>, gca: gcaS satisfies Pick<typeof gcaO, keyof typeof gcaO>,
  iai: iaiS satisfies Pick<typeof iaiO, keyof typeof iaiO>, ifi: ifiS satisfies Pick<typeof ifiO, keyof typeof ifiO>,
  iga: igaS satisfies Pick<typeof igaO, keyof typeof igaO>
}

// Phase 332: the two renderer scene shims (BackgroundLayer, sceneHost) must fit the originals' exports.
import * as bglO from '../../src/renderer/components/layout/BackgroundLayer'
import * as bglS from './stubs/theme/BackgroundLayer'
import * as shoO from '../../src/renderer/theme/scenes/sceneHost'
import * as shoS from './stubs/theme/sceneHost'
export const _bglShimFitsOriginal: Pick<typeof bglO, 'BackgroundLayer'> = { BackgroundLayer: bglS.BackgroundLayer }
export const _shoShimFitsOriginal: Pick<typeof shoO, 'createSceneHost'> = { createSceneHost: shoS.createSceneHost }

// Phase 333: the schema-guard shim exports everything the original db/migrate does (extra exports are allowed).
import * as migO from '../../src/main/db/migrate'
import * as migS from './migrate'
export const _migShimFitsOriginal: typeof migO = migS

// Phase 335: window, renderer title bar strip and clipboard shims must fit the originals' exports.
import * as winO from '../../src/main/window'
import * as winS from './window'
import * as tbO from '../../src/renderer/components/layout/TitleBar'
import * as tbS from './stubs/theme/TitleBar'
import * as clpO from '../../src/main/clipboardCompat'
import * as clpS from './clipboardCompat'
export const _winShimFitsOriginal: typeof winO = winS
export const _tbShimFitsOriginal: typeof tbO = tbS
export const _clpShimFitsOriginal: typeof clpO = clpS
