/**
 * El módulo propio que guarda un archivo en la carpeta Descargas del teléfono (Kotlin, en
 * `android/`). Opcional: no existe en un Android anterior al 10 ni en los tests, y entonces
 * quien lo usa abre el menú de compartir.
 */
import { requireOptionalNativeModule } from 'expo'

type ModuloDescargas = {
  disponible(): boolean
  guardar(nombre: string, tipo: string, texto: string): Promise<string>
}

const modulo = requireOptionalNativeModule<ModuloDescargas>('Descargas')

/** El módulo, si este teléfono deja guardar en Descargas; si no, `null`. */
export function descargas(): ModuloDescargas | null {
  return modulo && modulo.disponible() ? modulo : null
}
