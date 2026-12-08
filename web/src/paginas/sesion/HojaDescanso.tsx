import { useEffect, useState } from 'react'

import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import { Casilla } from '../../componentes/Casilla'
import { Icono } from '../../componentes/Icono'
import { ajustes, cambiarAjustes } from '../../utiles/ajustes'
import {
  cambiarDuracion,
  type Descanso,
  duracionDelDescansoValida,
  duracionElegida,
  fase,
  PASO,
  pausar,
  reanudar,
  reiniciar,
  textoDeLaHoja,
  textoDelTiempo,
} from '../../utiles/descanso'
import { cambiarDescanso, useAhora } from '../../utiles/temporizador'
import '../historial/historial.css'

type Props = {
  descanso: Descanso
  alCerrar: () => void
}

/**
 * La hoja del descanso, al tocar el tiempo de la barra. Pausar, Reanudar y Reiniciar actúan
 * al momento; la duración se cambia con Aplicar (la ✕ o tocar fuera lo descartan). Acabado,
 * Pausar se ve apagado: vuelve a servir si se suma tiempo (decisión del autor).
 */
export function HojaDescanso({ descanso, alCerrar }: Props) {
  const ahora = useAhora(descanso.fin !== null)
  const [segundos, setSegundos] = useState(duracionElegida(descanso))
  const [siempre, setSiempre] = useState(false)
  const estado = fase(descanso, ahora)
  const vale = duracionDelDescansoValida(segundos)

  useEffect(() => {
    function alPulsarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') alCerrar()
    }
    window.addEventListener('keydown', alPulsarTecla)
    return () => window.removeEventListener('keydown', alPulsarTecla)
  }, [alCerrar])

  function aplicar() {
    if (!vale) return
    cambiarDescanso((d) => cambiarDuracion(d, segundos, Date.now()))
    if (siempre) cambiarAjustes({ descanso: { ...ajustes().descanso, duracion: segundos } })
    alCerrar()
  }

  return (
    <div className="hoja-fondo" onClick={alCerrar}>
      <div
        className="hoja hoja-descanso"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hoja-descanso-titulo"
        onClick={(evento) => evento.stopPropagation()}
      >
        <span className="hoja-asa" />
        <div className="hoja-descanso-cabecera">
          <h2 id="hoja-descanso-titulo">Descanso</h2>
          <button type="button" className="boton-icono" aria-label="Cerrar" onClick={alCerrar}>
            <Icono nombre="quitar" pequeno />
          </button>
        </div>
        <div className={`hoja-descanso-tiempo ${estado}`}>
          <span className="num">{textoDelTiempo(descanso, ahora)}</span>
          <span>{textoDeLaHoja(descanso, ahora)}</span>
        </div>
        <div className="botones-en-linea">
          {estado === 'pausa' ? (
            <button
              type="button"
              className="boton"
              onClick={() => cambiarDescanso((d) => reanudar(d, Date.now()))}
            >
              <Icono nombre="reanudar" pequeno />
              Reanudar
            </button>
          ) : (
            <button
              type="button"
              className="boton"
              disabled={estado === 'hecho'}
              onClick={() => cambiarDescanso((d) => pausar(d, Date.now()))}
            >
              <Icono nombre="pausa" pequeno />
              Pausar
            </button>
          )}
          <button
            type="button"
            className="boton"
            onClick={() => cambiarDescanso((d) => reiniciar(d, Date.now()))}
          >
            <Icono nombre="reiniciar" pequeno />
            Reiniciar
          </button>
        </div>
        <hr className="hoja-descanso-raya" />
        <div className="campo">
          <span className="hoja-descanso-rotulo">Duración de este descanso</span>
          <CampoDeDuracion
            etiqueta="Duración de este descanso"
            segundos={segundos}
            cambiar={setSegundos}
            paso={PASO}
            sinTitulo
          />
          {!vale && <p className="fallo">Pon un descanso de 15 segundos a 30 minutos.</p>}
        </div>
        <Casilla
          titulo="Usar siempre esta duración"
          ayuda="Para todos los descansos, también en Ajustes"
          marcada={siempre}
          alCambiar={() => setSiempre(!siempre)}
        />
        <button type="button" className="boton boton-principal" disabled={!vale} onClick={aplicar}>
          Aplicar
        </button>
      </div>
    </div>
  )
}
