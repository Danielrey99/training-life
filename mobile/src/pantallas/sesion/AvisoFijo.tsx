/**
 * Mantiene al día el aviso fijo de la sesión en curso mientras la sesión se ve: lo enseña al
 * entrar y lo cambia cuando cambian las cifras o el siguiente ejercicio. No pinta nada.
 *
 * Al salir de la sesión el aviso se queda (es para volver a ella). Lo quitan terminarla,
 * cancelarla o borrarla, apagar el ajuste y `VigilanteDeSesion` cuando deja de valer.
 */
import { useEffect } from 'react'
import { AppState } from 'react-native'

import { ensenarAvisoDeSesion } from '../../plataforma/avisoDeSesion'
import type { AvisoDeSesion } from '../../reglasDePantalla/avisoDeSesion'

export function AvisoFijo({ aviso }: { aviso: AvisoDeSesion }) {
  const { sesionId, fecha, titulo, cuerpo } = aviso

  useEffect(() => {
    const ahora = { sesionId, fecha, titulo, cuerpo }
    void ensenarAvisoDeSesion(ahora)
    // Al volver a la app, otra vez aunque no haya cambiado: pudo quitarse deslizándolo.
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void ensenarAvisoDeSesion(ahora, true)
    })
    return () => suscripcion.remove()
  }, [sesionId, fecha, titulo, cuerpo])

  return null
}
