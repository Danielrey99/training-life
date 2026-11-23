/**
 * Guardar la copia en la carpeta Descargas con el módulo nativo propio. El módulo se carga al
 * importar `modules/descargas`, así que cada caso lo importa de nuevo con un `expo` distinto.
 */
type Modulo = { disponible: () => boolean; guardar: jest.Mock }

// Los módulos de Expo que `archivos.ts` importa y que no existen en Node.
jest.mock('expo-document-picker', () => ({}))
jest.mock('expo-file-system', () => ({ File: class {}, Paths: {} }))
jest.mock('expo-sharing', () => ({}))

/** Carga `guardarEnDescargas` con `requireOptionalNativeModule` devolviendo `modulo`. */
function cargar(modulo: Modulo | null): (nombre: string, texto: string) => Promise<string | null> {
  let guardar!: (nombre: string, texto: string) => Promise<string | null>
  jest.isolateModules(() => {
    jest.doMock('expo', () => ({ requireOptionalNativeModule: () => modulo }))
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- isolateModules exige require
    guardar = require('../../src/plataforma/archivos').guardarEnDescargas
  })
  return guardar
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
