import { Icono } from './Icono'
import './Casilla.css'

type Props = {
  titulo: string
  // La línea de debajo: qué pasa al marcarla.
  ayuda?: string
  marcada: boolean
  alCambiar: () => void
}

/**
 * Una casilla para marcar con su texto al lado («Usar siempre esta duración»). Toda la fila
 * es el control, para acertar con el dedo.
 */
export function Casilla({ titulo, ayuda, marcada, alCambiar }: Props) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcada}
      className="casilla"
      onClick={alCambiar}
    >
      <span className={marcada ? 'casilla-caja marcada' : 'casilla-caja'}>
        {marcada && <Icono nombre="hecho" pequeno />}
      </span>
      <span className="casilla-texto">
        <span>{titulo}</span>
        {ayuda && <span className="casilla-ayuda">{ayuda}</span>}
      </span>
    </button>
  )
}
