import { zodResolver } from '@hookform/resolvers/zod'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'

import { FieldRow, FormError, SubmitButton } from '@/components/form'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { fieldA11y, showServerErrors } from '@/lib/forms'

import { AuthLayout } from './AuthLayout'

const schema = z.object({
  username: z.string().trim().min(1, 'Informe o usuário.'),
  password: z.string().min(1, 'Informe a senha.'),
})
type LoginValues = z.infer<typeof schema>

interface LoginPageProps {
  onLogin: (username: string, password: string) => Promise<unknown>
  notice?: string
}

export function LoginPage({ onLogin, notice }: LoginPageProps) {
  const { register, handleSubmit, setError, formState } = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { username: '', password: '' },
  })
  const { errors, isSubmitting } = formState
  const [showPassword, setShowPassword] = useState(false)

  async function submit(values: LoginValues) {
    // No envio, a senha volta a ficar escondida: depois de um erro, ela não fica à mostra na tela.
    setShowPassword(false)
    try {
      await onLogin(values.username, values.password)
    } catch (error) {
      showServerErrors(error, setError)
    }
  }

  return (
    <AuthLayout
      title="Entrar"
      subtitle="Entre para ver como está o seu mês."
      footer={
        <Button asChild variant="link" className="self-center">
          <Link to="/primeiro-acesso">Primeiro acesso</Link>
        </Button>
      }
    >
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
        <FormError message={errors.root?.server?.message ?? notice} />
        <FieldGroup className="gap-4">
          <FieldRow id="username" label="Usuário" error={errors.username?.message}>
            <Input
              {...fieldA11y('username', errors.username?.message)}
              {...register('username')}
              autoComplete="username"
              autoFocus
              className="h-10"
            />
          </FieldRow>
          <FieldRow id="password" label="Senha" error={errors.password?.message}>
            <div className="relative">
              <Input
                {...fieldA11y('password', errors.password?.message)}
                {...register('password')}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={128}
                className="h-10 pr-10"
              />
              {/* O ícone mostra o estado, como o olho dos valores: riscado com a senha escondida. */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
                onClick={() => setShowPassword((shown) => !shown)}
                className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
              >
                <span className="icon-swap" aria-hidden>
                  <EyeOffIcon data-shown={!showPassword} />
                  <EyeIcon data-shown={showPassword} />
                </span>
              </Button>
            </div>
          </FieldRow>
        </FieldGroup>
        <SubmitButton submitting={isSubmitting} pendingText="Entrando…" className="h-10 w-full rounded-full">
          Entrar
        </SubmitButton>
      </form>
    </AuthLayout>
  )
}
