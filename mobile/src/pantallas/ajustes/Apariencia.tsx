/** Ajustes, «Apariencia»: el tema y el color de cada día. Puerto de la web. */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { Boton } from '../../componentes/Boton'
import { Icono } from '../../componentes/Icono'
import { Selector } from '../../componentes/Selector'
import { useColores } from '../../tema'
import { cambiarAjustes, POR_DEFECTO, useAjustes } from '../../utiles/ajustes'
import { colorDelDia } from '../../utiles/colores'
import { nombreDelDiaSemana } from '../../utiles/textos'
import { HojaDeColor } from './HojaDeColor'
import { PantallaDeAjustes, Parrafo, Tarjeta } from './piezas'

export function Apariencia() {
  const c = useColores()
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
    <PantallaDeAjustes
      titulo="Apariencia"
      encima={
        diaAbierto !== null && (
          <HojaDeColor
            diaSemana={diaAbierto}
            alElegir={(eleccion) => elegirColor(diaAbierto, eleccion)}
            alCerrar={() => setDiaAbierto(null)}
          />
        )
      }
    >
      <Tarjeta titulo="Tema">
        <Selector
          etiqueta="Tema"
          pequeno
          aLoAncho
          opciones={[
            { clave: 'oscuro', texto: 'Oscuro' },
            { clave: 'claro', texto: 'Claro' },
            { clave: 'sistema', texto: 'Automático' },
          ]}
          elegida={ajustes.tema}
          alElegir={(tema) => cambiarAjustes({ tema })}
        />
        <Parrafo centrado>Automático usa el mismo que tu dispositivo.</Parrafo>
      </Tarjeta>
      <Tarjeta titulo="Colores de los días">
        <Parrafo>Cada día de la semana tiene su color en el calendario y en las rutinas.</Parrafo>
        <View>
          {[1, 2, 3, 4, 5, 6, 7].map((dia) => (
            <Pressable
              key={dia}
              accessibilityRole="button"
              onPress={() => setDiaAbierto(dia)}
              style={[estilos.dia, dia > 1 && { borderTopWidth: 1, borderTopColor: c.borde }]}
            >
              <View style={[estilos.muestra, { backgroundColor: colorDelDia(dia, ajustes) }]} />
              <Text style={[estilos.nombreDia, { color: c.texto }]}>{nombreDelDiaSemana(dia)}</Text>
              <Icono nombre="abrir" pequeno color={c.textoTenue} />
            </Pressable>
          ))}
        </View>
        {coloresPropios && (
          <Boton
            variante="secundaria"
            texto="Volver a los colores de la app"
            alPulsar={() => cambiarAjustes({ colores: POR_DEFECTO.colores })}
          />
        )}
      </Tarjeta>
    </PantallaDeAjustes>
  )
}

const estilos = StyleSheet.create({
  dia: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  muestra: { width: 22, height: 22, borderRadius: 11 },
  nombreDia: { flex: 1, fontSize: 15 },
})
