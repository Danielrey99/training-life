/**
 * Replanificar con días ya hechos por adelantado. Puerto de
 * `backend/tests/test_replanificar.py`.
 *
 * Si el Leg del viernes se hizo el martes y en Planificar se mueve el Leg al sábado, la
 * sesión del martes pasa a contar el sábado: lo hecho sigue a su rutina. Si el cambio la
 * dejara sin ningún día de esta semana con su rutina, no se permite (409) y no se guarda
 * nada; *Restablecer la semana*, en cambio, deja ese día como está y devuelve el resto. Al
 * editar el programa, el día ya hecho se queda como estaba y el cambio empieza la semana
 * siguiente.
 *
 * Todos parten de la semana de `apoyo/semana.ts`: hoy es el miércoles 16 de septiembre de
 * 2026, con Push los lunes, Pull los miércoles y Leg los viernes.
 */
import { cambiar_dias, crear_programa, planificar, rango_invertido } from '../apoyo/ayudas'
import { crearCliente, type Entorno } from '../apoyo/cliente'
import { grupo_muscular_id as grupoMuscular, ppl as montarPpl } from '../apoyo/conftest'
import { insertar } from '../apoyo/filas'
import {
  DOMINGO_20,
  DOMINGO_27,
  HOY,
  JUEVES_17,
  LUNES_14,
  LUNES_21,
  MARTES_15,
  MIERCOLES_23,
  SABADO_19,
  VIERNES_18,
  VIERNES_25,
  cubre,
  hecha as hechaEn,
  seguimiento,
  sesion,
  sin_dia_para_ella,
} from '../apoyo/semana'

let entorno: Entorno
let cliente: Entorno['cliente']
let ppl: Record<string, number>
let grupo_muscular_id: number

beforeEach(() => {
  entorno = crearCliente()
  cliente = entorno.cliente
  ppl = montarPpl(cliente, entorno.reloj)
  grupo_muscular_id = grupoMuscular(cliente)
})

function hecha(fecha: string, rutina_id: number, cubre_fecha?: string | null): number {
  return hechaEn(cliente, grupo_muscular_id, fecha, rutina_id, cubre_fecha)
}

/** El Leg del viernes, hecho el martes. */
function leg_adelantado(): number {
  return hecha(MARTES_15, ppl.Leg, VIERNES_18)
}

// --- Lo hecho sigue a su rutina ------------------------------------------

test('al_mover_la_rutina_a_otro_dia_la_sesion_la_sigue', () => {
  const adelantada = leg_adelantado()

  expect(planificar(cliente, SABADO_19, ppl.Leg).status_code).toBe(200)
  // El sábado ya toca Leg, pero la sesión sigue contando el viernes.
  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
  expect(planificar(cliente, VIERNES_18, null).status_code).toBe(200)

  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  expect(seguimiento(cliente, SABADO_19)[SABADO_19].estado).toBe('movido')
})

test('si_la_rutina_se_queda_sin_dia_no_se_guarda_nada', () => {
  const adelantada = leg_adelantado()

  const respuesta = planificar(cliente, VIERNES_18, null)

  expect(respuesta.status_code).toBe(409)
  expect(respuesta.json().detail).toEqual(
    sin_dia_para_ella(MARTES_15, VIERNES_18, 'Leg', adelantada),
  )
  // Ni la sesión ni el plan cambiaron.
  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
  expect(cliente.get('/plan/excepciones').json()).toEqual([])
})

test('planificar_hoy_despues_de_entrenar_lleva_la_sesion_a_otro_dia', () => {
  // Se empezó el Pull de hoy y después se replanifica hoy como Leg, con otro Pull el sábado:
  // la sesión pasa a contar el sábado. Cambiar el programa, en cambio, la deja donde está
  // (`cambiar_en_el_programa_el_dia_de_hoy_despues_de_entrenar_lo_deja_como_estaba`).
  const empezada = sesion(cliente, HOY, ppl.Pull, HOY).json().id
  expect(planificar(cliente, SABADO_19, ppl.Pull).status_code).toBe(200)

  expect(planificar(cliente, HOY, ppl.Leg).status_code).toBe(200)

  expect(cubre(cliente, empezada)).toBe(SABADO_19)
})

