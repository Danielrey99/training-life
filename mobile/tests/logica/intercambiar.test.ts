/**
 * Intercambiar y empezar en una sola petición: `POST /entrenamientos` con
 * `intercambiar_con`. Puerto de `backend/tests/test_intercambiar.py`.
 *
 * En la pantalla de hoy, *Intercambiar* trae a hoy lo que toca otro día y empieza la
 * sesión. Antes eran dos llamadas (`POST /plan/intercambiar` y después crear la sesión): si
 * la segunda fallaba, el plan se quedaba cambiado sin sesión. Ahora es todo o nada, en una
 * transacción: lo que más importa aquí es que **ningún error deja el plan cambiado**.
 *
 * Orden de las comprobaciones: 422 fecha futura → 404 rutina → 422 del intercambio → 409 si
 * hoy ya hay sesión (antes de tocar el plan) → intercambio (puede dar el 409 de reubicar lo
 * adelantado) → el día que cuenta → 201.
 *
 * Al final, deshacerlo al cancelar esa sesión: el aviso que dice si se puede
 * (`GET /entrenamientos/{id}/aviso-de-borrado`) y el `DELETE` con `deshacer_intercambio`. La
 * sesión y los dos días comparten instante, y esa marca no se ve en ningún sitio: si se pierde,
 * solo lo notan estos tests.
 *
 * Todos parten de la semana de `apoyo/semana.ts`: hoy es el miércoles 16 de septiembre de
 * 2026, con Push los lunes, Pull los miércoles y Leg los viernes.
 */
