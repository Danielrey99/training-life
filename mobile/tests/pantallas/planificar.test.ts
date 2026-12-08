/**
 * Las reglas de H4 · Planificar de `src/reglasDePantalla/planificar.ts` (copia de las funciones
 * de la web, que no tenía tests): las semanas de la lista, el orden de las rutinas en la hoja de
 * un día, los textos de los 409 y la confirmación de *Restablecer la semana*. Los textos se
 * comparan enteros.
 *
 * `conArticulo` y `fechaEnFrase` dependen de «hoy»: se fija el reloj en el martes 10 de
 * noviembre de 2026 (la zona, como en `fechas.test.ts`).
 */
import type { DiaQueSeQueda, DiaSeguimiento, Programa, RutinaDeHoy } from '../../src/logica/tipos'
import {
  cuerpoDeRestablecer,
  domingoDe,
  enSemanas,
  etiquetaDelDia,
  lunesDe,
  porQueNoSePuede,
  rutinasDeLaHoja,
} from '../../src/reglasDePantalla/planificar'

const zonaOriginal = process.env.TZ

beforeAll(() => {
  process.env.TZ = 'Europe/Madrid'
})
afterAll(() => {
  if (zonaOriginal === undefined) delete process.env.TZ
  else process.env.TZ = zonaOriginal
})
beforeEach(() => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date(2026, 10, 10, 12, 0))
})
afterEach(() => jest.useRealTimers())

const dia = (fecha: string) => ({ fecha }) as unknown as DiaSeguimiento

describe('etiquetas y límites de la semana', () => {
  test.each([
    ['2026-11-10', 'Mar 10'],
    ['2026-11-15', 'Dom 15'],
    ['2026-11-09', 'Lun 9'],
    ['2026-12-02', 'Mié 2'],
    ['2026-11-07', 'Sáb 7'],
  ])('etiquetaDelDia_de_%s_es_%s', (fecha, texto) => {
    expect(etiquetaDelDia(fecha)).toBe(texto)
  })

  test.each([
    ['2026-11-09', '2026-11-09'], // un lunes es su propio lunes
    ['2026-11-10', '2026-11-09'],
    ['2026-11-15', '2026-11-09'], // el domingo cuenta con la semana que acaba
    ['2026-11-16', '2026-11-16'],
    ['2026-12-02', '2026-11-30'], // cruza de mes
    ['2027-01-01', '2026-12-28'], // cruza de año
  ])('lunesDe_%s_es_%s', (fecha, lunes) => {
    expect(lunesDe(fecha)).toBe(lunes)
  })

  test.each([
    ['2026-11-09', '2026-11-15'],
    ['2026-11-10', '2026-11-15'],
    ['2026-11-15', '2026-11-15'], // un domingo es su propio domingo
    ['2026-11-30', '2026-12-06'],
    ['2026-12-28', '2027-01-03'],
  ])('domingoDe_%s_es_%s', (fecha, domingo) => {
    expect(domingoDe(fecha)).toBe(domingo)
  })
})

describe('enSemanas', () => {
  test('sin_dias_no_hay_semanas', () => {
    expect(enSemanas([])).toEqual([])
  })

  test('la_primera_semana_empieza_el_primer_dia_dado_y_se_corta_en_cada_lunes', () => {
    const dias = [
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
      '2026-11-14',
      '2026-11-15',
      '2026-11-16',
      '2026-11-17',
    ].map(dia)
    const semanas = enSemanas(dias)
    expect(semanas).toHaveLength(2)
    // La primera semana solo trae desde el martes, pero su lunes y su domingo son los de siempre.
    expect(semanas[0].lunes).toBe('2026-11-09')
    expect(semanas[0].domingo).toBe('2026-11-15')
    expect(semanas[0].dias.map((d) => d.fecha)).toEqual(dias.slice(0, 6).map((d) => d.fecha))
    expect(semanas[1].lunes).toBe('2026-11-16')
    expect(semanas[1].domingo).toBe('2026-11-22')
    expect(semanas[1].dias.map((d) => d.fecha)).toEqual(['2026-11-16', '2026-11-17'])
  })

  test('un_domingo_y_el_lunes_siguiente_son_semanas_distintas', () => {
    const semanas = enSemanas([dia('2026-11-15'), dia('2026-11-16')])
    expect(semanas.map((s) => s.lunes)).toEqual(['2026-11-09', '2026-11-16'])
    expect(semanas.map((s) => s.dias.length)).toEqual([1, 1])
  })

  test('una_semana_completa_de_lunes_a_domingo_es_un_solo_grupo', () => {
    const fechas = [9, 10, 11, 12, 13, 14, 15].map((n) => `2026-11-${String(n).padStart(2, '0')}`)
    const semanas = enSemanas(fechas.map(dia))
    expect(semanas).toHaveLength(1)
    expect(semanas[0].dias).toHaveLength(7)
  })
})

