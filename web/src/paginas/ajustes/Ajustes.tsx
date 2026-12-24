import { Link } from 'react-router-dom'

import { Icono } from '../../componentes/Icono'
import { useAjustes } from '../../utiles/ajustes'
import { PantallaDeAjustes } from './PantallaDeAjustes'
import { resumenDeAjustes } from './textos'

/**
 * El menú de Ajustes: un apartado por fila, con lo que está puesto debajo de su nombre, y
 * cada uno en su pantalla (todos juntos eran una pantalla larguísima; decisión del autor).
 * Los ajustes se guardan en el dispositivo y se aplican al momento, sin botón de guardar.
 */
export function Ajustes() {
  const { unidades, sesion, unoRM, apariencia } = resumenDeAjustes(useAjustes())
  const grupos = [
    [
      { ruta: 'unidades', nombre: 'Unidades y medidas', detalle: unidades },
      {
        ruta: 'ejercicio-nuevo',
        nombre: 'Ejercicio nuevo en una rutina',
        detalle: 'Las series, repeticiones y duración con las que empieza',
      },
      { ruta: 'durante-la-sesion', nombre: 'Durante la sesión', detalle: sesion },
      { ruta: '1rm', nombre: '1RM estimado', detalle: unoRM },
    ],
    [{ ruta: 'apariencia', nombre: 'Apariencia', detalle: apariencia }],
    [{ ruta: 'datos', nombre: 'Tus datos', detalle: 'Exportar, importar y borrar' }],
  ]

  return (
    <PantallaDeAjustes titulo="Ajustes" padre="/">
      {grupos.map((filas) => (
        <ul key={filas[0].ruta} className="ajustes-lista">
          {filas.map(({ ruta, nombre, detalle }) => (
            <li key={ruta}>
              <Link to={`/ajustes/${ruta}`} className="ajustes-fila">
                <span className="ajustes-fila-texto">
                  <strong>{nombre}</strong>
                  <span>{detalle}</span>
                </span>
                <Icono nombre="abrir" pequeno />
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </PantallaDeAjustes>
  )
}
