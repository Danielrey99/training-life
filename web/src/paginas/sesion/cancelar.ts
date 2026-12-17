import type { Intercambio } from '../../api/tipos'
import { nombreDelDia } from '../../utiles/fechas'

/**
 * Qué dice el diálogo de *Cancelar sesión*. Empezada con *Intercambiar*, recuerda el cambio,
 * porque los botones preguntan si deshacerlo (decisión del autor, 17-12-2026: en dos líneas).
 */
export function cuerpoDeCancelar(
  series: number,
  rutina: string,
  intercambio: Intercambio | null,
): string {
  const borrado =
    series === 0
      ? 'Se borrará la sesión'
      : series === 1
        ? 'Se borrará la serie que llevas'
        : `Se borrarán las ${series} series que llevas`
  if (intercambio === null) return `${borrado}, como si no la hubieras empezado.`
  const dia = nombreDelDia(intercambio.fecha)
  return `${borrado}. Hoy tocaba ${intercambio.tocaba.nombre}, y lo cambiaste por el ${rutina} del ${dia}.`
}
