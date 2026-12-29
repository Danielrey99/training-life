/**
 * Ajustes, «Durante la sesión»: la pantalla encendida, vibrar al guardar una serie, el aviso de
 * la sesión en curso y el temporizador de descanso. Puerto de
 * `web/src/paginas/ajustes/DuranteLaSesion.tsx`, con el aviso con la pantalla apagada y el
 * permiso de Android; vibrar al guardar y el aviso de la sesión solo están aquí. Los tres
 * primeros van arriba porque no se despliegan. Con el temporizador
 * apagado (lo de por defecto), solo su interruptor: no aparece en ningún otro sitio
 * (decisión del autor).
 */
import { useRef, useState } from 'react'
import { Linking, StyleSheet, Text } from 'react-native'

import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import { Dialogo } from '../../componentes/Dialogo'
import { Interruptor } from '../../componentes/Interruptor'
import { prepararCanalDeSesion, quitarAvisoDeSesion } from '../../plataforma/avisoDeSesion'
import { pedirPermisoDeAvisos } from '../../plataforma/descanso'
import { duracionDelDescansoValida } from '../../reglasDePantalla/descanso'
import { useColores } from '../../tema'
import {
  type Ajustes,
  ajustes as ajustesDeAhora,
  cambiarAjustes,
  useAjustes,
} from '../../utiles/ajustes'
import { pararDescanso } from '../../utiles/temporizador'
import { PantallaDeAjustes, Parrafo, Tarjeta } from './piezas'

const AYUDA_PANTALLA =
  'Mientras estás en la sesión de hoy, la pantalla no se apaga sola. Gasta algo más de batería.'

const AYUDA_VIBRAR =
  'Al pulsar «Guardar serie», el teléfono vibra un momento. Así sabes que se ha guardado sin mirar la pantalla.'

const AYUDA_AVISO_SESION =
  'Mientras dura la sesión de hoy, un aviso fijo arriba del todo, en la cortina del teléfono, te dice cuántas series llevas. Tócalo para volver a la sesión.'

const AYUDA =
  'Cada vez que guardas una serie de la sesión de hoy, empieza tu tiempo de descanso y te avisa cuando se acaba.'

/** Cambia uno de los ajustes del descanso y guarda (sobre los de ahora: puede venir de un await). */
function cambiar(cambios: Partial<Ajustes['descanso']>) {
  cambiarAjustes({ descanso: { ...ajustesDeAhora().descanso, ...cambios } })
}

/** La duración de cada descanso: se guarda en cuanto vale; si no, avisa y se queda la de antes. */
function Duracion({ ajustes }: { ajustes: Ajustes }) {
  const c = useColores()
  const [segundos, setSegundos] = useState(ajustes.descanso.duracion)
  return (
    <Tarjeta>
      <CampoDeDuracion
        etiqueta="Duración"
        segundos={segundos}
        cambiar={(nuevos) => {
          setSegundos(nuevos)
          if (duracionDelDescansoValida(nuevos)) cambiar({ duracion: nuevos })
        }}
        paso={ajustes.pasoTiempo}
      />
      {!duracionDelDescansoValida(segundos) && (
        <Text style={[estilos.fallo, { color: c.error }]}>
          Pon un descanso de 15 segundos a 30 minutos.
        </Text>
      )}
      <Parrafo>En la sesión también la puedes cambiar.</Parrafo>
    </Tarjeta>
  )
}

