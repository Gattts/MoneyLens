/** As seções do Planejamento, na ordem da página. Cada uma é o `id` da seção e o `#` do endereço que leva a ela. */
export const PLANNING_SECTIONS = ['tetos', 'previsao', 'anual'] as const

export type PlanningSection = (typeof PLANNING_SECTIONS)[number]
