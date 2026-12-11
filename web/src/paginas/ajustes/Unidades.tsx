import { useState } from 'react'

import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import type { Ajustes } from '../../utiles/ajustes'
import { aKilos, enUnidad, leerNumero, numeroLegible, pesoLegible } from '../../utiles/numeros'
import { CampoConPasos } from '../sesion/FormularioDeSerie'
import { entero } from './entero'
import { PantallaDeAjustes } from './PantallaDeAjustes'
import { SelectorDeAjuste } from './SelectorDeAjuste'

// El peso corporal que vale, en kg.
const MINIMO_PESO_CORPORAL = 20
const MAXIMO_PESO_CORPORAL = 400

/**
 * El paso de los botones − / + del peso. Se guarda al escribir un número que vale; con
 * uno que no, avisa y se queda el de antes. Al salir del campo vuelve a enseñar el
 * guardado, para que no se quede a la vista algo que no vale.
 */
function CampoDePaso({ ajustes }: { ajustes: Ajustes }) {
  const [texto, setTexto] = useState(numeroLegible(ajustes.pasoPeso))
  const valor = leerNumero(texto)
  const vale = valor !== null && valor > 0 && valor <= 100

  return (
    <div className="ajustes-paso">
      <label>
        <span>Suben o bajan</span>
        <input
          className="campo-texto num"
          type="text"
          inputMode="decimal"
          value={texto}
          aria-invalid={!vale}
          onChange={(evento) => {
            setTexto(evento.target.value)
            const nuevo = leerNumero(evento.target.value)
            if (nuevo !== null && nuevo > 0 && nuevo <= 100) cambiarAjustes({ pasoPeso: nuevo })
          }}
          onFocus={(evento) => evento.target.select()}
          onBlur={() => setTexto(numeroLegible(ajustes.pasoPeso))}
        />
        <span>{ajustes.unidad} cada vez.</span>
      </label>
      {!vale && <p className="fallo">Pon un número mayor que 0 (hasta 100).</p>}
    </div>
  )
}

/**
 * El paso de los botones − / + de los segundos de una duración: un número entero de
 * segundos, de 1 a 59. Se guarda al escribir uno que vale.
 */
function CampoDePasoDelTiempo({ ajustes }: { ajustes: Ajustes }) {
  const [texto, setTexto] = useState(String(ajustes.pasoTiempo))
  const vale = entero(leerNumero(texto), 59)

  return (
    <div className="ajustes-paso">
      <label>
        <span>Suben o bajan</span>
        <input
          className="campo-texto num"
          type="text"
          inputMode="numeric"
          value={texto}
          aria-invalid={!vale}
          onChange={(evento) => {
            setTexto(evento.target.value)
            const nuevo = leerNumero(evento.target.value)
            if (entero(nuevo, 59)) cambiarAjustes({ pasoTiempo: nuevo })
          }}
          onFocus={(evento) => evento.target.select()}
          onBlur={() => setTexto(String(ajustes.pasoTiempo))}
        />
        <span>segundos cada vez.</span>
      </label>
      {!vale && <p className="fallo">Pon un número entero de segundos, del 1 al 59.</p>}
    </div>
  )
}

/**
 * Cuánto pesa la persona: con él arranca cada serie de los ejercicios de peso corporal.
 * Vacío vale (no se sabe): las series arrancan sin él. Se guarda al escribir un peso que
 * vale, de 20 a 400 kg o su equivalente en la unidad elegida.
 */
function CampoDePesoCorporal({ ajustes }: { ajustes: Ajustes }) {
  const [texto, setTexto] = useState(
    ajustes.pesoCorporal === null ? '' : pesoLegible(ajustes.pesoCorporal),
  )
  const valor = leerNumero(texto)
  const minimo = Math.ceil(enUnidad(MINIMO_PESO_CORPORAL))
  const maximo = Math.floor(enUnidad(MAXIMO_PESO_CORPORAL))
  const vale = texto.trim() === '' || (valor !== null && valor >= minimo && valor <= maximo)

  function cambiar(nuevoTexto: string) {
    setTexto(nuevoTexto)
    const nuevo = leerNumero(nuevoTexto)
    if (nuevoTexto.trim() === '') cambiarAjustes({ pesoCorporal: null })
    else if (nuevo !== null && nuevo >= minimo && nuevo <= maximo) {
      cambiarAjustes({ pesoCorporal: aKilos(nuevo) })
    }
  }

  return (
    <>
      <CampoConPasos
        etiqueta={`Peso corporal (${ajustes.unidad})`}
        valor={texto}
        cambiar={cambiar}
        paso={ajustes.pasoPeso}
        minimo={minimo}
        decimales
      />
      {!vale && (
        <p className="fallo">
          Pon un peso de {minimo} a {maximo} {ajustes.unidad}.
        </p>
      )}
    </>
  )
}

/** Ajustes, «Unidades y medidas»: en qué se apunta y de cuánto en cuánto suben los botones. */
export function Unidades() {
  const ajustes = useAjustes()

  return (
    <PantallaDeAjustes titulo="Unidades y medidas">
      <div className="ajustes-tarjeta">
        <h2>Unidad de peso</h2>
        <SelectorDeAjuste
          etiqueta="Unidad de peso"
          opciones={[
            { clave: 'kg', texto: 'Kilos (kg)' },
            { clave: 'lb', texto: 'Libras (lb)' },
          ]}
          valor={ajustes.unidad}
          alCambiar={(unidad) => cambiarAjustes({ unidad })}
        />
      </div>
      <div className="ajustes-tarjeta">
        <h2>Unidad de distancia</h2>
        <SelectorDeAjuste
          etiqueta="Unidad de distancia"
          opciones={[
            { clave: 'km', texto: 'Kilómetros (km)' },
            { clave: 'mi', texto: 'Millas (mi)' },
          ]}
          valor={ajustes.distancia}
          alCambiar={(distancia) => cambiarAjustes({ distancia })}
        />
      </div>
      <div className="ajustes-tarjeta">
        <h2>Peso corporal</h2>
        <p>
          Se apunta con cada serie de los ejercicios de peso corporal (dominadas, fondos…), y ahí lo
          puedes cambiar. Cambiarlo aquí no cambia las series que ya tienes apuntadas.
        </p>
        <CampoDePesoCorporal key={ajustes.unidad} ajustes={ajustes} />
      </div>
      <div className="ajustes-tarjeta">
        <h2>Botones − y + del peso</h2>
        <CampoDePaso key={ajustes.unidad} ajustes={ajustes} />
      </div>
      <div className="ajustes-tarjeta">
        <h2>Botones − y + del tiempo</h2>
        <CampoDePasoDelTiempo ajustes={ajustes} />
      </div>
    </PantallaDeAjustes>
  )
}