test('restablecer_un_dia_reubica_lo_que_contaba', () => {
  // El jueves se cambió a Leg y se adelantó; al restablecerlo, el Leg vuelve a ser solo el
  // del viernes, y la sesión pasa a contarlo.
  expect(planificar(cliente, JUEVES_17, ppl.Leg).status_code).toBe(200)
  const adelantada = hecha(MARTES_15, ppl.Leg, JUEVES_17)

  expect(cliente.delete(`/plan/excepciones/${JUEVES_17}`).status_code).toBe(204)

  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
})

/**
 * Hoy cambiado a Leg y el viernes a Pull; el Leg de hoy hecho el lunes y el Pull del viernes el
 * martes. Devuelve las dos sesiones (Leg, Pull).
 */
function adelantos_cruzados(): [number, number] {
  expect(planificar(cliente, HOY, ppl.Leg).status_code).toBe(200)
  expect(planificar(cliente, VIERNES_18, ppl.Pull).status_code).toBe(200)
  const leg = hecha(LUNES_14, ppl.Leg, HOY)
  const pull = hecha(MARTES_15, ppl.Pull, VIERNES_18)
  return [leg, pull]
}

test('dos_adelantos_que_se_cruzan_el_dia_al_restablecer_la_semana', () => {
  // Hoy se cambió a Leg y el viernes a Pull; el Leg de hoy se hizo el lunes y el Pull del
  // viernes el martes. Al restablecer la semana, hoy vuelve a Pull y el viernes a Leg: cada
  // sesión pasa al día de la otra. Asignarlas de una vez chocaría a mitad de camino con la
  // unicidad de `cubre_fecha` (por eso se reubican en dos fases). Antes se probaba con
  // `POST /plan/intercambiar`, que ya no existe; el intercambio de la pantalla de hoy, en
  // `intercambiar.test.ts`.
  const [leg, pull] = adelantos_cruzados()

  const respuesta = cliente.delete('/plan/excepciones', {
    params: { desde: HOY, hasta: VIERNES_18 },
  })

  expect(respuesta.status_code).toBe(204)
  expect(cubre(cliente, leg)).toBe(VIERNES_18)
  expect(cubre(cliente, pull)).toBe(HOY)
})

test('cambiar_un_dia_que_ya_estaba_cambiado_a_mano', () => {
  // El jueves se cambió a Leg y se adelantó; cambiarlo ahora a Push deja el Leg solo en el
  // viernes, y la sesión pasa a contarlo.
  expect(planificar(cliente, JUEVES_17, ppl.Leg).status_code).toBe(200)
  const adelantada = hecha(MARTES_15, ppl.Leg, JUEVES_17)

  expect(planificar(cliente, JUEVES_17, ppl.Push).status_code).toBe(200)

  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
})

test('no_va_a_un_dia_que_ya_cuenta_otra_sesion', () => {
  // Leg el viernes, el sábado y el domingo, y los dos primeros ya adelantados: al quitar el
  // del viernes, su sesión pasa al domingo, no al sábado.
  for (const dia of [SABADO_19, DOMINGO_20]) {
    expect(planificar(cliente, dia, ppl.Leg).status_code).toBe(200)
  }
  const viernes = leg_adelantado()
  const sabado = hecha(LUNES_14, ppl.Leg, SABADO_19)

  expect(planificar(cliente, VIERNES_18, null).status_code).toBe(200)

  expect(cubre(cliente, viernes)).toBe(DOMINGO_20)
  expect(cubre(cliente, sabado)).toBe(SABADO_19)
})

// --- Restablecer la semana sin bloquearse -----------------------------------
//
// *Restablecer la semana* devuelve al programa los días que puede y deja como están los que,
// al volver, dejarían sin ningún día de esta semana una sesión ya hecha. El
// `GET .../aviso-de-restablecer` cuenta lo mismo antes, sin escribir.

