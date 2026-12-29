export type Greeting = 'Bom dia' | 'Boa tarde' | 'Boa noite'

/** A saudação pela hora do aparelho: dia das 5h às 11h59, tarde das 12h às 17h59 e noite no resto. */
export function greetingFor(now: Date): Greeting {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return 'Bom dia'
  if (hour >= 12 && hour < 18) return 'Boa tarde'
  return 'Boa noite'
}

function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)
}

/**
 * O nome da saudação: a primeira palavra do nome de usuário, com a inicial maiúscula ("joao.silva" vira
 * "Joao.silva"). A conta só tem o nome de usuário; o "como você quer ser chamado" fica para a personalização.
 */
export function firstName(username: string): string {
  const [word = ''] = username.trim().split(/\s+/)
  return capitalized(word)
}

/** "Boa tarde, Teste". Sem nome, só a saudação. */
export function greetingLine(now: Date, username: string): string {
  const name = firstName(username)
  return name ? `${greetingFor(now)}, ${name}` : greetingFor(now)
}

const DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
const twoDigits = (value: number) => String(value).padStart(2, '0')

/** "Sábado, 26 de dezembro · 14:25": dia da semana com inicial maiúscula e hora de 24h. */
export function formatTodayLine(now: Date): string {
  return `${capitalized(DAY.format(now))} · ${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`
}
