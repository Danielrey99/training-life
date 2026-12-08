/**
 * El temporizador de descanso entre series, sin React. Su copia literal (salvo este
 * comentario) está en `mobile/src/reglasDePantalla/descanso.ts`, donde se prueba: si cambia
 * aquí, se cambia allí.
 *
 * Se guarda la hora a la que acaba y no un contador, así sigue bien aunque se salga de la
 * sesión, se cierre la app o se apague la pantalla. Todas las funciones reciben `ahora` en
 * vez de leer la hora dentro: con el compilador de React, una función que lee la hora por su
 * cuenta puede dar siempre lo mismo y la cuenta se quedaría quieta.
 */

/** Un descanso en curso. `fin` es `null` en pausa, y entonces cuenta `restanteEnPausa`. */
export type Descanso = {
  // La sesión en la que se guardó la serie que lo arrancó.
  sesionId: number
  // Lo que dura este descanso, en segundos (cambia con −15, +15 y Aplicar).
  duracion: number
  // La duración que se eligió (la de Ajustes al empezar, o la del último Aplicar): la usan
  // Reiniciar y la hoja, que no deben heredar los ±15 de este descanso. Falta en los
  // guardados antes de que existiera (ver `duracionElegida`).
  elegida?: number
  // Cuándo acaba, en milisegundos desde 1970; `null` en pausa.
  fin: number | null
  // En pausa, los milisegundos que quedaban al pausar.
  restanteEnPausa: number | null
  // Si ya se avisó de que acabó (o no hace falta avisar: se acabó con −15 o con Aplicar).
  avisado: boolean
}

export type FaseDelDescanso = 'marcha' | 'pausa' | 'hecho'

/** Lo que puede durar un descanso, en segundos: de 15 segundos a 30 minutos. */
export const DURACION_MINIMA = 15
export const DURACION_MAXIMA = 1800
/** Lo que suman o restan los botones −15 y +15. */
export const PASO = 15
/**
 * Hasta cuántos milisegundos después de acabar se avisa todavía. Más tarde (la app estaba
 * cerrada o era de otro día) se da por avisado sin sonar.
 */
export const MARGEN_DEL_AVISO = 5000

/** Una duración de descanso que vale: un número entero de segundos de 15 a 1800. */
export function duracionDelDescansoValida(segundos: number | null): segundos is number {
  return (
    segundos !== null &&
    Number.isInteger(segundos) &&
    segundos >= DURACION_MINIMA &&
    segundos <= DURACION_MAXIMA
  )
}

/** Un descanso nuevo, en marcha desde `ahora`. */
export function empezar(sesionId: number, duracion: number, ahora: number): Descanso {
  return {
    sesionId,
    duracion,
    elegida: duracion,
    fin: ahora + duracion * 1000,
    restanteEnPausa: null,
    avisado: false,
  }
}

/**
 * La duración que se eligió para este descanso, sin los ±15: con la que vuelve a empezar
 * Reiniciar y la que propone la hoja. Un descanso guardado antes de que se apuntara usa la
 * suya, dentro del margen.
 */
export function duracionElegida(d: Descanso): number {
  if (d.elegida !== undefined) return d.elegida
  return Math.min(DURACION_MAXIMA, Math.max(DURACION_MINIMA, Math.round(d.duracion)))
}

/** Los milisegundos que quedan; negativo cuando ya acabó (lo que se lleva de más). */
export function restante(d: Descanso, ahora: number): number {
  return d.fin === null ? (d.restanteEnPausa ?? 0) : d.fin - ahora
}

export function fase(d: Descanso, ahora: number): FaseDelDescanso {
  if (d.fin === null) return 'pausa'
  return restante(d, ahora) <= 0 ? 'hecho' : 'marcha'
}

/** Cuánto se lleva, de 0 a 1: la línea que se llena encima de la barra. */
export function progreso(d: Descanso, ahora: number): number {
  if (d.duracion <= 0) return 1
  const hecho = 1 - restante(d, ahora) / (d.duracion * 1000)
  return Math.min(1, Math.max(0, hecho))
}

/** Unos segundos como en un reloj: «3:00», «0:45», «1:02:05». */
export function enReloj(segundos: number): string {
  const total = Math.max(0, Math.round(segundos))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const resto = String(total % 60).padStart(2, '0')
  return horas > 0 ? `${horas}:${String(minutos).padStart(2, '0')}:${resto}` : `${minutos}:${resto}`
}

/**
 * El tiempo que se ve. Mientras cuenta, lo que queda, redondeado hacia arriba: empieza en
 * «3:00» y nunca enseña «0:00». Hecho, todo lo descansado desde la serie («3:20»).
 */
