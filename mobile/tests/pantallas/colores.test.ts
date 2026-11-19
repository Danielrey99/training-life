/**
 * Los colores de los días (`src/utiles/colores.ts`, copia de la web, que no tenía tests): el
 * color de cada día según lo elegido en Ajustes y el tema que se ve, qué pasa con un color que
 * ya no está en la paleta, y el de una rutina hecha sin contar para ningún día. Un color mal
 * resuelto no rompe nada a la vista, pero pinta un día con el de otro.
 *
 * Los ajustes se pasan siempre (como hacen los componentes): así no depende de lo guardado.
 */
import type { Ajustes } from '../../src/utiles/ajustes'
import { POR_DEFECTO } from '../../src/utiles/ajustes'
import {
  colorDeRutina,
  colorDelDia,
  eleccionDelDia,
  PALETA,
  POR_DIA,
  resolverColor,
  sinDia,
} from '../../src/utiles/colores'

jest.mock('react-native', () => jest.requireActual('../apoyo/reactNative').falso)

function con(cambios: Partial<Ajustes>): Ajustes {
  return { ...POR_DEFECTO, ...cambios }
}

const OSCURO = con({ tema: 'oscuro' })
const CLARO = con({ tema: 'claro' })

describe('la paleta', () => {
  test('cada_color_tiene_un_id_distinto_y_los_de_cada_dia_estan_en_ella', () => {
    const ids = PALETA.map((color) => color.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(Object.keys(POR_DIA)).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    expect(Object.values(POR_DIA).filter((id) => !ids.includes(id as never))).toEqual([])
    // Siete días, siete colores distintos: dos días nunca se confunden.
    expect(new Set(Object.values(POR_DIA)).size).toBe(7)
  })
})

describe('resolverColor', () => {
  test('da_la_version_del_tema_que_se_ve', () => {
    expect(resolverColor('granate', OSCURO)).toBe('#c0506e')
    expect(resolverColor('granate', CLARO)).toBe('#8e1b3a')
  })

  test('un_id_que_no_esta_en_la_paleta_da_el_primero', () => {
    expect(resolverColor('gris', OSCURO)).toBe('#ff453a')
    expect(resolverColor('gris', CLARO)).toBe('#ff3b30')
  })
})

describe('el color de cada día', () => {
  test('sin_nada_elegido_es_el_arcoiris_de_lunes_a_domingo', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((dia) => eleccionDelDia(dia, OSCURO))).toEqual([
      'rojo',
      'naranja',
      'amarillo',
      'verde',
      'azul',
      'morado',
      'rosa',
    ])
    expect(colorDelDia(1, OSCURO)).toBe('#ff453a')
    expect(colorDelDia(7, CLARO)).toBe('#e8458b')
  })

  test('lo_elegido_en_ajustes_manda_solo_en_su_dia', () => {
    const ajustes = con({ tema: 'oscuro', colores: { 3: 'menta' } })

    expect(eleccionDelDia(3, ajustes)).toBe('menta')
    expect(colorDelDia(3, ajustes)).toBe('#63e6be')
    expect(eleccionDelDia(4, ajustes)).toBe('verde')
  })

  test.each([
    ['un color que se quitó de la paleta', 'gris'],
    ['un color libre de cuando se podía elegir cualquiera', '#123456'],
    ['un texto vacío', ''],
  ])('%s_vuelve_al_del_dia', (_, guardado) => {
    const ajustes = con({ tema: 'oscuro', colores: { 5: guardado } })

    expect(eleccionDelDia(5, ajustes)).toBe('azul')
    expect(colorDelDia(5, ajustes)).toBe('#0a84ff')
  })
})

describe('lo que no cuenta para ningún día', () => {
  test('sinDia_es_el_texto_tenue_de_cada_tema', () => {
    expect(sinDia(OSCURO)).toBe('#9aa1ac')
    expect(sinDia(CLARO)).toBe('#5f6672')
  })

  const dias = [
    { dia_semana: 2, rutina: { id: 10 } },
    { dia_semana: 4, rutina: { id: 20 } },
  ]

  test('una_rutina_del_programa_lleva_el_color_de_su_dia', () => {
    expect(colorDeRutina(dias, 20, OSCURO)).toBe(colorDelDia(4, OSCURO))
    expect(colorDeRutina(dias, 20, OSCURO)).toBe('#30d158')
  })

  test('con_lo_elegido_en_ajustes_para_su_dia', () => {
    const ajustes = con({ tema: 'claro', colores: { 2: 'lavanda' } })

    expect(colorDeRutina(dias, 10, ajustes)).toBe('#9b8bd6')
  })

  test.each([
    ['sin programa', undefined, 10],
    ['fuera del programa', dias, 30],
    ['sin rutina', dias, null],
    ['con la rutina sin saber', dias, undefined],
  ])('%s_es_el_neutro', (_, delPrograma, rutinaId) => {
    expect(colorDeRutina(delPrograma, rutinaId, OSCURO)).toBe('#9aa1ac')
    expect(colorDeRutina(delPrograma, rutinaId, CLARO)).toBe('#5f6672')
  })
})
