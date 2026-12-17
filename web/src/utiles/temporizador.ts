import { useEffect, useState, useSyncExternalStore } from 'react'

import { ajustes } from './ajustes'
import { type Descanso, duracionDelDescansoValida, empezar } from './descanso'

/**
 * El descanso en curso, guardado en el navegador aparte de los ajustes: así sigue al recargar
 * la página o al volver a la sesión. Hay uno como mucho; `null` si no hay ninguno.
 */
const CLAVE = 'training-life.descanso'

function leer(): Descanso | null {
  try {
    const guardado = localStorage.getItem(CLAVE)
    if (!guardado) return null
    const leido = JSON.parse(guardado) as Descanso | null
    // Algo que no es un descanso (roto o de otra versión) se descarta.
    if (!leido || typeof leido !== 'object') return null
    const { sesionId, duracion, fin, restanteEnPausa } = leido
    const numero = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor)
    // En marcha o hecho lleva su hora de fin; en pausa, lo que quedaba.
    const cuenta = fin === null ? numero(restanteEnPausa) : numero(fin)
    if (!numero(sesionId) || !numero(duracion) || !cuenta) return null
    // Una duración elegida que no vale se olvida: se usará la del descanso.
    if (leido.elegida !== undefined && !duracionDelDescansoValida(leido.elegida ?? null)) {
      return { ...leido, elegida: undefined }
    }
    return leido
  } catch {
    return null
  }
}

let actual = leer()
const avisar = new Set<() => void>()

// Otra pestaña ha empezado, cambiado o quitado el descanso: hay uno solo para todas.
window.addEventListener('storage', (evento) => {
  if (evento.key !== CLAVE && evento.key !== null) return
  actual = leer()
  avisar.forEach((funcion) => funcion())
})

/** El descanso de ahora, para leerlo fuera de un componente. */
export function descanso(): Descanso | null {
  return actual
}

function guardar(nuevo: Descanso | null) {
  actual = nuevo
  try {
    if (nuevo) localStorage.setItem(CLAVE, JSON.stringify(nuevo))
    else localStorage.removeItem(CLAVE)
  } catch {
    // Sin poder guardar, el descanso vale hasta que se cierre la pestaña.
  }
  avisar.forEach((funcion) => funcion())
}

/** Empieza un descanso con la duración de Ajustes; sustituye al que hubiera. */
export function arrancarDescanso(sesionId: number) {
  guardar(empezar(sesionId, ajustes().descanso.duracion, Date.now()))
}

/** Quita el descanso en curso, si hay uno. */
export function pararDescanso() {
  if (actual !== null) guardar(null)
}

/** Cambia el descanso en curso (pausar, sumar, aplicar…); sin uno, no hace nada. */
export function cambiarDescanso(cambio: (d: Descanso) => Descanso) {
  if (actual !== null) guardar(cambio(actual))
}

function suscribir(funcion: () => void) {
  avisar.add(funcion)
  return () => avisar.delete(funcion)
}

/** El descanso en curso, volviendo a pintar el componente cuando cambia. */
export function useDescanso(): Descanso | null {
  return useSyncExternalStore(suscribir, descanso)
}

/**
 * La hora de ahora, que se pone al día cuatro veces por segundo mientras `contando`: con ella
 * se pinta el tiempo que queda. Parado (en pausa, sin descanso), no gasta nada.
 */
export function useAhora(contando: boolean): number {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    if (!contando) return
    const poner = () => setAhora(Date.now())
    // Al empezar a contar, la hora de ya: la guardada puede ser de hace mucho.
    const primera = setTimeout(poner, 0)
    const reloj = setInterval(poner, 250)
    return () => {
      clearTimeout(primera)
      clearInterval(reloj)
    }
  }, [contando])
  return ahora
}
