// Copia de `web/src/utiles/temporizador.ts`. Diferencias: se guarda en el `localStorage` de
// expo-sqlite y se lee en la primera llamada, como los ajustes. Si cambia allí, se cambia aquí.
import { useEffect, useState, useSyncExternalStore } from 'react'

import { type Descanso, duracionDelDescansoValida, empezar } from '../reglasDePantalla/descanso'
import { ajustes } from './ajustes'

/**
 * El descanso en curso, guardado en el teléfono aparte de los ajustes: así sigue al cerrar
 * la app o al volver a la sesión. Hay uno como mucho; `null` si no hay ninguno.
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

// Se lee en la primera llamada, no al cargar el módulo (ver `ajustes.ts`).
let actual: Descanso | null | undefined
const avisar = new Set<() => void>()

/** El descanso de ahora, para leerlo fuera de un componente. */
export function descanso(): Descanso | null {
  if (actual === undefined) actual = leer()
  return actual
}

function guardar(nuevo: Descanso | null) {
  actual = nuevo
  try {
    if (nuevo) localStorage.setItem(CLAVE, JSON.stringify(nuevo))
    else localStorage.removeItem(CLAVE)
  } catch {
    // Sin poder guardar, el descanso vale hasta que se cierre la app.
  }
  avisar.forEach((funcion) => funcion())
}

/** Empieza un descanso con la duración de Ajustes; sustituye al que hubiera. */
export function arrancarDescanso(sesionId: number) {
  guardar(empezar(sesionId, ajustes().descanso.duracion, Date.now()))
}

/** Quita el descanso en curso, si hay uno. */
export function pararDescanso() {
  if (descanso() !== null) guardar(null)
}

/** Cambia el descanso en curso (pausar, sumar, aplicar…); sin uno, no hace nada. */
export function cambiarDescanso(cambio: (d: Descanso) => Descanso) {
  const d = descanso()
  if (d !== null) guardar(cambio(d))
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