function aviso_de_restablecer(desde: string, hasta: string) {
  return cliente.get('/plan/excepciones/aviso-de-restablecer', { params: { desde, hasta } })
}

function restablecer(desde: string, hasta: string) {
  return cliente.delete('/plan/excepciones', { params: { desde, hasta } })
}

function fechas_cambiadas(): string[] {
  return cliente
    .get('/plan/excepciones')
    .json()
    .map((excepcion: any) => excepcion.fecha)
}

/** Un día de `se_quedan`, como lo da el aviso. */
function se_queda(
  fecha: string,
  rutina_id: number,
  nombre: string,
  entrenamiento_id: number,
  hecha_el: string,
  oculto_desde: string | null = null,
) {
  return {
    fecha,
    rutina: { id: rutina_id, nombre, oculto_desde },
    cubierto_por: { entrenamiento_id, fecha: hecha_el },
  }
}

/**
 * El jueves cambiado a Leg, el sábado a Push y el domingo a Pull, y el Push del sábado hecho
 * el martes. Si el sábado volviera al programa (descanso), al Push no le quedaría ningún día
 * de aquí al domingo: el del lunes ya pasó. Devuelve la sesión.
 */
function push_del_sabado_adelantado(): number {
  for (const [fecha, rutina] of [
    [JUEVES_17, 'Leg'],
    [SABADO_19, 'Push'],
    [DOMINGO_20, 'Pull'],
  ]) {
    expect(planificar(cliente, fecha, ppl[rutina]).status_code).toBe(200)
  }
  return hecha(MARTES_15, ppl.Push, SABADO_19)
}

test('restablecer_la_semana_deja_el_dia_ya_hecho_que_se_quedaria_sin_sitio', () => {
  // El aviso cuenta que vuelven el jueves y el domingo y que el sábado se queda con su Push,
  // sin escribir nada; el DELETE hace justo eso. Antes, el DELETE daba un 409 y no
  // restablecía ningún día.
  const adelantada = push_del_sabado_adelantado()

  const aviso = aviso_de_restablecer(HOY, DOMINGO_20)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({
    se_restablecen: [JUEVES_17, DOMINGO_20],
    se_quedan: [se_queda(SABADO_19, ppl.Push, 'Push', adelantada, MARTES_15)],
  })
  // El aviso no escribe.
  expect(fechas_cambiadas()).toEqual([JUEVES_17, SABADO_19, DOMINGO_20])

  const respuesta = restablecer(HOY, DOMINGO_20)

  expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
  expect(fechas_cambiadas()).toEqual([SABADO_19])
  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  const sabado = seguimiento(cliente, SABADO_19)[SABADO_19]
  expect([sabado.estado, sabado.cubierto_por.entrenamiento_id]).toEqual(['movido', adelantada])
})

test('restablecer_este_dia_sobre_el_que_se_queda_sigue_dando_409', () => {
  // *Restablecer este día* no cambia: sobre el sábado del test anterior sigue pidiendo mover
  // o borrar la sesión, y no toca nada.
  const adelantada = push_del_sabado_adelantado()

  const respuesta = cliente.delete(`/plan/excepciones/${SABADO_19}`)

  expect([respuesta.status_code, respuesta.text]).toEqual([409, respuesta.text])
  expect(respuesta.json().detail).toEqual(
    sin_dia_para_ella(MARTES_15, SABADO_19, 'Push', adelantada),
  )
  expect(fechas_cambiadas()).toEqual([JUEVES_17, SABADO_19, DOMINGO_20])
  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
})

