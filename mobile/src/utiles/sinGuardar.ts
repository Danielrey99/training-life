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

/** Mientras `cambiado`, la barra de pestañas pregunta antes de salir. */
export function useSinGuardar(cambiado: boolean) {
  useEffect(() => {
    if (!cambiado) return
    const esta = {}
    pendientes.add(esta)
    return () => {
      pendientes.delete(esta)
    }
  }, [cambiado])
}
