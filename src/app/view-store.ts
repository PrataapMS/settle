import { create } from 'zustand'

// Transient view state shared across the shell (not persisted; settings hold what persists).

export type MobileView = 'conversation' | 'decision'

interface ViewState {
  /** Which column shows below 1024 px. */
  mobileView: MobileView
  showView: (view: MobileView) => void
}

export const useView = create<ViewState>()((set) => ({
  mobileView: 'conversation',
  showView: (mobileView) => set({ mobileView }),
}))
