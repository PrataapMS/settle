import { create } from 'zustand'

// Transient view state shared across the shell (not persisted; settings hold what persists).

export type MobileView = 'conversation' | 'decision'

/** Panel sections a card can open (docs/08, Body). */
export type SectionId =
  | 'needs'
  | 'matrix'
  | 'gates'
  | 'changes'
  | 'next72'
  | 'clearance'
  | 'stress'
  | 'flourishing'
  | 'predictions'
  | 'state'
  | 'trajectory'
  | 'export'

interface ViewState {
  /** Which column shows below 1024 px. */
  mobileView: MobileView
  /** The version the panel shows; null follows the latest. */
  selectedV: number | null
  /** A section a card asked the panel to open and scroll to; `nonce` repeats a request. */
  sectionRequest: { id: SectionId; nonce: number } | null
  /** The frame dialog opened from the panel; the first-turn review lives in the conversation. */
  frameDialog: 'edit' | 'proposal' | null
  showView: (view: MobileView) => void
  selectVersion: (v: number | null) => void
  openSection: (id: SectionId) => void
  openFrameDialog: (kind: 'edit' | 'proposal') => void
  closeFrameDialog: () => void
}

export const useView = create<ViewState>()((set, get) => ({
  mobileView: 'conversation',
  selectedV: null,
  sectionRequest: null,
  frameDialog: null,
  showView: (mobileView) => set({ mobileView }),
  selectVersion: (selectedV) => set({ selectedV }),
  openSection: (id) =>
    set({
      sectionRequest: { id, nonce: (get().sectionRequest?.nonce ?? 0) + 1 },
      mobileView: 'decision',
    }),
  openFrameDialog: (frameDialog) => set({ frameDialog }),
  closeFrameDialog: () => set({ frameDialog: null }),
}))
