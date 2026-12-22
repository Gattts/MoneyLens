import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { QueryError } from '@/components/query-state'
import { Spinner } from '@/components/ui/spinner'
import { ApiError, api, setUnauthorizedHandler } from '@/lib/api'
import { normalizeAppearance, setAppearance } from '@/lib/appearance'
import { keys, useMe } from '@/lib/queries'

import { AuthContext } from './auth-context'
import { FirstAccessPage } from './FirstAccessPage'
import { LoginPage } from './LoginPage'

/**
 * Esquece os dados do usuário e volta para a tela de login. A consulta `me` fica no cache e só vira null:
 * apagá-la (ex.: `queryClient.clear()`) desliga o AuthGate dela, e a tela só trocaria ao recarregar a página.
 */
function signOut(queryClient: QueryClient) {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== keys.me[0] })
  queryClient.setQueryData(keys.me, null)
}

/** Mostra a tela de login enquanto não houver sessão; com sessão, libera o app. */
export function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const me = useMe()
  const location = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    setUnauthorizedHandler(() => {
      // Só faz sentido falar em sessão expirada se havia alguém logado; na primeira abertura não há.
      if (!queryClient.getQueryData(keys.me)) return
      signOut(queryClient)
      setNotice('Sua sessão expirou. Entre de novo para continuar.')
    })
    return () => setUnauthorizedHandler(null)
  }, [queryClient])

  // A conta vence a cópia do aparelho: com sessão, vale a aparência gravada nela (e a cópia passa a ser ela).
  useEffect(() => {
    if (me.data) setAppearance(normalizeAppearance(me.data))
  }, [me.data])

  if (me.isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center" aria-busy="true">
        <Spinner className="size-6" />
      </div>
    )
  }
  const notLoggedIn = me.isError && me.error instanceof ApiError && me.error.status === 401
  if (me.isError && !notLoggedIn) {
    return (
      <div className="mx-auto flex min-h-svh max-w-md items-center p-4">
        <QueryError error={me.error} onRetry={() => void me.refetch()} />
      </div>
    )
  }
  if (!me.data && location.pathname === '/primeiro-acesso') {
    return (
      <FirstAccessPage
        onActivate={async (body) => {
          const user = await api.auth.activate(body)
          setNotice(undefined)
          queryClient.setQueryData(keys.me, user)
          void navigate('/', { replace: true })
        }}
      />
    )
  }
  if (!me.data) {
    return (
      <LoginPage
        notice={notice}
        onLogin={async (username, password) => {
          const user = await api.auth.login(username, password)
          setNotice(undefined)
          queryClient.setQueryData(keys.me, user)
        }}
      />
    )
  }

  async function logout() {
    await api.auth.logout().catch(() => undefined)
    signOut(queryClient)
  }

  return <AuthContext.Provider value={{ user: me.data, logout }}>{children}</AuthContext.Provider>
}