describe('rutinasDeLaHoja', () => {
  const rutina = (id: number, nombre: string): RutinaDeHoy => ({
    id,
    nombre,
    ejercicios: 3,
    ultima_vez: null,
  })
  const programaCon = (dias: [number, number, string][]) =>
    ({
      dias: dias.map(([dia_semana, id, nombre]) => ({ dia_semana, rutina: { id, nombre } })),
    }) as unknown as Programa

  const push = rutina(1, 'Push')
  const pull = rutina(2, 'Pull')
  const piernas = rutina(3, 'Piernas')
  const abdomen = rutina(4, 'Abdomen')
  const ñu = rutina(5, 'Ñandú')
  const zeta = rutina(6, 'Zancadas')

  test('las_del_programa_van_en_el_orden_de_la_semana_y_no_el_de_la_lista', () => {
    const programa = programaCon([
      [5, 3, 'Piernas'],
      [1, 1, 'Push'],
      [3, 2, 'Pull'],
    ])
    const { delPrograma, otras } = rutinasDeLaHoja([pull, piernas, push], programa)
    expect(delPrograma.map((r) => r.nombre)).toEqual(['Push', 'Pull', 'Piernas'])
    expect(otras).toEqual([])
  })

  test('una_rutina_que_toca_dos_dias_sale_una_sola_vez', () => {
    const programa = programaCon([
      [1, 1, 'Push'],
      [2, 2, 'Pull'],
      [4, 1, 'Push'],
    ])
    const { delPrograma } = rutinasDeLaHoja([push, pull], programa)
    expect(delPrograma.map((r) => r.nombre)).toEqual(['Push', 'Pull'])
  })

  test('las_demas_van_por_orden_alfabetico_en_espanol', () => {
    const programa = programaCon([[1, 1, 'Push']])
    const { delPrograma, otras } = rutinasDeLaHoja([zeta, ñu, push, abdomen, piernas], programa)
    expect(delPrograma.map((r) => r.nombre)).toEqual(['Push'])
    // En español la Ñ va entre la N y la O, no después de la Z.
    expect(otras.map((r) => r.nombre)).toEqual(['Abdomen', 'Ñandú', 'Piernas', 'Zancadas'])
  })

  test('sin_programa_todas_son_otras', () => {
    const { delPrograma, otras } = rutinasDeLaHoja([pull, push, abdomen], null)
    expect(delPrograma).toEqual([])
    expect(otras.map((r) => r.nombre)).toEqual(['Abdomen', 'Pull', 'Push'])
  })

  test('un_programa_sin_dias_deja_todas_como_otras', () => {
    const { delPrograma, otras } = rutinasDeLaHoja([pull, push], programaCon([]))
    expect(delPrograma).toEqual([])
    expect(otras.map((r) => r.nombre)).toEqual(['Pull', 'Push'])
  })

  test('una_rutina_del_programa_que_no_esta_en_las_visibles_no_sale', () => {
    // «Pull» está en el programa pero oculta: no viene en la lista de visibles.
    const programa = programaCon([
      [1, 1, 'Push'],
      [3, 2, 'Pull'],
    ])
    const { delPrograma, otras } = rutinasDeLaHoja([push, abdomen], programa)
    expect(delPrograma.map((r) => r.nombre)).toEqual(['Push'])
    expect(otras.map((r) => r.nombre)).toEqual(['Abdomen'])
  })

  test('no_cambia_la_lista_ni_el_programa_que_recibe', () => {
    const programa = programaCon([
      [5, 3, 'Piernas'],
      [1, 1, 'Push'],
    ])
    const lista = [zeta, piernas, push, abdomen]
    rutinasDeLaHoja(lista, programa)
    expect(lista.map((r) => r.nombre)).toEqual(['Zancadas', 'Piernas', 'Push', 'Abdomen'])
    expect(programa.dias.map((d) => d.dia_semana)).toEqual([5, 1])
  })
})

describe('porQueNoSePuede', () => {
  test('hecho_el_mismo_dia_con_la_rutina_visible', () => {
    expect(porQueNoSePuede('Push', '2026-11-10', '2026-11-10', false)).toBe(
      'El Push de hoy ya lo hiciste. Si hoy deja de tener Push y no lo pones en otro día de ' +
        'esta semana, lo que entrenaste no contaría para ningún día. Pon antes el Push en otro ' +
        'día, y después cambia hoy.',
    )
  })

  test('hecho_el_mismo_dia_con_la_rutina_oculta', () => {
    expect(porQueNoSePuede('Push', '2026-11-10', '2026-11-10', true)).toBe(
      'El Push de hoy ya lo hiciste. Si hoy deja de tener Push, lo que entrenaste no contaría ' +
        'para ningún día, y Push está oculta, así que no puede ir a otro día. Muestra Push ' +
        'desde la pestaña Programas o borra la sesión de hoy, y después cambia hoy.',
    )
  })

  test('hecho_otro_dia_con_la_rutina_visible', () => {
    expect(porQueNoSePuede('Push', '2026-11-12', '2026-11-10', false)).toBe(
      'El Push del jueves ya lo hiciste el martes. Si el jueves deja de tener Push y no lo ' +
        'pones en otro día de esta semana, lo que entrenaste el martes no contaría para ningún ' +
        'día. Pon antes el Push en otro día, y después cambia el jueves.',
    )
  })

  test('hecho_otro_dia_con_la_rutina_oculta', () => {
    expect(porQueNoSePuede('Push', '2026-11-12', '2026-11-10', true)).toBe(
      'El Push del jueves ya lo hiciste el martes. Si el jueves deja de tener Push, lo que ' +
        'entrenaste el martes no contaría para ningún día, y Push está oculta, así que no puede ' +
        'ir a otro día. Muestra Push desde la pestaña Programas o borra la sesión del martes, y ' +
        'después cambia el jueves.',
    )
  })
})

