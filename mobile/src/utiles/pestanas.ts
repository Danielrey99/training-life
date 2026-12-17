import { useEffect } from 'react'

/**
 * Salir de una pestaña, para las pantallas principales que tienen que volver a su estado de
 * siempre (decisión del autor: cada pestaña lleva a su pantalla principal, con el calendario
 * en el mes actual y Ejercicios sin filtros). En la web se desmontan solas; aquí se quedan
 * montadas, y perder el foco no basta: también lo pierden al abrir algo encima.
 */
const alSalir = new Map<string, Set<() => void>>()

/** Lo llama la barra de pestañas al dejar una. */
export function avisarSalidaDePestana(pestana: string) {
  alSalir.get(pestana)?.forEach((funcion) => funcion())
}

/** Llama a `funcion` cada vez que se sale de esa pestaña. `funcion` no cambia entre pintados. */
export function useAlSalirDeLaPestana(pestana: string, funcion: () => void) {
  useEffect(() => {
    const suyas = alSalir.get(pestana) ?? new Set()
    alSalir.set(pestana, suyas)
    suyas.add(funcion)
    return () => {
      suyas.delete(funcion)
    }
  }, [pestana, funcion])
}
