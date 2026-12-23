import { cn } from '@/lib/utils'

/**
 * A lupa da marca: aro grosso, brilho por dentro e cabo curto de ponta redonda, em traço da cor do texto. É diferente
 * do ícone comum de busca de propósito, e o mesmo desenho está no ícone da aba (public/favicon.svg).
 */
export function LensMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M7.6 9.2a3.2 3.2 0 0 1 1.9-2.1" />
      <path d="M15.4 15.4 20 20" />
    </svg>
  )
}

/**
 * A lupa e "MoneyLens". No celular, a palavra pode sumir da tela (os leitores de tela continuam lendo).
 * `markClassName` troca a cor da lupa: no painel das telas de entrar, a cor da marca pode ser a do próprio painel.
 */
export function Brand({
  hideWordOnMobile = false,
  markClassName,
}: {
  hideWordOnMobile?: boolean
  markClassName?: string
}) {
  return (
    <span className="flex items-center gap-1.5">
      <LensMark className={cn('size-6 shrink-0 text-brand', markClassName)} />
      <span className={cn('text-lg font-extrabold tracking-tight', hideWordOnMobile && 'max-md:sr-only')}>
        MoneyLens
      </span>
    </span>
  )
}