import {
  borrar_sesion,
  cambiar_dias,
  crear_ejercicio,
  cuantas_filas,
  dejar_planificado,
  dias_cambiados,
  hueco_para,
  intercambio_que_se_ofrece,
  todavia_no_ha_llegado,
} from '../apoyo/ayudas'
import { crearCliente, type Entorno, type RespuestaDeTest } from '../apoyo/cliente'
import { grupo_muscular_id as grupoMuscular, ppl as montarPpl } from '../apoyo/conftest'
import {
  DOMINGO_20,
  HOY,
  JUEVES_17,
  LUNES_14,
  LUNES_21,
  MARTES_15,
  SABADO_19,
  VIERNES_18,
  con_una_serie,
  cubre,
  hecha as hechaEn,
  seguimiento,
  sesion as sesionEn,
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

// --- Ayudantes -----------------------------------------------------------

/**
 * POST /entrenamientos con `intercambiar_con`; devuelve la respuesta entera. Con
 * `cubre: null` se manda `cubre_fecha` nula.
 */
function empezar_intercambiando(
  rutina_id: number,
  otro: string,
  { fecha = HOY, cubre = HOY as string | null }: { fecha?: string; cubre?: string | null } = {},
): RespuestaDeTest {
  return cliente.post('/entrenamientos', {
    json: { rutina_id, fecha, cubre_fecha: cubre, intercambiar_con: otro },
  })
}

/** El día del seguimiento del plan: qué toca, de dónde sale y quién lo cuenta. */
function dia(fecha: string): any {
  const respuesta = cliente.get('/plan/seguimiento', { params: { desde: fecha, hasta: fecha } })
  expect(respuesta.status_code).toBe(200)
  return respuesta.json()[0]
}

/** `[origen, rutina o null, descanso]` de ese día. */
function lo_que_toca(fecha: string): [string, string | null, boolean] {
  const d = dia(fecha)
  return [d.origen, d.rutina ? d.rutina.nombre : null, d.descanso]
}

/** El Pull de hoy, empezado y terminado sin apuntar nada: una sesión cancelada. */
function cancelada_de_hoy(): number {
  const cancelada = cliente
    .post('/entrenamientos', {
      json: { rutina_id: ppl.Pull, fecha: HOY },
    })
    .json().id
  expect(cliente.post(`/entrenamientos/${cancelada}/terminar`).status_code).toBe(200)
  return cancelada
}

// --- Lo que hace ---------------------------------------------------------

test('intercambiar_y_empezar_trae_a_hoy_lo_de_ese_dia', () => {
  // Hoy Pull y el viernes Leg: se empieza Leg intercambiando con el viernes. Los dos días
  // quedan cambiados a mano, cada uno con lo del otro, y la sesión cuenta hoy.
  // `intercambiar_con` no se guarda: la sesión no lo devuelve.
  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(201)
  const sesion = respuesta.json()
  expect([sesion.rutina_id, sesion.fecha, sesion.cubre_fecha]).toEqual([ppl.Leg, HOY, HOY])
  expect(sesion).not.toHaveProperty('intercambiar_con')
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Leg', false])
  expect(lo_que_toca(VIERNES_18)).toEqual(['excepcion', 'Pull', false])
  expect(dia(HOY).cubierto_por.entrenamiento_id).toBe(sesion.id)
})

test('intercambiar_con_un_dia_ya_cambiado_a_mano', () => {
  // El sábado (descanso en el programa) se planificó Push: al intercambiarlo, hoy pasa a Push
  // y el sábado a Pull, lo de hoy salga del programa o de una excepción.
  dejar_planificado(cliente, SABADO_19, ppl.Push)

  const respuesta = empezar_intercambiando(ppl.Push, SABADO_19)

  expect(respuesta.status_code).toBe(201)
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Push', false])
  expect(lo_que_toca(SABADO_19)).toEqual(['excepcion', 'Pull', false])
})

test('se_puede_intercambiar_con_el_domingo_de_esta_semana', () => {
  // El domingo es el último día de la semana de hoy: aún vale. El lunes siguiente ya no (el
  // caso `con-un-dia-de-otra-semana` de los 422).
  dejar_planificado(cliente, DOMINGO_20, ppl.Push)

  const respuesta = empezar_intercambiando(ppl.Push, DOMINGO_20)

  expect(respuesta.status_code).toBe(201)
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Push', false])
  expect(lo_que_toca(DOMINGO_20)).toEqual(['excepcion', 'Pull', false])
})

test('un_descanso_de_hoy_se_lleva_al_otro_dia', () => {
  // Hoy se cambió a descanso: al traer el Leg del viernes, el viernes se queda en descanso.
  dejar_planificado(cliente, HOY, null)

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(201)
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Leg', false])
  expect(lo_que_toca(VIERNES_18)).toEqual(['excepcion', null, true])
})

test('una_rutina_oculta_de_hoy_se_lleva_como_descanso', () => {
  // Hoy toca Pull, pero está oculta: cuenta como descanso, y así se lleva al viernes. Lo
  // oculto no se vuelve a planificar.
  expect(cliente.delete(`/rutinas/${ppl.Pull}?modo=ocultar`).status_code).toBe(204)

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(201)
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Leg', false])
  expect(lo_que_toca(VIERNES_18)).toEqual(['excepcion', null, true])
})

test('lo_de_hoy_hecho_por_adelantado_se_va_con_su_rutina', () => {
  // El Pull de hoy se hizo el lunes. Al traer el Leg del viernes, el Pull pasa al viernes y
  // la sesión del lunes con él; la nueva cuenta hoy.
  const adelantada = hecha(LUNES_14, ppl.Pull, HOY)

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(201)
  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
  expect(respuesta.json().cubre_fecha).toBe(HOY)
})

test('una_sesion_cancelada_de_hoy_se_borra_y_se_crea_la_nueva', () => {
  // Se empezó el Pull de hoy y se terminó sin apuntar nada: está cancelada, no ocupa el día.
  const cancelada = cancelada_de_hoy()

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(201)
  expect(cliente.get(`/entrenamientos/${cancelada}`).status_code).toBe(404)
  expect(lo_que_toca(HOY)).toEqual(['excepcion', 'Leg', false])
})

test('intercambiar_en_la_semana_que_cruza_de_año', () => {
  // Hoy es el miércoles 30 de diciembre y el viernes es 1 de enero: es la misma semana, así
  // que se intercambian. El Pull de hoy, hecho el lunes 28, pasa al 1 de enero, y en la
  // constancia cada uno cuenta en el año de su día. El lunes 4 ya es de otra semana, y el
  // aviso dice el año de las dos fechas.
  const lunes = '2026-12-28'
  const hoy = '2026-12-30'
  const viernes = '2027-01-01'
  entorno.reloj.fijar(hoy)
  const adelantada = hecha(lunes, ppl.Pull, hoy)

  const otra_semana = empezar_intercambiando(ppl.Push, '2027-01-04', { fecha: hoy, cubre: hoy })
  const respuesta = empezar_intercambiando(ppl.Leg, viernes, { fecha: hoy, cubre: hoy })

  expect([otra_semana.status_code, otra_semana.json().detail]).toEqual([
    422,
    'El lunes 4 de enero de 2027 ya es de otra semana. Solo se puede intercambiar con' +
      ' un día de esta semana, hasta el domingo 3 de enero de 2027.',
  ])
  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
  expect(cubre(cliente, adelantada)).toBe(viernes)
  expect(lo_que_toca(viernes)).toEqual(['excepcion', 'Pull', false])
  entorno.reloj.fijar('2027-01-02')
  const meses = (mes: string, indice: number) =>
    cliente.get('/resumen', { params: { mes } }).json().constancia.meses[indice]
  const diciembre = meses('2026-12', 11)
  const enero = meses('2027-01', 0)
  // La de hoy está sin series: pasada la medianoche es una sesión cancelada, no cuenta.
  expect([diciembre.entrenados, enero.entrenados, enero.planificados]).toEqual([0, 1, 1])
})

// --- Errores de la petición: 422 y 404, sin tocar nada ---------------------

test.each([
  [
    'un-dia-pasado',
    'Leg',
    VIERNES_18,
    MARTES_15,
    MARTES_15,
    'Solo se intercambia al empezar la sesión de hoy.',
  ],
  ['el-mismo-dia', 'Pull', HOY, HOY, HOY, 'Para intercambiar hacen falta dos días distintos.'],
  [
    'con-un-dia-pasado',
    'Push',
    LUNES_14,
    HOY,
    HOY,
    'El lunes 14 de septiembre ya ha pasado. Solo se puede intercambiar con un' +
      ' día de hoy en adelante.',
  ],
  [
    'con-un-dia-de-otra-semana',
    'Push',
    LUNES_21,
    HOY,
    HOY,
    'El lunes 21 de septiembre ya es de otra semana. Solo se puede intercambiar con' +
      ' un día de esta semana, hasta el domingo 20 de septiembre.',
  ],
  [
    'cuenta-otro-dia',
    'Leg',
    VIERNES_18,
    HOY,
    VIERNES_18,
    'Al intercambiar, la sesión cuenta como lo que toca hoy.',
  ],
  [
    'sin-cubre-fecha',
    'Leg',
    VIERNES_18,
    HOY,
    null,
    'Al intercambiar, la sesión cuenta como lo que toca hoy.',
  ],
  [
    'otra-rutina',
    'Push',
    VIERNES_18,
    HOY,
    HOY,
    'El viernes 18 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que' +
      ' toca ese día.',
  ],
  [
    'un-descanso',
    'Leg',
    JUEVES_17,
    HOY,
    HOY,
    'El jueves 17 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que' +
      ' toca ese día.',
  ],
] as const)(
  'un_intercambio_mal_pedido_da_422_y_no_cambia_nada (%s)',
  (_id, rutina, otro, fecha, cubre_, mensaje) => {
    const respuesta = empezar_intercambiando(ppl[rutina], otro, { fecha, cubre: cubre_ })

    expect(respuesta.status_code).toBe(422)
    expect(respuesta.json().detail).toBe(mensaje)
    expect(cuantas_filas(entorno.bd, 'excepciones_del_plan', 'entrenamientos')).toEqual([0, 0])
  },
)

test('una_fecha_futura_da_su_422_antes_que_el_del_intercambio', () => {
  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18, {
    fecha: JUEVES_17,
    cubre: JUEVES_17,
  })

  expect(respuesta.status_code).toBe(422)
  expect(respuesta.json().detail).toBe(todavia_no_ha_llegado(JUEVES_17))
  expect(cuantas_filas(entorno.bd, 'excepciones_del_plan')).toEqual([0])
})

