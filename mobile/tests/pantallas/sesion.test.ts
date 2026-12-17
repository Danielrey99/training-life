/**
 * Las cuentas de la sesión que no dependen de la pantalla (`src/reglasDePantalla/sesion.ts`):
 * la frase de cuántos ejercicios se han completado y con qué ejercicio arranca cada hueco.
 */
import {
  cuentaDeEjercicios,
  cuerpoDeCancelar,
  cuentaDeSeries,
  ejercicioInicial,
} from '../../src/reglasDePantalla/sesion'
import type { Ejercicio, HuecoDeRutina, Serie } from '../../src/logica/tipos'

function ejercicio(id: number, oculto = false): Ejercicio {
  return {
    id,
    nombre: `Ejercicio ${id}`,
    grupo_muscular_id: 1,
    descripcion: null,
    es_predefinido: false,
    tipo_registro: 'peso_reps',
    oculto_desde: oculto ? '2026-11-01T10:00:00+00:00' : null,
    created_at: '2026-01-01T10:00:00+00:00',
    updated_at: '2026-01-01T10:00:00+00:00',
  }
}

/** Un hueco con el principal y los comodines que se pidan. */
function hueco(principal: Ejercicio, ...comodines: Ejercicio[]): HuecoDeRutina {
  const objetivo = {
    series_objetivo: 3,
    reps_min: 8,
    reps_max: 12,
    duracion_min_s: null,
    duracion_max_s: null,
  }
  return {
    id: 7,
    rutina_id: 1,
    ejercicio_principal_id: principal.id,
    orden: 1,
    ...objetivo,
    oculto_desde: null,
    created_at: '2026-01-01T10:00:00+00:00',
    updated_at: '2026-01-01T10:00:00+00:00',
    ejercicio_principal: principal,
    alternativas: comodines.map((c) => ({ ...objetivo, ejercicio: c })),
  }
}

let ultimoId = 0

/** Una serie de `ejercicio` apuntada en el hueco `slot`. */
function serie(ejercicioId: number, slot = 7): Serie {
  return {
    id: ++ultimoId,
    entrenamiento_id: 1,
    ejercicio_id: ejercicioId,
    slot_id: slot,
    numero_serie: 1,
    peso: '40.00',
    repeticiones: 10,
    duracion_s: null,
    distancia_m: null,
    peso_corporal: null,
    variante: null,
    created_at: '2026-11-10T10:00:00+00:00',
    updated_at: '2026-11-10T10:00:00+00:00',
    ejercicio: ejercicio(ejercicioId),
  }
}

describe('cuentaDeSeries', () => {
  test.each([
    [12, 21, '12/21 series'],
    [28, 21, '28/21 series'],
    [0, 3, '0/3 series'],
  ])('cuenta_de_series_%i_entre_%i', (hechas, objetivo, texto) => {
    expect(cuentaDeSeries(hechas, objetivo)).toBe(texto)
  })
})

describe('cuentaDeEjercicios', () => {
  test.each([
    [6, 7, '6 de 7 ejercicios'],
    [1, 1, '1 de 1 ejercicio'],
    [0, 1, '0 de 1 ejercicio'],
  ])('cuenta_de_ejercicios_%i_entre_%i', (hechos, total, texto) => {
    expect(cuentaDeEjercicios(hechos, total)).toBe(texto)
  })
})

