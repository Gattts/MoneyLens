/**
 * As seções do Planejamento, na ordem da página. Cada uma é o `id` do título da seção (h2, com tabIndex -1) e o `#` do
 * endereço que leva a ela: no Voltar e no Avançar, o próprio navegador rola até o título e o foca (com o `id` na
 * `<section>`, que não recebe foco, o Chrome tira o foco que a chegada tinha dado ao título).
 */
export const PLANNING_SECTIONS = ['tetos', 'previsao', 'anual'] as const

export type PlanningSection = (typeof PLANNING_SECTIONS)[number]