export function DuranteLaSesion() {
  const ajustes = useAjustes()
  const { activo, vibrar, sonar, aviso } = ajustes.descanso
  const { pantallaEncendida, vibrarAlGuardar, avisoDeSesion } = ajustes
  // Qué se estaba encendiendo cuando Android negó el permiso: todo el temporizador o solo el aviso.
  const [sinPermiso, setSinPermiso] = useState<'temporizador' | 'aviso' | null>(null)
  // El aviso de la sesión en curso, sin permiso: sin él no hay nada que enseñar.
  const [sesionSinPermiso, setSesionSinPermiso] = useState(false)

  // Mientras Android pregunta por el permiso: un segundo toque no vuelve a preguntar.
  const pidiendo = useRef(false)

  /** Pide el permiso de los avisos; si Android falla al preguntar, cuenta como negado. */
  async function permiso(): Promise<boolean | null> {
    if (pidiendo.current) return null
    pidiendo.current = true
    try {
      return await pedirPermisoDeAvisos()
    } catch {
      return false
    } finally {
      pidiendo.current = false
    }
  }

  async function encender() {
    // Sin el aviso no hace falta el permiso.
    if (!aviso) return cambiar({ activo: true })
    const dado = await permiso()
    if (dado === null) return
    if (dado) cambiar({ activo: true })
    else setSinPermiso('temporizador')
  }

  async function encenderAviso() {
    const dado = await permiso()
    if (dado === null) return
    if (dado) cambiar({ aviso: true })
    else setSinPermiso('aviso')
  }

  async function encenderAvisoDeSesion() {
    // El canal, antes de pedir el permiso, como pide Android 13.
    try {
      await prepararCanalDeSesion()
    } catch {
      // Sin canal, el aviso no saldrá; el permiso se pide igual.
    }
    const dado = await permiso()
    if (dado === null) return
    if (dado) cambiarAjustes({ avisoDeSesion: true })
    else setSesionSinPermiso(true)
  }

  return (
    <PantallaDeAjustes
      titulo="Durante la sesión"
      encima={
        <>
          {sesionSinPermiso && (
            // Al contrario que el temporizador, no se puede usar sin el permiso: se queda apagado.
            <Dialogo
              titulo="¿Abrir los ajustes del teléfono?"
              cuerpo="Android no deja a Training Life mandarte avisos, así que no puede enseñar el de la sesión en curso. Permítelos en los ajustes del teléfono y después vuelve aquí y enciéndelo otra vez."
              confirmar="Abrir los ajustes del teléfono"
              apilados
              alConfirmar={async () => {
                setSesionSinPermiso(false)
                await Linking.openSettings()
              }}
              alCancelar={() => setSesionSinPermiso(false)}
            />
          )}
          {sinPermiso && (
            // Sin permiso, el temporizador puede funcionar igual, solo que sin el aviso con la
            // pantalla apagada (decisión del autor).
            <Dialogo
              titulo="¿Usar el temporizador sin aviso?"
              cuerpo={
                'Android no deja a Training Life mandarte avisos. El temporizador funcionará, pero si ' +
                'apagas la pantalla o sales de la app no te avisará cuando acabe el descanso. Si ' +
                'prefieres permitirlos en los ajustes del teléfono, después vuelve aquí y enciende ' +
                'otra vez ' +
                (sinPermiso === 'temporizador'
                  ? 'el temporizador.'
                  : 'el aviso con la pantalla apagada.')
              }
              confirmar="Usar sin aviso"
              alConfirmar={async () => {
                cambiar(
                  sinPermiso === 'temporizador' ? { activo: true, aviso: false } : { aviso: false },
                )
                setSinPermiso(null)
              }}
              otra={{
                texto: 'Abrir los ajustes del teléfono',
                alElegir: async () => {
                  setSinPermiso(null)
                  await Linking.openSettings()
                },
              }}
              alCancelar={() => setSinPermiso(null)}
            />
          )}
        </>
      }
    >
      <Interruptor
        titulo="Mantener la pantalla encendida"
        ayuda={AYUDA_PANTALLA}
        encendido={pantallaEncendida}
        alCambiar={() => cambiarAjustes({ pantallaEncendida: !pantallaEncendida })}
      />
      <Interruptor
        titulo="Vibrar al guardar una serie"
        ayuda={AYUDA_VIBRAR}
        encendido={vibrarAlGuardar}
        alCambiar={() => cambiarAjustes({ vibrarAlGuardar: !vibrarAlGuardar })}
      />
      <Interruptor
        titulo="Aviso de la sesión en curso"
        ayuda={AYUDA_AVISO_SESION}
        encendido={avisoDeSesion}
        alCambiar={() => {
          if (!avisoDeSesion) return void encenderAvisoDeSesion()
          cambiarAjustes({ avisoDeSesion: false })
          void quitarAvisoDeSesion()
        }}
      />
      <Interruptor
        titulo="Temporizador de descanso"
        ayuda={AYUDA}
        encendido={activo}
        alCambiar={() => {
          if (!activo) return void encender()
          // Al apagarlo, el descanso que estuviera contando se quita (y su aviso).
          pararDescanso()
          cambiar({ activo: false })
        }}
      />
      {activo && (
        <>
          <Duracion ajustes={ajustes} />
          <Interruptor
            titulo="Vibrar al acabar"
            ayuda="El teléfono vibra unos segundos."
            encendido={vibrar}
            alCambiar={() => cambiar({ vibrar: !vibrar })}
          />
          <Interruptor
            titulo="Sonar al acabar"
            ayuda="Suena un pitido corto, también por los auriculares. Con el teléfono en silencio o en vibración no suena."
            encendido={sonar}
            alCambiar={() => cambiar({ sonar: !sonar })}
          />
          {!vibrar && !sonar && (
            <Parrafo centrado>Sin vibrar ni sonar, solo verás el tiempo en verde.</Parrafo>
          )}
          <Interruptor
            titulo="Avisar con la pantalla apagada"
            ayuda="Si apagas la pantalla o sales de la app, te llega un aviso cuando acaba el descanso."
            encendido={aviso}
            alCambiar={() => (aviso ? cambiar({ aviso: false }) : void encenderAviso())}
          />
        </>
      )}
    </PantallaDeAjustes>
  )
}

const estilos = StyleSheet.create({
  fallo: { fontSize: 14, lineHeight: 20, marginTop: 8 },
})
