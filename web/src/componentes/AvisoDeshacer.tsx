import { useEffect, useLayoutEffect, useRef } from 'react'

import { DURACION_DESHACER } from '../utiles/deshacer'
import { Icono } from './Icono'
import './AvisoDeshacer.css'

interface Props {
  /** «Serie 2 borrada». */
  titulo: string
  /** La serie tal cual, para ver de un vistazo si era la que se quería borrar. */
  detalle: string
  /** Cambia con cada serie borrada, para que el tiempo vuelva a empezar. */
  clave: number
  alDeshacer: () => void
  alAcabar: () => void
}

/**
 * El aviso de una serie borrada, al pie de la pantalla, con *Deshacer* durante unos segundos.
 *
 * Hecho como la barra del descanso (decisión del autor: que la app no cambie de diseño en cada
 * sitio): recto, de lado a lado, con la línea verde en su borde de arriba. Aquí la línea es el
 * tiempo que queda para deshacer: empieza llena y se vacía. Va dentro de `.pie-fijo`, encima
 * de la barra del descanso si la hay.
 *
 * Lleva su propio reloj: al acabar llama a `alAcabar`. Una `clave` nueva (otra serie borrada)
 * lo vuelve a empezar, y también la línea, que se pinta de nuevo con la clave.
 */
export function AvisoDeshacer({ titulo, detalle, clave, alDeshacer, alAcabar }: Props) {
  // El último `alAcabar`: quien lo pasa se vuelve a pintar mientras el reloj corre.
  const acabar = useRef(alAcabar)
  useLayoutEffect(() => {
    acabar.current = alAcabar
  })

  useEffect(() => {
    const reloj = setTimeout(() => acabar.current(), DURACION_DESHACER)
    return () => clearTimeout(reloj)
  }, [clave])

  return (
    <div className="aviso-deshacer" role="status">
      <span
        key={clave}
        className="aviso-deshacer-linea"
        style={{ animationDuration: `${DURACION_DESHACER}ms` }}
      />
      <span className="aviso-deshacer-icono">
        <Icono nombre="papelera" pequeno />
      </span>
      <span className="aviso-deshacer-textos">
        <span className="aviso-deshacer-titulo">{titulo}</span>
        <span className="aviso-deshacer-detalle num">{detalle}</span>
      </span>
      <button
        type="button"
        className="aviso-deshacer-boton"
        aria-label={`Deshacer: ${titulo.toLowerCase()}`}
        onClick={alDeshacer}
      >
        Deshacer
      </button>
    </div>
  )
}
