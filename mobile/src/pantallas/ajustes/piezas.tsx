/** Las piezas que comparten los apartados de Ajustes: el marco, las tarjetas y los textos. */
import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Desplazable } from '../../componentes/Desplazable'
import { Icono } from '../../componentes/Icono'
import { TextoCentrado } from '../../componentes/TextoCentrado'
import { RADIO, useColores } from '../../tema'

/**
 * El marco de Ajustes y de cada uno de sus apartados: la flecha y el título. `encima` es lo
 * que no se desplaza con el contenido (los diálogos y las hojas).
 */
export function PantallaDeAjustes({
  titulo,
  encima,
  children,
}: {
  titulo: string
  encima?: ReactNode
  children: ReactNode
}) {
  const c = useColores()
  return (
    <SafeAreaView edges={['top']} style={[estilos.pantalla, { backgroundColor: c.fondo }]}>
      <View style={estilos.cabecera}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver"
          onPress={() => router.back()}
          style={estilos.volver}
        >
          <Icono nombre="volver" color={c.texto} />
        </Pressable>
        <Text style={[estilos.titulo, { color: c.texto }]} accessibilityRole="header">
          {titulo}
        </Text>
        <View style={estilos.volver} />
      </View>
      <Desplazable contentContainerStyle={estilos.contenido}>{children}</Desplazable>
      {encima}
    </SafeAreaView>
  )
}

/** Un recuadro con filas, una debajo de otra y separadas por una raya. */
export function Lista({ children }: { children: ReactNode }) {
  const c = useColores()
  return (
    <View style={[estilos.lista, { backgroundColor: c.superficie, borderColor: c.borde }]}>
      {children}
    </View>
  )
}

/** Una fila que se toca: el nombre, debajo lo que está puesto y a la derecha una flecha. */
export function Fila({
  nombre,
  detalle,
  primera,
  abierta,
  alPulsar,
}: {
  nombre: string
  detalle: string
  primera: boolean
  // Solo en las filas que se despliegan: si sus campos están a la vista.
  abierta?: boolean
  alPulsar: () => void
}) {
  const c = useColores()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={abierta === undefined ? undefined : { expanded: abierta }}
      onPress={alPulsar}
      style={[estilos.fila, !primera && { borderTopWidth: 1, borderTopColor: c.borde }]}
    >
      <View style={estilos.textoFila}>
        <Text style={[estilos.nombreFila, { color: c.texto }]}>{nombre}</Text>
        <Text style={[estilos.detalleFila, { color: c.textoTenue }]}>{detalle}</Text>
      </View>
      <Icono
        nombre={abierta === undefined ? 'abrir' : abierta ? 'arriba' : 'abajo'}
        pequeno
        color={c.textoTenue}
      />
    </Pressable>
  )
}

/** Una tarjeta de Ajustes, con su título centrado. */
export function Tarjeta({ titulo, children }: { titulo?: string; children: ReactNode }) {
  const c = useColores()
  return (
    <View style={[estilos.tarjeta, { backgroundColor: c.superficie, borderColor: c.borde }]}>
      {titulo && (
        <Text style={[estilos.tituloTarjeta, { color: c.texto }]} accessibilityRole="header">
          {titulo}
        </Text>
      )}
      {children}
    </View>
  )
}

/** Un párrafo de explicación dentro de una tarjeta. */
export function Parrafo({ centrado, children }: { centrado?: boolean; children: ReactNode }) {
  const c = useColores()
  const estilo = [estilos.parrafo, { color: c.textoTenue }]
  if (centrado) return <TextoCentrado style={estilo}>{children}</TextoCentrado>
  return <Text style={estilo}>{children}</Text>
}

/** Por qué no vale lo escrito en un campo. */
export function Fallo({ children, centrado }: { children: ReactNode; centrado?: boolean }) {
  const c = useColores()
  const estilo = [estilos.fallo, { color: c.error }]
  if (centrado) return <TextoCentrado style={estilo}>{children}</TextoCentrado>
  return <Text style={estilo}>{children}</Text>
}

const estilos = StyleSheet.create({
  pantalla: { flex: 1 },
  cabecera: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 56 },
  volver: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titulo: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700' },
  contenido: { padding: 16, gap: 16 },
  lista: { borderWidth: 1, borderRadius: RADIO },
  fila: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  textoFila: { flex: 1 },
  nombreFila: { fontSize: 15, fontWeight: '600' },
  detalleFila: { fontSize: 13, lineHeight: 19 },
  tarjeta: {
    gap: 12,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderWidth: 1,
    borderRadius: RADIO,
  },
  tituloTarjeta: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  parrafo: { fontSize: 14, lineHeight: 20 },
  fallo: { fontSize: 14, lineHeight: 20, marginTop: 8 },
})
