import './index.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthGate } from '@/features/auth/AuthGate'
import { ApiError } from '@/lib/api'
import { startAppearance } from '@/lib/appearance'

import { App } from './App'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Só vale a pena repetir quando o problema pode ser passageiro (rede ou servidor).
      retry: (failureCount, error) =>
        failureCount < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
    },
  },
})

// O public/tema.js já pintou com a cópia do aparelho; daqui em diante o store cuida (e a conta vence no AuthGate).
startAppearance()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <TooltipProvider>
          <AuthGate>
            <App />
          </AuthGate>
          {/* Abaixo da barra do topo (h-14, 3,5rem): o aviso não cobre a pílula do mês nem os botões da barra. */}
          <Toaster
            richColors
            position="top-center"
            offset={{ top: 'calc(3.5rem + 12px)' }}
            mobileOffset={{ top: 'calc(3.5rem + 8px)' }}
          />
        </TooltipProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
