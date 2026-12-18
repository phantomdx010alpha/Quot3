// Legacy (Windows 7) replacement for src/renderer/components/layout/TitleBar.tsx (M28 Phase 335).
// The window keeps its normal native caption (see windowOptions.ts), so the themed strip that sits behind the overlay buttons is not drawn.
export const isWindowsRenderer = (): boolean => false

export function TitleBar(): React.JSX.Element | null {
  return null
}