test('restablecer_la_semana_deja_tambien_el_dia_que_se_queda_sin_sitio_por_otro_que_se_queda', () => {
  // Los adelantos cruzados de `dos_adelantos_que_se_cruzan…`, con Leg oculta. Hoy no puede
  // volver a Pull: el Leg del lunes iría al viernes, que es descanso mientras Leg esté
  // oculta. Al dejar hoy con Leg, el Pull del martes, que iría a hoy, tampoco tiene sitio, y
  // el viernes también se queda. Salen los dos, por fecha, y restablecer no cambia nada.
  const [leg, pull] = adelantos_cruzados()
  expect(cliente.delete(`/rutinas/${ppl.Leg}`, { params: { modo: 'ocultar' } }).status_code).toBe(
    204,
  )

  const aviso = aviso_de_restablecer(HOY, DOMINGO_20)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({
    se_restablecen: [],
    se_quedan: [
      se_queda(HOY, ppl.Leg, 'Leg', leg, LUNES_14, HOY),
      se_queda(VIERNES_18, ppl.Pull, 'Pull', pull, MARTES_15),
    ],
  })

  const respuesta = restablecer(HOY, DOMINGO_20)

  expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
  expect(fechas_cambiadas()).toEqual([HOY, VIERNES_18])
  expect(cubre(cliente, leg)).toBe(HOY)
  expect(cubre(cliente, pull)).toBe(VIERNES_18)
})

test.each([
  ['terminada', true],
  ['en-curso-sin-series', false],
])('restablecer_la_semana_deja_hoy_si_ya_se_ha_entrenado_hoy (%s)', (_, terminada) => {
  // Hoy cambiado a Brazos, que no está en el programa, y entrenado hoy: si hoy volviera a
  // Pull, la sesión no tendría ningún día con Brazos. Se queda, con la sesión de hoy (también
  // la que acaba de empezar, sin series: está en curso y cuenta), y el jueves cambiado vuelve.
  const brazos = cliente.post('/rutinas', { json: { nombre: 'Brazos' } }).json().id
  expect(planificar(cliente, HOY, brazos).status_code).toBe(200)
  expect(planificar(cliente, JUEVES_17, ppl.Leg).status_code).toBe(200)
  let de_hoy: number
  if (terminada) {
    de_hoy = hecha(HOY, brazos, HOY)
    expect(cliente.post(`/entrenamientos/${de_hoy}/terminar`).status_code).toBe(200)
  } else {
    const respuesta = sesion(cliente, HOY, brazos, HOY)
    expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
    de_hoy = respuesta.json().id
  }

  const aviso = aviso_de_restablecer(HOY, DOMINGO_20)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({
    se_restablecen: [JUEVES_17],
    se_quedan: [se_queda(HOY, brazos, 'Brazos', de_hoy, HOY)],
  })
  expect(restablecer(HOY, DOMINGO_20).status_code).toBe(204)
  expect(fechas_cambiadas()).toEqual([HOY])
  expect(cubre(cliente, de_hoy)).toBe(HOY)
})

test('el_aviso_de_dos_adelantos_que_se_cruzan_no_deja_ningun_dia', () => {
  // Cada sesión pierde su día, pero tiene el de la otra: vuelven los dos, aunque a mitad de la
  // simulación ninguna cabría en un día ya contado.
  adelantos_cruzados()

  const aviso = aviso_de_restablecer(HOY, VIERNES_18)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({ se_restablecen: [HOY, VIERNES_18], se_quedan: [] })
})

test('restablecer_varias_semanas_quita_las_siguientes_aunque_esta_deje_alguno', () => {
  // Lo hecho por adelantado solo cuenta días de hoy al domingo: el sábado se queda, pero los
  // cambios de la semana siguiente vuelven siempre. El lunes 14, ya pasado, ni sale en el
  // aviso ni se quita.
  const adelantada = push_del_sabado_adelantado()
  // El pasado no se planifica por la API: el día cambiado se mete en la base.
  insertar(entorno.bd, 'excepciones_del_plan', {
    fecha: LUNES_14,
    rutina_id: ppl.Pull,
    created_at: '2026-09-10T20:00:00+00:00',
    updated_at: '2026-09-10T20:00:00+00:00',
  })
  for (const fecha of [LUNES_21, MIERCOLES_23]) {
    expect(planificar(cliente, fecha, ppl.Leg).status_code).toBe(200)
  }

  const aviso = aviso_de_restablecer(LUNES_14, DOMINGO_27)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({
    se_restablecen: [JUEVES_17, DOMINGO_20, LUNES_21, MIERCOLES_23],
    se_quedan: [se_queda(SABADO_19, ppl.Push, 'Push', adelantada, MARTES_15)],
  })

  expect(restablecer(LUNES_14, DOMINGO_27).status_code).toBe(204)
  expect(fechas_cambiadas()).toEqual([LUNES_14, SABADO_19])
})

