/**
 * Las bases congeladas de la versión 1 (`congelar_bases.test.ts`) se ponen al día con las
 * migraciones de ahora sin perder nada, y la app las sigue leyendo.
 *
 * Es la red para el día en que llegue la v2: un teléfono con datos de verdad no empieza en
 * una base vacía, y un paso que funciona en la base de los tests puede romper una con
 * historial. Hoy no hay pasos detrás de la v1, así que migrar no hace nada; los tests ya
 * están para cuando los haya.
 *
 * También la red de cada predefinido nuevo: al arrancar, `prepararBase` siembra la lista de
 * ahora sobre la base congelada, y no puede tocar nada más que añadir los que faltan.
 *
 * - `tests/fijos/base_v1.sql`: la sintética, siempre.
 * - `.claude/datos_reales/base_v1_real_2026_11_10.sql`: la real, solo en el equipo del autor
 *   (fuera de git); si falta, sus tests se saltan con un aviso.
 */
import { existsSync, readFileSync } from 'node:fs'

import type { Bd } from '../../src/logica/bd/bd'
import { prepararBase } from '../../src/logica/bd/abrir'
import {
  aplicarMigraciones,
  MigracionPeligrosa,
  MIGRACIONES,
  VERSION_ACTUAL,
  versionDeLaBase,
} from '../../src/logica/bd/migraciones'
import { predefinidos } from '../apoyo/baseNueva'
import { ClienteDeTest, RelojDeTest, ZONA } from '../apoyo/cliente'
import { rehacerIgual } from '../apoyo/rehacerIgual'
import {
  BASE_V1,
  BASE_V1_REAL,
  baseVaciaEnLaVersion,
  cargarVolcado,
  tablasEnOrden,
  versionDelVolcado,
  volcar,
} from '../apoyo/volcado'

interface Foto {
  filas: Record<string, number>
  ids: Record<string, number[]>
  secuencias: Record<string, number>
}

