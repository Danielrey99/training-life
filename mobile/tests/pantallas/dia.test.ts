/**
 * `juntarSeries` (`src/reglasDePantalla/dia.ts`): el borrador de un día cuando, al guardar o
 * borrar, el servidor dice que tiene series que la pantalla no enseñaba (409 con
 * `campo: "series"`). Lo que se estaba editando se conserva y se suman las que faltaban.
 *
 * Propio del móvil: no hay equivalente en el backend (es lo que hace la pantalla tras el 409).
 */
import type { Serie } from '../../src/logica/tipos'
import { juntarSeries } from '../../src/reglasDePantalla/dia'

function serie(id: number, peso = '60.00'): Serie {
  return { id, numero_serie: Math.abs(id), peso, repeticiones: 8 } as unknown as Serie
}

const ids = (series: readonly Serie[]) => series.map((s) => s.id)

test('conserva_lo_cambiado_del_borrador_y_no_lo_pisa_con_lo_leido', () => {
  const borrador = [serie(1, '70.00'), serie(2)]
  const leidas = [serie(1, '60.00'), serie(2)]

  const juntas = juntarSeries(borrador, [1, 2], leidas)

  expect(juntas).toEqual([serie(1, '70.00'), serie(2)])
})

test('conserva_las_nuevas_del_borrador_que_tienen_id_negativo', () => {
  const borrador = [serie(1), serie(-1), serie(-2)]

  const juntas = juntarSeries(borrador, [1], [serie(1)])

  expect(ids(juntas)).toEqual([1, -1, -2])
})

test('trae_las_series_leidas_que_la_pantalla_no_conocia', () => {
  const borrador = [serie(1), serie(2)]
  const leidas = [serie(1), serie(2), serie(3), serie(4)]

  const juntas = juntarSeries(borrador, [1, 2], leidas)

  expect(ids(juntas)).toEqual([1, 2, 3, 4])
})

test('las_que_traen_van_despues_de_las_del_borrador_y_las_nuevas', () => {
  const juntas = juntarSeries([serie(1), serie(-1)], [1], [serie(1), serie(5)])

  expect(ids(juntas)).toEqual([1, -1, 5])
})

test('quita_las_que_se_borraron_en_otro_sitio', () => {
  const borrador = [serie(1), serie(2), serie(-1)]

  const juntas = juntarSeries(borrador, [1, 2], [serie(1)])

  expect(ids(juntas)).toEqual([1, -1])
})

test('no_resucita_las_que_quito_la_persona', () => {
  // La 2 estaba en la pantalla (conocida) y la persona la quitó del borrador: el servidor
  // todavía la tiene, pero no vuelve.
  const borrador = [serie(1)]
  const leidas = [serie(1), serie(2), serie(3)]

  const juntas = juntarSeries(borrador, [1, 2], leidas)

  expect(ids(juntas)).toEqual([1, 3])
})

test('sin_nada_que_traer_deja_el_borrador_como_estaba', () => {
  const borrador = [serie(1, '65.00'), serie(-1)]

  expect(juntarSeries(borrador, [1], [serie(1)])).toEqual(borrador)
  expect(juntarSeries([], [], [])).toEqual([])
})