test('el_aviso_solo_de_la_semana_siguiente_las_restablece_todas', () => {
  // Lo adelantado de esta semana no tiene nada que ver con la siguiente: el sábado, que se
  // quedaría en esta, ni sale.
  push_del_sabado_adelantado()
  expect(planificar(cliente, LUNES_21, ppl.Leg).status_code).toBe(200)

  const aviso = aviso_de_restablecer(LUNES_21, DOMINGO_27)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({ se_restablecen: [LUNES_21], se_quedan: [] })
})

test('el_aviso_sin_nada_cambiado_da_las_listas_vacias', () => {
  // Con una sesión adelantada que no depende de ningún cambio: no tiene nada que contar.
  leg_adelantado()

  const aviso = aviso_de_restablecer(HOY, DOMINGO_20)

  expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
  expect(aviso.json()).toEqual({ se_restablecen: [], se_quedan: [] })
})

test('el_aviso_con_el_rango_al_reves_da_422', () => {
  const aviso = aviso_de_restablecer(DOMINGO_20, HOY)

  expect(aviso.status_code).toBe(422)
  expect(aviso.json().detail).toBe(rango_invertido(DOMINGO_20, HOY))
})

test.each(['desde', 'hasta'])('el_aviso_sin_alguna_de_las_fechas_da_422 (%s)', (falta) => {
  const params: Record<string, string> = { desde: HOY, hasta: DOMINGO_20 }
  delete params[falta]

  const aviso = cliente.get('/plan/excepciones/aviso-de-restablecer', { params })

  expect(aviso.status_code).toBe(422)
  expect(aviso.json().detail[0].loc).toEqual(['query', falta])
})

test('tras_intercambiar_no_se_restablece_un_dia_suelto_pero_si_la_semana', () => {
  // El Pull de hoy se hizo el lunes, y hoy se empieza el Leg del viernes intercambiando: el
  // Pull del lunes pasa al viernes y la sesión de hoy cuenta hoy. Restablecer solo hoy dejaría
  // el Leg sin ningún día (el viernes sigue cambiado a Pull): 409. Restablecer la semana
  // devuelve los dos días, y las dos sesiones se cruzan: hoy lo cuenta la del lunes, y el
  // viernes, la de hoy.
  const pull = hecha(LUNES_14, ppl.Pull, HOY)
  const respuesta = cliente.post('/entrenamientos', {
    json: { rutina_id: ppl.Leg, fecha: HOY, cubre_fecha: HOY, intercambiar_con: VIERNES_18 },
  })
  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
  const leg = respuesta.json().id

  const suelto = cliente.delete(`/plan/excepciones/${HOY}`)

  expect([suelto.status_code, suelto.text]).toEqual([409, suelto.text])
  expect(suelto.json().detail).toEqual(sin_dia_para_ella(HOY, HOY, 'Leg', leg))
  expect([cubre(cliente, pull), cubre(cliente, leg)]).toEqual([VIERNES_18, HOY])

  expect(aviso_de_restablecer(HOY, DOMINGO_20).json()).toEqual({
    se_restablecen: [HOY, VIERNES_18],
    se_quedan: [],
  })
  expect(restablecer(HOY, DOMINGO_20).status_code).toBe(204)

  expect(fechas_cambiadas()).toEqual([])
  const dias = seguimiento(cliente, HOY, VIERNES_18)
  expect(
    [HOY, VIERNES_18].map((d) => [
      dias[d].rutina.nombre,
      dias[d].estado,
      dias[d].cubierto_por.entrenamiento_id,
    ]),
  ).toEqual([
    ['Pull', 'movido', pull],
    ['Leg', 'movido', leg],
  ])
})

