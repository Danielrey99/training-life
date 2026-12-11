import { useState } from 'react'

import { Icono } from '../../componentes/Icono'
import { cambiarAjustes, POR_DEFECTO, useAjustes } from '../../utiles/ajustes'
import { colorDelDia } from '../../utiles/colores'
import { nombreDelDiaSemana } from '../programas/textos'
import { HojaDeColor } from './HojaDeColor'
import { PantallaDeAjustes } from './PantallaDeAjustes'
import { SelectorDeAjuste } from './SelectorDeAjuste'

/** Ajustes, «Apariencia»: el tema y el color de cada día. */
export function Apariencia() {
  const ajustes = useAjustes()
  const [diaAbierto, setDiaAbierto] = useState<number | null>(null)
  const coloresPropios = Object.keys(ajustes.colores).length > 0

  function elegirColor(dia: number, eleccion: string | null) {
    const colores = { ...ajustes.colores }
    if (eleccion === null) delete colores[dia]
    else colores[dia] = eleccion
    cambiarAjustes({ colores })
    setDiaAbierto(null)
  }

  return (
    <PantallaDeAjustes titulo="Apariencia">
      <div className="ajustes-tarjeta">
        <h2>Tema</h2>
        <SelectorDeAjuste
          etiqueta="Tema"
          opciones={[
            { clave: 'oscuro', texto: 'Oscuro' },
            { clave: 'claro', texto: 'Claro' },
            { clave: 'sistema', texto: 'Automático' },
          ]}
          valor={ajustes.tema}
          alCambiar={(tema) => cambiarAjustes({ tema })}
        />
        <p className="ajustes-centrado">Automático usa el mismo que tu dispositivo.</p>
      </div>
      <div className="ajustes-tarjeta">
        <h2>Colores de los días</h2>
        <p>Cada día de la semana tiene su color en el calendario y en las rutinas.</p>
        <ul className="ajustes-dias">
          {[1, 2, 3, 4, 5, 6, 7].map((dia) => (
            <li key={dia}>
              <button type="button" onClick={() => setDiaAbierto(dia)}>
                <span className="color-muestra" style={{ background: colorDelDia(dia) }} />
                {nombreDelDiaSemana(dia)}
                <Icono nombre="abrir" pequeno />
              </button>
            </li>
          ))}
        </ul>
        {coloresPropios && (
          <button
            type="button"
            className="boton boton-texto"
            onClick={() => cambiarAjustes({ colores: POR_DEFECTO.colores })}
          >
            Volver a los colores de la app
          </button>
        )}
      </div>

      {diaAbierto !== null && (
        <HojaDeColor
          diaSemana={diaAbierto}
          alElegir={(eleccion) => elegirColor(diaAbierto, eleccion)}
          alCerrar={() => setDiaAbierto(null)}
        />
      )}
    </PantallaDeAjustes>
  )
}
