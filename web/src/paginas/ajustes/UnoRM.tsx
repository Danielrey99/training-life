import { cambiarAjustes, useAjustes } from '../../utiles/ajustes'
import { PantallaDeAjustes } from './PantallaDeAjustes'
import { SelectorDeAjuste } from './SelectorDeAjuste'

/** Ajustes, «1RM estimado»: con qué series se calcula. */
export function UnoRM() {
  const ajustes = useAjustes()

  return (
    <PantallaDeAjustes titulo="1RM estimado">
      <div className="ajustes-tarjeta">
        <SelectorDeAjuste
          etiqueta="Cómo se calcula el 1RM"
          opciones={[
            { clave: 'media', texto: 'Media de las series' },
            { clave: 'mejor', texto: 'Mejor serie' },
          ]}
          valor={ajustes.unoRM}
          alCambiar={(unoRM) => cambiarAjustes({ unoRM })}
        />
        <p>
          {ajustes.unoRM === 'media'
            ? 'Hace la media de todas las series del día.'
            : 'Usa solo la serie más fuerte del día y las demás no cuentan.'}{' '}
          Con él se ve si un ejercicio ha mejorado, en el historial y en su gráfica.
        </p>
      </div>
    </PantallaDeAjustes>
  )
}