test.each([
  ['el-nuevo-tiene-leg-el-domingo', [[7, 'Leg']], true],
  ['el-nuevo-no-tiene-leg', [[7, 'Push']], false],
  ['sin-programa', null, false],
] as [string, [number, string][] | null, boolean][])(
  'tras_cambiar_de_programa_restablecer_mira_el_programa_de_ahora (%s)',
  (_, dias_del_nuevo, se_mueve) => {
    // El sábado se puso Leg a mano y se adelantó el martes; hoy se deja el programa (por otro,
    // o sin ninguno) conservando el cambio. La sesión sigue contando el sábado. Al
    // restablecer, el Leg del viernes del programa de antes ya no vale: solo se mueve si el
    // programa de ahora tiene otro Leg esta semana.
    expect(planificar(cliente, SABADO_19, ppl.Leg).status_code).toBe(200)
    const adelantada = hecha(MARTES_15, ppl.Leg, SABADO_19)
    if (dias_del_nuevo === null) {
      expect(cliente.post(`/programas/${programa_id()}/desactivar`).status_code).toBe(200)
    } else {
      const dias = dias_del_nuevo.map(([dia, rutina]): [number, number] => [dia, ppl[rutina]])
      crear_programa(cliente, { nombre: 'Nuevo', dias, activar: true })
    }
    const sabado = seguimiento(cliente, SABADO_19)[SABADO_19]
    expect([sabado.estado, sabado.cubierto_por.entrenamiento_id]).toEqual(['movido', adelantada])

    const aviso = aviso_de_restablecer(HOY, DOMINGO_20)

    expect([aviso.status_code, aviso.text]).toEqual([200, aviso.text])
    expect(aviso.json()).toEqual({
      se_restablecen: se_mueve ? [SABADO_19] : [],
      se_quedan: se_mueve ? [] : [se_queda(SABADO_19, ppl.Leg, 'Leg', adelantada, MARTES_15)],
    })
    expect(restablecer(HOY, DOMINGO_20).status_code).toBe(204)
    const contado = se_mueve ? DOMINGO_20 : SABADO_19
    expect(fechas_cambiadas()).toEqual(se_mueve ? [] : [SABADO_19])
    expect(cubre(cliente, adelantada)).toBe(contado)
    expect(seguimiento(cliente, contado)[contado].estado).toBe('movido')
  },
)

// --- Editar el programa ---------------------------------------------------
//
// Cambiar la rutina de un día de la semana en el programa no mueve lo hecho por adelantado:
// ese día se queda como estaba, y el cambio empieza al día siguiente.

function programa_id(): number {
  return cliente.get('/programas').json()[0].id
}

/** La fila de ese día de la semana que vale ahora en el programa. */
function fila_vigente(programa: number, dia_semana: number) {
  return entorno.bd.una<{ rutina_id: number; desde: string | null }>(
    'SELECT rutina_id, desde FROM programa_dias WHERE programa_id = ? AND dia_semana = ?' +
      ' AND hasta IS NULL',
    programa,
    dia_semana,
  )!
}

function rutinas_del_plan(desde: string, hasta: string): Record<string, [string | null, string]> {
  const dias: any[] = cliente.get('/plan/seguimiento', { params: { desde, hasta } }).json()
  return Object.fromEntries(
    dias.map((dia) => [dia.fecha, [dia.rutina ? dia.rutina.nombre : null, dia.estado]]),
  )
}

test('cambiar_un_dia_del_programa_ya_adelantado_empieza_la_semana_siguiente', () => {
  leg_adelantado()

  const respuesta = cambiar_dias(cliente, programa_id(), { 5: ppl.Push })

  expect(respuesta.status_code).toBe(200)
  const plan = rutinas_del_plan(VIERNES_18, VIERNES_25)
  expect(plan['2026-09-18']).toEqual(['Leg', 'movido'])
  expect(plan['2026-09-25']).toEqual(['Push', 'proximo'])
})

