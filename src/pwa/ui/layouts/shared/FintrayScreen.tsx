import type { ReactElement } from 'react'
import { FintrayPages } from '../../fintray/FintrayPages'
import type { ScreenProps } from '../types'

/** Phase 325 (M27-14): the FinTray route for the three new layouts (read only; registered with `gatedScreen(FintrayScreen, 'seeFintray')`, so a phone without the right never mounts it). */
export function FintrayScreen(props: ScreenProps): ReactElement {
  return <FintrayPages db={props.db} now={props.now} initialId={props.param} />
}