/** Cuántas filas tiene cada tabla, sus ids y las secuencias de `sqlite_sequence`. */
function foto(bd: Bd): Foto {
  const filas: Record<string, number> = {}
  const ids: Record<string, number[]> = {}
  for (const tabla of tablasEnOrden(bd)) {
    filas[tabla] = bd.una<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabla}`)!.n
    const columnas = bd.todas<{ name: string }>('SELECT name FROM pragma_table_info(?)', tabla)
    if (columnas.some((c) => c.name === 'id')) {
      ids[tabla] = bd.todas<{ id: number }>(`SELECT id FROM ${tabla} ORDER BY id`).map((f) => f.id)
    }
  }
  const secuencias = Object.fromEntries(
    bd
      .todas<{ name: string; seq: number }>('SELECT name, seq FROM sqlite_sequence')
      .map((s) => [s.name, s.seq]),
  )
  return { filas, ids, secuencias }
}

/** Lo de `despues` que estaba en `antes`: una tabla nueva de una versión futura no cuenta. */
function soloLasDe<T>(antes: Record<string, T>, despues: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.keys(antes).map((clave) => [clave, despues[clave]]))
}

function cargar(ruta: string): { bd: Bd; sql: string } {
  const sql = readFileSync(ruta, 'utf8')
  const bd = baseVaciaEnLaVersion(versionDelVolcado(sql))
  cargarVolcado(bd, sql)
  return { bd, sql }
}

function clienteSobre(bd: Bd, hoy: string): ClienteDeTest {
  const reloj = new RelojDeTest()
  reloj.fijar(hoy)
  return new ClienteDeTest({ bd, reloj, zona: () => ZONA })
}

function leer(cliente: ClienteDeTest, url: string, params = {}): any {
  const respuesta = cliente.get(url, { params })
  expect([url, respuesta.status_code, respuesta.text]).toEqual([url, 200, respuesta.text])
  return respuesta.json()
}

/** El archivo de exportar sin `exportado_en`, que cambia en cada exportación. */
function exportado(cliente: ClienteDeTest): Record<string, unknown> {
  const { exportado_en: _fuera, ...resto } = leer(cliente, '/datos/exportar')
  return resto
}

/** El mes (`2026-09`) de la última sesión: el que se mira en el historial. */
function mesDeLaUltimaSesion(bd: Bd): string {
  return bd
    .una<{ fecha: string }>('SELECT max(fecha) AS fecha FROM entrenamientos')!
    .fecha.slice(0, 7)
}

function ultimoDiaDe(mes: string): string {
  const [anio, numero] = mes.split('-').map(Number)
  const dia = new Date(Date.UTC(anio, numero, 0)).getUTCDate()
  return `${mes}-${String(dia).padStart(2, '0')}`
}

interface Predefinido {
  id: number
  nombre: string
  grupo: string
  tipo_registro: string
  descripcion: string | null
  oculto_desde: string | null
  created_at: string
  updated_at: string
}

function predefinidosDe(bd: Bd): Predefinido[] {
  return bd.todas<Predefinido>(
    'SELECT e.id, e.nombre, g.nombre AS grupo, e.tipo_registro, e.descripcion,' +
      ' e.oculto_desde, e.created_at, e.updated_at' +
      ' FROM ejercicios e JOIN grupos_musculares g ON g.id = e.grupo_muscular_id' +
      ' WHERE e.es_predefinido = 1 ORDER BY e.id',
  )
}

/** El instante del arranque de la app nueva: el `created_at` de los predefinidos que añade. */
const AHORA_DEL_ARRANQUE = '2026-11-24T10:00:00.000Z'

const esFilaDeEjercicios = (linea: string) => linea.startsWith('INSERT INTO ejercicios ')
const esLaHuella = (linea: string) =>
  linea.startsWith("INSERT INTO meta (clave, valor) VALUES ('predefinidos_huella', ")
const SECUENCIA_DE_EJERCICIOS = "INSERT INTO sqlite_sequence (name, seq) VALUES ('ejercicios', "

/** El primer número tras `VALUES (`: el id de una fila de ejercicios o la secuencia. */
function primerValor(linea: string): number {
  return Number(/ VALUES \((?:'ejercicios', )?(\d+)[,)]/.exec(linea)![1])
}

interface Congelada {
  nombre: string
  ruta: string
  /** El día en que se congeló: «hoy» para leerla. */
  hoy: string
}

const SINTETICA: Congelada = { nombre: 'sintética', ruta: BASE_V1, hoy: '2026-10-01' }
const REAL: Congelada = { nombre: 'real', ruta: BASE_V1_REAL, hoy: '2026-11-10' }

const hayReal = existsSync(BASE_V1_REAL)
if (!hayReal) {
  console.warn(
    `Se saltan los tests de la base v1 real: no está ${BASE_V1_REAL} (es local, fuera de git).`,
  )
}

describe.each([
  [SINTETICA, true],
  [REAL, hayReal],
])('la base v1 congelada', (congelada, hay) => {
  const siHay = hay ? test : test.skip

  siHay(`se_carga_tal_cual (${congelada.nombre})`, () => {
    const { bd, sql } = cargar(congelada.ruta)

    expect(versionDeLaBase(bd)).toBe(1)
    // Volcarla otra vez da el mismo archivo: el volcado no se deja nada por el camino.
    expect(volcar(bd)).toBe(sql)
  })

  siHay(`se_pone_al_dia_sin_perder_filas_ids_ni_secuencias (${congelada.nombre})`, () => {
    const { bd } = cargar(congelada.ruta)
    const antes = foto(bd)

    const aplicados = aplicarMigraciones(bd)

    expect(aplicados).toEqual(MIGRACIONES.filter((m) => m.version > 1).map((m) => m.version))
    expect(versionDeLaBase(bd)).toBe(VERSION_ACTUAL)
    const despues = foto(bd)
    expect(soloLasDe(antes.filas, despues.filas)).toEqual(antes.filas)
    expect(soloLasDe(antes.ids, despues.ids)).toEqual(antes.ids)
    expect(soloLasDe(antes.secuencias, despues.secuencias)).toEqual(antes.secuencias)
    expect(bd.todas('PRAGMA foreign_key_check')).toEqual([])
    expect(bd.todas('PRAGMA quick_check')).toEqual([{ quick_check: 'ok' }])
  })

  siHay(`la_app_la_lee_entera_despues_de_ponerla_al_dia (${congelada.nombre})`, () => {
    const { bd } = cargar(congelada.ruta)
    const ids = foto(bd).ids
    const exportadoAntes = exportado(clienteSobre(bd, congelada.hoy))
    const resumenAntes = leer(clienteSobre(bd, congelada.hoy), '/datos/resumen')
    aplicarMigraciones(bd)
    const cliente = clienteSobre(bd, congelada.hoy)

    leer(cliente, '/plan/hoy')
    const mes = mesDeLaUltimaSesion(bd)
    const desde = `${mes}-01`
    const hasta = ultimoDiaDe(mes)
    leer(cliente, '/plan/seguimiento', { desde, hasta })
    leer(cliente, '/resumen', { mes })
    // El historial del mes trae justo las sesiones de ese mes, con sus ids.
    const delMes = leer(cliente, '/entrenamientos', { desde, hasta })
    const idsDelMes = bd
      .todas<{ id: number }>(
        'SELECT id FROM entrenamientos WHERE fecha BETWEEN ? AND ? ORDER BY id',
        desde,
        hasta,
      )
      .map((f) => f.id)
    expect(delMes.map((s: any) => s.id).sort((a: number, b: number) => a - b)).toEqual(idsDelMes)
    // Cada sesión, rutina y ejercicio propio se abre por su id de antes.
    for (const id of ids.entrenamientos) leer(cliente, `/entrenamientos/${id}`)
    for (const id of ids.rutinas) leer(cliente, `/rutinas/${id}`)
    for (const { id } of bd.todas<{ id: number }>(
      'SELECT id FROM ejercicios WHERE es_predefinido = 0',
    )) {
      leer(cliente, `/ejercicios/${id}`)
      leer(cliente, `/ejercicios/${id}/notas`)
    }

    expect(leer(cliente, '/datos/resumen')).toEqual(resumenAntes)
    // Mientras no cambie el formato del archivo, exportar da lo mismo antes y después.
    expect(exportado(cliente)).toEqual(exportadoAntes)
  })

  siHay(`poner_al_dia_los_predefinidos_solo_anade_los_que_faltan (${congelada.nombre})`, () => {
    const { bd, sql } = cargar(congelada.ruta)
    const lista = predefinidos()
    const antes = predefinidosDe(bd)
    const idsAntes = new Set(antes.map((p) => p.id))
    // Los de todos los ejercicios, también los propios: los nuevos no pueden ser ninguno.
    const idsDeEjerciciosAntes = new Set(
      bd.todas<{ id: number }>('SELECT id FROM ejercicios').map((f) => f.id),
    )
    const exportadoAntes = exportado(clienteSobre(bd, congelada.hoy))
    const resumenAntes = leer(clienteSobre(bd, congelada.hoy), '/datos/resumen')

    expect(
      prepararBase(bd, {
        copiar: jest.fn(),
        limpiarCopias: jest.fn(),
        predefinidos: lista,
        ahora: AHORA_DEL_ARRANQUE,
      }),
    ).toEqual({ tipo: 'lista' })

    const despues = predefinidosDe(bd)
    // Los que ya estaban, tal cual: mismo id, nombre, grupo, tipo, descripción y fechas.
    expect(despues.filter((p) => idsAntes.has(p.id))).toEqual(antes)
    // Están todos los de la lista, y ninguno más.
    const sinId = ({ nombre, grupo, tipo_registro, descripcion }: Predefinido) =>
      JSON.stringify([nombre, grupo, tipo_registro, descripcion])
    expect(despues.map(sinId).sort()).toEqual(
      lista.ejercicios
        .map((e) => JSON.stringify([e.nombre, e.grupo, e.tipo_registro, e.descripcion]))
        .sort(),
    )
    // Los nuevos son justo los de la lista que faltaban, recién creados y visibles.
    const nuevos = despues.filter((p) => !idsAntes.has(p.id))
    const nombresAntes = new Set(antes.map((p) => p.nombre))
    expect(nuevos.map((p) => p.nombre).sort()).toEqual(
      lista.ejercicios
        .map((e) => e.nombre)
        .filter((n) => !nombresAntes.has(n))
        .sort(),
    )
    for (const nuevo of nuevos) {
      expect(nuevo).toMatchObject({
        oculto_desde: null,
        created_at: AHORA_DEL_ARRANQUE,
        updated_at: AHORA_DEL_ARRANQUE,
      })
    }

    // El volcado es el de antes con las filas nuevas de ejercicios (tras las suyas, con ids
    // detrás de la secuencia) y la huella nueva: nada más cambia, en ninguna tabla.
    const lineasAntes = sql.split('\n')
    const lineasDespues = volcar(bd).split('\n')
    const filasNuevas = lineasDespues.filter(
      (l) => esFilaDeEjercicios(l) && !idsDeEjerciciosAntes.has(primerValor(l)),
    )
    expect(filasNuevas.map(primerValor)).toEqual(nuevos.map((p) => p.id))
    expect(lineasAntes.filter(esLaHuella)).toHaveLength(1)
    const filasAntes = lineasAntes.filter(esFilaDeEjercicios).length
    const ultimaDeEjercicios = lineasAntes.map(esFilaDeEjercicios).lastIndexOf(true)
    const secuenciaAntes = primerValor(
      lineasAntes.find((l) => l.startsWith(SECUENCIA_DE_EJERCICIOS))!,
    )
    expect(nuevos.every((p) => p.id > secuenciaAntes)).toBe(true)
    const esperado = lineasAntes.flatMap((linea, i) => {
      if (linea === `-- ejercicios: ${filasAntes} filas`) {
        return [`-- ejercicios: ${filasAntes + nuevos.length} filas`]
      }
      if (esLaHuella(linea)) return lineasDespues.filter(esLaHuella)
      if (linea.startsWith(SECUENCIA_DE_EJERCICIOS)) {
        const seq = Math.max(secuenciaAntes, ...nuevos.map((p) => p.id))
        return [`${SECUENCIA_DE_EJERCICIOS}${seq});`]
      }
      if (i === ultimaDeEjercicios) return [linea, ...filasNuevas]
      return [linea]
    })
    expect(lineasDespues).toEqual(esperado)

    expect(leer(clienteSobre(bd, congelada.hoy), '/datos/resumen')).toEqual(resumenAntes)
    expect(exportado(clienteSobre(bd, congelada.hoy))).toEqual(exportadoAntes)
  })

  // El ensayo de una v2 que rehace tablas: con su mismo `CREATE` no cambia nada, así que
  // cualquier diferencia en lo exportado es algo que se ha perdido por el camino.
  siHay(
    `rehacer_entrenamientos_series_y_rutina_slots_tal_cual_deja_exportar_igual (${congelada.nombre})`,
    () => {
      const { bd } = cargar(congelada.ruta)
      aplicarMigraciones(bd)
      const exportadoAntes = exportado(clienteSobre(bd, congelada.hoy))
      const volcado = volcar(bd)
      const sql = ['entrenamientos', 'series', 'rutina_slots']
        .map((tabla) => rehacerIgual(bd, tabla))
        .join('\n')
      const ensayo = { version: VERSION_ACTUAL + 1, sql }

      // Sin la marca, se rechaza sin tocar nada.
      expect(() => aplicarMigraciones(bd, [...MIGRACIONES, ensayo])).toThrow(MigracionPeligrosa)
      expect(volcar(bd)).toBe(volcado)

      expect(
        aplicarMigraciones(bd, [...MIGRACIONES, { ...ensayo, sinClavesAjenas: true }]),
      ).toEqual([VERSION_ACTUAL + 1])
      expect(volcar(bd)).toBe(volcado.replace(/versión \d+\./, `versión ${VERSION_ACTUAL + 1}.`))
      expect(exportado(clienteSobre(bd, congelada.hoy))).toEqual(exportadoAntes)
    },
  )
})
