/**
 * Mientras está montado, la pantalla no se apaga sola. La sesión de hoy lo pinta si está
 * encendido en Ajustes. No pinta nada. Puerto de `web/src/componentes/PantallaEncendida.tsx`:
 * aquí lo hace `expo-keep-awake`, que en Android funciona siempre, así que Ajustes no tiene
 * que comprobar nada antes de ofrecerlo.
 */
import { useKeepAwake } from 'expo-keep-awake'

export function PantallaEncendida() {
  // Sin avisos al soltarlo: si Android ya cerró la pantalla, no hay nada que soltar.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true })
  return null
}
