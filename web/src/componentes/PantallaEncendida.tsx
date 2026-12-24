import { useEffect } from 'react'

import { puedeMantenerLaPantalla } from '../utiles/pantalla'

/**
 * Mientras está montado, la pantalla no se apaga sola. La sesión de hoy lo pinta si está
 * encendido en Ajustes. No pinta nada.
 */
export function PantallaEncendida() {
  useEffect(() => {
    if (!puedeMantenerLaPantalla) return
    let vigente = true
    let bloqueo: WakeLockSentinel | null = null

    async function pedir() {
      // Solo se concede con la página a la vista.
      if (document.visibilityState !== 'visible') return
      try {
        const nuevo = await navigator.wakeLock.request('screen')
        // Si la pantalla se cerró mientras se pedía, se suelta en el acto.
        if (vigente) bloqueo = nuevo
        else void nuevo.release()
      } catch {
        // Lo niega (batería baja, permisos): la pantalla se apaga como siempre.
      }
    }

    // El navegador lo suelta solo al cambiar de pestaña o minimizar: al volver, se pide otra vez.
    const alVolver = () => {
      if (bloqueo === null || bloqueo.released) void pedir()
    }

    void pedir()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      vigente = false
      document.removeEventListener('visibilitychange', alVolver)
      void bloqueo?.release()
    }
  }, [])

  return null
}