describe('ejercicioInicial', () => {
  const principal = ejercicio(1)
  const comodin = ejercicio(2)
  const otroComodin = ejercicio(3)

  test('sin_series_arranca_el_principal', () => {
    expect(ejercicioInicial(hueco(principal, comodin), [])).toBe(principal)
    expect(ejercicioInicial(hueco(principal), [])).toBe(principal)
  })

  test('con_series_de_hoy_del_comodin_sigue_con_el_comodin', () => {
    // El objeto del hueco, no el que trae la serie (`toBe`, no `toEqual`).
    expect(ejercicioInicial(hueco(principal, comodin), [serie(2)])).toBe(comodin)
  })

  test('manda_la_ultima_serie_de_hoy', () => {
    const h = hueco(principal, comodin, otroComodin)
    expect(ejercicioInicial(h, [serie(1), serie(2)])).toBe(comodin)
    expect(ejercicioInicial(h, [serie(2), serie(1)])).toBe(principal)
    expect(ejercicioInicial(h, [serie(1), serie(2), serie(3)])).toBe(otroComodin)
  })

  test('las_series_de_otro_hueco_no_cuentan', () => {
    expect(ejercicioInicial(hueco(principal, comodin), [serie(2, 99)])).toBe(principal)
    // Ni siquiera si la última de todas es de otro hueco.
    expect(ejercicioInicial(hueco(principal, comodin), [serie(2), serie(1, 99)])).toBe(comodin)
  })

  test('una_serie_de_un_ejercicio_que_ya_no_esta_en_el_hueco_sigue_siendo_de_ese_ejercicio', () => {
    // Se quitó de la rutina a mitad de la sesión: con el principal, sus series parecerían de otro.
    const quitada = serie(42)
    expect(ejercicioInicial(hueco(principal, comodin), [quitada])).toBe(quitada.ejercicio)
    // Manda la última serie del hueco, no las de otro hueco.
    const ultima = serie(43)
    expect(ejercicioInicial(hueco(principal, comodin), [quitada, ultima, serie(2, 99)])).toBe(
      ultima.ejercicio,
    )
  })

  test('si_la_ultima_serie_es_de_un_ejercicio_del_hueco_manda_el_del_hueco_aunque_haya_otras_quitadas', () => {
    expect(ejercicioInicial(hueco(principal, comodin), [serie(42), serie(2)])).toBe(comodin)
  })

  test('con_el_principal_oculto_y_sin_series_arranca_el_primer_comodin_visible', () => {
    const oculto = ejercicio(1, true)
    expect(ejercicioInicial(hueco(oculto, comodin, otroComodin), [])).toBe(comodin)
  })

  test('se_salta_los_comodines_ocultos', () => {
    const oculto = ejercicio(1, true)
    const comodinOculto = ejercicio(2, true)
    expect(ejercicioInicial(hueco(oculto, comodinOculto, otroComodin), [])).toBe(otroComodin)
  })

  test('con_el_principal_visible_y_un_comodin_oculto_arranca_el_principal', () => {
    expect(ejercicioInicial(hueco(principal, ejercicio(2, true)), [])).toBe(principal)
  })

  test('con_todo_oculto_no_hay_ejercicio', () => {
    const h = hueco(ejercicio(1, true), ejercicio(2, true), ejercicio(3, true))
    expect(ejercicioInicial(h, [])).toBeNull()
    // Tampoco con solo el principal, oculto.
    expect(ejercicioInicial(hueco(ejercicio(1, true)), [])).toBeNull()
  })

  test('lo_ya_apuntado_hoy_con_un_ejercicio_oculto_se_sigue_corrigiendo_con_el', () => {
    // «Corregir sí, elegir algo oculto no»: si hoy ya hay series con el principal y luego se
    // ocultó, la sesión sigue abriéndose con él y no salta a un comodín.
    const oculto = ejercicio(1, true)
    expect(ejercicioInicial(hueco(oculto, comodin), [serie(1)])).toBe(oculto)
  })
})

describe('cuerpoDeCancelar', () => {
  const intercambio = {
    fecha: '2026-09-18',
    tocaba: { id: 1, nombre: 'Push', oculto_desde: null },
  }

  test.each([
    [0, 'Se borrará la sesión, como si no la hubieras empezado.'],
    [1, 'Se borrará la serie que llevas, como si no la hubieras empezado.'],
    [3, 'Se borrarán las 3 series que llevas, como si no la hubieras empezado.'],
  ])('sin_intercambio_con_%i_series', (series, texto) => {
    expect(cuerpoDeCancelar(series, 'Leg', null)).toBe(texto)
  })

  test.each([
    [0, 'Se borrará la sesión. Hoy tocaba Push, y lo cambiaste por el Leg del viernes.'],
    [1, 'Se borrará la serie que llevas. Hoy tocaba Push, y lo cambiaste por el Leg del viernes.'],
    [
      3,
      'Se borrarán las 3 series que llevas. Hoy tocaba Push, y lo cambiaste por el Leg del viernes.',
    ],
  ])('con_intercambio_y_%i_series', (series, texto) => {
    expect(cuerpoDeCancelar(series, 'Leg', intercambio)).toBe(texto)
  })
})