test('una_rutina_oculta_da_404_antes_que_nada_y_no_cambia_el_plan', () => {
  // El 404 de la rutina va antes que los 422 del intercambio: el mismo día dos veces sería
  // un 422, y sale el 404.
  expect(cliente.delete(`/rutinas/${ppl.Leg}?modo=ocultar`).status_code).toBe(204)

  const respuesta = empezar_intercambiando(ppl.Leg, HOY)

  expect(respuesta.status_code).toBe(404)
  expect(respuesta.json().detail).toBe(
    '«Leg» está oculta, así que no se puede elegir. ' +
      'Muéstrala desde la pestaña Programas o elige otra.',
  )
  expect(cuantas_filas(entorno.bd, 'excepciones_del_plan')).toEqual([0])
})

test('un_422_del_intercambio_no_borra_la_cancelada_de_hoy', () => {
  // Los errores de la petición van antes que liberar el día.
  const cancelada = cancelada_de_hoy()

  const respuesta = empezar_intercambiando(ppl.Push, VIERNES_18)

  expect([respuesta.status_code, respuesta.json().detail]).toEqual([
    422,
    'El viernes 18 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que' +
      ' toca ese día.',
  ])
  expect(cliente.get(`/entrenamientos/${cancelada}`).status_code).toBe(200)
})

