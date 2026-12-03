import '@/zod-config'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from '@/App'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import { gateway } from '@/app/gateway'
import { pwa } from '@/app/pwa'
import { Toaster } from '@/components/ui/sonner'
import { repository, settingsStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/theme/ThemeProvider'
import './index.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Missing #root element in index.html')
}

// Load the saved settings first so the first paint already has the user's theme.
await settingsStore.persist.rehydrate()

const conversation = createConversationStore({ gateway, repo: repository, settings: settingsStore })

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <ConversationContext value={conversation}>
          <App />
        </ConversationContext>
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)

// Only built apps get a service worker: in dev it would cache modules Vite serves fresh.
if (import.meta.env.PROD) void pwa.register()
