/**
 * Lo que vale en cada campo de Ajustes (`src/reglasDePantalla/ajustes.ts`, copia de las
 * comprobaciones de las pantallas de `web/src/paginas/ajustes`, `Unidades.tsx` y
 * `EjercicioNuevo.tsx`, y de su `textos.ts`): el paso del peso, el paso del tiempo, el objetivo
 * con el que empieza un ejercicio nuevo y lo que resume cada fila del menú.
 */
import {
  entero,
  falloDelObjetivo,
  MAXIMO_REPS,
  MAXIMO_SEGUNDOS,
  MAXIMO_SERIES,
  objetivoNuevoEnTexto,
  pasoDelPesoValido,
  pasoDelTiempoValido,
  resumenDeAjustes,
} from '../../src/reglasDePantalla/ajustes'
import { ajustes, cambiarAjustes, POR_DEFECTO } from '../../src/utiles/ajustes'

jest.mock('react-native', () => jest.requireActual('../apoyo/reactNative').falso)

describe('entero', () => {
  test.each([
    [null, false],
    [0, false],
    [1, true],
    [10, true],
    [11, false],
    [2.5, false],
    [-1, false],
  ])('entero(%p, 10) es %p', (valor, esperado) => {
    expect(entero(valor, 10)).toBe(esperado)
  })
})

describe('pasoDelPesoValido', () => {
  test.each([
    [null, false],
    [0, false],
    [-1, false],
    [0.5, true],
    [2.5, true],
    [100, true],
    [100.01, false],
  ])('pasoDelPesoValido(%p) es %p', (valor, esperado) => {
    expect(pasoDelPesoValido(valor)).toBe(esperado)
  })
})

describe('pasoDelTiempoValido', () => {
  test.each([
    [null, false],
    [0, false],
    [1, true],
    [59, true],
    [60, false],
    [1.5, false],
  ])('pasoDelTiempoValido(%p) es %p', (valor, esperado) => {
    expect(pasoDelTiempoValido(valor)).toBe(esperado)
  })
})

describe('falloDelObjetivo', () => {
  const bien = { series: '3', min: '8', max: '12' }
  const FALLO_SERIES = `Las series, un número entero del 1 al ${MAXIMO_SERIES}.`
  const FALLO_REPS = 'Las reps, números enteros mayores que 0.'
  const FALLO_DURACION = 'La duración, de 1 segundo a 24 horas.'

  test('un_objetivo_valido_no_tiene_fallo', () => {
    expect(falloDelObjetivo(bien, false)).toBeNull()
    expect(falloDelObjetivo({ series: '3', min: '30', max: '60' }, true)).toBeNull()
  })

  test.each(['', '0', '-1', '2,5', '51', 'abc'])('las_series_%p_no_valen', (series) => {
    expect(falloDelObjetivo({ ...bien, series }, false)).toBe(FALLO_SERIES)
    expect(falloDelObjetivo({ ...bien, series }, true)).toBe(FALLO_SERIES)
  })

  test('las_series_se_comprueban_antes_que_las_reps', () => {
    expect(falloDelObjetivo({ series: '0', min: '0', max: '0' }, false)).toBe(FALLO_SERIES)
  })

  test('50_series_valen', () => {
    expect(falloDelObjetivo({ ...bien, series: '50' }, false)).toBeNull()
  })

  test.each([
    ['', '12'],
    ['8', ''],
    ['0', '12'],
    ['8', '0'],
    ['-8', '12'],
    ['8,5', '12'],
    ['8', '12,5'],
    ['1001', '1001'],
  ])('las_reps_%p_a_%p_no_valen', (min, max) => {
    expect(falloDelObjetivo({ series: '3', min, max }, false)).toBe(FALLO_REPS)
  })

  test.each([
    ['', '60'],
    ['0', '60'],
    ['30', '90,5'],
    ['30', '86401'],
  ])('la_duracion_%p_a_%p_no_vale', (min, max) => {
    expect(falloDelObjetivo({ series: '3', min, max }, true)).toBe(FALLO_DURACION)
  })

  test('el_texto_del_fallo_depende_de_si_es_por_duracion', () => {
    const textos = { series: '3', min: '0', max: '5' }
    expect(falloDelObjetivo(textos, false)).toBe(FALLO_REPS)
    expect(falloDelObjetivo(textos, true)).toBe(FALLO_DURACION)
  })

  test('el_limite_de_reps_es_1000', () => {
    expect(falloDelObjetivo({ series: '3', min: '1', max: String(MAXIMO_REPS) }, false)).toBeNull()
    expect(falloDelObjetivo({ series: '3', min: '1', max: '1001' }, false)).toBe(FALLO_REPS)
  })

  test('el_limite_de_la_duracion_es_86400_segundos', () => {
    expect(
      falloDelObjetivo({ series: '3', min: '1', max: String(MAXIMO_SEGUNDOS) }, true),
    ).toBeNull()
    // 86400 segundos no valen como repeticiones.
    expect(falloDelObjetivo({ series: '3', min: '1', max: '86400' }, false)).toBe(FALLO_REPS)
  })

  test('el_maximo_menor_que_el_minimo_no_vale', () => {
    expect(falloDelObjetivo({ series: '3', min: '12', max: '8' }, false)).toBe(
      'Las reps máximas no pueden ser menos que las mínimas.',
    )
    expect(falloDelObjetivo({ series: '3', min: '90', max: '60' }, true)).toBe(
      'La duración máxima no puede ser menos que la mínima.',
    )
  })

  test('minimo_igual_al_maximo_vale', () => {
    expect(falloDelObjetivo({ series: '3', min: '10', max: '10' }, false)).toBeNull()
    expect(falloDelObjetivo({ series: '3', min: '60', max: '60' }, true)).toBeNull()
  })
})

