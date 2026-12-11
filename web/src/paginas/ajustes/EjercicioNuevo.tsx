import { useState } from 'react'

import type { TipoRegistro } from '../../api/tipos'
import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import { Icono } from '../../componentes/Icono'
import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import type { Ajustes } from '../../utiles/ajustes'
import { leerNumero } from '../../utiles/numeros'
import { CampoConPasos } from '../sesion/FormularioDeSerie'
import { entero } from './entero'
import { PantallaDeAjustes } from './PantallaDeAjustes'
import { objetivoNuevoEnTexto } from './textos'

// Lo que cabe en cada campo: los mismos límites que la API pone a un ejercicio de rutina.
const MAXIMO_SERIES = 50
const MAXIMO_REPS = 1000
const MAXIMO_SEGUNDOS = 86400

const TIPOS: { tipo: TipoRegistro; nombre: string }[] = [
  { tipo: 'peso_reps', nombre: 'Peso y repeticiones' },
  { tipo: 'corporal', nombre: 'Peso corporal' },
  { tipo: 'tiempo', nombre: 'Tiempo' },
  { tipo: 'cardio', nombre: 'Cardio' },
]

/**
 * Con lo que empieza un ejercicio nuevo de una rutina según cómo se apunta, con los
 * mismos campos del formulario del ejercicio: series y reps mínimas y máximas, o series
 * y duración mínima y máxima. Se guarda cuando todo vale; si no, avisa y se queda lo de
 * antes.
 */
function CamposDeObjetivo({ ajustes, tipo }: { ajustes: Ajustes; tipo: TipoRegistro }) {
  const guardado = ajustes.objetivoNuevo[tipo]
  const porDuracion = tipo === 'tiempo' || tipo === 'cardio'
  const maximo = porDuracion ? MAXIMO_SEGUNDOS : MAXIMO_REPS
  const [textos, setTextos] = useState({
    series: String(guardado.series),
    min: String(guardado.min),
    max: String(guardado.max),
  })
  const series = leerNumero(textos.series)
  const min = leerNumero(textos.min)
  const max = leerNumero(textos.max)
  let fallo: string | null = null
  if (!entero(series, MAXIMO_SERIES)) {
    fallo = `Las series, un número entero del 1 al ${MAXIMO_SERIES}.`
  } else if (!entero(min, maximo) || !entero(max, maximo)) {
    fallo = porDuracion
      ? 'La duración, de 1 segundo a 24 horas.'
      : 'Las reps, números enteros mayores que 0.'
  } else if (max < min) {
    fallo = porDuracion
      ? 'La duración máxima no puede ser menos que la mínima.'
      : 'Las reps máximas no pueden ser menos que las mínimas.'
  }

  function cambiar(cambios: Partial<typeof textos>) {
    const nuevos = { ...textos, ...cambios }
    setTextos(nuevos)
    const s = leerNumero(nuevos.series)
    const n = leerNumero(nuevos.min)
    const x = leerNumero(nuevos.max)
    if (entero(s, MAXIMO_SERIES) && entero(n, maximo) && entero(x, maximo) && x >= n) {
      cambiarAjustes({
        objetivoNuevo: { ...ajustes.objetivoNuevo, [tipo]: { series: s, min: n, max: x } },
      })
    }
  }

  return (
    <div className="ajustes-objetivo">
      <CampoConPasos
        etiqueta="Series objetivo"
        valor={textos.series}
        cambiar={(valor) => cambiar({ series: valor })}
        paso={1}
        minimo={1}
      />
      {porDuracion ? (
        <>
          <CampoDeDuracion
            etiqueta="Duración mínima"
            segundos={min ?? 0}
            cambiar={(segundos) => cambiar({ min: String(segundos) })}
            paso={ajustes.pasoTiempo}
          />
          <CampoDeDuracion
            etiqueta="Duración máxima"
            segundos={max ?? 0}
            cambiar={(segundos) => cambiar({ max: String(segundos) })}
            paso={ajustes.pasoTiempo}
          />
        </>
      ) : (
        <div className="ajustes-reps">
          <CampoConPasos
            etiqueta="Reps mínimas"
            valor={textos.min}
            cambiar={(valor) => cambiar({ min: valor })}
            paso={1}
            minimo={1}
          />
          <CampoConPasos
            etiqueta="Reps máximas"
            valor={textos.max}
            cambiar={(valor) => cambiar({ max: valor })}
            paso={1}
            minimo={1}
          />
        </div>
      )}
      {fallo && <p className="fallo">{fallo}</p>}
    </div>
  )
}

/**
 * Ajustes, «Ejercicio nuevo en una rutina»: una fila por tipo con su objetivo; al tocarla se
 * abren sus campos, de una en una (los cuatro a la vez eran una pantalla muy larga).
 */
export function EjercicioNuevo() {
  const ajustes = useAjustes()
  const [abierto, setAbierto] = useState<TipoRegistro | null>(null)

  return (
    <PantallaDeAjustes titulo="Ejercicio nuevo en una rutina">
      <p className="ajustes-ayuda">
        Con lo que empieza cada ejercicio que añadas a una rutina. Luego lo puedes cambiar en cada
        uno.
      </p>
      <ul className="ajustes-lista">
        {TIPOS.map(({ tipo, nombre }) => (
          <li key={tipo}>
            <button
              type="button"
              className="ajustes-fila"
              aria-expanded={abierto === tipo}
              onClick={() => setAbierto(abierto === tipo ? null : tipo)}
            >
              <span className="ajustes-fila-texto">
                <strong>{nombre}</strong>
                <span className="num">
                  {objetivoNuevoEnTexto(tipo, ajustes.objetivoNuevo[tipo])}
                </span>
              </span>
              <Icono nombre={abierto === tipo ? 'arriba' : 'abajo'} pequeno />
            </button>
            {abierto === tipo && <CamposDeObjetivo ajustes={ajustes} tipo={tipo} />}
          </li>
        ))}
      </ul>
    </PantallaDeAjustes>
  )
}
