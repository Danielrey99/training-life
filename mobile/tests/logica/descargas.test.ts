/**
 * Los archivos de la copia de tus datos (`src/plataforma/archivos.ts`): guardarla en la carpeta
 * Descargas con el módulo nativo propio y elegir el archivo que se importa. El módulo nativo se
 * carga al importar `modules/descargas`, así que cada caso importa `archivos.ts` de nuevo con un
 * `expo` distinto.
 */
import type * as ModuloDeArchivos from '../../src/plataforma/archivos'

type Modulo = { disponible: () => boolean; guardar: jest.Mock }

// Los módulos de Expo que `archivos.ts` importa y que no existen en Node. Un `File` lee el texto
// que se le haya puesto a su URI en `textos`.
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('expo-file-system', () => {
  const textos = new Map<string, string>()
  class File {
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
    async text() {
      return textos.get(this.uri)!
    }
  }
  return { File, Paths: {}, textos }
})
jest.mock('expo-sharing', () => ({}))

/** `archivos.ts` recién cargado con `requireOptionalNativeModule` devolviendo `modulo`. */
function cargarArchivos(modulo: Modulo | null) {
  let archivos!: typeof ModuloDeArchivos
  let elegir!: jest.Mock
  let textos!: Map<string, string>
  jest.isolateModules(() => {
    jest.doMock('expo', () => ({ requireOptionalNativeModule: () => modulo }))
    archivos = jest.requireActual('../../src/plataforma/archivos')
    elegir = jest.requireMock('expo-document-picker').getDocumentAsync
    textos = jest.requireMock('expo-file-system').textos
  })
  return { ...archivos, elegir, textos }
}

/** Carga `guardarEnDescargas` con `requireOptionalNativeModule` devolviendo `modulo`. */
function cargar(modulo: Modulo | null): (nombre: string, texto: string) => Promise<string | null> {
  return cargarArchivos(modulo).guardarEnDescargas
}

test('sin_el_modulo_nativo_no_se_guarda_y_no_falla', async () => {
  const guardarEnDescargas = cargar(null)
  await expect(guardarEnDescargas('copia.json', '{}')).resolves.toBeNull()
})

test('con_el_modulo_no_disponible_no_se_guarda', async () => {
  const modulo = { disponible: () => false, guardar: jest.fn() }
  const guardarEnDescargas = cargar(modulo)
  await expect(guardarEnDescargas('copia.json', '{}')).resolves.toBeNull()
  expect(modulo.guardar).not.toHaveBeenCalled()
})

test('con_el_modulo_disponible_guarda_y_devuelve_el_nombre_con_que_quedo', async () => {
  const modulo = {
    disponible: () => true,
    guardar: jest.fn().mockResolvedValue('training-life-2026-11-23 (1).json'),
  }
  const guardarEnDescargas = cargar(modulo)
  const nombre = await guardarEnDescargas('training-life-2026-11-23.json', '{"a":1}')
  expect(modulo.guardar).toHaveBeenCalledTimes(1)
  expect(modulo.guardar).toHaveBeenCalledWith(
    'training-life-2026-11-23.json',
    'application/json',
    '{"a":1}',
  )
  expect(nombre).toBe('training-life-2026-11-23 (1).json')
})

test('si_el_modulo_falla_el_error_llega_a_quien_llama', async () => {
  const modulo = {
    disponible: () => true,
    guardar: jest.fn().mockRejectedValue(new Error('sin espacio')),
  }
  const guardarEnDescargas = cargar(modulo)
  await expect(guardarEnDescargas('copia.json', '{}')).rejects.toThrow('sin espacio')
})

describe('elegir el archivo que se importa', () => {
  const COPIA = '{"formato":"training-life","version":3}'

  /** `elegirArchivo` con la persona eligiendo un archivo que tiene `texto`. */
  async function elegido(texto: string): Promise<{ leido: string | null; elegir: jest.Mock }> {
    const { elegirArchivo, elegir, textos } = cargarArchivos(null)
    textos.set('file:///cache/copia.json', texto)
    elegir.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/copia.json' }] })
    return { leido: await elegirArchivo(), elegir }
  }

  test('devuelve_el_texto_del_archivo_elegido_de_cualquier_tipo', async () => {
    const { leido, elegir } = await elegido(COPIA)

    expect(leido).toBe(COPIA)
    // Android suele etiquetar un `.json` como `application/octet-stream`: filtrar lo escondería.
    expect(elegir).toHaveBeenCalledWith({
      type: '*/*',
      copyToCacheDirectory: true,
      multiple: false,
    })
  })

  test('quita_la_marca_bom_del_principio', async () => {
    // Bug real (20-11-2026): un archivo guardado con un editor de Windows empieza con la marca
    // BOM y la importación no lo reconocía como una copia. La web ya la quitaba al leerlo.
    const { leido } = await elegido(`\uFEFF${COPIA}`)

    expect(leido).toBe(COPIA)
  })

  test('solo_quita_la_marca_del_principio', async () => {
    const texto = `{"nota":"\uFEFF"}`
    const { leido } = await elegido(texto)

    expect(leido).toBe(texto)
  })

  test('si_la_persona_cancela_no_hay_archivo', async () => {
    const { elegirArchivo, elegir } = cargarArchivos(null)
    elegir.mockResolvedValue({ canceled: true, assets: null })

    await expect(elegirArchivo()).resolves.toBeNull()
  })
})
