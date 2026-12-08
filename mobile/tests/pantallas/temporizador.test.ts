/**
 * El descanso en curso guardado en el teléfono (`src/utiles/temporizador.ts`, en el
 * `localStorage` de expo-sqlite): que sigue al cerrar y volver a abrir la app, que lo roto se
 * descarta y que arrancar, parar y cambiar dejan guardado lo que toca.
 *
 * Cada test carga el módulo de nuevo (`cargar`), como al abrir la app: lee en la primera
 * llamada y se queda con lo leído.
 */
import { type Descanso, duracionElegida, reiniciar } from '../../src/reglasDePantalla/descanso'
import type * as ModuloDelTemporizador from '../../src/utiles/temporizador'
import { almacen } from '../apoyo/almacen'

jest.mock('react-native', () => jest.requireActual('../apoyo/reactNative').falso)

const CLAVE = 'training-life.descanso'
const CLAVE_DE_AJUSTES = 'training-life.ajustes'
const AHORA = 1_700_000_000_000

/** El módulo recién cargado sobre ese `localStorage`, con sus ajustes también recién leídos. */
function cargar(storage: unknown): typeof ModuloDelTemporizador {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  let modulo!: typeof ModuloDelTemporizador
  jest.isolateModules(() => {
    modulo = jest.requireActual('../../src/utiles/temporizador')
  })
  return modulo
}

function guardadoEn(storage: ReturnType<typeof almacen>): Descanso | null {
  const texto = storage.guardado.get(CLAVE)
  return texto === undefined ? null : JSON.parse(texto)
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(AHORA)
})

afterEach(() => {
  jest.restoreAllMocks()
  Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true })
})

test('sin_nada_guardado_no_hay_descanso', () => {
  expect(cargar(almacen()).descanso()).toBeNull()
})

test('arrancar_guarda_un_descanso_con_la_duracion_de_ajustes_y_se_relee_al_volver_a_abrir', () => {
  const ajustes = { descanso: { activo: true, duracion: 90 } }
  const storage = almacen({ [CLAVE_DE_AJUSTES]: JSON.stringify(ajustes) })

  cargar(storage).arrancarDescanso(5)

  const esperado: Descanso = {
    sesionId: 5,
    duracion: 90,
    elegida: 90,
    fin: AHORA + 90_000,
    restanteEnPausa: null,
    avisado: false,
  }
  expect(guardadoEn(storage)).toEqual(esperado)
  expect(cargar(storage).descanso()).toEqual(esperado)
})

test('un_descanso_en_pausa_guardado_se_relee', () => {
  const pausado = { sesionId: 4, duracion: 120, fin: null, restanteEnPausa: 30_000, avisado: false }
  expect(cargar(almacen({ [CLAVE]: JSON.stringify(pausado) })).descanso()).toEqual(pausado)
})

test('un_descanso_guardado_sin_elegida_de_la_version_anterior_se_sigue_leyendo', () => {
  // Hasta el 8-12-2026 el descanso no llevaba `elegida`: el que estuviera en curso al
  // actualizar la app tiene que seguir, y Reiniciar y la hoja usan su duración.
  const viejo = { sesionId: 4, duracion: 195, fin: AHORA + 60_000, restanteEnPausa: null }
  const leido = cargar(
    almacen({ [CLAVE]: JSON.stringify({ ...viejo, avisado: false }) }),
  ).descanso()

  expect(leido).toEqual({ ...viejo, avisado: false })
  expect(duracionElegida(leido!)).toBe(195)
  expect(reiniciar(leido!, AHORA).duracion).toBe(195)
})

test('sin_ajustes_guardados_arranca_con_la_duracion_por_defecto', () => {
  const storage = almacen()
  const modulo = cargar(storage)

  modulo.arrancarDescanso(5)

  expect(modulo.descanso()?.duracion).toBe(180)
})

