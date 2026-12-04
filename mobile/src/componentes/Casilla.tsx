/**
 * Una casilla para marcar con su texto al lado («Usar siempre esta duración»). Puerto de
 * `web/src/componentes/Casilla.tsx`. Toda la fila es el control, para acertar con el dedo.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useColores } from '../tema'
import { Icono } from './Icono'

interface Props {
  titulo: string
  /** La línea de debajo: qué pasa al marcarla. */
  ayuda?: string
  marcada: boolean
  alCambiar: () => void
}

export function Casilla({ titulo, ayuda, marcada, alCambiar }: Props) {
  const c = useColores()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: marcada }}
      onPress={alCambiar}
      style={estilos.fila}
    >
      <View
        style={[
          estilos.caja,
          marcada ? { borderColor: c.acento, backgroundColor: c.acento } : { borderColor: c.borde },
        ]}
      >
        {marcada && <Icono nombre="hecho" color={c.sobreAcento} pequeno />}
      </View>
      <View style={estilos.texto}>
        <Text style={[estilos.titulo, { color: c.texto }]}>{titulo}</Text>
        {ayuda && <Text style={[estilos.ayuda, { color: c.textoTenue }]}>{ayuda}</Text>}
      </View>
    </Pressable>
  )
}

const estilos = StyleSheet.create({
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 44 },
  caja: {
    width: 22,
    height: 22,
    marginTop: 1,
    borderWidth: 2,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texto: { flex: 1, minWidth: 0 },
  titulo: { fontSize: 15, lineHeight: 20 },
  ayuda: { fontSize: 12.5, lineHeight: 17 },
})
