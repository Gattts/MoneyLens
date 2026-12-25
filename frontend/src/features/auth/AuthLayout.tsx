import { Fragment, type ReactNode } from 'react'

import { Brand } from '@/components/brand'

import { LupaParticles } from './LupaParticles'

const PHRASE = 'Cada real, visto de perto.'
const WORD_STEP_MS = 300

interface AuthLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}

/**
 * Moldura das telas de entrar e de primeiro acesso (spec 13.3). No computador, duas metades: o painel na cor da barra
 * flutuante, com a marca, a lupa de pontos e a frase, e o formulário sobre um fundo de pontos. No celular, o painel
 * vira uma faixa no topo. As palavras da frase acendem uma a uma; o leitor de tela ouve a frase inteira, uma vez.
 */
export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  const words = PHRASE.split(' ')
  return (
    <div className="grid min-h-svh grid-rows-[auto_1fr] lg:grid-cols-2 lg:grid-rows-1">
      <header className="relative m-3 flex h-44 flex-col justify-between overflow-hidden rounded-3xl border border-dock-border bg-dock p-6 text-dock-foreground lg:h-auto lg:p-10">
        <Brand markClassName="text-dock-active" />
        <LupaParticles className="absolute top-1/2 right-5 size-32 -translate-y-1/2 lg:static lg:size-80 lg:translate-y-0 lg:self-center" />
        <p className="max-w-[60%] text-xl leading-tight font-extrabold tracking-tight lg:max-w-md lg:text-5xl">
          <span className="sr-only">{PHRASE}</span>
          {words.map((word, index) => (
            <Fragment key={word}>
              {index > 0 && ' '}
              <span
                aria-hidden
                className={index === words.length - 1 ? 'auth-word text-dock-active' : 'auth-word'}
                style={{ animationDelay: `${index * WORD_STEP_MS}ms` }}
              >
                {word}
              </span>
            </Fragment>
          ))}
        </p>
      </header>
      <main className="auth-dots flex justify-center px-6 pt-4 pb-10 md:items-center md:py-10">
        <div className="motion-enter flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
            {subtitle && <p className="text-muted-foreground">{subtitle}</p>}
          </div>
          {children}
          {footer}
        </div>
      </main>
    </div>
  )
}
