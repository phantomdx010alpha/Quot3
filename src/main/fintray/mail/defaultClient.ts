// Default client factory: a real imapflow client. Never used by unit tests (they inject a fake). Never run from the sandbox.
import { ImapFlow } from 'imapflow'
import type { ClientFactory, ImapClientLike } from './types'
export const imapClientFactory: ClientFactory = ({ host, port, secure, user, pass }) =>
  new ImapFlow({ host, port, secure, auth: { user, pass }, logger: false, socketTimeout: 5 * 60 * 1000, connectionTimeout: 30000, greetingTimeout: 20000 }) as unknown as ImapClientLike
