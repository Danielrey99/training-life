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

/**
 * Mientras `cambiado`, las pestañas preguntan antes de salir, y el navegador, antes de cerrar
 * o recargar la página (con su propio texto, que no se puede cambiar).
 */
export function useSinGuardar(cambiado: boolean) {
  useEffect(() => {
    if (!cambiado) return
    const esta = {}
    pendientes.add(esta)
    const alCerrar = (evento: BeforeUnloadEvent) => evento.preventDefault()
    window.addEventListener('beforeunload', alCerrar)
    return () => {
      pendientes.delete(esta)
      window.removeEventListener('beforeunload', alCerrar)
    }
  }, [cambiado])
}
