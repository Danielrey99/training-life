/**
 * El aviso fijo de la sesión en curso: qué dice y cuándo ya no vale. Lo que no depende de
 * Android; enseñarlo y quitarlo está en `plataforma/avisoDeSesion.ts`.
 *
 * Decisión del autor (29-12-2026): solo si se enciende en Ajustes, solo en la sesión de hoy, y
 * con las mismas cifras que la cabecera de la sesión («Push · 12/21 series · 3 de 6
 * ejercicios»), más el siguiente ejercicio.
 */

export interface AvisoDeSesion {
  /** De qué sesión es: tocarlo la abre, y al volver a la app se mira si sigue en curso. */
  sesionId: number
  /** El día de la sesión: pasada la medianoche deja de ser la de hoy y el aviso se quita. */
  fecha: string
  titulo: string
  cuerpo: string
}

/**
 * «Push · 12/21 series · 3 de 6 ejercicios» y «Siguiente: Press militar con mancuernas».
 * `series` y `ejercicios` son los textos de la cabecera de la sesión; `siguiente`, el primer
 * ejercicio sin terminar (el que la sesión deja abierto), o nulo si están todos.
 */
export function avisoDeLaSesion(
  sesionId: number,
  fecha: string,
  rutina: string,
  series: string,
  ejercicios: string,
  siguiente: string | null,
): AvisoDeSesion {
  return {
    sesionId,
    fecha,
    titulo: `${rutina} · ${series} · ${ejercicios}`,
    cuerpo: siguiente
      ? `Siguiente: ${siguiente}`
      : 'Has hecho todos los ejercicios. Termínala cuando acabes.',
  }
}

/**
 * Si un aviso ya enseñado sigue valiendo: su sesión existe, no se ha terminado y es la de hoy.
 * `sesion` es la que hay ahora con ese id (nula si se borró).
 */
export function sigueValiendo(
  fechaDelAviso: string,
  sesion: { fecha: string; terminada_en: string | null } | null,
  hoy: string,
): boolean {
  return (
    sesion !== null && sesion.terminada_en === null && sesion.fecha === hoy && fechaDelAviso === hoy
  )
}
