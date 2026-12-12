import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { textoDelFallo } from '../api/cliente'
import './Dialogo.css'

type Comunes = {
  titulo: string
  // Qué pasará, si no se ve ya en la pregunta. Sin él, solo la pregunta y los botones.
  // Varios párrafos, separados por una línea en blanco (siempre a la izquierda).
  cuerpo?: string
  alCancelar: () => void
}

type Props = Comunes &
  (
    | {
        // El botón dice lo que hace ("Borrar", "Terminar"), nunca "Sí".
        confirmar: string
        cancelar?: string
        // En rojo lo que no se puede deshacer; en verde lo demás.
        peligro?: boolean
        alConfirmar: () => Promise<void>
        // Una segunda forma de seguir (con recuadro, entre las otras dos): los tres botones
        // van apilados. «Activar y quitarlos», junto a «Activar y dejarlos». Con `peligro`,
        // en rojo y sin fondo: «Borrar» bajo «Conservar», en la sesión sin series con nota.
        otra?: { texto: string; alElegir: () => Promise<void>; peligro?: boolean }
        soloAviso?: undefined
      }
    | {
        // Un aviso sin nada que decidir: un solo botón (*Entendido*) que lo cierra.
        soloAviso: string
        confirmar?: undefined
        cancelar?: undefined
        peligro?: undefined
        alConfirmar?: undefined
        otra?: undefined
      }
  )

/**
 * La confirmación que piden los bocetos antes de todo lo que empieza, termina o
 * borra algo: título, qué se pierde y qué no, y los dos botones. También el aviso
 * de lo que no se puede hacer, con un solo botón.
 *
 * Espera a que termine la acción antes de cerrarse, y si falla enseña el motivo
 * dentro del propio diálogo: cerrarlo sin más haría creer que se hizo.
 *
 * Al abrirse, el foco va al botón de confirmar, salvo si es rojo: entonces va a *Cancelar*,
 * para que un Enter sin querer no borre nada (decisión del autor, 12-12-2026).
 */
export function Dialogo({
  titulo,
  cuerpo,
  confirmar,
  cancelar = 'Cancelar',
  peligro = false,
  alConfirmar,
  otra,
  alCancelar,
  soloAviso,
}: Props) {
  const [enCurso, setEnCurso] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  // El texto va centrado bajo el título si cabe en una línea; si ocupa más, se lee
  // mejor a la izquierda, como un párrafo. Se mide antes de pintarlo, porque cuántas
  // líneas ocupa depende del ancho de la pantalla.
  const parrafo = useRef<HTMLParagraphElement>(null)
  const [unaLinea, setUnaLinea] = useState(false)
  const parrafos = cuerpo ? cuerpo.split('\n\n') : []

  useLayoutEffect(() => {
    const elemento = parrafo.current
    if (!elemento) return
    const alto = parseFloat(getComputedStyle(elemento).lineHeight)
    setUnaLinea(elemento.getBoundingClientRect().height < alto * 1.5)
  }, [cuerpo])

  useEffect(() => {
    function alPulsarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape' && !enCurso) alCancelar()
    }
    window.addEventListener('keydown', alPulsarTecla)
    return () => window.removeEventListener('keydown', alPulsarTecla)
  }, [enCurso, alCancelar])

  async function aceptar(accion: (() => Promise<void>) | undefined) {
    setEnCurso(true)
    setFallo(null)
    try {
      await accion?.()
    } catch (error) {
      setFallo(textoDelFallo(error))
      setEnCurso(false)
    }
  }

  return (
    <div className="dialogo-fondo" onClick={() => !enCurso && alCancelar()}>
      <div
        className="dialogo"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialogo-titulo"
        onClick={(evento) => evento.stopPropagation()}
      >
        <h2 id="dialogo-titulo">{titulo}</h2>
        {cuerpo && parrafos.length === 1 && (
          <p ref={parrafo} className={unaLinea ? 'dialogo-cuerpo corto' : 'dialogo-cuerpo'}>
            {cuerpo}
          </p>
        )}
        {parrafos.length > 1 &&
          parrafos.map((texto) => (
            <p key={texto} className="dialogo-cuerpo">
              {texto}
            </p>
          ))}
        {fallo && <p className="dialogo-fallo">{fallo}</p>}
        {soloAviso ? (
          <div className="dialogo-botones solo">
            <button type="button" className="boton boton-principal" onClick={alCancelar} autoFocus>
              {soloAviso}
            </button>
          </div>
        ) : (
          <div className={otra ? 'dialogo-botones apilados' : 'dialogo-botones'}>
            {!otra && (
              <button
                type="button"
                className="boton"
                onClick={alCancelar}
                disabled={enCurso}
                autoFocus={peligro}
              >
                {cancelar}
              </button>
            )}
            <button
              type="button"
              className={peligro ? 'boton boton-peligro' : 'boton boton-principal'}
              onClick={() => void aceptar(alConfirmar)}
              disabled={enCurso}
              autoFocus={!peligro}
            >
              {confirmar}
            </button>
            {otra && (
              <>
                <button
                  type="button"
                  className={otra.peligro ? 'boton boton-texto peligro' : 'boton'}
                  onClick={() => void aceptar(otra.alElegir)}
                  disabled={enCurso}
                >
                  {otra.texto}
                </button>
                <button
                  type="button"
                  className="boton"
                  onClick={alCancelar}
                  disabled={enCurso}
                  autoFocus={peligro}
                >
                  {cancelar}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
