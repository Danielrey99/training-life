/**
 * La hoja del descanso, al tocar el tiempo de la barra. Puerto de
 * `web/src/paginas/sesion/HojaDescanso.tsx`. Pausar, Reanudar y Reiniciar actúan al momento;
 * la duración se cambia con Aplicar (la ✕, tocar fuera o el atrás la descartan). Acabado,
 * Pausar se ve apagado: vuelve a servir si se suma tiempo (decisión del autor).
 */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { Boton } from '../../componentes/Boton'
import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import { Casilla } from '../../componentes/Casilla'
import { Hoja } from '../../componentes/Hoja'
import { Icono, type NombreIcono } from '../../componentes/Icono'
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
} from '../../reglasDePantalla/descanso'
import { RADIO_PEQUENO, useColores } from '../../tema'
import { ajustes, cambiarAjustes } from '../../utiles/ajustes'
import { cambiarDescanso, useAhora } from '../../utiles/temporizador'

interface Props {
  descanso: Descanso
  alCerrar: () => void
}

export function HojaDescanso({ descanso, alCerrar }: Props) {
  const c = useColores()
  const ahora = useAhora(descanso.fin !== null)
  const [segundos, setSegundos] = useState(duracionElegida(descanso))
  const [siempre, setSiempre] = useState(false)
  const estado = fase(descanso, ahora)
  const vale = duracionDelDescansoValida(segundos)
  const colorDelTiempo = estado === 'hecho' ? c.acento : estado === 'pausa' ? c.textoTenue : c.texto

  function aplicar() {
    if (!vale) return
    cambiarDescanso((d) => cambiarDuracion(d, segundos, Date.now()))
    if (siempre) cambiarAjustes({ descanso: { ...ajustes().descanso, duracion: segundos } })
    alCerrar()
  }

  /** Un botón con icono, a medias con el otro (Pausar y Reiniciar). */
  function accion(texto: string, icono: NombreIcono, alPulsar: () => void, apagado = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: apagado }}
        disabled={apagado}
        onPress={alPulsar}
        style={({ pressed }) => [
          estilos.accion,
          { backgroundColor: c.superficie, borderColor: c.borde },
          apagado ? estilos.apagado : pressed && { opacity: 0.8 },
        ]}
      >
        <Icono nombre={icono} color={c.texto} pequeno />
        <Text style={[estilos.accionTexto, { color: c.texto }]}>{texto}</Text>
      </Pressable>
    )
  }

  return (
    <Hoja titulo="Descanso" alCerrar={alCerrar} conCruz>
      <View style={estilos.cuerpo}>
        <View style={estilos.tiempo}>
          <Text style={[estilos.numero, { color: colorDelTiempo }]}>
            {textoDelTiempo(descanso, ahora)}
          </Text>
          <Text style={[estilos.debajo, { color: c.textoTenue }]}>
            {textoDeLaHoja(descanso, ahora)}
          </Text>
        </View>
        <View style={estilos.acciones}>
          {estado === 'pausa'
            ? accion('Reanudar', 'reanudar', () => cambiarDescanso((d) => reanudar(d, Date.now())))
            : accion(
                'Pausar',
                'pausa',
                () => cambiarDescanso((d) => pausar(d, Date.now())),
                estado === 'hecho',
              )}
          {accion('Reiniciar', 'reiniciar', () => cambiarDescanso((d) => reiniciar(d, Date.now())))}
        </View>
        <View style={[estilos.raya, { backgroundColor: c.borde }]} />
        <View style={estilos.duracion}>
          <Text style={[estilos.rotulo, { color: c.texto }]}>Duración de este descanso</Text>
          <CampoDeDuracion
            etiqueta="Duración de este descanso"
            segundos={segundos}
            cambiar={setSegundos}
            paso={PASO}
            sinTitulo
          />
          {!vale && (
            <Text style={[estilos.fallo, { color: c.error }]}>
              Pon un descanso de 15 segundos a 30 minutos.
            </Text>
          )}
        </View>
        <Casilla
          titulo="Usar siempre esta duración"
          ayuda="Para todos los descansos, también en Ajustes"
          marcada={siempre}
          alCambiar={() => setSiempre(!siempre)}
        />
        <Boton texto="Aplicar" variante="principal" alPulsar={aplicar} desactivado={!vale} />
      </View>
    </Hoja>
  )
}

const estilos = StyleSheet.create({
  cuerpo: { gap: 14, paddingTop: 6 },
  tiempo: { alignItems: 'center' },
  numero: { fontSize: 44, fontWeight: '700', lineHeight: 50, fontVariant: ['tabular-nums'] },
  debajo: { fontSize: 13 },
  acciones: { flexDirection: 'row', gap: 12 },
  accion: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIO_PEQUENO,
  },
  accionTexto: { fontSize: 15, fontWeight: '600' },
  apagado: { opacity: 0.35 },
  raya: { height: 1 },
  duracion: { gap: 4 },
  rotulo: { fontSize: 14, fontWeight: '600' },
  fallo: { fontSize: 14, lineHeight: 20 },
})
