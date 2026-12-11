/**
 * Ajustes, «Ejercicio nuevo en una rutina»: una fila por tipo con su objetivo; al tocarla se
 * abren sus campos, de una en una (los cuatro a la vez eran una pantalla muy larga). Puerto de
 * `web/src/paginas/ajustes/EjercicioNuevo.tsx`.
 */
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { CampoConPasos } from '../../componentes/CampoConPasos'
import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import type { TipoRegistro } from '../../logica/tipos'
import {
  entero,
  falloDelObjetivo,
  MAXIMO_REPS,
  MAXIMO_SEGUNDOS,
  MAXIMO_SERIES,
  objetivoNuevoEnTexto,
} from '../../reglasDePantalla/ajustes'
import type { TextosDelObjetivo } from '../../reglasDePantalla/ajustes'
import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import type { Ajustes } from '../../utiles/ajustes'
import { leerNumero } from '../../utiles/numeros'
import { Fallo, Fila, Lista, PantallaDeAjustes, Parrafo } from './piezas'

const TIPOS: { tipo: TipoRegistro; nombre: string }[] = [
  { tipo: 'peso_reps', nombre: 'Peso y repeticiones' },
  { tipo: 'corporal', nombre: 'Peso corporal' },
  { tipo: 'tiempo', nombre: 'Tiempo' },
  { tipo: 'cardio', nombre: 'Cardio' },
]

/**
 * Con lo que empieza un ejercicio nuevo de una rutina según cómo se apunta, con los mismos
 * campos del formulario del ejercicio: series y reps mínimas y máximas, o series y duración
 * mínima y máxima. Se guarda cuando todo vale; si no, avisa y se queda lo de antes.
 */
function CamposDeObjetivo({ ajustes, tipo }: { ajustes: Ajustes; tipo: TipoRegistro }) {
  const guardado = ajustes.objetivoNuevo[tipo]
  const porDuracion = tipo === 'tiempo' || tipo === 'cardio'
  const maximo = porDuracion ? MAXIMO_SEGUNDOS : MAXIMO_REPS
  const [textos, setTextos] = useState<TextosDelObjetivo>({
    series: String(guardado.series),
    min: String(guardado.min),
    max: String(guardado.max),
  })
  const fallo = falloDelObjetivo(textos, porDuracion)
  const min = leerNumero(textos.min)
  const max = leerNumero(textos.max)

  function cambiar(cambios: Partial<TextosDelObjetivo>) {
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
    <View style={estilos.objetivo}>
      <View style={estilos.fila}>
        <CampoConPasos
          etiqueta="Series objetivo"
          valor={textos.series}
          cambiar={(valor) => cambiar({ series: valor })}
          paso={1}
          minimo={1}
        />
      </View>
      {porDuracion ? (
        <>
          <View style={estilos.fila}>
            <CampoDeDuracion
              etiqueta="Duración mínima"
              segundos={min ?? 0}
              cambiar={(segundos) => cambiar({ min: String(segundos) })}
              paso={ajustes.pasoTiempo}
            />
          </View>
          <View style={estilos.fila}>
            <CampoDeDuracion
              etiqueta="Duración máxima"
              segundos={max ?? 0}
              cambiar={(segundos) => cambiar({ max: String(segundos) })}
              paso={ajustes.pasoTiempo}
            />
          </View>
        </>
      ) : (
        <View style={estilos.fila}>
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
        </View>
      )}
      {fallo && <Fallo>{fallo}</Fallo>}
    </View>
  )
}

export function EjercicioNuevo() {
  const ajustes = useAjustes()
  const [abierto, setAbierto] = useState<TipoRegistro | null>(null)

  return (
    <PantallaDeAjustes titulo="Ejercicio nuevo en una rutina">
      <Parrafo>
        Con lo que empieza cada ejercicio que añadas a una rutina. Luego lo puedes cambiar en cada
        uno.
      </Parrafo>
      <Lista>
        {TIPOS.map(({ tipo, nombre }, i) => (
          <View key={tipo}>
            <Fila
              nombre={nombre}
              detalle={objetivoNuevoEnTexto(tipo, ajustes.objetivoNuevo[tipo])}
              primera={i === 0}
              abierta={abierto === tipo}
              alPulsar={() => setAbierto(abierto === tipo ? null : tipo)}
            />
            {abierto === tipo && <CamposDeObjetivo ajustes={ajustes} tipo={tipo} />}
          </View>
        ))}
      </Lista>
    </PantallaDeAjustes>
  )
}

const estilos = StyleSheet.create({
  fila: { flexDirection: 'row', gap: 8 },
  objetivo: { gap: 12, paddingTop: 4, paddingHorizontal: 16, paddingBottom: 16 },
})