test('guardar_dos_dias_a_la_vez_respeta_el_adelantado_solo_en_el_suyo', () => {
  // El *Guardar* de la semana cambia el miércoles y el viernes en una sola petición. El
  // viernes ya está hecho (adelantado el martes): cambia desde el sábado 19, el día siguiente
  // al contado. El miércoles no tiene nada hecho: cambia desde hoy.
  leg_adelantado()
  const id_ = programa_id()

  const respuesta = cambiar_dias(cliente, id_, { 3: ppl.Leg, 5: ppl.Push })

  expect(respuesta.status_code).toBe(200)
  const filas = entorno.bd.todas<{ dia_semana: number; rutina_id: number; desde: string | null }>(
    'SELECT dia_semana, rutina_id, desde FROM programa_dias WHERE programa_id = ?' +
      ' AND hasta IS NULL',
    id_,
  )
  const vigentes = Object.fromEntries(filas.map((f) => [f.dia_semana, [f.rutina_id, f.desde]]))
  expect(vigentes).toEqual({
    1: [ppl.Push, null],
    3: [ppl.Leg, HOY],
    5: [ppl.Push, SABADO_19],
  })
  const plan = rutinas_del_plan(VIERNES_18, VIERNES_25)
  expect([plan['2026-09-18'], plan['2026-09-25']]).toEqual([
    ['Leg', 'movido'],
    ['Push', 'proximo'],
  ])
})

test('sin_nada_adelantado_el_cambio_empieza_hoy_mismo', () => {
  expect(cambiar_dias(cliente, programa_id(), { 5: ppl.Push }).status_code).toBe(200)

  expect(rutinas_del_plan(VIERNES_18, VIERNES_18)['2026-09-18']).toEqual(['Push', 'proximo'])
})

test('dejar_en_descanso_un_dia_ya_adelantado_tambien_lo_respeta', () => {
  leg_adelantado()

  const respuesta = cambiar_dias(cliente, programa_id(), { 5: null })

  expect(respuesta.status_code).toBe(200)
  const plan = rutinas_del_plan(VIERNES_18, VIERNES_25)
  expect(plan['2026-09-18']).toEqual(['Leg', 'movido'])
  expect(plan['2026-09-25']).toEqual([null, 'descanso'])
})

test('cambiar_en_el_programa_el_dia_de_hoy_despues_de_entrenar_lo_deja_como_estaba', () => {
  // Hoy se empezó el Pull; pasar los miércoles a Leg empieza el miércoles 23.
  sesion(cliente, HOY, ppl.Pull, HOY)

  expect(cambiar_dias(cliente, programa_id(), { 3: ppl.Leg }).status_code).toBe(200)

  const plan = rutinas_del_plan(HOY, '2026-09-23')
  expect(plan['2026-09-16']).toEqual(['Pull', 'hecho'])
  expect(plan['2026-09-23']).toEqual(['Leg', 'proximo'])
})

test('con_el_dia_cambiado_a_mano_el_programa_cambia_desde_hoy', () => {
  // El viernes lo decide una excepción de Planificar, no el programa: cambiar el programa no
  // le afecta, así que no hay por qué esperar al viernes siguiente. El plan que se ve es el
  // mismo; lo que cambia es desde cuándo vale la fila nueva.
  expect(planificar(cliente, VIERNES_18, ppl.Leg).status_code).toBe(200)
  leg_adelantado()
  const id_ = programa_id()

  expect(cambiar_dias(cliente, id_, { 5: ppl.Push }).status_code).toBe(200)

  expect(rutinas_del_plan(VIERNES_18, VIERNES_18)['2026-09-18']).toEqual(['Leg', 'movido'])
  const vigente = fila_vigente(id_, 5)
  expect([vigente.rutina_id, vigente.desde]).toEqual([ppl.Push, HOY])
})

