// Evita que Android vuelva a crear la pantalla de la app cuando cambia el tamaño de letra o el de
// pantalla, el idioma, la negrita o la red con la app abierta.
//
// Al volver a crearla, la app se vuelve a montar sobre la anterior y expo-router se queda sin
// navegación: el siguiente botón que abre una pantalla la cerraba («The imperative router is
// unavailable before the first render has finished»). Además se perdía lo que se estuviera
// escribiendo. Con estos cambios en `configChanges`, React Native los aplica sin recrearla.
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

// Todos los que Android admite y la plantilla no trae. `mcc` y `mnc` cambian con la red del
// teléfono: al viajar, al cambiar de SIM o al recuperar la cobertura.
const CAMBIOS = [
  'fontScale',
  'density',
  'locale',
  'layoutDirection',
  'fontWeightAdjustment',
  'mcc',
  'mnc',
  'navigation',
  'touchscreen',
  'colorMode',
  'grammaticalGender',
]

module.exports = function sinRecrear(config) {
  return withAndroidManifest(config, (config) => {
    const actividad = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults)
    const ya = (actividad.$['android:configChanges'] ?? '').split('|').filter(Boolean)
    actividad.$['android:configChanges'] = [...new Set([...ya, ...CAMBIOS])].join('|')
    return config
  })
}
