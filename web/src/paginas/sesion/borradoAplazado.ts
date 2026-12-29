/**
 * El borrado aplazado de una serie de la sesión, igual en el móvil
 * (`mobile/src/pantallas/sesion/borradoAplazado.ts`).
 *
 * La ✕ no pregunta (decisión del autor, 29-12-2026): la serie se esconde al momento y no se
 * borra de verdad hasta que se acaba el aviso de *Deshacer*. Así *Deshacer* solo la vuelve a
 * enseñar, en su sitio y con su número, sin volver a crearla. Se borra antes si pasa algo que
 * la necesita borrada: otra ✕, salir de la pantalla, terminar o cancelar la sesión, o cambiar
 * de ejercicio. Si se cierra la pestaña en esos segundos, la serie sigue ahí al volver: nunca
 * se pierde nada que no se quisiera borrar.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Serie } from '../../api/tipos'

export interface SeriePendiente {
  serie: Serie
  /** El que tenía en la lista al borrarla: «Serie 2 borrada». */
  numero: number
  /** Distinta en cada borrado, para que el aviso vuelva a empezar su tiempo. */
  clave: number
}

/**
 * `borrarDeVerdad` llama a la API y quita la serie de la sesión; se lee siempre la última, así
 * que puede usar el estado del momento.
 */
export function useBorradoAplazado(borrarDeVerdad: (serie: Serie) => Promise<void>) {
  const [pendiente, setPendiente] = useState<SeriePendiente | null>(null)
  // Lo mismo que `pendiente`, pero al día al instante: quien llama a `confirmar` y luego
  // sigue no espera a que se vuelva a pintar.
  const actual = useRef<SeriePendiente | null>(null)
  const borrar = useRef(borrarDeVerdad)
  useLayoutEffect(() => {
    borrar.current = borrarDeVerdad
  })

  const cambiar = useCallback((nueva: SeriePendiente | null) => {
    actual.current = nueva
    setPendiente(nueva)
  }, [])

  /** Borra ya la que espera, si hay alguna. */
  const confirmar = useCallback(async () => {
    const quitada = actual.current
    if (!quitada) return
    cambiar(null)
    await borrar.current(quitada.serie)
  }, [cambiar])

  /** La ✕: la anterior, si quedaba, se borra ya; esta espera. */
  const aplazar = useCallback(
    async (serie: Serie, numero: number) => {
      await confirmar()
      cambiar({ serie, numero, clave: Date.now() })
    },
    [cambiar, confirmar],
  )

  /** *Deshacer*, o la sesión ya se ha borrado entera con ella: no queda nada que borrar. */
  const olvidar = useCallback(() => cambiar(null), [cambiar])

  // Al cerrar la pantalla, la que esperaba se borra.
  useEffect(() => () => void confirmar(), [confirmar])

  return { pendiente, aplazar, confirmar, olvidar }
}
