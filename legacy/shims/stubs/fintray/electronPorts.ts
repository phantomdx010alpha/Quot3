// Legacy stub of src/main/fintray/electronPorts (M28-F3): no second tray icon, no notification, no dialog.
import type { FintrayPorts } from '../../../../src/main/fintray/service'

export function createElectronFintrayPorts(_o: object): FintrayPorts {
  return {
    showCards: () => undefined,
    closeCards: () => undefined,
    nativeNotify: () => undefined,
    showTray: () => undefined,
    hideTray: () => undefined,
    chooseCsvPath: async () => null,
    writeFile: async () => undefined,
    chooseFolder: async () => null,
    showQuot3: () => undefined,
    emit: () => undefined
  }
}
