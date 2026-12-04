import { useEffect } from 'react'

import { type Ajustes, useAjustes } from '../utiles/ajustes'
import { hayQueAvisar, marcarAvisado } from '../utiles/descanso'
import { cambiarDescanso, descanso, useDescanso } from '../utiles/temporizador'

/** Vibra y suena según los ajustes. Si el navegador no deja, no pasa nada: queda el verde. */
function avisarFinDelDescanso({ vibrar, sonar }: Ajustes['descanso']) {
  if (vibrar) navigator.vibrate?.([400, 200, 400, 200, 400])
  if (sonar) {
    // El navegador puede negarse a sonar (sin haber tocado la página antes, por ejemplo).
    new Audio('/descanso.wav').play().catch(() => {})
  }
}

/**
 * Avisa cuando acaba el descanso, esté donde esté la persona dentro de la app (la barra
 * solo sale en la sesión). Sin pintar nada: espera hasta la hora de fin y, si toca, vibra o
 * suena y lo da por avisado. Al volver a la pestaña mira si se acabó mientras tanto; si fue
 * hace rato, lo da por avisado sin sonar.
 */
export function VigilanteDeDescanso() {
  const { descanso: ajustesDelDescanso } = useAjustes()
  const enCurso = useDescanso()

  useEffect(() => {
    if (!ajustesDelDescanso.activo || !enCurso || enCurso.fin === null || enCurso.avisado) return

    function comprobar() {
      const d = descanso()
      if (!d || d.fin === null || d.avisado || Date.now() < d.fin) return
      if (hayQueAvisar(d, Date.now())) avisarFinDelDescanso(ajustesDelDescanso)
      cambiarDescanso(marcarAvisado)
    }

    comprobar()
    // Un poco después de la hora: un reloj que salta antes de tiempo no volvería a mirar.
    const espera = setTimeout(comprobar, Math.max(0, enCurso.fin - Date.now()) + 50)
    document.addEventListener('visibilitychange', comprobar)
    return () => {
      clearTimeout(espera)
      document.removeEventListener('visibilitychange', comprobar)
    }
  }, [ajustesDelDescanso, enCurso])

  return null
}
