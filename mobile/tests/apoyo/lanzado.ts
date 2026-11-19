/** Lo que lanza `fn`, para mirarlo entero; si no lanza nada, el test falla. */
export function lanzado(fn: () => unknown): unknown {
  try {
    fn()
  } catch (e) {
    return e
  }
  throw new Error('No ha lanzado nada.')
}