export function textoDelTiempo(d: Descanso, ahora: number): string {
  const quedan = restante(d, ahora)
  if (fase(d, ahora) === 'hecho') return enReloj(Math.floor((d.duracion * 1000 - quedan) / 1000))
  // Nunca más que la duración: con una hora de hace un instante, al empezar saldría «3:01».
  return enReloj(Math.ceil(Math.min(quedan, d.duracion * 1000) / 1000))
}

/** El rótulo encima del tiempo, en la barra. */
export function rotuloDeLaBarra(d: Descanso, ahora: number): string {
  const rotulos = { marcha: 'Descanso', pausa: 'En pausa', hecho: 'Descanso hecho' }
  return rotulos[fase(d, ahora)]
}

/** La frase debajo del tiempo, en la hoja. */
export function textoDeLaHoja(d: Descanso, ahora: number): string {
  // Hacia abajo, como el tiempo grande al acabar: tras un +15 la duración puede llevar medio
  // segundo, y redondeando saldría «3:36 hecho» con «3:35» encima.
  const total = enReloj(Math.floor(d.duracion))
  const textos = {
    marcha: `Quedan de ${total}`,
    pausa: `En pausa, quedan de ${total}`,
    hecho: `Descanso de ${total} hecho`,
  }
  return textos[fase(d, ahora)]
}

/** Deja el descanso con `quedan` milisegundos, sin tocar lo que ya se lleva. */
function conRestante(d: Descanso, quedan: number, ahora: number): Descanso {
  // Lo que se lleva no cambia: la duración sube o baja lo mismo que lo que queda.
  const llevado = d.duracion * 1000 - restante(d, ahora)
  const duracion = (llevado + quedan) / 1000
  if (quedan <= 0) {
    // Acaba ya, sin avisar: lo ha decidido quien lo ha cambiado.
    return { ...d, duracion, fin: ahora + quedan, restanteEnPausa: null, avisado: true }
  }
  if (d.fin === null) return { ...d, duracion, restanteEnPausa: quedan }
  return { ...d, duracion, fin: ahora + quedan, avisado: false }
}

/**
 * −15 o +15. Hecho, +15 lo vuelve a poner en marcha con 15 segundos (lo descansado de más
 * sigue contando) y −15 no hace nada. Si −15 lo deja a cero, queda hecho sin avisar. Nunca
 * quedan más de 30 minutos.
 */
export function sumar(d: Descanso, segundos: number, ahora: number): Descanso {
  const hecho = fase(d, ahora) === 'hecho'
  if (hecho && segundos <= 0) return d
  const quedan = hecho ? 0 : restante(d, ahora)
  const nuevo = Math.min(DURACION_MAXIMA * 1000, Math.max(0, quedan + segundos * 1000))
  if (nuevo === quedan) return d
  return conRestante(d, nuevo, ahora)
}

/** Para la cuenta. Hecho no se pausa: ya no cuenta hacia atrás. */
export function pausar(d: Descanso, ahora: number): Descanso {
  if (fase(d, ahora) !== 'marcha') return d
  return { ...d, fin: null, restanteEnPausa: restante(d, ahora) }
}

/** Sigue la cuenta donde se dejó. */
export function reanudar(d: Descanso, ahora: number): Descanso {
  if (d.fin !== null) return d
  return { ...d, fin: ahora + (d.restanteEnPausa ?? 0), restanteEnPausa: null }
}

/** Vuelve a empezar desde el principio, con la duración elegida (sin los ±15). */
export function reiniciar(d: Descanso, ahora: number): Descanso {
  return empezar(d.sesionId, duracionElegida(d), ahora)
}

/**
 * Aplicar una duración nueva a este descanso: lo que ya se lleva cuenta. Si la nueva es más
 * corta que lo que se lleva, queda hecho sin avisar; si era hecho y ahora queda tiempo, vuelve
 * a contar. En pausa, sigue en pausa.
 */
export function cambiarDuracion(d: Descanso, segundos: number, ahora: number): Descanso {
  const llevado = d.duracion * 1000 - restante(d, ahora)
  return {
    ...conRestante(d, segundos * 1000 - llevado, ahora),
    duracion: segundos,
    elegida: segundos,
  }
}

/**
 * Si toca avisar ahora: en marcha, recién acabado (hace menos de `MARGEN_DEL_AVISO`) y sin
 * avisar todavía.
 */
export function hayQueAvisar(d: Descanso, ahora: number): boolean {
  if (d.fin === null || d.avisado) return false
  const pasado = ahora - d.fin
  return pasado >= 0 && pasado < MARGEN_DEL_AVISO
}

/** Lo da por avisado, haya sonado o no. */
export function marcarAvisado(d: Descanso): Descanso {
  return d.avisado ? d : { ...d, avisado: true }
}
