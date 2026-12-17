import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { hoy } from './fechas'

/**
 * El día de hoy, al día: con la app abierta de un día para otro, al volver a ella (o a la
 * pantalla, que se queda montada) vuelve a pintarse con el nuevo. Para las pantallas que no
 * son Hoy, que ya se relee.
 */
export function useHoy(): string {
  const [dia, setDia] = useState(hoy)
  useFocusEffect(useCallback(() => setDia(hoy()), []))
  useEffect(() => {
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') setDia(hoy())
    })
    return () => suscripcion.remove()
  }, [])
  return dia
}