describe('resumenDeAjustes', () => {
  // `pesoLegible` lee la unidad de los ajustes guardados: se restauran tras cada test.
  afterEach(() => cambiarAjustes(POR_DEFECTO))

  test('por_defecto_resume_lo_que_viene_puesto', () => {
    expect(resumenDeAjustes(POR_DEFECTO)).toEqual({
      unidades: 'Kilos y kilómetros',
      sesion: 'Apagado',
      unoRM: 'Media de las series',
      apariencia: 'Tema automático y colores de los días',
    })
  })

  test('libras_y_millas', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, unidad: 'lb', distancia: 'mi' }).unidades).toBe(
      'Libras y millas',
    )
  })

  test('mezcla_de_unidades', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, unidad: 'lb' }).unidades).toBe('Libras y kilómetros')
    expect(resumenDeAjustes({ ...POR_DEFECTO, distancia: 'mi' }).unidades).toBe('Kilos y millas')
  })

  test('con_peso_corporal_en_kilos', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, pesoCorporal: 75 }).unidades).toBe(
      'Kilos, kilómetros y 75 kg de peso corporal',
    )
  })

  test('con_peso_corporal_en_libras_se_convierte', () => {
    cambiarAjustes({ unidad: 'lb' })
    // 75 kg son 165,3 lb.
    expect(resumenDeAjustes({ ...ajustes(), pesoCorporal: 75 }).unidades).toBe(
      'Libras, kilómetros y 165,3 lb de peso corporal',
    )
  })

  test.each([
    [180, 'Descanso de 3 min'],
    [90, 'Descanso de 1 min 30 s'],
    [15, 'Descanso de 15 s'],
  ])('solo_con_el_temporizador_de_%p_segundos_la_sesion_dice_%p', (duracion, esperado) => {
    const descanso = { ...POR_DEFECTO.descanso, activo: true, duracion }
    expect(resumenDeAjustes({ ...POR_DEFECTO, descanso }).sesion).toBe(esperado)
  })

  test('solo_con_la_pantalla_encendida_la_sesion_lo_dice_sin_hablar_del_descanso', () => {
    // El temporizador apagado conserva su duración, que no tiene que salir.
    const descanso = { ...POR_DEFECTO.descanso, activo: false, duracion: 90 }
    expect(resumenDeAjustes({ ...POR_DEFECTO, descanso, pantallaEncendida: true }).sesion).toBe(
      'Pantalla encendida',
    )
  })

  test('con_temporizador_y_pantalla_encendida_la_sesion_dice_las_dos_cosas', () => {
    const descanso = { ...POR_DEFECTO.descanso, activo: true, duracion: 180 }
    expect(resumenDeAjustes({ ...POR_DEFECTO, descanso, pantallaEncendida: true }).sesion).toBe(
      'Descanso de 3 min, pantalla encendida',
    )
  })

  test('solo_con_vibrar_al_guardar_la_sesion_lo_dice_con_mayuscula', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, vibrarAlGuardar: true }).sesion).toBe(
      'Vibrar al guardar',
    )
  })

  test('con_temporizador_pantalla_encendida_y_vibrar_al_guardar_la_sesion_dice_las_tres_cosas', () => {
    const descanso = { ...POR_DEFECTO.descanso, activo: true, duracion: 180 }
    const todo = { ...POR_DEFECTO, descanso, pantallaEncendida: true, vibrarAlGuardar: true }
    expect(resumenDeAjustes(todo).sesion).toBe(
      'Descanso de 3 min, pantalla encendida, vibrar al guardar',
    )
  })

  test('solo_con_el_aviso_de_la_sesion_lo_dice_con_mayuscula', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, avisoDeSesion: true }).sesion).toBe(
      'Aviso de la sesión',
    )
  })

  test.each([
    [
      'el_descanso',
      { descanso: { ...POR_DEFECTO.descanso, activo: true, duracion: 180 } },
      'Descanso de 3 min',
    ],
    ['la_pantalla_encendida', { pantallaEncendida: true }, 'Pantalla encendida'],
  ])('detras_de_%s_el_aviso_de_la_sesion_va_al_final_en_minuscula', (_caso, cambios, delante) => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, ...cambios, avisoDeSesion: true }).sesion).toBe(
      `${delante}, aviso de la sesión`,
    )
  })

  test('con_todo_encendido_el_aviso_de_la_sesion_es_lo_ultimo', () => {
    const descanso = { ...POR_DEFECTO.descanso, activo: true, duracion: 180 }
    const todo = {
      ...POR_DEFECTO,
      descanso,
      pantallaEncendida: true,
      vibrarAlGuardar: true,
      avisoDeSesion: true,
    }
    expect(resumenDeAjustes(todo).sesion).toBe(
      'Descanso de 3 min, pantalla encendida, vibrar al guardar, aviso de la sesión',
    )
  })

  test('sin_temporizador_ni_pantalla_encendida_dice_apagado_aunque_tenga_duracion', () => {
    const descanso = { ...POR_DEFECTO.descanso, activo: false, duracion: 90 }
    expect(resumenDeAjustes({ ...POR_DEFECTO, descanso, pantallaEncendida: false }).sesion).toBe(
      'Apagado',
    )
  })

  test('mejor_serie', () => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, unoRM: 'mejor' }).unoRM).toBe('Mejor serie')
  })

  test.each([
    ['sistema', 'Tema automático y colores de los días'],
    ['oscuro', 'Tema oscuro y colores de los días'],
    ['claro', 'Tema claro y colores de los días'],
  ] as const)('el_tema_%s_se_resume_como_%p', (tema, esperado) => {
    expect(resumenDeAjustes({ ...POR_DEFECTO, tema }).apariencia).toBe(esperado)
  })
})

