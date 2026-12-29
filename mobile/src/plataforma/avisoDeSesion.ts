/**
 * El aviso fijo de la sesión en curso por dentro de Android: su canal, enseñarlo (o ponerlo al
 * día) y quitarlo. Lo que dice está en `reglasDePantalla/avisoDeSesion.ts`.
 *
 * Es un aviso normal marcado como fijo (`sticky`): no se quita al tocarlo, y desde Android 14
 * se puede quitar deslizándolo. No es un servicio en primer plano (decisión del autor): eso
 * pediría un permiso especial para algo que solo enseña unas cifras.
 */
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'

import type { AvisoDeSesion } from '../reglasDePantalla/avisoDeSesion'

/** El id del aviso: hay uno como mucho, y enseñar otro con el mismo id lo sustituye. */
export const ID_AVISO_DE_SESION = 'sesion'
const CANAL = 'sesion-en-curso'

let canalHecho = false

/** El canal, sin sonido ni vibración y sin asomar por arriba: solo está en la cortina. */
export async function prepararCanalDeSesion() {
  if (canalHecho) return
  await Notifications.setNotificationChannelAsync(CANAL, {
    name: 'Sesión en curso',
    importance: AndroidImportance.LOW,
    sound: null,
    enableVibrate: false,
  })
  canalHecho = true
}

// Lo que se enseñó la última vez, para no volver a enseñar lo mismo en cada pintada.
let ensenado: string | null = null

/**
 * Enseña el aviso, o lo pone al día si ya está. Con `otraVez`, aunque diga lo mismo: al volver
 * a la app puede que se quitara deslizándolo.
 */
export async function ensenarAvisoDeSesion(aviso: AvisoDeSesion, otraVez = false) {
  const clave = JSON.stringify(aviso)
  if (clave === ensenado && !otraVez) return
  ensenado = clave
  try {
    await prepararCanalDeSesion()
    await Notifications.scheduleNotificationAsync({
      identifier: ID_AVISO_DE_SESION,
      content: {
        title: aviso.titulo,
        body: aviso.cuerpo,
        sticky: true,
        autoDismiss: false,
        data: { sesionId: aviso.sesionId, fecha: aviso.fecha },
      },
      trigger: { channelId: CANAL },
    })
  } catch {
    // Sin permiso o con Android en contra no sale; la sesión sigue igual. La próxima vez se
    // vuelve a intentar.
    ensenado = null
  }
}

/** Quita el aviso, si está. */
export async function quitarAvisoDeSesion() {
  ensenado = null
  try {
    await Notifications.dismissNotificationAsync(ID_AVISO_DE_SESION)
  } catch {
    // No había ninguno.
  }
}

/** Lo que dice el aviso que está en la cortina (de qué sesión y de qué día), o nulo si no hay. */
export async function avisoDeSesionEnsenado(): Promise<{ sesionId: number; fecha: string } | null> {
  try {
    const avisos = await Notifications.getPresentedNotificationsAsync()
    const suyo = avisos.find((aviso) => aviso.request.identifier === ID_AVISO_DE_SESION)
    const datos = suyo?.request.content.data as { sesionId?: number; fecha?: string } | undefined
    if (typeof datos?.sesionId !== 'number' || typeof datos.fecha !== 'string') return null
    return { sesionId: datos.sesionId, fecha: datos.fecha }
  } catch {
    return null
  }
}

/** Quita el aviso si es el de esta sesión: al borrarla desde el historial. */
export async function quitarAvisoDeSesionSiEs(sesionId: number) {
  const ensenadoAhora = await avisoDeSesionEnsenado()
  if (ensenadoAhora?.sesionId === sesionId) await quitarAvisoDeSesion()
}
