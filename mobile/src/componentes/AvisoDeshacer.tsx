/**
 * El aviso de una serie borrada, al pie de la pantalla, con *Deshacer* durante unos segundos.
 * Puerto de `web/src/componentes/AvisoDeshacer.tsx`.
 *
 * Hecho como la barra del descanso (decisión del autor: que la app no cambie de diseño en cada
 * sitio): recto, de lado a lado, con la línea verde en su borde de arriba. Aquí la línea es el
 * tiempo que queda para deshacer: empieza llena y se vacía. Va en el flujo de la pantalla, y
 * no flotando, para no tapar nada; con el descanso en marcha, justo encima de su barra.
 *
 * El aviso lleva su propio reloj: al acabar llama a `alAcabar`. Una `clave` nueva (otra serie
 * borrada) lo vuelve a empezar.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native'

import { DURACION_DESHACER } from '../reglasDePantalla/deshacer'
import { RADIO_PEQUENO, useColores } from '../tema'
import { Icono } from './Icono'

interface Props {
  /** «Serie 2 borrada». */
  titulo: string
  /** La serie tal cual, para ver de un vistazo si era la que se quería borrar. */
  detalle: string
  /** Cambia con cada serie borrada, para que el tiempo vuelva a empezar. */
  clave: number
  alDeshacer: () => void
  alAcabar: () => void
}

export function AvisoDeshacer({ titulo, detalle, clave, alDeshacer, alAcabar }: Props) {
  const c = useColores()
  // Lo que queda del tiempo, de 1 a 0: el ancho de la línea.
  const [queda] = useState(() => new Animated.Value(1))
  // El último `alAcabar`: quien lo pasa se vuelve a pintar mientras el reloj corre.
  const acabar = useRef(alAcabar)
  useLayoutEffect(() => {
    acabar.current = alAcabar
  })

  useEffect(() => {
    queda.setValue(1)
    // El ancho no lo mueve el hilo nativo: lo anima JavaScript, y para una línea basta.
    const animacion = Animated.timing(queda, {
      toValue: 0,
      duration: DURACION_DESHACER,
      easing: Easing.linear,
      useNativeDriver: false,
    })
    animacion.start()
    const reloj = setTimeout(() => acabar.current(), DURACION_DESHACER)
    return () => {
      animacion.stop()
      clearTimeout(reloj)
    }
  }, [clave, queda])

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[estilos.aviso, { backgroundColor: c.superficie, borderTopColor: c.borde }]}
    >
      {/* La línea va dentro de una caja de lado a lado, como la del descanso: Android mide el
          porcentaje de un hijo suelto sin el relleno de la barra. */}
      <View style={estilos.carril}>
        <Animated.View
          style={[
            estilos.linea,
            {
              backgroundColor: c.acento,
              width: queda.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
            },
          ]}
        />
      </View>
      <View style={[estilos.circulo, { backgroundColor: c.fondo }]}>
        <Icono nombre="papelera" color={c.textoTenue} pequeno />
      </View>
      <View style={estilos.textos}>
        <Text style={[estilos.titulo, { color: c.texto }]}>{titulo}</Text>
        <Text style={[estilos.detalle, { color: c.textoTenue }]}>{detalle}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Deshacer: ${titulo.toLowerCase()}`}
        onPress={alDeshacer}
        style={[estilos.deshacer, { borderColor: c.borde }]}
      >
        <Text style={[estilos.deshacerTexto, { color: c.acento }]}>Deshacer</Text>
      </Pressable>
    </View>
  )
}

const estilos = StyleSheet.create({
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 12,
    borderTopWidth: 1,
  },
  carril: { position: 'absolute', top: -1, left: 0, right: 0, height: 3 },
  linea: { height: 3 },
  circulo: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textos: { flex: 1, minWidth: 0 },
  titulo: { fontSize: 15, fontWeight: '600', lineHeight: 20 },
  detalle: { fontSize: 13, lineHeight: 17, fontVariant: ['tabular-nums'] },
  deshacer: {
    height: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADIO_PEQUENO,
  },
  deshacerTexto: { fontSize: 14, fontWeight: '600' },
})