// --- Choques con lo que ya hay: 409, y el plan como estaba ---------------------

test.each([
  ['en-curso', false],
  ['terminada-con-series', true],
])('si_hoy_ya_hay_sesion_da_409_y_el_plan_no_cambia (%s)', (_id, terminada) => {
  // Se entrena una rutina al día: con una sesión de hoy (en curso, o terminada con algo
  // apuntado), 409 con su id, y el intercambio no se hace.
  const hoy_id = hecha(HOY, ppl.Pull, HOY)
  if (terminada) {
    expect(cliente.post(`/entrenamientos/${hoy_id}/terminar`).status_code).toBe(200)
  }

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(409)
  const mensaje = terminada
    ? 'Ese día ya tiene una sesión, y se entrena una rutina al día. Para usarlo, cambia' +
      ' antes la fecha de la otra desde su día en el historial.'
    : 'Ya hay una sesión en curso hoy. Termínala o cancélala antes de empezar otra.'
  expect(respuesta.json().detail).toEqual({
    mensaje,
    entrenamiento_id: hoy_id,
    en_curso: !terminada,
  })
  expect(cuantas_filas(entorno.bd, 'excepciones_del_plan', 'entrenamientos')).toEqual([0, 1])
  expect(lo_que_toca(HOY)).toEqual(['programa', 'Pull', false])
})

test('si_lo_adelantado_se_queda_sin_dia_da_409_y_no_se_crea_nada', () => {
  // El Pull de hoy se hizo el lunes, y después se ocultó Pull. Al traer a hoy el Leg del
  // viernes, el Pull pasaría al viernes, pero una rutina oculta no puede tener ningún día: la
  // sesión del lunes se queda sin día en esta semana. Es el 409 de reubicar lo adelantado: ni
  // la sesión nueva ni los días cambiados.
  //
  // Antes se probaba trayendo el Push del lunes siguiente, que desde que solo se intercambia
  // dentro de la semana es un 422.
  const adelantada = hecha(LUNES_14, ppl.Pull, HOY)
  expect(cliente.delete(`/rutinas/${ppl.Pull}?modo=ocultar`).status_code).toBe(204)

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(409)
  expect(respuesta.json().detail).toEqual(
    sin_dia_para_ella(LUNES_14, HOY, 'Pull', adelantada, true),
  )
  expect(cuantas_filas(entorno.bd, 'excepciones_del_plan', 'entrenamientos')).toEqual([0, 1])
  expect(cubre(cliente, adelantada)).toBe(HOY)
})

