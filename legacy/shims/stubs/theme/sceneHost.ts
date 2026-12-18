// Legacy (Windows 7) replacement for src/renderer/theme/scenes/sceneHost.ts (M28 Phase 332): a no-op host that never loads `three`.
// Same exports as the real module (SceneHost, createSceneHost); the real loader argument is accepted and ignored.
import type { ResolvedScene, SceneRunState } from '@shared/theme/scenes'

export interface SceneHost {
  setScene(scene: ResolvedScene | null): void
  setRunState(state: SceneRunState): void
  dispose(): void
}

export function createSceneHost(_canvas?: unknown, _onFail?: (reason: string) => void, _loader?: unknown): SceneHost {
  return { setScene: () => undefined, setRunState: () => undefined, dispose: () => undefined }
}
