/**
 * El aviso fijo de la sesión en curso, desde fuera de la sesión: tocarlo la abre, y al abrir la
 * app o volver a ella se quita el que ya no vale. Lo enseña y lo pone al día la propia sesión
 * (`pantallas/sesion/Sesion.tsx`), que es donde cambian las cifras.
 *
 * Un aviso de Android se queda en la cortina aunque la app se cierre, así que aquí se mira si
 * su sesión sigue siendo la de hoy y sin terminar (pasada la medianoche, terminada en el día del
 * historial o borrada), si el ajuste sigue encendido y si Android sigue dando permiso. Si se
 * quitó el permiso, se apaga el ajuste, como con el aviso del descanso.
 */
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { AppState } from 'react-native'

import {
  avisoDeSesionEnsenado,
  ID_AVISO_DE_SESION,
  quitarAvisoDeSesion,
} from '../plataforma/avisoDeSesion'
import { api, ErrorDeApi } from '../plataforma/api'
import { tienePermisoDeAvisos } from '../plataforma/descanso'
import { sigueValiendo } from '../reglasDePantalla/avisoDeSesion'
import { ajustes, cambiarAjustes } from '../utiles/ajustes'
import { hoy } from '../utiles/fechas'

/** La sesión con ese id, o nula si ya no existe. */
async function leerSesion(id: number) {
  try {
    return await api.entrenamiento(id)
  } catch (fallo) {
    if (fallo instanceof ErrorDeApi && fallo.estado === 404) return null
    throw fallo
  }
}

async function repasarElAviso() {
  if (!ajustes().avisoDeSesion) return void (await quitarAvisoDeSesion())
  if (!(await tienePermisoDeAvisos())) {
    cambiarAjustes({ avisoDeSesion: false })
    return void (await quitarAvisoDeSesion())
  }
  const ensenado = await avisoDeSesionEnsenado()
  if (!ensenado) return
  const sesion = await leerSesion(ensenado.sesionId)
  if (!sigueValiendo(ensenado.fecha, sesion, hoy())) await quitarAvisoDeSesion()
}

export function VigilanteDeSesion() {
  const tocado = Notifications.useLastNotificationResponse()

  // Tocar el aviso abre su sesión, esté donde esté la persona (también con la app cerrada:
  // entonces llega aquí al arrancar).
  useEffect(() => {
    if (!tocado || tocado.notification.request.identifier !== ID_AVISO_DE_SESION) return
    const datos = tocado.notification.request.content.data as { sesionId?: number } | undefined
    // Una vez atendido se olvida, para que volver a montar esto no vuelva a abrirla.
    void Notifications.clearLastNotificationResponseAsync()
    if (typeof datos?.sesionId !== 'number') return
    router.navigate(
      { pathname: '/sesion/[id]', params: { id: String(datos.sesionId) } },
      { withAnchor: true },
    )
  }, [tocado])

  useEffect(() => {
    function alEstarDelante() {
      // Si algo falla al mirarlo, el aviso se queda: lo peor es verlo de más un rato.
      repasarElAviso().catch(() => {})
    }
    alEstarDelante()
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') alEstarDelante()
    })
    // Y a medianoche, por si la app sigue delante: la sesión deja de ser la de hoy.
    let reloj: ReturnType<typeof setTimeout>
    function esperarALaMedianoche() {
      const manana = new Date()
      manana.setHours(24, 0, 1, 0)
      reloj = setTimeout(() => {
        alEstarDelante()
        esperarALaMedianoche()
      }, manana.getTime() - Date.now())
    }
    esperarALaMedianoche()
    return () => {
      suscripcion.remove()
      clearTimeout(reloj)
    }
  }, [])

  return null
}