describe('objetivoNuevoEnTexto', () => {
  test.each([
    ['peso_reps', { series: 3, min: 8, max: 12 }, '3 × 8-12'],
    ['corporal', { series: 3, min: 6, max: 10 }, '3 × 6-10'],
    ['tiempo', { series: 3, min: 30, max: 60 }, '3 × 30 s-1 min'],
    ['cardio', { series: 1, min: 1200, max: 1800 }, '1 × 20-30 min'],
  ] as const)('el_objetivo_de_%s_se_dice_%p', (tipo, objetivo, esperado) => {
    expect(objetivoNuevoEnTexto(tipo, objetivo)).toBe(esperado)
  })

  test('con_minimo_igual_al_maximo_no_repite_el_numero', () => {
    expect(objetivoNuevoEnTexto('peso_reps', { series: 3, min: 8, max: 8 })).toBe('3 × 8')
  })

  test('los_objetivos_por_defecto_se_dicen_bien', () => {
    expect(objetivoNuevoEnTexto('peso_reps', POR_DEFECTO.objetivoNuevo.peso_reps)).toBe('3 × 8-12')
    expect(objetivoNuevoEnTexto('cardio', POR_DEFECTO.objetivoNuevo.cardio)).toBe('1 × 20-30 min')
  })
})