describe('cuerpoDeRestablecer', () => {
  /** Un día de `se_quedan`, como lo da el aviso. */
  const seQueda = (fecha: string, rutina: string, entrenamiento_id: number, hechoEl: string) =>
    ({
      fecha,
      rutina: { id: 1, nombre: rutina, oculto_desde: null },
      cubierto_por: { entrenamiento_id, fecha: hechoEl },
    }) as DiaQueSeQueda

  test('ninguno_se_queda_y_vuelve_uno', () => {
    expect(cuerpoDeRestablecer(['2026-12-10'], [], null)).toBe(
      'El día que cambiaste volverá a lo que dice el programa.',
    )
  })

  test('ninguno_se_queda_y_vuelven_varios', () => {
    expect(cuerpoDeRestablecer(['2026-12-10', '2026-12-11', '2026-12-13'], [], null)).toBe(
      'Los 3 días que cambiaste volverán a lo que dice el programa.',
    )
  })

  test('uno_se_queda_entrenado_otro_dia_y_vuelven_varios', () => {
    expect(
      cuerpoDeRestablecer(
        ['2026-12-10', '2026-12-13'],
        [seQueda('2026-12-12', 'Push', 7, '2026-12-08')],
        null,
      ),
    ).toBe(
      'El sábado 12 de diciembre se queda con Push, porque ya lo entrenaste el martes 8 de ' +
        'diciembre. Los otros 2 días que cambiaste volverán a lo que dice el programa.',
    )
  })

  test('uno_se_queda_y_vuelve_uno_dice_cual', () => {
    expect(
      cuerpoDeRestablecer(['2026-12-10'], [seQueda('2026-12-12', 'Push', 7, '2026-12-08')], null),
    ).toBe(
      'El sábado 12 de diciembre se queda con Push, porque ya lo entrenaste el martes 8 de ' +
        'diciembre. El jueves 10 de diciembre volverá a lo que dice el programa.',
    )
  })

  test('el_que_cuenta_la_sesion_en_curso_ya_esta_empezado', () => {
    // Hecha ese mismo día, pero aún en curso: manda «empezado» sobre «ese día».
    expect(
      cuerpoDeRestablecer(['2026-12-10'], [seQueda('2026-12-08', 'Leg', 7, '2026-12-08')], 7),
    ).toBe(
      'El martes 8 de diciembre se queda con Leg, porque ya lo has empezado. El jueves 10 de ' +
        'diciembre volverá a lo que dice el programa.',
    )
  })

  test('hecho_ese_mismo_dia_y_terminado', () => {
    // Otra sesión en curso no cambia nada: la que cuenta el día no es esa.
    expect(
      cuerpoDeRestablecer(['2026-12-10'], [seQueda('2026-12-08', 'Leg', 7, '2026-12-08')], 8),
    ).toBe(
      'El martes 8 de diciembre se queda con Leg, porque ya lo entrenaste ese día. El jueves 10 ' +
        'de diciembre volverá a lo que dice el programa.',
    )
  })

  test('varios_se_quedan_cada_uno_con_su_frase_en_el_orden_dado', () => {
    expect(
      cuerpoDeRestablecer(
        ['2026-12-13'],
        [
          seQueda('2026-12-10', 'Leg', 7, '2026-12-07'),
          seQueda('2026-12-12', 'Pull', 8, '2026-12-08'),
        ],
        null,
      ),
    ).toBe(
      'El jueves 10 de diciembre se queda con Leg, porque ya lo entrenaste el lunes 7 de ' +
        'diciembre. El sábado 12 de diciembre se queda con Pull, porque ya lo entrenaste el ' +
        'martes 8 de diciembre. El domingo 13 de diciembre volverá a lo que dice el programa.',
    )
  })

  test('una_fecha_de_otro_año_lleva_el_año_y_una_de_este_no', () => {
    // Regla del autor: una fecha lleva el año si no es de este año (hoy, en estos tests, es el
    // martes 10 de noviembre de 2026).
    expect(
      cuerpoDeRestablecer(['2027-01-03'], [seQueda('2027-01-02', 'Push', 7, '2026-12-29')], null),
    ).toBe(
      'El sábado 2 de enero de 2027 se queda con Push, porque ya lo entrenaste el martes 29 de ' +
        'diciembre. El domingo 3 de enero de 2027 volverá a lo que dice el programa.',
    )
  })
})
