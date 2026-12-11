/** Ajustes, «1RM estimado»: con qué series se calcula. Puerto de la web. */
import { Selector } from '../../componentes/Selector'
import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import { PantallaDeAjustes, Parrafo, Tarjeta } from './piezas'

export function UnoRM() {
  const ajustes = useAjustes()

  return (
    <PantallaDeAjustes titulo="1RM estimado">
      <Tarjeta>
        <Selector
          etiqueta="Cómo se calcula el 1RM"
          pequeno
          aLoAncho
          opciones={[
            { clave: 'media', texto: 'Media de las series' },
            { clave: 'mejor', texto: 'Mejor serie' },
          ]}
          elegida={ajustes.unoRM}
          alElegir={(unoRM) => cambiarAjustes({ unoRM })}
        />
        <Parrafo>
          {ajustes.unoRM === 'media'
            ? 'Hace la media de todas las series del día.'
            : 'Usa solo la serie más fuerte del día y las demás no cuentan.'}{' '}
          Con él se ve si un ejercicio ha mejorado, en el historial y en su gráfica.
        </Parrafo>
      </Tarjeta>
    </PantallaDeAjustes>
  )
}