test('si_lo_del_otro_dia_ya_se_hizo_da_409_y_lo_deshace_todo', () => {
  // El Leg del viernes se hizo el martes, y se intenta traerlo a hoy. El intercambio lleva
  // esa sesión a hoy (sigue a su rutina), y entonces hoy ya está hecho: 409 cuando el plan
  // ya se ha cambiado y la cancelada de hoy ya se ha borrado. La transacción tiene que
  // deshacerlo todo: ni días cambiados, ni la sesión del martes movida, ni la cancelada
  // borrada, ni sesión nueva.
  const adelantada = hecha(MARTES_15, ppl.Leg, VIERNES_18)
  const cancelada = cancelada_de_hoy()

  const respuesta = empezar_intercambiando(ppl.Leg, VIERNES_18)

  expect(respuesta.status_code).toBe(409)
  expect(respuesta.json().detail).toEqual({
    mensaje:
      'Lo del miércoles 16 de septiembre ya está hecho. Lo cuenta la sesión del martes' +
      ' 15 de septiembre.',
    entrenamiento_id: adelantada,
  })
  expect(cuantas_filas(entorno.bd, 'excepciones_del_plan', 'entrenamientos')).toEqual([0, 2])
  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
  expect(cliente.get(`/entrenamientos/${cancelada}`).status_code).toBe(200)
  expect(lo_que_toca(HOY)).toEqual(['programa', 'Pull', false])
  expect(lo_que_toca(VIERNES_18)).toEqual(['programa', 'Leg', false])
})

// --- El aviso: si al cancelar se puede volver a lo que tocaba -----------------

/** La sesión de hoy empezada con *Intercambiar*; devuelve su id. */
function intercambiada(rutina_id: number, otro: string): number {
  const respuesta = empezar_intercambiando(rutina_id, otro)
  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
  return respuesta.json().id
}

/** El intercambio del aviso: el otro día y lo que tocaba hoy. */
function ofrece(fecha: string, rutina_id: number, nombre: string): any {
  return { fecha, tocaba: { id: rutina_id, nombre, oculto_desde: null } }
}

/**
 * La sesión con sus series, los días cambiados y lo que ofrece el aviso: para ver que un 409
 * lo deja todo igual.
 */
function lo_guardado(sesion_id: number): unknown[] {
  const respuesta = cliente.get(`/entrenamientos/${sesion_id}`)
  expect(respuesta.status_code).toBe(200)
  return [respuesta.json(), dias_cambiados(cliente), intercambio_que_se_ofrece(cliente, sesion_id)]
}

test('el_aviso_dice_con_que_dia_se_intercambio_y_que_tocaba_hoy', () => {
  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  expect(intercambio_que_se_ofrece(cliente, sesion_id)).toEqual(
    ofrece(VIERNES_18, ppl.Pull, 'Pull'),
  )
})

test('una_sesion_sin_intercambio_no_ofrece_deshacer', () => {
  const respuesta = sesionEn(cliente, HOY, ppl.Pull, HOY)
  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])

  expect(intercambio_que_se_ofrece(cliente, respuesta.json().id)).toBeNull()
})

test('los_mismos_dias_cambiados_a_mano_no_son_un_intercambio', () => {
  // Poner en Planificar el Leg hoy y el Pull el viernes deja los mismos días que
  // intercambiarlos, pero es algo planificado a propósito: cancelar la sesión no puede
  // ofrecer quitarlo.
  dejar_planificado(cliente, HOY, ppl.Leg)
  dejar_planificado(cliente, VIERNES_18, ppl.Pull)

  const respuesta = sesionEn(cliente, HOY, ppl.Leg, HOY)

  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
  expect(intercambio_que_se_ofrece(cliente, respuesta.json().id)).toBeNull()
})

function _restablecer(fecha: string): void {
  expect(cliente.delete(`/plan/excepciones/${fecha}`).status_code).toBe(204)
}

type Cambio = (sesion_id: number) => void

const _cambiar_hoy: Cambio = () => {
  // La sesión sigue a su rutina: sin otro Leg esta semana, cambiar hoy sería un 409.
  dejar_planificado(cliente, JUEVES_17, ppl.Leg)
  dejar_planificado(cliente, HOY, ppl.Push)
}
const _cambiar_el_otro: Cambio = () => dejar_planificado(cliente, VIERNES_18, ppl.Push)
const _restablecer_el_otro: Cambio = () => _restablecer(VIERNES_18)
const _restablecer_el_otro_y_ponerlo_igual: Cambio = () => {
  _restablecer(VIERNES_18)
  dejar_planificado(cliente, VIERNES_18, ppl.Pull)
}
const _editar_el_programa =
  (dia_semana: number): Cambio =>
  () => {
    const [programa] = cliente.get('/programas').json()
    const respuesta = cambiar_dias(cliente, programa.id, { [dia_semana]: ppl.Push })
    expect([respuesta.status_code, respuesta.text]).toEqual([200, respuesta.text])
  }