test.each([
  ['un texto que no es JSON', '{sesionId: 3'],
  ['un JSON nulo', 'null'],
  ['un número', '42'],
  ['un texto', '"descanso"'],
  ['un objeto sin sesión', JSON.stringify({ duracion: 180, fin: AHORA })],
  ['una sesión que no es un número', JSON.stringify({ sesionId: '3', duracion: 180, fin: AHORA })],
  ['un descanso sin duración', JSON.stringify({ sesionId: 3, fin: AHORA })],
  [
    'una duración que no es un número',
    JSON.stringify({ sesionId: 3, duracion: '180', fin: AHORA }),
  ],
  ['un fin que no es un número', JSON.stringify({ sesionId: 3, duracion: 180, fin: 'mañana' })],
  [
    'una pausa sin lo que quedaba',
    JSON.stringify({ sesionId: 3, duracion: 180, fin: null, restanteEnPausa: null }),
  ],
])('con_%s_guardado_no_hay_descanso', (_, texto) => {
  expect(cargar(almacen({ [CLAVE]: texto })).descanso()).toBeNull()
})

test('un_descanso_guardado_sin_fin_ni_pausa_se_descarta', () => {
  // Bug real: `leer()` solo miraba que `sesionId` fuera un número. Un descanso de otra versión
  // sin `fin` pasaba, `restante` daba NaN, la fase se quedaba en «marcha» para siempre y la
  // barra enseñaba «NaN:NaN».
  const sinFin = JSON.stringify({ sesionId: 3, duracion: 180 })
  expect(cargar(almacen({ [CLAVE]: sinFin })).descanso()).toBeNull()
})

test('parar_lo_borra_del_almacen', () => {
  const storage = almacen()
  cargar(storage).arrancarDescanso(5)

  const modulo = cargar(storage)
  modulo.pararDescanso()

  expect(modulo.descanso()).toBeNull()
  expect(storage.guardado.has(CLAVE)).toBe(false)
  expect(cargar(storage).descanso()).toBeNull()
})

test('parar_sin_descanso_no_hace_nada', () => {
  const storage = almacen()
  const modulo = cargar(storage)

  expect(() => modulo.pararDescanso()).not.toThrow()
  expect(modulo.descanso()).toBeNull()
})

test('arrancar_sustituye_al_que_estaba_en_pausa', () => {
  const pausado: Descanso = {
    sesionId: 4,
    duracion: 120,
    fin: null,
    restanteEnPausa: 30_000,
    avisado: false,
  }
  const storage = almacen({ [CLAVE]: JSON.stringify(pausado) })
  const modulo = cargar(storage)
  expect(modulo.descanso()).toEqual(pausado)

  modulo.arrancarDescanso(5)

  const esperado = { sesionId: 5, duracion: 180, elegida: 180, fin: AHORA + 180_000 }
  expect(modulo.descanso()).toEqual({ ...esperado, restanteEnPausa: null, avisado: false })
  expect(guardadoEn(storage)).toEqual(modulo.descanso())
})

test('cambiar_guarda_lo_cambiado', () => {
  const storage = almacen()
  const modulo = cargar(storage)
  modulo.arrancarDescanso(5)

  modulo.cambiarDescanso((d) => ({ ...d, avisado: true }))

  expect(modulo.descanso()?.avisado).toBe(true)
  expect(guardadoEn(storage)?.avisado).toBe(true)
})

test('cambiar_sin_descanso_no_hace_nada', () => {
  const storage = almacen()
  const modulo = cargar(storage)
  const cambio = jest.fn((d: Descanso) => d)

  modulo.cambiarDescanso(cambio)

  expect(cambio).not.toHaveBeenCalled()
  expect(modulo.descanso()).toBeNull()
  expect(storage.guardado.has(CLAVE)).toBe(false)
})

test('sin_poder_guardar_el_descanso_dura_en_memoria', () => {
  const roto = {
    getItem: () => null,
    setItem: () => {
      throw new Error('sin almacenamiento')
    },
    removeItem: () => {
      throw new Error('sin almacenamiento')
    },
  }
  const modulo = cargar(roto)

  expect(() => modulo.arrancarDescanso(5)).not.toThrow()
  expect(modulo.descanso()?.sesionId).toBe(5)
  expect(() => modulo.pararDescanso()).not.toThrow()
  expect(modulo.descanso()).toBeNull()
})
