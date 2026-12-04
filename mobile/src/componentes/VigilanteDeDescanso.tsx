/**
 * Avisa cuando acaba el descanso, esté donde esté la persona dentro de la app (la barra solo
 * sale en la sesión). Puerto de `web/src/componentes/VigilanteDeDescanso.tsx`, con dos cosas
 * más del móvil: tiene programado el aviso de Android para cuando la app no está delante, y al
 * volver a la app mira si se quitó el permiso de los avisos (entonces apaga solo el aviso).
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

    function comprobar() {
      const d = descanso()
      if (!d || d.fin === null || d.avisado || Date.now() < d.fin) return
      if (AppState.currentState === 'active' && hayQueAvisar(d, Date.now())) {
        void avisarAhora(ajustesDelDescanso)
      }
      cambiarDescanso(marcarAvisado)
    }

    comprobar()
    // Un poco después de la hora: un reloj que salta antes de tiempo no volvería a mirar.
    const espera = setTimeout(comprobar, Math.max(0, enCurso.fin - Date.now()) + 50)
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') comprobar()
    })
    return () => {
      clearTimeout(espera)
      suscripcion.remove()
    }
  }, [ajustesDelDescanso, enCurso])

  // Al volver a la app: el aviso que llegó ya no hace falta, y si se quitó el permiso de los
  // avisos desde Android, se apaga el aviso (el temporizador sigue).
  useEffect(() => {
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') return
      void quitarAvisoMostrado()
      const { descanso: actuales } = ajustes()
      if (!actuales.activo || !actuales.aviso) return
      void tienePermisoDeAvisos().then((permiso) => {
        if (!permiso) cambiarAjustes({ descanso: { ...ajustes().descanso, aviso: false } })
      })
    })
    return () => suscripcion.remove()
  }, [])

  return null
}
