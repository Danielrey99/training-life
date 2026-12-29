/**
 * La confirmación antes de todo lo que empieza, termina o borra algo: título, qué pasará y
 * dos botones, el de confirmar con lo que hace («Exportar», «Sustituir»), nunca «Sí». Puerto
 * de `web/src/componentes/Dialogo.tsx`, con su variante de tres botones (`otra`).
 *
 * Espera a que termine la acción antes de cerrarse, y si falla enseña el motivo dentro del
 * propio diálogo: cerrarlo sin más haría creer que se hizo.
 */
import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { textoDelFallo } from '../logica/api'
import { RADIO_PEQUENO, useColores } from '../tema'
import { Boton } from './Boton'
import { Icono, type NombreIcono } from './Icono'

type Props = {
  titulo: string
  /** Qué pasará. Varios párrafos, separados por una línea en blanco. */
  cuerpo?: string
  alCancelar: () => void
} & (
  | {
      confirmar: string
      cancelar?: string
      /** En rojo lo que no se puede deshacer; en verde lo demás. */
      peligro?: boolean
      alConfirmar: () => Promise<void>
      /**
       * Una segunda forma de seguir (con recuadro, entre las otras dos): los tres botones van
       * apilados. «Activar y quitarlos», junto a «Activar y dejarlos». Con `peligro`, en rojo y
       * sin fondo: «Borrar» bajo «Conservar», en la sesión sin series con nota.
       */
      otra?: { texto: string; alElegir: () => Promise<void>; peligro?: boolean }
      /**
       * Un botón pequeño con icono a la derecha del de confirmar, del mismo verde: la misma
       * acción por otro camino (el de la flecha de «¿Exportar tus datos?», que guarda el archivo
       * en el teléfono). Con él, Cancelar va debajo. `etiqueta` es lo que lee el lector de
       * pantalla, porque el botón no tiene texto.
       */
      junto?: { icono: NombreIcono; etiqueta: string; alPulsar: () => Promise<void> }
      /**
       * Los dos botones uno encima del otro, el de confirmar arriba: cuando su texto es largo y
       * en fila se partiría («Abrir los ajustes del teléfono»).
       */
      apilados?: boolean
      soloAviso?: undefined
    }
  | {
      /** Un aviso sin nada que decidir: un solo botón (*Entendido*) que lo cierra. */
      soloAviso: string
      confirmar?: undefined
      cancelar?: undefined
      peligro?: undefined
      alConfirmar?: undefined
      otra?: undefined
      junto?: undefined
      apilados?: undefined
    }
)

