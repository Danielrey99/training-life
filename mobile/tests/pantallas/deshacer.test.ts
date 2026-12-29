/**
 * Deshacer al borrar una serie (`src/reglasDePantalla/deshacer.ts`): el título del aviso, qué
 * series se ven mientras dura y dónde vuelve la serie si se deshace.
 */
import {
  devolverSerie,
  seriesALaVista,
  tituloDeSerieBorrada,
} from '../../src/reglasDePantalla/deshacer'
import type { Serie } from '../../src/logica/tipos'

function serie(id: number): Serie {
  return {
    id,
    entrenamiento_id: 1,
    ejercicio_id: 1,
    slot_id: 7,
    numero_serie: id,
    peso: '60.00',
    repeticiones: 10,
    duracion_s: null,
    distancia_m: null,
    peso_corporal: null,
    variante: null,
    created_at: '2026-10-07T10:00:00+00:00',
    updated_at: '2026-10-07T10:00:00+00:00',
    ejercicio: {
      id: 1,
      nombre: 'Press banca',
      grupo_muscular_id: 1,
      descripcion: null,
      es_predefinido: false,
      tipo_registro: 'peso_reps',
      oculto_desde: null,
      created_at: '2026-01-01T10:00:00+00:00',
      updated_at: '2026-01-01T10:00:00+00:00',
    },
  }
}

const ids = (series: Serie[]) => series.map((s) => s.id)

test('el_titulo_del_aviso_dice_que_serie_se_ha_borrado', () => {
  expect(tituloDeSerieBorrada(2)).toBe('Serie 2 borrada')
})

test('sin_ninguna_pendiente_de_borrar_se_ven_todas_las_series', () => {
  const series = [serie(1), serie(2), serie(3)]

  expect(seriesALaVista(series, null)).toBe(series)
})

test('la_serie_pendiente_de_borrar_no_se_ve_y_las_demas_siguen_en_orden', () => {
  const series = [serie(3), serie(1), serie(2)]

  expect(ids(seriesALaVista(series, 1))).toEqual([3, 2])
  expect(ids(series)).toEqual([3, 1, 2])
})

test('una_pendiente_que_ya_no_esta_en_la_lista_no_esconde_nada', () => {
  expect(ids(seriesALaVista([serie(1), serie(2)], 99))).toEqual([1, 2])
})

test.each([
  ['al principio', 0, [9, 1, 2, 3]],
  ['en medio', 1, [1, 9, 2, 3]],
  ['al final', 3, [1, 2, 3, 9]],
  ['al final si la lista ha menguado', 8, [1, 2, 3, 9]],
  ['al principio si no se encontro su posicion', -1, [9, 1, 2, 3]],
])('la_serie_deshecha_vuelve_%s', (_caso, indice, esperado) => {
  expect(ids(devolverSerie([serie(1), serie(2), serie(3)], serie(9), indice))).toEqual(esperado)
})

test('devolver_una_serie_no_toca_la_lista_de_partida', () => {
  const series = [serie(1), serie(2)]

  devolverSerie(series, serie(9), 1)

  expect(ids(series)).toEqual([1, 2])
})
