import { useState } from 'react'
import { createPortal } from 'react-dom'

import { Icono } from '../../componentes/Icono'
import {
  type Descanso,
  fase,
  PASO,
  progreso,
  rotuloDeLaBarra,
  sumar,
  textoDelTiempo,
} from '../../utiles/descanso'
import { cambiarDescanso, pararDescanso, useAhora } from '../../utiles/temporizador'
import { HojaDescanso } from './HojaDescanso'

/**
 * La barra del descanso, fija encima de las pestañas en la sesión de hoy: el tiempo que
 * queda con su línea, −15, +15 y la ✕ para quitarlo. Tocar el tiempo abre la hoja con el
 * resto (pausar, reiniciar, cambiar la duración). Acabado, el número se pone verde y sigue
 * contando lo descansado; −15 se ve apagado hasta que +15 vuelve a dar tiempo.
 */
export function BarraDescanso({ descanso }: { descanso: Descanso }) {
  const ahora = useAhora(descanso.fin !== null)
  const [hojaAbierta, setHojaAbierta] = useState(false)
  const estado = fase(descanso, ahora)

  return (
    <>
      <div className={`barra-descanso ${estado}`}>
        <span
          className="barra-descanso-linea"
          style={{ width: `${progreso(descanso, ahora) * 100}%` }}
        />
        <button
          type="button"
          className="barra-descanso-tiempo"
          aria-label="Abrir el descanso"
          onClick={() => setHojaAbierta(true)}
        >
          <span className="barra-descanso-rotulo">{rotuloDeLaBarra(descanso, ahora)}</span>
          <span className="barra-descanso-numero num">
            {textoDelTiempo(descanso, ahora)}
            {estado === 'pausa' && <Icono nombre="pausa" pequeno />}
          </span>
        </button>
        <button
          type="button"
          className="barra-descanso-paso num"
          aria-label="Quitar 15 segundos"
          disabled={estado === 'hecho'}
          onClick={() => cambiarDescanso((d) => sumar(d, -PASO, Date.now()))}
        >
          −15
        </button>
        <button
          type="button"
          className="barra-descanso-paso num"
          aria-label="Sumar 15 segundos"
          onClick={() => cambiarDescanso((d) => sumar(d, PASO, Date.now()))}
        >
          +15
        </button>
        <button
          type="button"
          className="boton-icono"
          aria-label="Quitar el descanso"
          onClick={pararDescanso}
        >
          <Icono nombre="quitar" pequeno />
        </button>
      </div>
      {/* Al `body`: la barra va dentro de `.pie-fijo`, que tiene su propia capa, y la hoja
          quedaría por debajo de las pestañas. */}
      {hojaAbierta &&
        createPortal(
          <HojaDescanso descanso={descanso} alCerrar={() => setHojaAbierta(false)} />,
          document.body,
        )}
    </>
  )
}
