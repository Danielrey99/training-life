/**
 * Lo que hace la app al abrirse (`src/plataforma/arranque.ts`), con Expo simulado: abrir la
 * base una sola vez, guardar la conexión aunque falle (para poder compartir el archivo), volver
 * a empezar desde el principio con «Volver a intentarlo» y sacar el archivo de los datos para
 * compartirlo. Lo que decide si la base está lista (`prepararBase`) tiene sus tests en
 * `abrir.test.ts`; aquí, lo que la plataforma hace alrededor.
 *
 * Cada test carga el módulo de nuevo (`cargar`): guarda la base abierta y el último estado, como
 * la app entre un arranque y otro.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { Bd } from '../../src/logica/bd/bd'
import { VERSION_ACTUAL } from '../../src/logica/bd/migraciones'
import { hoyEn } from '../../src/logica/reglas/zonas'
import type * as ModuloDeArranque from '../../src/plataforma/arranque'
import type { BaseAbierta } from '../../src/plataforma/bdExpo'
import { abrirBdNode } from '../apoyo/bdNode'

let carpeta: string

jest.mock('expo-sqlite', () => ({ defaultDatabaseDirectory: '/datos/SQLite' }))
jest.mock('expo-file-system', () => {
  const fs = jest.requireActual<typeof import('node:fs')>('node:fs')
  const sinEsquema = (uri: string) => uri.replace(/^file:\/\//, '')
  class File {
    uri: string
    constructor(...partes: string[]) {
      this.uri = partes.length === 1 ? partes[0] : `file://${partes.join('/')}`
    }
    get exists() {
      return fs.existsSync(sinEsquema(this.uri))
    }
    delete() {
      fs.rmSync(sinEsquema(this.uri))
    }
    copySync(destino: File) {
      copiados.push([this.uri, destino.uri])
    }
  }
  const copiados: [string, string][] = []
  return { File, Paths: { cache: '' }, copiados }
})
jest.mock('../../src/plataforma/bdExpo', () => ({
  NOMBRE_DEL_ARCHIVO: 'training-life.db',
  abrirArchivoDeLaBase: jest.fn(),
}))
jest.mock('../../src/plataforma/copias', () => ({
  hacerCopia: jest.fn(),
  limpiarCopias: jest.fn(),
  rutaDeArchivo: (uri: string) => uri.replace(/^file:\/\//, ''),
}))
jest.mock('../../src/plataforma/archivos', () => ({ compartirArchivoDeDatos: jest.fn() }))

const RUTA = '/datos/SQLite/training-life.db'

type Simulados = {
  abrir: jest.Mock<BaseAbierta, []>
  limpiarCopias: jest.Mock
  hacerCopia: jest.Mock
  compartir: jest.Mock
  copiados: [string, string][]
}

/** El módulo recién cargado, con sus simulados también nuevos. */
function cargar(): typeof ModuloDeArranque & Simulados {
  jest.resetModules()
  const fs = jest.requireMock('expo-file-system')
  fs.Paths.cache = carpeta
  const modulo = jest.requireActual<typeof ModuloDeArranque>('../../src/plataforma/arranque')
  return {
    ...modulo,
    abrir: jest.requireMock('../../src/plataforma/bdExpo').abrirArchivoDeLaBase,
    limpiarCopias: jest.requireMock('../../src/plataforma/copias').limpiarCopias,
    hacerCopia: jest.requireMock('../../src/plataforma/copias').hacerCopia,
    compartir: jest.requireMock('../../src/plataforma/archivos').compartirArchivoDeDatos,
    copiados: fs.copiados,
  }
}

/** Una base abierta sobre `bd`, con su `cerrar` espiado. */
function abierta(bd: Bd = abrirBdNode()): BaseAbierta & { cerrar: jest.Mock } {
  return { bd, ruta: RUTA, cerrar: jest.fn() }
}

/** Una base que otra versión más nueva de la app ya puso al día. */
function deUnaVersionMasNueva(): Bd {
  const bd = abrirBdNode()
  bd.ejecutarVarias(`PRAGMA user_version = ${VERSION_ACTUAL + 1}`)
  return bd
}

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'training-life-arranque-'))
})

afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true })
})

describe('arrancar', () => {
  test('abre_y_prepara_la_base_una_sola_vez_y_despues_la_reutiliza', () => {
    const a = cargar()
    const base = abierta()
    a.abrir.mockReturnValue(base)

    expect(a.arrancar()).toEqual({ tipo: 'lista' })
    expect(a.arrancar()).toEqual({ tipo: 'lista' })
    expect(a.baseDelTelefono()).toBe(base.bd)

    expect(a.abrir).toHaveBeenCalledTimes(1)
    expect(a.limpiarCopias).toHaveBeenCalledTimes(1)
    expect(a.limpiarCopias).toHaveBeenCalledWith(RUTA)
    // Una base nueva no tiene nada que copiar.
    expect(a.hacerCopia).not.toHaveBeenCalled()
    expect(a.rutaDeLaBase()).toBe(RUTA)
    const predefinidos = base.bd.una<{ n: number }>(
      'SELECT count(*) AS n FROM ejercicios WHERE es_predefinido = 1',
    )!.n
    expect(predefinidos).toBe(a.PREDEFINIDOS.ejercicios.length)
  })

  test('si_no_se_puede_abrir_el_archivo_falla_con_otro_y_volver_a_intentarlo_lo_abre_de_nuevo', () => {
    const a = cargar()
    const base = abierta()
    a.abrir
      .mockImplementationOnce(() => {
        throw new Error('disco lleno')
      })
      .mockReturnValueOnce(base)

    expect(a.arrancar()).toEqual({ tipo: 'fallida', motivo: 'otro', detalle: 'Error: disco lleno' })
    expect(a.rutaDeLaBase()).toBeNull()

    expect(a.arrancar()).toEqual({ tipo: 'lista' })
    expect(a.abrir).toHaveBeenCalledTimes(2)
    expect(a.rutaDeLaBase()).toBe(RUTA)
  })

  test('con_una_base_mas_nueva_la_conexion_se_guarda_y_al_reintentar_se_cierra_antes_de_abrir_otra', () => {
    const a = cargar()
    const primera = abierta(deUnaVersionMasNueva())
    const segunda = abierta(deUnaVersionMasNueva())
    a.abrir.mockReturnValueOnce(primera).mockReturnValueOnce(segunda)

    expect(a.arrancar()).toMatchObject({ tipo: 'fallida', motivo: 'base_mas_nueva' })
    // Abierta, para poder compartir el archivo desde la pantalla del fallo.
    expect(a.rutaDeLaBase()).toBe(RUTA)
    expect(primera.cerrar).not.toHaveBeenCalled()

    expect(a.arrancar()).toMatchObject({ tipo: 'fallida', motivo: 'base_mas_nueva' })
    expect(primera.cerrar).toHaveBeenCalledTimes(1)
    expect(segunda.cerrar).not.toHaveBeenCalled()
    expect(a.abrir).toHaveBeenCalledTimes(2)
    // Sin arrancar bien, las copias viejas no se tocan.
    expect(a.limpiarCopias).not.toHaveBeenCalled()
  })

  test('si_cerrar_la_conexion_anterior_falla_se_abre_otra_igual', () => {
    const a = cargar()
    const primera = abierta(deUnaVersionMasNueva())
    primera.cerrar.mockImplementation(() => {
      throw new Error('ya cerrada')
    })
    a.abrir.mockReturnValueOnce(primera).mockReturnValueOnce(abierta())

    a.arrancar()

    expect(a.arrancar()).toEqual({ tipo: 'lista' })
  })

  test('baseDelTelefono_lanza_con_el_detalle_si_no_se_pueden_abrir_los_datos', () => {
    const a = cargar()
    a.abrir.mockImplementation(() => {
      throw new Error('sin permiso')
    })

    expect(() => a.baseDelTelefono()).toThrow(
      'No se han podido abrir tus datos. Error: sin permiso',
    )
  })
})

