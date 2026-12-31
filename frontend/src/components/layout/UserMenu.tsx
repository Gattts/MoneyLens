import { LogOutIcon, MoonIcon, SettingsIcon, SunIcon, TagsIcon, UsersIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useThemeToggle } from '@/features/appearance/useThemeToggle'
import { useAuth } from '@/features/auth/auth-context'

/** O avatar da barra do topo: nome, Categorias, Configurações, Usuários (administrador), o tema (só no celular) e Sair. */
export function UserMenu() {
  const { user, logout } = useAuth()
  const theme = useThemeToggle()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Menu da conta">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
          >
            {user.username.charAt(0).toUpperCase()}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate text-sm text-foreground" title={user.username}>
          {user.username}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/categorias">
            <TagsIcon aria-hidden /> Categorias
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/configuracoes">
            <SettingsIcon aria-hidden /> Configurações
          </Link>
        </DropdownMenuItem>
        {user.is_admin && (
          <DropdownMenuItem asChild>
            <Link to="/usuarios">
              <UsersIcon aria-hidden /> Usuários
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="md:hidden" onSelect={theme.toggle}>
          {theme.dark ? <SunIcon aria-hidden /> : <MoonIcon aria-hidden />} {theme.label}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem title="Encerra a sessão em todos os aparelhos" onSelect={() => void logout()}>
          <LogOutIcon aria-hidden /> Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
