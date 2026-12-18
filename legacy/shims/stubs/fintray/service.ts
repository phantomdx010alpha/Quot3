// Legacy stub of src/main/fintray/service (M28-F3): an inert service that is always off. Nothing starts.
import type { FintrayService, FintrayServiceDeps } from '../../../../src/main/fintray/service'
import type { Worker } from '../../../../src/main/fintray/mail/worker'
import { rejectOff } from '../notAvailable'

export type { FintrayPorts, FintrayServiceDeps, FintrayService } from '../../../../src/main/fintray/service'

export function createFintrayService(_d: FintrayServiceDeps): FintrayService {
  return {
    start: async () => undefined,
    stop: async () => undefined,
    wake: () => undefined,
    isOn: () => false,
    backgroundForce: () => ({ keepRunning: false, startWithWindows: false }),
    status: () => ({ state: 'stopped', lastOkAt: null, lastError: null, retryInMs: null, paused: false, configured: false, newMails: 0, awayPending: 0 }),
    call: () => rejectOff(),
    cardClicked: () => undefined,
    // The mail worker never exists in this edition; nothing reads it (only `call` / `start` / `stop` are used by the app).
    worker: {} as unknown as Worker
  }
}
