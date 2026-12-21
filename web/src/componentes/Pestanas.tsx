import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { alSalirConElNavegador, haySinGuardar } from '../utiles/sinGuardar'
import { Dialogo } from './Dialogo'
import { Icono, type NombreIcono } from './Icono'

type Pestana = {
  nombre: string
  icono: NombreIcono
  destino: string
  // Rutas que cuentan como esta sección: la sesión en curso y los ajustes (el engranaje
  // de Entrenar) son de Entrenar, y la progresión de un ejercicio, de Historial, aunque
  // su URL no empiece por la de la pestaña (decisión del autor).
  rutas: string[]
}

const PESTANAS: Pestana[] = [
  { nombre: 'Entrenar', icono: 'entrenar', destino: '/', rutas: ['/sesion', '/ajustes'] },
  {
    nombre: 'Historial',
    icono: 'historial',
    destino: '/historial',
    rutas: ['/historial', '/progresion'],
  },
  { nombre: 'Programas', icono: 'programas', destino: '/programas', rutas: ['/programas'] },
  { nombre: 'Ejercicios', icono: 'ejercicios', destino: '/ejercicios', rutas: ['/ejercicios'] },
]

function esActiva(pestana: Pestana, ruta: string) {
  return (
    ruta === pestana.destino ||
    pestana.rutas.some((prefijo) => ruta === prefijo || ruta.startsWith(prefijo + '/'))
  )
}

/**
 * Las cuatro secciones de la app. En el móvil van abajo, al alcance del pulgar;
 * en el PC, en una columna a la izquierda. Es el mismo componente: lo que cambia
 * es el CSS.
 */
export function Pestanas() {
  const { pathname } = useLocation()
  const navegar = useNavigate()
  // Cómo se iba a salir (una pestaña o el atrás del navegador) con algo sin guardar, mientras se
  // pregunta.
  const [salida, setSalida] = useState<{ salir: () => void } | null>(null)
  useEffect(() => {
    alSalirConElNavegador((salir) => setSalida({ salir }))
    return () => alSalirConElNavegador(null)
  }, [])

  return (
    <>
      <nav className="pestanas">
        {PESTANAS.map((pestana) => {
          const activa = esActiva(pestana, pathname)
          return (
            <Link
              key={pestana.destino}
              to={pestana.destino}
              onClick={(evento) => {
                if (!haySinGuardar()) return
                evento.preventDefault()
                setSalida({ salir: () => navegar(pestana.destino) })
              }}
              className={activa ? 'pestana activa' : 'pestana'}
              aria-current={activa ? 'page' : undefined}
            >
              <Icono nombre={pestana.icono} />
              <span>{pestana.nombre}</span>
            </Link>
          )
        })}
      </nav>
      {salida !== null && (
        <Dialogo
          titulo="¿Descartar los cambios?"
          cuerpo="Lo que has cambiado en esta pantalla no se guardará."
          confirmar="Descartar"
          cancelar="Seguir editando"
          peligro
          alConfirmar={async () => {
            setSalida(null)
            salida.salir()
          }}
          alCancelar={() => setSalida(null)}
        />
      )}
    </>
  )
}
