/**
 * Dónde queda el rastro de los fallos en el teléfono: un archivo junto a los documentos de
 * la app, para que sobreviva a un cierre (un fallo que tumba la app también se apunta). Se
 * ve en la autocomprobación.
 */
import { File, Paths } from 'expo-file-system'
import { ToastAndroid } from 'react-native'

import { alApuntar, apuntarFallo, cargarFallo, type Fallo } from '../logica/rastro'

function archivo(): File {
  return new File(Paths.document, 'ultimo-fallo.json')
}

let preparado = false
let appAbierta = false
let ultimoAviso = 0

/** Lo llama la raíz al pintarse por primera vez: desde ahí, un fallo suelto no cierra la app. */
export function laAppYaEstaAbierta(): void {
  appAbierta = true
}

// Un fallo que se repite (en cada toque, en un temporizador) no llena la pantalla de avisos.
const ENTRE_AVISOS_MS = 5000

function avisarDelFallo(): void {
  const ahora = Date.now()
  if (Math.abs(ahora - ultimoAviso) < ENTRE_AVISOS_MS) return
  ultimoAviso = ahora
  ToastAndroid.show('Algo ha fallado. Lo que ya habías guardado sigue guardado.', ToastAndroid.LONG)
}

/** Carga el último fallo guardado y apunta los que vengan. Se llama una vez, al abrir. */
export function prepararRastroDeFallos(): void {
  if (preparado) return
  preparado = true
  try {
    const guardado = archivo()
    if (guardado.exists) cargarFallo(JSON.parse(guardado.textSync()) as Fallo)
  } catch {
    // Un archivo roto no impide abrir la app: el próximo fallo lo sustituye.
  }
  alApuntar((fallo) => archivo().writeSync(JSON.stringify(fallo)))

  // Lo que nadie recoge pasa por aquí. El manejador de siempre cierra la app, aunque solo haya
  // fallado un botón: con ella ya abierta, se avisa y se sigue (decisión del autor, 17-12-2026:
  // la app no se cierra sola). Cada dato se guarda en una transacción, así que no queda nada a
  // medias. Un fallo al pintar lo recogen antes los `ErrorBoundary`. Al arrancar sí se cierra:
  // seguir dejaría una pantalla en blanco.
  const anterior = ErrorUtils.getGlobalHandler()
  ErrorUtils.setGlobalHandler((error, esFatal) => {
    apuntarFallo(error)
    if (esFatal && appAbierta) avisarDelFallo()
    else anterior(error, esFatal)
  })
}

/** Olvida el último fallo, en memoria y en el archivo. */
export function olvidarFallo(): void {
  cargarFallo(null)
  try {
    const guardado = archivo()
    if (guardado.exists) guardado.delete()
  } catch {
    // Si no se puede borrar, vuelve a salir al abrir la app: no rompe nada.
  }
}
