import type { ReactNode } from 'react'

import { Icono } from '../../componentes/Icono'
import { useVolver } from '../../utiles/volver'
import '../sesion/sesion.css'
import './ajustes.css'

/**
 * El marco de Ajustes y de cada uno de sus apartados: la flecha y el título. Un apartado
 * abierto directamente vuelve al menú; el menú, a Hoy.
 */
export function PantallaDeAjustes({
  titulo,
  padre = '/ajustes',
  children,
}: {
  titulo: string
  padre?: string
  children: ReactNode
}) {
  const volver = useVolver()

  return (
    <div className="ajustes">
      <header className="sesion-cabecera">
        <button
          type="button"
          className="boton-icono"
          aria-label="Volver"
          onClick={() => volver(padre)}
        >
          <Icono nombre="volver" />
        </button>
        <div className="sesion-titulo">
          <h1>{titulo}</h1>
        </div>
        <span className="ajustes-hueco" />
      </header>
      {children}
    </div>
  )
}