export function Dialogo({
  titulo,
  cuerpo,
  confirmar = '',
  cancelar = 'Cancelar',
  peligro = false,
  // Solo falta en un aviso, que no lo usa.
  alConfirmar = async () => {},
  otra,
  junto,
  apilados = false,
  alCancelar,
  soloAviso,
}: Props) {
  const c = useColores()
  const [enCurso, setEnCurso] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  // Centrado bajo el título si cabe en una línea; si ocupa más, se lee mejor a la izquierda.
  const [unaLinea, setUnaLinea] = useState(true)
  const parrafos = cuerpo ? cuerpo.split('\n\n') : []

  async function aceptar(accion: () => Promise<void>) {
    setEnCurso(true)
    setFallo(null)
    try {
      await accion()
    } catch (error) {
      setFallo(textoDelFallo(error))
      setEnCurso(false)
    }
  }

  const cerrar = () => {
    if (!enCurso) alCancelar()
  }
  return (
    <Modal transparent animationType="fade" onRequestClose={cerrar}>
      <Pressable style={estilos.fondo} onPress={cerrar}>
        {/* Un Pressable vacío por dentro para que pulsar el diálogo no lo cierre. */}
        <Pressable
          style={[estilos.dialogo, { backgroundColor: c.superficie, borderColor: c.borde }]}
          onPress={() => {}}
        >
          <ScrollView contentContainerStyle={estilos.contenido}>
            <Text style={[estilos.titulo, { color: c.texto }]} accessibilityRole="header">
              {titulo}
            </Text>
            {parrafos.map((texto) => (
              <Text
                key={texto}
                onTextLayout={(e) =>
                  parrafos.length === 1 && setUnaLinea(e.nativeEvent.lines.length <= 1)
                }
                style={[
                  estilos.cuerpo,
                  { color: c.textoTenue },
                  parrafos.length === 1 && unaLinea && estilos.centrado,
                ]}
              >
                {texto}
              </Text>
            ))}
            {fallo && <Text style={[estilos.cuerpo, { color: c.error }]}>{fallo}</Text>}
            {soloAviso ? (
              <View style={estilos.botones}>
                <Boton texto={soloAviso} alPulsar={alCancelar} variante="principal" estirar />
              </View>
            ) : junto ? (
              <View style={estilos.apilados}>
                <View style={estilos.botones}>
                  <Boton
                    texto={confirmar}
                    alPulsar={() => void aceptar(alConfirmar)}
                    variante="principal"
                    desactivado={enCurso}
                    estirar
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={junto.etiqueta}
                    accessibilityState={{ disabled: enCurso }}
                    disabled={enCurso}
                    onPress={() => void aceptar(junto.alPulsar)}
                    style={({ pressed }) => [
                      estilos.conIcono,
                      { backgroundColor: c.acento },
                      (pressed || enCurso) && { opacity: 0.6 },
                    ]}
                  >
                    <Icono nombre={junto.icono} color={c.sobreAcento} />
                  </Pressable>
                </View>
                <Boton texto={cancelar} alPulsar={alCancelar} desactivado={enCurso} />
              </View>
            ) : otra ? (
              <View style={estilos.apilados}>
                <Boton
                  texto={confirmar}
                  alPulsar={() => void aceptar(alConfirmar)}
                  variante={peligro ? 'peligroRelleno' : 'principal'}
                  desactivado={enCurso}
                />
                <Boton
                  texto={otra.texto}
                  alPulsar={() => void aceptar(otra.alElegir)}
                  variante={otra.peligro ? 'peligro' : 'normal'}
                  desactivado={enCurso}
                />
                <Boton texto={cancelar} alPulsar={alCancelar} desactivado={enCurso} />
              </View>
            ) : apilados ? (
              <View style={estilos.apilados}>
                <Boton
                  texto={confirmar}
                  alPulsar={() => void aceptar(alConfirmar)}
                  variante={peligro ? 'peligroRelleno' : 'principal'}
                  desactivado={enCurso}
                />
                <Boton texto={cancelar} alPulsar={alCancelar} desactivado={enCurso} />
              </View>
            ) : (
              <View style={estilos.botones}>
                <Boton texto={cancelar} alPulsar={alCancelar} desactivado={enCurso} estirar />
                <Boton
                  texto={confirmar}
                  alPulsar={() => void aceptar(alConfirmar)}
                  variante={peligro ? 'peligroRelleno' : 'principal'}
                  desactivado={enCurso}
                  estirar
                />
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const estilos = StyleSheet.create({
  fondo: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  dialogo: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '100%',
    borderWidth: 1,
    borderRadius: 12,
  },
  contenido: { padding: 20, gap: 10 },
  titulo: { fontSize: 17, fontWeight: '700', textAlign: 'center', lineHeight: 21 },
  cuerpo: { fontSize: 14, lineHeight: 20 },
  centrado: { textAlign: 'center' },
  // 12 px entre los dos botones, como en la web.
  botones: { flexDirection: 'row', gap: 12, marginTop: 6 },
  apilados: { gap: 12, marginTop: 6 },
  // Cuadrado y del alto del botón principal (52) al que acompaña.
  conIcono: {
    width: 52,
    height: 52,
    borderRadius: RADIO_PEQUENO,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
