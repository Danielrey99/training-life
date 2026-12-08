/**
 * Avisa cuando acaba el descanso, esté donde esté la persona dentro de la app (la barra solo
 * sale en la sesión). Puerto de `web/src/componentes/VigilanteDeDescanso.tsx`, con dos cosas
 * más del móvil: tiene programado el aviso de Android para cuando la app no está delante, y al
 * abrir la app o volver a ella mira si se quitó el permiso de los avisos (entonces apaga solo
 * el aviso).
 */
import { useEffect } from 'react'
import { AppState } from 'react-native'

import {
  avisarAhora,
  quitarAvisoMostrado,
  sincronizarAviso,
  tienePermisoDeAvisos,
} from '../plataforma/descanso'
import { avisoAProgramar, canalDelAviso } from '../reglasDePantalla/avisoDelDescanso'
import { hayQueAvisar, marcarAvisado } from '../reglasDePantalla/descanso'
import { ajustes, cambiarAjustes, useAjustes } from '../utiles/ajustes'
import { cambiarDescanso, descanso, useDescanso } from '../utiles/temporizador'

export function VigilanteDeDescanso() {
  const { descanso: ajustesDelDescanso } = useAjustes()
  const enCurso = useDescanso()

  // El aviso de Android, siempre al día: uno nuevo al empezar, ninguno en pausa o al quitarlo.
  useEffect(() => {
    const { vibrar, sonar } = ajustesDelDescanso
    void sincronizarAviso(
      avisoAProgramar(enCurso, ajustesDelDescanso, Date.now()),
      canalDelAviso(vibrar, sonar),
    )
  }, [ajustesDelDescanso, enCurso])

  // Con la app delante, vibra y suena al acabar. Si acabó mientras no estaba delante, ya avisó
  // Android (o fue hace rato): se da por avisado sin sonar.
  useEffect(() => {
    if (!ajustesDelDescanso.activo || !enCurso || enCurso.fin === null || enCurso.avisado) return
    let espera: ReturnType<typeof setTimeout> | undefined

    function comprobar(vieneDeFuera: boolean) {
      const d = descanso()
      if (!d || d.fin === null || d.avisado) return
      if (Date.now() < d.fin) {
        // Aún no (o se atrasó la hora del teléfono): se vuelve a esperar, un poco después de
        // la hora, porque un reloj que salta antes de tiempo no volvería a mirar.
        clearTimeout(espera)
        espera = setTimeout(() => comprobar(false), d.fin - Date.now() + 50)
        return
      }
      // Al volver a la app justo al acabar, el aviso de Android ya ha vibrado y sonado: la app
      // no lo repite. Solo suena ella si ese aviso está apagado.
      const yaAvisoAndroid = vieneDeFuera && ajustes().descanso.aviso
      if (AppState.currentState === 'active' && !yaAvisoAndroid && hayQueAvisar(d, Date.now())) {
        void avisarAhora(ajustesDelDescanso)
      }
      cambiarDescanso(marcarAvisado)
    }

    comprobar(false)
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') comprobar(true)
    })
    return () => {
      clearTimeout(espera)
      suscripcion.remove()
    }
  }, [ajustesDelDescanso, enCurso])

  // Al abrir la app y al volver a ella: el aviso que llegó ya no hace falta, y si se quitó el
  // permiso de los avisos desde Android, se apaga el aviso (el temporizador sigue). Al abrirla
  // también, porque Android cierra la app al quitarle un permiso y no hay «volver».
  useEffect(() => {
    function alEstarDelante() {
      void quitarAvisoMostrado()
      const { descanso: actuales } = ajustes()
      if (!actuales.activo || !actuales.aviso) return
      void tienePermisoDeAvisos().then((permiso) => {
        if (!permiso) cambiarAjustes({ descanso: { ...ajustes().descanso, aviso: false } })
      })
    }

    alEstarDelante()
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') alEstarDelante()
    })
    return () => suscripcion.remove()
  }, [])

  return null
}