const _borrar_rutina =
  (nombre: string, modo: string): Cambio =>
  () => {
    expect(cliente.delete(`/rutinas/${ppl[nombre]}?modo=${modo}`).status_code).toBe(204)
  }
const _terminar: Cambio = (sesion_id) => {
  expect(cliente.post(`/entrenamientos/${sesion_id}/terminar`).status_code).toBe(200)
}
const _pasar_al_dia_siguiente: Cambio = () => entorno.reloj.fijar(JUEVES_17)

test.each([
  ['hoy-cambiado-a-mano', null, _cambiar_hoy],
  ['el-otro-dia-cambiado-a-mano', null, _cambiar_el_otro],
  ['el-otro-dia-restablecido', null, _restablecer_el_otro],
  ['el-otro-dia-restablecido-y-puesto-igual', null, _restablecer_el_otro_y_ponerlo_igual],
  ['programa-editado-hoy', null, _editar_el_programa(3)],
  ['programa-editado-el-otro-dia', null, _editar_el_programa(5)],
  ['rutina-de-antes-oculta', null, _borrar_rutina('Pull', 'ocultar')],
  // Puesta a mano no la quita el programa: sin mirarlo, hoy volvería a una oculta.
  ['rutina-de-antes-a-mano-y-oculta', 'Push', _borrar_rutina('Push', 'ocultar')],
  ['rutina-de-antes-borrada', null, _borrar_rutina('Pull', 'definitivo')],
  ['sesion-terminada', null, _terminar],
  ['al-dia-siguiente', null, _pasar_al_dia_siguiente],
] as [string, string | null, Cambio][])(
  'si_algo_cambia_despues_ya_no_se_ofrece_deshacer (%s)',
  (_id, hoy_a_mano, cambiar) => {
    if (hoy_a_mano !== null) dejar_planificado(cliente, HOY, ppl[hoy_a_mano])
    const sesion_id = intercambiada(ppl.Leg, VIERNES_18)
    con_una_serie(cliente, grupo_muscular_id, sesion_id)
    expect(intercambio_que_se_ofrece(cliente, sesion_id)).not.toBeNull()

    cambiar(sesion_id)

    expect(intercambio_que_se_ofrece(cliente, sesion_id)).toBeNull()
  },
)

test.each([
  ['cambiado-a-mano', false],
  ['rutina-oculta', true],
])('si_hoy_era_descanso_no_se_ofrece_deshacer (%s)', (_id, oculta) => {
  // Hoy no tocaba nada, porque se cambió a descanso o porque su rutina está oculta: no hay
  // ninguna rutina a la que volver.
  if (oculta) {
    expect(cliente.delete(`/rutinas/${ppl.Pull}?modo=ocultar`).status_code).toBe(204)
  } else {
    dejar_planificado(cliente, HOY, null)
  }

  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  expect(intercambio_que_se_ofrece(cliente, sesion_id)).toBeNull()
})

test('si_otra_sesion_cuenta_el_otro_dia_no_se_ofrece_deshacer', () => {
  // El Pull de hoy se hizo el lunes y el intercambio lo llevó al viernes: ese día ya está
  // hecho.
  const adelantada = hecha(LUNES_14, ppl.Pull, HOY)

  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  expect(cubre(cliente, adelantada)).toBe(VIERNES_18)
  expect(intercambio_que_se_ofrece(cliente, sesion_id)).toBeNull()
})

test('una_cancelada_que_retiene_el_otro_dia_no_impide_deshacer', () => {
  // Una sesión del martes sin series, pero con nota, sigue apuntando al viernes sin contarlo.
  // No estorba, y al deshacer se queda como estaba.
  const respuesta = cliente.post('/entrenamientos', {
    json: {
      rutina_id: ppl.Leg,
      fecha: MARTES_15,
      cubre_fecha: VIERNES_18,
      notas: 'Me dolía la rodilla',
    },
  })
  expect([respuesta.status_code, respuesta.text]).toEqual([201, respuesta.text])
  const cancelada = respuesta.json()

  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  expect(cubre(cliente, cancelada.id)).toBe(VIERNES_18)
  expect(intercambio_que_se_ofrece(cliente, sesion_id)).toEqual(
    ofrece(VIERNES_18, ppl.Pull, 'Pull'),
  )
  expect(borrar_sesion(cliente, sesion_id, null, true).status_code).toBe(204)
  expect(dias_cambiados(cliente)).toEqual([])
  expect(cliente.get(`/entrenamientos/${cancelada.id}`).json()).toEqual(cancelada)
})

