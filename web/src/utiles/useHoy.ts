import { useEffect, useState } from 'react'

import { hoy } from './fechas'

/**
 * El día de hoy, al día: si la pantalla se queda abierta de un día para otro, al volver a la
 * página vuelve a pintarse con el nuevo. Para las pantallas que no son Hoy, que ya se relee.
 */
export function useHoy(): string {
  const [dia, setDia] = useState(hoy)
  useEffect(() => {
    function alVolver() {
      if (document.visibilityState === 'visible') setDia(hoy())
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [])
  return dia
}
