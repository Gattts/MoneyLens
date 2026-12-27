import { Sky } from './sky'

/** Preto e branco: as montanhas nevadas com o trenó e os lobos e, à noite, a lanterna acesa. Por enquanto, só o céu e o chão. */
export function PbScene({ night }: { night: boolean }) {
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
