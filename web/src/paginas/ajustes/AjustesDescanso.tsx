import { useState } from 'react'

import { CampoDeDuracion } from '../../componentes/CampoDeDuracion'
import { Interruptor } from '../../componentes/Interruptor'
import { type Ajustes, cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import { duracionDelDescansoValida } from '../../utiles/descanso'
import { pararDescanso } from '../../utiles/temporizador'
import { PantallaDeAjustes } from './PantallaDeAjustes'

// Lo del navegador también apagado: así se sabe antes de encenderlo (decisión del autor).
const AYUDA =
  'Cada vez que guardas una serie de la sesión de hoy, empieza tu tiempo de descanso y te avisa cuando se acaba. En el navegador solo avisa con esta página abierta.'

/** Cambia uno de los ajustes del descanso y guarda. */
function cambiar(ajustes: Ajustes, cambios: Partial<Ajustes['descanso']>) {
  cambiarAjustes({ descanso: { ...ajustes.descanso, ...cambios } })
}

/**
 * La duración de cada descanso. Se guarda en cuanto vale (de 15 segundos a 30 minutos); si
 * no vale, avisa y se queda la de antes.
 */
function Duracion({ ajustes }: { ajustes: Ajustes }) {
  const [segundos, setSegundos] = useState(ajustes.descanso.duracion)
  const vale = duracionDelDescansoValida(segundos)

  return (
    <div className="ajustes-tarjeta">
      <CampoDeDuracion
        etiqueta="Duración"
        segundos={segundos}
        cambiar={(nuevos) => {
          setSegundos(nuevos)
          if (duracionDelDescansoValida(nuevos)) cambiar(ajustes, { duracion: nuevos })
        }}
        paso={ajustes.pasoTiempo}
      />
      {!vale && <p className="fallo">Pon un descanso de 15 segundos a 30 minutos.</p>}
      <p>Durante la sesión también la puedes cambiar.</p>
    </div>
  )
}

/**
 * Ajustes, «Descanso entre series». Apagado (lo de por defecto), solo el
 * interruptor: el temporizador no aparece en ningún otro sitio (decisión del autor).
 */
export function AjustesDescanso() {
  const ajustes = useAjustes()
  const { activo, vibrar, sonar } = ajustes.descanso
  // Solo se ofrece vibrar si el navegador sabe hacerlo (en el iPhone, por ejemplo, no).
  const puedeVibrar = typeof navigator !== 'undefined' && 'vibrate' in navigator

  return (
    <PantallaDeAjustes titulo="Descanso entre series">
      <Interruptor
        titulo="Temporizador de descanso"
        ayuda={AYUDA}
        encendido={activo}
        alCambiar={() => {
          // Al apagarlo, el descanso que estuviera contando se quita.
          if (activo) pararDescanso()
          cambiar(ajustes, { activo: !activo })
        }}
      />
      {activo && (
        <>
          <Duracion ajustes={ajustes} />
          {puedeVibrar && (
            <Interruptor
              titulo="Vibrar al acabar"
              ayuda="El teléfono vibra unos segundos."
              encendido={vibrar}
              alCambiar={() => cambiar(ajustes, { vibrar: !vibrar })}
            />
          )}
          <Interruptor
            titulo="Sonar al acabar"
            ayuda="Suena un pitido corto, también por los auriculares."
            encendido={sonar}
            alCambiar={() => cambiar(ajustes, { sonar: !sonar })}
          />
          {!sonar && (!vibrar || !puedeVibrar) && (
            <p className="ajustes-centrado">Sin vibrar ni sonar, solo verás el tiempo en verde.</p>
          )}
        </>
      )}
    </PantallaDeAjustes>
  )
}