test('editar_otro_programa_no_mira_lo_adelantado_del_activo', () => {
  // El viernes adelantado es del programa activo: editar otro, que estuvo activo en agosto,
  // cambia desde hoy.
  leg_adelantado()
  const otro = cliente
    .post('/programas', {
      json: { nombre: 'Viejo', dias: [{ dia_semana: 5, rutina_id: ppl.Leg }] },
    })
    .json().id
  insertar(entorno.bd, 'programa_periodos', {
    programa_id: otro,
    desde: '2026-08-01',
    hasta: '2026-08-31',
  })

  expect(cambiar_dias(cliente, otro, { 5: ppl.Push }).status_code).toBe(200)

  const vigente = fila_vigente(otro, 5)
  expect([vigente.rutina_id, vigente.desde]).toEqual([ppl.Push, HOY])
})

// --- Lo que no se reubica ------------------------------------------------

test('una_sesion_que_ya_no_contaba_no_se_mueve', () => {
  // Un Push que dice contar el viernes (Leg) no lo contaba: dejar el viernes en descanso no
  // le afecta, ni da 409.
  const push = hecha(MARTES_15, ppl.Push)
  entorno.bd.ejecutar('UPDATE entrenamientos SET cubre_fecha = ? WHERE id = ?', VIERNES_18, push)

  expect(planificar(cliente, VIERNES_18, null).status_code).toBe(200)
  expect(cubre(cliente, push)).toBe(VIERNES_18)
})

test('una_sesion_cancelada_ni_se_mueve_ni_estorba', () => {
  // La cancelada del lunes retenía el sábado: se borra cuando el sábado le hace falta a la
  // que sí contaba. Y la que no cuenta nada no da 409.
  const adelantada = leg_adelantado()
  const cancelada = sesion(cliente, LUNES_14, ppl.Leg).json().id
  entorno.bd.ejecutar(
    'UPDATE entrenamientos SET cubre_fecha = ? WHERE id = ?',
    SABADO_19,
    cancelada,
  )
  expect(planificar(cliente, SABADO_19, ppl.Leg).status_code).toBe(200)

  expect(planificar(cliente, VIERNES_18, null).status_code).toBe(200)

  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  expect(cliente.get(`/entrenamientos/${cancelada}`).status_code).toBe(404)
})

test('una_sesion_cancelada_con_nota_que_retenia_el_destino_lo_suelta_y_se_queda', () => {
  // Como la anterior, pero con nota: no se borra, solo suelta el sábado.
  const adelantada = leg_adelantado()
  const cancelada = sesion(cliente, LUNES_14, ppl.Leg).json().id
  entorno.bd.ejecutar(
    'UPDATE entrenamientos SET cubre_fecha = ?, notas = ? WHERE id = ?',
    SABADO_19,
    'Me dolía el hombro',
    cancelada,
  )
  expect(planificar(cliente, SABADO_19, ppl.Leg).status_code).toBe(200)

  const respuesta = planificar(cliente, VIERNES_18, null)

  expect(respuesta.status_code).toBe(200)
  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  const conservada = cliente.get(`/entrenamientos/${cancelada}`).json()
  expect([conservada.cubre_fecha, conservada.notas]).toEqual([null, 'Me dolía el hombro'])
})

test('una_sesion_de_otra_rutina_que_retenia_el_destino_lo_suelta_y_se_queda', () => {
  // El Push hecho el lunes dice contar el sábado, pero el sábado es de Leg: no lo cuenta,
  // solo lo retiene. Cuando el Leg adelantado tiene que irse al sábado, el Push lo suelta (se
  // queda sin día) y sigue con sus series, como al crear una sesión. Sin soltarlo, la
  // unicidad de `cubre_fecha` daría un 500.
  const adelantada = leg_adelantado()
  const push = hecha(LUNES_14, ppl.Push)
  entorno.bd.ejecutar('UPDATE entrenamientos SET cubre_fecha = ? WHERE id = ?', SABADO_19, push)
  expect(planificar(cliente, SABADO_19, ppl.Leg).status_code).toBe(200)

  const respuesta = planificar(cliente, VIERNES_18, null)

  expect(respuesta.status_code).toBe(200)
  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  const retenida = cliente.get(`/entrenamientos/${push}`).json()
  expect(retenida.cubre_fecha).toBeNull()
  expect(retenida.series).toHaveLength(1)
})
