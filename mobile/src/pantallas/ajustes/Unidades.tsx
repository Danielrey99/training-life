/**
 * Ajustes, «Unidades y medidas»: en qué se apunta y de cuánto en cuánto suben los botones.
 * Puerto de `web/src/paginas/ajustes/Unidades.tsx`.
 */
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'

import { CampoConPasos } from '../../componentes/CampoConPasos'
import { Selector } from '../../componentes/Selector'
import {
  MAXIMO_PESO_CORPORAL,
  MINIMO_PESO_CORPORAL,
  pasoDelPesoValido,
  pasoDelTiempoValido,
} from '../../reglasDePantalla/ajustes'
import { RADIO_PEQUENO, useColores } from '../../tema'
import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import type { Ajustes } from '../../utiles/ajustes'
import { aKilos, enUnidad, leerNumero, numeroLegible, pesoLegible } from '../../utiles/numeros'
import { Fallo, PantallaDeAjustes, Parrafo, Tarjeta } from './piezas'

/**
 * «Suben o bajan [1] kg cada vez.»: el campo dentro de la frase. Se guarda al escribir un
 * número que vale; con uno que no, avisa y se queda el de antes. Al salir del campo vuelve a
 * enseñar el guardado, para que no se quede a la vista algo que no vale.
 */
function CampoDePaso({
  inicial,
  vale,
  guardar,
  despues,
  decimales,
  fallo,
}: {
  inicial: string
  vale: (valor: number | null) => boolean
  guardar: (valor: number) => void
  despues: string
  decimales: boolean
  fallo: string
}) {
  const c = useColores()
  const [texto, setTexto] = useState(inicial)
  const valido = vale(leerNumero(texto))

  return (
    <View>
      <View style={estilos.paso}>
        <Text style={[estilos.parrafo, { color: c.textoTenue }]}>Suben o bajan</Text>
        <TextInput
          style={[
            estilos.campoPaso,
            { color: c.texto, backgroundColor: c.fondo, borderColor: valido ? c.borde : c.error },
          ]}
          value={texto}
          keyboardType={decimales ? 'decimal-pad' : 'number-pad'}
          selectTextOnFocus
          accessibilityLabel="Cuánto suben o bajan"
          onChangeText={(nuevoTexto) => {
            setTexto(nuevoTexto)
            const nuevo = leerNumero(nuevoTexto)
            if (vale(nuevo) && nuevo !== null) guardar(nuevo)
          }}
          onBlur={() => setTexto(inicial)}
        />
        <Text style={[estilos.parrafo, { color: c.textoTenue }]}>{despues}</Text>
      </View>
      {!valido && <Fallo centrado>{fallo}</Fallo>}
    </View>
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
      <View style={estilos.fila}>
        <CampoConPasos
          etiqueta={`Peso corporal (${ajustes.unidad})`}
          valor={texto}
          cambiar={cambiar}
          paso={ajustes.pasoPeso}
          minimo={minimo}
          decimales
        />
      </View>
      {!vale && (
        <Fallo>
          Pon un peso de {minimo} a {maximo} {ajustes.unidad}.
        </Fallo>
      )}
    </>
  )
}

export function Unidades() {
  const ajustes = useAjustes()

  return (
    <PantallaDeAjustes titulo="Unidades y medidas">
      <Tarjeta titulo="Unidad de peso">
        <Selector
          etiqueta="Unidad de peso"
          pequeno
          aLoAncho
          opciones={[
            { clave: 'kg', texto: 'Kilos (kg)' },
            { clave: 'lb', texto: 'Libras (lb)' },
          ]}
          elegida={ajustes.unidad}
          alElegir={(unidad) => cambiarAjustes({ unidad })}
        />
      </Tarjeta>
      <Tarjeta titulo="Unidad de distancia">
        <Selector
          etiqueta="Unidad de distancia"
          pequeno
          aLoAncho
          opciones={[
            { clave: 'km', texto: 'Kilómetros (km)' },
            { clave: 'mi', texto: 'Millas (mi)' },
          ]}
          elegida={ajustes.distancia}
          alElegir={(distancia) => cambiarAjustes({ distancia })}
        />
      </Tarjeta>
      <Tarjeta titulo="Peso corporal">
        <Parrafo>
          Se apunta con cada serie de los ejercicios de peso corporal (dominadas, fondos…), y ahí lo
          puedes cambiar. Cambiarlo aquí no cambia las series que ya tienes apuntadas.
        </Parrafo>
        <CampoDePesoCorporal key={ajustes.unidad} ajustes={ajustes} />
      </Tarjeta>
      <Tarjeta titulo="Botones − y + del peso">
        <CampoDePaso
          key={ajustes.unidad}
          inicial={numeroLegible(ajustes.pasoPeso)}
          vale={pasoDelPesoValido}
          guardar={(pasoPeso) => cambiarAjustes({ pasoPeso })}
          despues={`${ajustes.unidad} cada vez.`}
          decimales
          fallo="Pon un número mayor que 0 (hasta 100)."
        />
      </Tarjeta>
      <Tarjeta titulo="Botones − y + del tiempo">
        <CampoDePaso
          inicial={String(ajustes.pasoTiempo)}
          vale={pasoDelTiempoValido}
          guardar={(pasoTiempo) => cambiarAjustes({ pasoTiempo })}
          despues="segundos cada vez."
          decimales={false}
          fallo="Pon un número entero de segundos, del 1 al 59."
        />
      </Tarjeta>
    </PantallaDeAjustes>
  )
}

const estilos = StyleSheet.create({
  parrafo: { fontSize: 14, lineHeight: 20 },
  fila: { flexDirection: 'row', gap: 8 },
  paso: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  campoPaso: {
    width: 72,
    height: 44,
    padding: 0,
    fontSize: 16,
    textAlign: 'center',
    borderWidth: 1,
    borderRadius: RADIO_PEQUENO,
    fontVariant: ['tabular-nums'],
  },
})