describe('compartirTusDatos', () => {
  /** El archivo que se comparte: en la caché, con el día del teléfono en el nombre. */
  function destino(): string {
    const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    return join(carpeta, `training-life-${hoyEn(zona)}.db`).replace(/\\/g, '/')
  }

  test('con_la_base_abierta_vuelca_una_copia_entera_y_la_comparte', async () => {
    const a = cargar()
    const base = abierta()
    a.abrir.mockReturnValue(base)
    a.arrancar()
    base.bd.ejecutar("INSERT INTO grupos_musculares (nombre) VALUES ('Antes de compartir')")

    await a.compartirTusDatos()

    expect(a.compartir).toHaveBeenCalledTimes(1)
    const compartido = a.compartir.mock.calls[0][0] as { uri: string }
    expect(compartido.uri.replace(/\\/g, '/')).toBe(`file://${destino()}`)
    // La copia es un SQLite de verdad, con lo último escrito.
    const copia = new DatabaseSync(destino())
    try {
      const fila = copia
        .prepare("SELECT count(*) AS n FROM grupos_musculares WHERE nombre = 'Antes de compartir'")
        .get() as { n: number }
      expect(fila.n).toBe(1)
    } finally {
      copia.close()
    }
    expect(a.copiados).toEqual([])
  })

  test('un_archivo_de_otro_dia_con_el_mismo_nombre_se_sustituye', async () => {
    const a = cargar()
    a.abrir.mockReturnValue(abierta())
    a.arrancar()
    writeFileSync(destino(), 'lo de antes')

    await a.compartirTusDatos()

    // VACUUM INTO no escribe encima de un archivo: si no se hubiera borrado, habría fallado y
    // se habría copiado el `.db` tal cual.
    expect(a.copiados).toEqual([])
    expect(existsSync(destino())).toBe(true)
  })

  test('si_el_volcado_falla_a_medias_se_borra_lo_escrito_y_se_comparte_el_archivo_tal_cual', async () => {
    const a = cargar()
    const base = abierta()
    a.abrir.mockReturnValue(base)
    a.arrancar()
    const ejecutar = base.bd.ejecutar.bind(base.bd)
    jest.spyOn(base.bd, 'ejecutar').mockImplementation((sql, ...params) => {
      if (!sql.startsWith('VACUUM')) return ejecutar(sql, ...params)
      writeFileSync(destino(), 'a medias')
      throw new Error('disco lleno')
    })

    await a.compartirTusDatos()

    // Lo escrito a medias se quita: la copia del `.db` no escribe encima de un archivo.
    expect(existsSync(destino())).toBe(false)
    expect(a.copiados.map(([de, a]) => [de, a.replace(/\\/g, '/')])).toEqual([
      [`file://${RUTA}`, `file://${destino()}`],
    ])
    expect(a.compartir).toHaveBeenCalledTimes(1)
  })

  test('dentro_de_una_transaccion_no_se_vuelca_y_se_comparte_el_archivo_tal_cual', async () => {
    const a = cargar()
    const base = abierta()
    a.abrir.mockReturnValue(base)
    a.arrancar()
    const vacuum = jest.spyOn(base.bd, 'ejecutar')

    let compartido!: Promise<void>
    base.bd.transaccion(() => {
      compartido = a.compartirTusDatos()
    })
    await compartido

    expect(vacuum).not.toHaveBeenCalledWith('VACUUM INTO ?', expect.anything())
    expect(a.copiados.map(([de, a]) => [de, a.replace(/\\/g, '/')])).toEqual([
      [`file://${RUTA}`, `file://${destino()}`],
    ])
    expect(a.compartir).toHaveBeenCalledTimes(1)
  })

  test('sin_poder_abrir_la_base_comparte_el_archivo_tal_cual_desde_su_sitio', async () => {
    const a = cargar()
    a.abrir.mockImplementation(() => {
      throw new Error('disco lleno')
    })
    a.arrancar()

    await a.compartirTusDatos()

    expect(a.copiados.map(([de, a]) => [de, a.replace(/\\/g, '/')])).toEqual([
      [`file://${RUTA}`, `file://${destino()}`],
    ])
    expect(a.compartir).toHaveBeenCalledTimes(1)
  })
})
