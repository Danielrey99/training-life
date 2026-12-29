/**
 * El temporizador de descanso por dentro de Android: los canales de los avisos, el permiso,
 * el aviso programado para cuando acaba (llega con la pantalla apagada o fuera de la app) y
 * la vibración y el pitido con la app abierta. Lo que no depende de Android está en
 * `reglasDePantalla/avisoDelDescanso.ts`.
 */
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Vibration } from 'react-native'

import type { AvisoDelDescanso } from '../reglasDePantalla/avisoDelDescanso'
import { ID_AVISO_DE_SESION } from './avisoDeSesion'

/** El id del aviso programado: hay uno como mucho, y uno nuevo sustituye al anterior. */
const ID = 'descanso'
const SONIDO = 'descanso.wav'
const VIBRACION = [0, 400, 200, 400, 200, 400]

/**
 * Con la app abierta, el aviso programado no sale: ya avisa la app (vibra, suena y el tiempo
 * se pone verde). Sin esto llegarían dos avisos a la vez. El de la sesión en curso sí va a la
 * cortina, pero sin asomar por arriba ni sonar: está para cuando se sale de la app.
 */
Notifications.setNotificationHandler({
  handleNotification: async (aviso) => {
    const delDescanso = aviso.request.identifier === ID
    const deLaSesion = aviso.request.identifier === ID_AVISO_DE_SESION
    return {
      shouldShowBanner: !delDescanso && !deLaSesion,
      shouldShowList: !delDescanso,
      shouldPlaySound: !delDescanso && !deLaSesion,
      shouldSetBadge: false,
    }
  },
})

/**
 * Los cuatro canales del aviso, uno por cada combinación de vibrar y sonar: Android no deja
 * cambiar el sonido ni la vibración de un canal ya creado. Se crean al activar el
 * temporizador (antes de pedir el permiso, como pide Android 13), no al abrir la app.
 */
export async function prepararCanales() {
  const canales = [
    { id: 'descanso-vibra-suena', nombre: 'Fin del descanso', vibra: true, suena: true },
    { id: 'descanso-vibra', nombre: 'Fin del descanso (solo vibra)', vibra: true, suena: false },
    { id: 'descanso-suena', nombre: 'Fin del descanso (solo suena)', vibra: false, suena: true },
    {
      id: 'descanso-silencio',
      nombre: 'Fin del descanso (en silencio)',
      vibra: false,
      suena: false,
    },
  ]
  for (const canal of canales) {
    await Notifications.setNotificationChannelAsync(canal.id, {
      name: canal.nombre,
      importance: AndroidImportance.HIGH,
      sound: canal.suena ? SONIDO : null,
      enableVibrate: canal.vibra,
      vibrationPattern: canal.vibra ? VIBRACION : null,
    })
  }
}

/** Si Android deja mandar avisos. */
export async function tienePermisoDeAvisos(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted
}

/** Pide el permiso de los avisos (si ya lo tiene, no pregunta). `true` si lo da. */
export async function pedirPermisoDeAvisos(): Promise<boolean> {
  await prepararCanales()
  if (await tienePermisoDeAvisos()) return true
  return (await Notifications.requestPermissionsAsync()).granted
}

// El aviso que hay programado ahora, para no volver a programar el mismo cada vez. Empieza sin
// saberse (`undefined`): la primera vez siempre cancela y quita lo que dejara la app antes de
// cerrarse, también un aviso ya mostrado de un descanso que acabó con la app cerrada.
let programado: string | null | undefined = undefined

/**
 * Deja programado el aviso que toca (o ninguno). Se puede llamar todas las veces que haga
 * falta: si es el mismo que ya hay, no hace nada.
 */
export async function sincronizarAviso(aviso: AvisoDelDescanso | null, canal: string) {
  const clave = aviso && `${aviso.cuando}|${aviso.cuerpo}|${canal}`
  if (clave === programado) return
  programado = clave
  try {
    await Notifications.cancelScheduledNotificationAsync(ID)
    // Uno que ya salió y sigue en la barra de avisos tampoco vale: el descanso es otro. Si no
    // se puede quitar, el nuevo se programa igual.
    await quitarAvisoMostrado()
    if (!aviso || aviso.cuando <= Date.now()) return
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title: 'Descanso hecho', body: aviso.cuerpo },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: aviso.cuando,
        channelId: canal,
      },
    })
  } catch {
    // Sin permiso o con Android en contra, el temporizador sigue en la app; solo falta el aviso.
    // Sin saberse qué quedó programado: la próxima vez se vuelve a intentar todo.
    programado = undefined
  }
}

/** Quita el aviso que ya ha salido, al volver a la app: ahí ya se ve que acabó. */
export async function quitarAvisoMostrado() {
  try {
    await Notifications.dismissNotificationAsync(ID)
  } catch {
    // No había ninguno.
  }
}

let reproductor: ReturnType<typeof createAudioPlayer> | null = null

/**
 * Vibra y suena con la app abierta, según los ajustes. El pitido baja la música un momento
 * en vez de pararla.
 */
export async function avisarAhora({ vibrar, sonar }: { vibrar: boolean; sonar: boolean }) {
  if (vibrar) Vibration.vibrate(VIBRACION)
  if (!sonar) return
  try {
    await setAudioModeAsync({ interruptionMode: 'duckOthers', playsInSilentMode: false })
    reproductor ??= createAudioPlayer(require('../../assets/sonidos/descanso.wav'))
    await reproductor.seekTo(0)
    reproductor.play()
  } catch {
    // Sin sonido no pasa nada: queda la vibración y el verde.
  }
}