test('el_aviso_de_una_sesion_que_no_existe_da_404', () => {
  const respuesta = cliente.get('/entrenamientos/999/aviso-de-borrado')

  expect(respuesta.status_code).toBe(404)
  expect(respuesta.json().detail).toBe(
    'Esta sesión ya no existe. Puede que la hayas cancelado o borrado.',
  )
})

// --- Cancelar deshaciendo el intercambio -------------------------------------

test('cancelar_deshaciendo_devuelve_los_dos_dias_al_programa', () => {
  // La pantalla de hoy queda exactamente como antes de intercambiar, también con el viernes
  // otra vez entre lo que ofrece.
  hueco_para(cliente, ppl.Leg, crear_ejercicio(cliente, grupo_muscular_id))
  const antes = cliente.get('/plan/hoy').json()
  expect(antes.ofrecidas.map((o: any) => [o.accion, o.rutina.nombre, o.fecha])).toEqual([
    ['intercambiar', 'Leg', VIERNES_18],
  ])
  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)
  con_una_serie(cliente, grupo_muscular_id, sesion_id)

  const respuesta = borrar_sesion(cliente, sesion_id, null, true)

  expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
  expect(cliente.get(`/entrenamientos/${sesion_id}`).status_code).toBe(404)
  expect(dias_cambiados(cliente)).toEqual([])
  expect(cliente.get('/plan/hoy').json()).toEqual(antes)
})

test('cancelar_sin_deshacer_deja_los_dias_cambiados', () => {
  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  expect(borrar_sesion(cliente, sesion_id).status_code).toBe(204)

  expect(cliente.get(`/entrenamientos/${sesion_id}`).status_code).toBe(404)
  expect(dias_cambiados(cliente)).toEqual([
    [HOY, 'Leg'],
    [VIERNES_18, 'Pull'],
  ])
})

test.each([
  ['hoy', { [HOY]: 'Push' }, 'Leg', VIERNES_18, 'Push'],
  ['el-otro', { [SABADO_19]: 'Push' }, 'Push', SABADO_19, 'Pull'],
  ['los-dos', { [HOY]: 'Push', [SABADO_19]: 'Leg' }, 'Leg', SABADO_19, 'Push'],
] as [string, Record<string, string>, string, string, string][])(
  'deshacer_devuelve_los_dias_que_ya_estaban_cambiados_a_mano (%s)',
  (_id, a_mano, rutina, otro, tocaba) => {
    // El día que ya estaba cambiado recupera lo que se le puso a mano, no lo del programa; el
    // que no lo estaba vuelve al programa.
    for (const [fecha, nombre] of Object.entries(a_mano)) {
      dejar_planificado(cliente, fecha, ppl[nombre])
    }
    const estado = () => [dias_cambiados(cliente), lo_que_toca(HOY), lo_que_toca(otro)]
    const antes = estado()
    const sesion_id = intercambiada(ppl[rutina], otro)
    expect(intercambio_que_se_ofrece(cliente, sesion_id)).toEqual(ofrece(otro, ppl[tocaba], tocaba))

    const respuesta = borrar_sesion(cliente, sesion_id, null, true)

    expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
    expect(estado()).toEqual(antes)
  },
)

