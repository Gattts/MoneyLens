/**
 * O céu de toda cena. As duas cores de cima são da paleta (--today-sky-1 e --today-sky-2), porque o teste de contraste
 * confere o texto da coluna nelas; a faixa do texto termina em 0,55 da altura. As de baixo são da cena.
 */
export function Sky() {
  return (
    <>
      <defs>
        <linearGradient id="cv-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--today-sky-1)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--today-sky-2)' }} />
          <stop offset="0.8" style={{ stopColor: 'var(--cv-sky-3)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cv-sky-4)' }} />
        </linearGradient>
      </defs>
      <rect width="1040" height="650" fill="url(#cv-sky)" />
    </>
  )
}
