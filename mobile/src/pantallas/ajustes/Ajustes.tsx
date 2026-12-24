/**
 * El menú de Ajustes: un apartado por fila, con lo que está puesto debajo de su nombre, y
 * cada uno en su pantalla (todos juntos eran una pantalla larguísima; decisión del autor).
 * Los ajustes se guardan en el teléfono y se aplican al momento, sin botón de guardar. Puerto
 * de `web/src/paginas/ajustes/Ajustes.tsx`, con la versión de la app al final.
 */
import Constants from 'expo-constants'
import { type Href, Link, router } from 'expo-router'
import { StyleSheet } from 'react-native'

import { resumenDeAjustes } from '../../reglasDePantalla/ajustes'
import { useColores } from '../../tema'
import { useAjustes } from '../../utiles/ajustes'
import { Fila, Lista, PantallaDeAjustes } from './piezas'

export function Ajustes() {
  const c = useColores()
  const ajustes = useAjustes()
  const { unidades, sesion, unoRM, apariencia } = resumenDeAjustes(ajustes)
  const grupos: { ruta: Href; nombre: string; detalle: string }[][] = [
    [
      { ruta: '/ajustes/unidades', nombre: 'Unidades y medidas', detalle: unidades },
      {
        ruta: '/ajustes/ejercicio-nuevo',
        nombre: 'Ejercicio nuevo en una rutina',
        detalle: 'Las series, repeticiones y duración con las que empieza',
      },
      { ruta: '/ajustes/durante-la-sesion', nombre: 'Durante la sesión', detalle: sesion },
      { ruta: '/ajustes/1rm', nombre: '1RM estimado', detalle: unoRM },
    ],
    [{ ruta: '/ajustes/apariencia', nombre: 'Apariencia', detalle: apariencia }],
    [{ ruta: '/ajustes/datos', nombre: 'Tus datos', detalle: 'Exportar, importar y borrar' }],
  ]

  return (
    <PantallaDeAjustes titulo="Ajustes">
      {grupos.map((filas, grupo) => (
        <Lista key={grupo}>
          {filas.map(({ ruta, nombre, detalle }, i) => (
            <Fila
              key={nombre}
              nombre={nombre}
              detalle={detalle}
              primera={i === 0}
              // `navigate` y no `push`: dos toques seguidos no abren la pantalla dos veces.
              alPulsar={() => router.navigate(ruta)}
            />
          ))}
        </Lista>
      ))}

      {/* Tocar la versión lleva a la comprobación de la base del teléfono (oculta a
          propósito: es para diagnosticar, no para el día a día). */}
      <Link href="/autocomprobacion" style={[estilos.version, { color: c.textoTenue }]}>
        Versión {Constants.expoConfig?.version}
      </Link>
    </PantallaDeAjustes>
  )
}

const estilos = StyleSheet.create({
  version: { fontSize: 13, textAlign: 'center', padding: 12 },
})
