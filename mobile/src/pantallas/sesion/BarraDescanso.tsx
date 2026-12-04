/**
 * La barra del descanso, al pie de la sesión de hoy, justo encima de las pestañas. Puerto de
 * `web/src/paginas/sesion/BarraDescanso.tsx`: el tiempo con su línea, −15, +15 y la ✕. Tocar
 * el tiempo abre la hoja con el resto. Acabado, el número se pone verde y sigue contando lo
 * descansado; −15 se ve apagado hasta que +15 vuelve a dar tiempo (decisión del autor).
 */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { Icono } from '../../componentes/Icono'
import {
  type Descanso,
  fase,
  PASO,
  progreso,
  rotuloDeLaBarra,
  sumar,
  textoDelTiempo,
} from '../../reglasDePantalla/descanso'
import { RADIO_PEQUENO, useColores } from '../../tema'
import { cambiarDescanso, pararDescanso, useAhora } from '../../utiles/temporizador'
import { HojaDescanso } from './HojaDescanso'

export function BarraDescanso({ descanso }: { descanso: Descanso }) {
  const c = useColores()
  const ahora = useAhora(descanso.fin !== null)
  const [hojaAbierta, setHojaAbierta] = useState(false)
  const estado = fase(descanso, ahora)
  const colorDelTiempo = estado === 'hecho' ? c.acento : estado === 'pausa' ? c.textoTenue : c.texto

  function paso(texto: string, etiqueta: string, segundos: number, apagado = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={etiqueta}
        accessibilityState={{ disabled: apagado }}
        disabled={apagado}
        onPress={() => cambiarDescanso((d) => sumar(d, segundos, Date.now()))}
        style={[estilos.paso, { borderColor: c.borde }, apagado && estilos.apagado]}
      >
        <Text style={[estilos.pasoTexto, { color: c.texto }]}>{texto}</Text>
      </Pressable>
    )
  }

  return (
    <View style={[estilos.barra, { backgroundColor: c.superficie, borderTopColor: c.borde }]}>
      {/* La línea va dentro de una caja de lado a lado: Android mide el porcentaje de un hijo
          suelto sin el relleno de la barra y no llegaba al borde. */}
      <View style={estilos.carril}>
        <View
          style={[
            estilos.linea,
            {
              width: `${progreso(descanso, ahora) * 100}%`,
              backgroundColor: estado === 'pausa' ? c.textoTenue : c.acento,
            },
          ]}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Abrir el descanso"
        onPress={() => setHojaAbierta(true)}
        style={estilos.tiempo}
      >
        <Text style={[estilos.rotulo, { color: c.textoTenue }]}>
          {rotuloDeLaBarra(descanso, ahora)}
        </Text>
        <View style={estilos.numeroYPausa}>
          <Text style={[estilos.numero, { color: colorDelTiempo }]}>
            {textoDelTiempo(descanso, ahora)}
          </Text>
          {estado === 'pausa' && <Icono nombre="pausa" color={c.textoTenue} pequeno />}
        </View>
      </Pressable>
      {paso('−15', 'Quitar 15 segundos', -PASO, estado === 'hecho')}
      {paso('+15', 'Sumar 15 segundos', PASO)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Quitar el descanso"
        onPress={pararDescanso}
        style={estilos.cruz}
      >
        <Icono nombre="quitar" color={c.textoTenue} pequeno />
      </Pressable>
      {hojaAbierta && <HojaDescanso descanso={descanso} alCerrar={() => setHojaAbierta(false)} />}
    </View>
  )
}

const estilos = StyleSheet.create({
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 12,
    borderTopWidth: 1,
  },
  carril: { position: 'absolute', top: -1, left: 0, right: 0, height: 3 },
  linea: { height: 3 },
  tiempo: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  rotulo: { fontSize: 12.5 },
  numeroYPausa: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  numero: { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
  paso: {
    minWidth: 52,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADIO_PEQUENO,
  },
  pasoTexto: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  apagado: { opacity: 0.35 },
  cruz: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
