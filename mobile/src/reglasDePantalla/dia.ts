import type { Serie } from '../logica/tipos'

/**
 * El borrador de un día cuando resulta que en otro sitio le han añadido series: lo que se
 * estaba editando se conserva, y se suman las que faltaban para que se vean antes de guardar.
 *
 * - del borrador quedan las nuevas (id negativo) y las que siguen existiendo;
 * - de las leídas entran las que no se conocían; una conocida que ya no está en el borrador
 *   la quitó la persona, y no vuelve.
 */
export function juntarSeries(
  borrador: readonly Serie[],
  conocidas: readonly number[],
  leidas: readonly Serie[],
): Serie[] {
  const siguen = new Set(leidas.map((serie) => serie.id))
  return [
    ...borrador.filter((serie) => serie.id < 0 || siguen.has(serie.id)),
    ...leidas.filter((serie) => !conocidas.includes(serie.id)),
  ]
}
