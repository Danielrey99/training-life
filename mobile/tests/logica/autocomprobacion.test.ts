/**
 * La autocomprobación que enseña la pantalla oculta del teléfono, pasada en Node: las
 * mismas comprobaciones tienen que salir bien aquí, donde corren los tests, y allí. Si una
 * falla solo en el teléfono, la diferencia está en su SQLite o en su motor de JavaScript.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { autocomprobar } from '../../src/logica/autocomprobacion'
import { predefinidos } from '../apoyo/baseNueva'
import { abrirBdNode } from '../apoyo/bdNode'

let carpeta: string

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'training-life-autocomprobacion-'))
})

afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true })
})

/**
 * Todas, en el orden en que salen en la pantalla. Las cinco últimas, las de poner la base al
 * día (añadidas con las migraciones seguras). Una nueva se añade aquí: así no se pierde ninguna
 * sin que se note.
 */
const COMPROBACIONES = [
  'Versión de SQLite',
  'Claves ajenas activadas',
  'Migraciones',
  'Predefinidos sembrados',
  'Borrar una sesión borra sus series (CASCADE)',
  'Un ejercicio usado no se borra (RESTRICT)',
  'Una transacción a medias se deshace',
  'Restricciones con nombre (CHECK)',
  'Tablas estrictas (STRICT)',
  'Un solo programa activo (índice parcial)',
  'updated_at se pone solo (disparador)',
  'Números grandes (BigInt)',
  'Orden alfabético en español',
  'Zonas horarias',
  'Una zona inventada no vale',
  'Copia de la base (VACUUM INTO)',
  'Las claves ajenas no se apagan dentro de una transacción',
  'Rehacer una tabla con hijos los conserva',
  'Un paso que borra hijos sin decirlo se para',
  'La secuencia de ids se conserva al rehacer',
]

test('todas_las_comprobaciones_salen_bien_en_node', () => {
  // La ruta no existe: VACUUM INTO no escribe encima de un archivo.
  const ruta = join(carpeta, 'prueba.db')

  const resultados = autocomprobar(abrirBdNode(), predefinidos(), ruta)

  expect(resultados.filter((r) => !r.bien)).toEqual([])
  // Cada una con su nombre, para que en la pantalla se sepa cuál ha fallado.
  expect(resultados.map((r) => r.nombre)).toEqual(COMPROBACIONES)
  // La copia se ha hecho de verdad.
  expect(existsSync(ruta)).toBe(true)
})

test('si_la_ruta_de_prueba_ya_existe_la_copia_sale_mal_y_las_demas_siguen', () => {
  // Quien llama tiene que borrarla antes: si no, la comprobación lo dice, sin tumbar las demás.
  const ruta = join(carpeta, 'prueba.db')
  autocomprobar(abrirBdNode(), predefinidos(), ruta)

  const resultados = autocomprobar(abrirBdNode(), predefinidos(), ruta)

  expect(resultados.filter((r) => !r.bien).map((r) => r.nombre)).toEqual([
    'Copia de la base (VACUUM INTO)',
  ])
})
