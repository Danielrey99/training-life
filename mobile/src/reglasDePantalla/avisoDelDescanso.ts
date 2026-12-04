/**
 * El aviso del descanso con la pantalla apagada, solo del móvil: cuándo hay que tenerlo
 * programado y por qué canal de Android va. Sin Expo, para poder probarlo; lo programa
 * `src/plataforma/descanso.ts`.
 */
import { type Descanso, enReloj, fase } from './descanso'

/** Lo que hace falta para programar el aviso: cuándo y qué dice. */
export type AvisoDelDescanso = { cuando: number; cuerpo: string }

/**
 * El aviso que tiene que estar programado ahora, o `null` si ninguno: solo con el temporizador
 * y su aviso activos y un descanso en marcha. En pausa no hay aviso (no se sabe cuándo acaba).
 */
export function avisoAProgramar(
  d: Descanso | null,
  ajustes: { activo: boolean; aviso: boolean },
  ahora: number,
): AvisoDelDescanso | null {
  if (!d || !ajustes.activo || !ajustes.aviso || d.fin === null) return null
  if (fase(d, ahora) !== 'marcha') return null
  return { cuando: d.fin, cuerpo: `Han pasado ${enReloj(d.duracion)} desde tu última serie.` }
}

/**
 * El canal de Android del aviso. Un canal no cambia de sonido ni de vibración una vez creado,
 * así que hay uno por cada combinación.
 */
export function canalDelAviso(vibrar: boolean, sonar: boolean): string {
  if (vibrar && sonar) return 'descanso-vibra-suena'
  if (vibrar) return 'descanso-vibra'
  if (sonar) return 'descanso-suena'
  return 'descanso-silencio'
}
