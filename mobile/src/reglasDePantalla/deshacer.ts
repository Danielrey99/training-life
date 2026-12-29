/**
 * Deshacer al borrar una serie, en la sesión y en el día del historial: lo que no depende de la
 * pantalla. Viene de `web/src/utiles/deshacer.ts` y está aparte para poder probarlo sin React
 * Native.
 *
 * La ✕ de una serie no pregunta (decisión del autor, 29-12-2026): la serie desaparece al
 * momento y un aviso ofrece *Deshacer* durante `DURACION_DESHACER`.
 */
import type { Serie } from '../logica/tipos'

/** Lo que dura el aviso, en milisegundos: lo que se tarda en darse cuenta y pulsar. */
export const DURACION_DESHACER = 5000

/** «Serie 2 borrada»: el número es el que tenía en la lista al borrarla. */
export function tituloDeSerieBorrada(numero: number) {
  return `Serie ${numero} borrada`
}

/**
 * Las series que se ven: todas menos la que espera a borrarse. En la sesión se borra de verdad
 * al acabar el aviso, y hasta entonces sigue en la lista, escondida.
 */
export function seriesALaVista(series: Serie[], pendienteId: number | null): Serie[] {
  return pendienteId === null ? series : series.filter((serie) => serie.id !== pendienteId)
}

/**
 * Devuelve una serie quitada a la posición que tenía, para que vuelva con su número. Si la
 * lista ha menguado entretanto, va al final.
 */
export function devolverSerie(series: Serie[], serie: Serie, indice: number): Serie[] {
  const donde = Math.min(Math.max(indice, 0), series.length)
  return [...series.slice(0, donde), serie, ...series.slice(donde)]
}
