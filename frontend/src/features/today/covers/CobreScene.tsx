import { Sky } from './sky'

/** Cobre: as montanhas ao pôr do sol e, à noite, com lua e estrelas. Por enquanto, só o céu e o chão. */
export function CobreScene({ night }: { night: boolean }) {
  return (
    <svg
      viewBox="0 0 1040 650"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      data-night={night ? '' : undefined}
    >
      <Sky />
      <rect y="470" width="1040" height="180" style={{ fill: 'var(--cv-ground)' }} />
    </svg>
  )
}
