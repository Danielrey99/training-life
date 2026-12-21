import { useEffect } from 'react'

/**
 * Si hay algo cambiado y sin guardar en la pantalla abierta. La barra de pestañas lo mira
 * antes de salir: tocar otra sin querer no puede llevarse las series que se estaban añadiendo
 * a un día (decisión del autor, 17-12-2026).
 */
const pendientes = new Set<object>()

/** Si alguna pantalla tiene cambios sin guardar. */
export function haySinGuardar(): boolean {
  return pendientes.size > 0
}

// La posición en el historial del navegador de la pantalla con cambios: el `idx` que React
// Router guarda en cada entrada (como en `volver.ts`).
let posicion: number | null = null
// Los `popstate` que provoca esta misma comprobación, no la persona.
let ignorar = 0
let preguntar: ((salir: () => void) => void) | null = null

const posicionActual = () => (window.history.state as { idx?: number } | null)?.idx ?? null

/** Quien enseña la pregunta al pulsar el atrás del navegador; `salir` completa ese atrás. */
export function alSalirConElNavegador(funcion: ((salir: () => void) => void) | null) {
  preguntar = funcion
}

// El atrás del navegador ya ha cambiado la dirección cuando avisa: se vuelve a la de la
// pantalla sin que React Router llegue a verlo (en `capture`, antes que él) y se pregunta.
window.addEventListener(
  'popstate',
  (evento) => {
    if (ignorar > 0) {
      ignorar -= 1
      evento.stopImmediatePropagation()
      return
    }
    const nueva = posicionActual()
    if (!haySinGuardar() || !preguntar || posicion === null || nueva === null) return
    const pasos = nueva - posicion
    if (pasos === 0) return
    evento.stopImmediatePropagation()
    ignorar += 1
    window.history.go(-pasos)
    preguntar(() => {
      // La persona ha elegido descartar: este sí se deja pasar.
      pendientes.clear()
      window.history.go(pasos)
    })
  },
  { capture: true },
)

/**
 * Mientras `cambiado`, las pestañas y el atrás del navegador preguntan antes de salir, y el
 * propio navegador, antes de cerrar o recargar la página (con su propio texto, que no se puede cambiar).
 */
export function useSinGuardar(cambiado: boolean) {
  useEffect(() => {
    if (!cambiado) return
    const esta = {}
    pendientes.add(esta)
    posicion = posicionActual()
    const alCerrar = (evento: BeforeUnloadEvent) => evento.preventDefault()
    window.addEventListener('beforeunload', alCerrar)
    return () => {
      pendientes.delete(esta)
      window.removeEventListener('beforeunload', alCerrar)
    }
  }, [cambiado])
}
