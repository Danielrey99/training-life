/**
 * Las cuatro secciones de la app, abajo, al alcance del pulgar. Cada pestaña lleva siempre a
 * su pantalla principal, también al volver a ella desde otra (decisión del autor): por eso
 * `popToTopOnBlur`.
 */
import { router, Tabs, type Href } from 'expo-router'
import { useState } from 'react'
import { Text } from 'react-native'

import { Dialogo } from '../../componentes/Dialogo'
import { FalloAlPintar } from '../../componentes/FalloAlPintar'
import { Icono, type NombreIcono } from '../../componentes/Icono'
import { VigilanteDeDescanso } from '../../componentes/VigilanteDeDescanso'
import { VigilanteDeSesion } from '../../componentes/VigilanteDeSesion'
import { TOPE_LETRA_FIJA, useColores } from '../../tema'
import { avisarSalidaDePestana } from '../../utiles/pestanas'
import { haySinGuardar } from '../../utiles/sinGuardar'

// Si algo falla al pintar la propia barra, un aviso en su lugar y no la app cerrada.
export { FalloAlPintar as ErrorBoundary }

const PESTANAS: { ruta: string; destino: Href; nombre: string; icono: NombreIcono }[] = [
  { ruta: '(entrenar)', destino: '/', nombre: 'Entrenar', icono: 'entrenar' },
  { ruta: 'historial', destino: '/historial', nombre: 'Historial', icono: 'historial' },
  { ruta: 'programas', destino: '/programas', nombre: 'Programas', icono: 'programas' },
  { ruta: 'ejercicios', destino: '/ejercicios', nombre: 'Ejercicios', icono: 'ejercicios' },
]

export default function Pestanas() {
  const c = useColores()
  // La pestaña que se ha tocado con algo sin guardar, mientras se pregunta.
  const [destino, setDestino] = useState<{ href: Href; misma: boolean } | null>(null)
  return (
    <>
      {/* Avisa del fin del descanso en cualquier pantalla. */}
      <VigilanteDeDescanso />
      {/* Tocar el aviso de la sesión en curso la abre; el que ya no vale, se quita. */}
      <VigilanteDeSesion />
      <Tabs
        screenOptions={{
          headerShown: false,
          popToTopOnBlur: true,
          tabBarActiveTintColor: c.acento,
          tabBarInactiveTintColor: c.textoTenue,
          // Sin altura fija: así suma la barra de gestos de Android y no queda debajo de ella.
          tabBarStyle: { backgroundColor: c.superficie, borderTopColor: c.borde },
          sceneStyle: { backgroundColor: c.fondo },
        }}
      >
        {PESTANAS.map(({ ruta, destino: suya, nombre, icono }) => (
          <Tabs.Screen
            key={ruta}
            name={ruta}
            listeners={({ navigation }) => ({
              blur: () => avisarSalidaDePestana(ruta),
              tabPress: (evento) => {
                if (!haySinGuardar()) return
                evento.preventDefault()
                setDestino({ href: suya, misma: navigation.isFocused() })
              },
            })}
            options={{
              title: nombre,
              tabBarIcon: ({ color }) => <Icono nombre={icono} color={color} />,
              // Propia para ponerle el tope de la letra grande: la de la librería solo deja
              // crecer o no crecer, y al 200 % se cortaban las cuatro y pisaban la barra de gestos.
              tabBarLabel: ({ color }) => (
                <Text
                  maxFontSizeMultiplier={TOPE_LETRA_FIJA}
                  numberOfLines={1}
                  style={{ color, fontSize: 12, fontWeight: '600' }}
                >
                  {nombre}
                </Text>
              ),
            }}
          />
        ))}
      </Tabs>
      {destino !== null && (
        <Dialogo
          titulo="¿Descartar los cambios?"
          cuerpo="Lo que has cambiado en esta pantalla no se guardará."
          confirmar="Descartar"
          cancelar="Seguir editando"
          peligro
          alConfirmar={async () => {
            setDestino(null)
            // En la misma pestaña, a su pantalla principal; en otra, se cambia y la que se deja
            // vuelve sola a la suya (`popToTopOnBlur`).
            if (destino.misma) router.dismissTo(destino.href)
            else router.navigate(destino.href)
          }}
          alCancelar={() => setDestino(null)}
        />
      )}
    </>
  )
}