test.each([
  ['otro-dia', 'Push', SABADO_19],
  ['el-mismo-dia', 'Pull', VIERNES_18],
])('deshacer_un_segundo_intercambio_vuelve_al_primero (%s)', (_id, rutina, otro) => {
  // Se trae el Leg del viernes y se cancela dejándolo; después se intercambia hoy otra vez,
  // con otro día o con el mismo. Deshacer vuelve al Leg, no al Pull del programa.
  dejar_planificado(cliente, SABADO_19, ppl.Push)
  const primera = intercambiada(ppl.Leg, VIERNES_18)
  expect(borrar_sesion(cliente, primera).status_code).toBe(204)
  const tras_la_primera = dias_cambiados(cliente)
  const segunda = intercambiada(ppl[rutina], otro)
  expect(dias_cambiados(cliente)).not.toEqual(tras_la_primera)
  expect(intercambio_que_se_ofrece(cliente, segunda)).toEqual(ofrece(otro, ppl.Leg, 'Leg'))

  const respuesta = borrar_sesion(cliente, segunda, null, true)

  expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
  expect(dias_cambiados(cliente)).toEqual(tras_la_primera)
})

test('deshacer_con_una_serie_sin_ver_da_409_y_no_cambia_nada', () => {
  // La pantalla no enseñaba la serie: ni se borra la sesión ni se tocan los días, y al volver
  // a pulsar se sigue pudiendo deshacer.
  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)
  con_una_serie(cliente, grupo_muscular_id, sesion_id)
  const antes = lo_guardado(sesion_id)
  expect((antes[0] as any).series).toHaveLength(1)
  expect(antes[2]).not.toBeNull()

  const respuesta = borrar_sesion(cliente, sesion_id, [], true)

  expect([respuesta.status_code, respuesta.text]).toEqual([409, respuesta.text])
  expect(respuesta.json().detail).toEqual({
    mensaje:
      'Esta sesión tiene una serie que no salía en esta pantalla, así que no se ha' +
      ' borrado. Revisa las series y vuelve a intentarlo.',
    campo: 'series',
  })
  expect(lo_guardado(sesion_id)).toEqual(antes)
})

test.each([['sin-intercambio'], ['el-otro-dia-cambiado'], ['el-otro-dia-hecho']])(
  'deshacer_lo_que_ya_no_se_puede_da_409_y_no_borra_la_sesion (%s)',
  (caso) => {
    let sesion_id: number
    if (caso === 'sin-intercambio') {
      sesion_id = sesionEn(cliente, HOY, ppl.Pull, HOY).json().id
    } else {
      if (caso === 'el-otro-dia-hecho') hecha(LUNES_14, ppl.Pull, HOY)
      sesion_id = intercambiada(ppl.Leg, VIERNES_18)
      if (caso === 'el-otro-dia-cambiado') dejar_planificado(cliente, VIERNES_18, ppl.Push)
    }
    con_una_serie(cliente, grupo_muscular_id, sesion_id)
    const antes = [lo_guardado(sesion_id), seguimiento(cliente, LUNES_14, DOMINGO_20)]

    const respuesta = borrar_sesion(cliente, sesion_id, null, true)

    expect([respuesta.status_code, respuesta.text]).toEqual([409, respuesta.text])
    expect(respuesta.json().detail).toEqual({
      mensaje:
        'No se ha borrado nada, porque esos días han cambiado. Vuelve a pulsar Cancelar sesión.',
      campo: 'intercambio',
    })
    expect([lo_guardado(sesion_id), seguimiento(cliente, LUNES_14, DOMINGO_20)]).toEqual(antes)
  },
)

test('deshacer_no_mueve_lo_adelantado_de_otros_dias', () => {
  // El sábado se puso otro Leg y se adelantó el martes. Intercambiar el Leg del viernes y
  // deshacerlo no toca esa sesión: sigue contando el sábado, aunque el viernes vuelva a quedar
  // libre con su misma rutina y vaya antes.
  dejar_planificado(cliente, SABADO_19, ppl.Leg)
  const adelantada = hecha(MARTES_15, ppl.Leg, SABADO_19)
  const antes = seguimiento(cliente, LUNES_14, DOMINGO_20)
  const sesion_id = intercambiada(ppl.Leg, VIERNES_18)

  const respuesta = borrar_sesion(cliente, sesion_id, null, true)

  expect([respuesta.status_code, respuesta.text]).toEqual([204, respuesta.text])
  expect(cubre(cliente, adelantada)).toBe(SABADO_19)
  expect(seguimiento(cliente, LUNES_14, DOMINGO_20)).toEqual(antes)
})
