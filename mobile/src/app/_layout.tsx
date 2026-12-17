// Antes que nada: los ajustes se guardan en el `localStorage` que instala expo-sqlite.
import 'expo-sqlite/localStorage/install'

import { Stack, type ErrorBoundaryProps } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'

import { FalloAlPintar } from '../componentes/FalloAlPintar'
import { ArranqueFallido } from '../pantallas/ArranqueFallido'
import { arrancar } from '../plataforma/arranque'
import { laAppYaEstaAbierta, prepararRastroDeFallos } from '../plataforma/rastro'
import { useAjustes } from '../utiles/ajustes'
import { useColores } from '../tema'

// Antes de abrir la base: un fallo al arrancar también deja rastro.
prepararRastroDeFallos()

// La última red: si falla algo que no recoge ninguna pestaña, un aviso y no la app cerrada. Sin
// navegación con la que ir a Entrenar, el botón reintenta.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <FalloAlPintar {...props} enEntrenar />
}

export default function Layout() {
  const c = useColores()
  const { tema } = useAjustes()
  // La base se abre aquí, antes de enseñar nada: si no se puede, en vez de la app sale la
  // pantalla de arranque fallido, y no un «Algo ha fallado» en cada pantalla.
  const [estado, setEstado] = useState(arrancar)
  useEffect(laAppYaEstaAbierta, [])
  return (
    <>
      {/* La hora y los iconos de arriba, oscuros en tema claro y claros en oscuro. */}
      <StatusBar style={tema === 'sistema' ? 'auto' : tema === 'claro' ? 'dark' : 'light'} />
      {estado.tipo === 'fallida' ? (
        <ArranqueFallido estado={estado} alReintentar={() => setEstado(arrancar())} />
      ) : (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.fondo } }} />
      )}
    </>
  )
}
