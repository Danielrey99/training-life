import type { Ejercicio, HuecoDeRutina, Serie } from '../../api/tipos'
import { esDelHueco, objetivoDelEjercicio, seriesObjetivoDe } from '../programas/textos'
import { Icono } from '../../componentes/Icono'
import { fechaCorta } from '../../utiles/fechas'
import { pesoCorporalLegible, ritmoDeLaSerie, serieLarga } from '../../utiles/medidas'
import { FichasUltimaVez } from './FichasUltimaVez'
import { FormularioDeSerie, type DatosDeSerie } from './FormularioDeSerie'
import { SelectorDeEjercicio } from './SelectorDeEjercicio'
import { useUltimaVez } from './ultimaVez'

export type SerieAGuardar = DatosDeSerie & {
  ejercicio_id: number
  numero_serie: number
}

type Props = {
  hueco: HuecoDeRutina
  titulo: string
  // Las series de hoy en este bloque.
  series: Serie[]
  // El ejercicio de hoy; nulo si no queda ninguno que se pueda usar.
  elegido: Ejercicio | null
  elegir: (ejercicio: Ejercicio) => void
  abierto: boolean
  abrir: () => void
  // La serie que se está editando. La lleva la pantalla, porque las ediciones van de
  // una en una: con una serie o la nota abiertas, todo lo demás se queda en gris.
  editandoId: number | null
  alEditar: (serieId: number | null) => void
  bloqueado: boolean
  // La sesión es de un día pasado: sus series no son las de «hoy».
  deOtroDia: boolean
  sesion: { id: number; fecha: string }
  guardar: (datos: SerieAGuardar, serieId?: number) => Promise<void>
  pedirBorrar: (serie: Serie, numero: number) => void
}

/**
 * Un hueco de la sesión. Plegado es una fila con lo que lleva hecho; desplegado
 * (solo uno a la vez) tiene la última vez, las series de hoy y el formulario.
 */
export function BloqueDeHueco(props: Props) {
  const { hueco, titulo, series, elegido, abierto, abrir, bloqueado } = props
  const hechas = series.length
  const objetivo = seriesObjetivoDe(hueco, elegido?.id)
  const completo = hechas >= objetivo
  const comodin =
    elegido !== null && elegido.id !== hueco.ejercicio_principal.id && esDelHueco(hueco, elegido.id)

  if (!abierto) {
    return (
      <button type="button" className="hueco-plegado" onClick={abrir} disabled={bloqueado}>
        <span className="hueco-plegado-nombre">
          <span>{titulo}</span>
          {comodin && <span className="etiqueta-chica">alternativa</span>}
          {hueco.oculto_desde ? (
            <span className="etiqueta-chica">oculto en la rutina</span>
          ) : (
            elegido?.oculto_desde && <span className="etiqueta-chica">oculto</span>
          )}
        </span>
        <span className={completo ? 'hueco-cuenta num completo' : 'hueco-cuenta num'}>
          {hechas}/{objetivo}
        </span>
        <span className={completo ? 'hueco-plegado-icono completo' : 'hueco-plegado-icono'}>
          <Icono nombre={completo ? 'hecho' : 'abrir'} pequeno />
        </span>
      </button>
    )
  }

  return <HuecoAbierto {...props} />
}

function HuecoAbierto({
  hueco,
  titulo,
  series,
  elegido,
  elegir,
  sesion,
  guardar,
  pedirBorrar,
  editandoId,
  alEditar,
  bloqueado,
  deOtroDia,
}: Props) {
  // Si la serie que se editaba se borra, el formulario vuelve a ser el de una nueva.
  const editando = series.find((serie) => serie.id === editandoId) ?? null

  const idElegido = elegido?.id ?? null
  const ultima = useUltimaVez(idElegido, sesion)

  // La serie anterior de hoy con este ejercicio, si la hay: de ella arranca el formulario.
  const anteriorDeHoy = [...series].reverse().find((serie) => serie.ejercicio_id === idElegido)
  const semilla = editando ?? anteriorDeHoy ?? ultima?.series[0] ?? null
  // Sin serie de hoy hay que esperar a la última vez, o el formulario arrancaría
  // vacío y se rellenaría solo un instante después.
  const semillaLista = editando !== null || anteriorDeHoy !== undefined || ultima !== undefined
  // Para guardar: el más alto + 1 y no la cuenta, para que quede la última aunque haya
  // saltos. En pantalla, una serie se numera por su posición.
  const siguiente = series.reduce((mayor, serie) => Math.max(mayor, serie.numero_serie), 0) + 1
  // Un hueco oculto conserva sus series para poder corregirlas, pero no admite nuevas; un
  // ejercicio oculto a mitad de sesión, tampoco (la API no deja elegir algo oculto).
  // Con otra edición abierta (la nota), el formulario de una nueva no se enseña.
  const ejercicioOculto = elegido !== null && elegido.oculto_desde !== null
  // Uno que se quitó de la rutina después de empezar, tampoco (la API no lo acepta).
  const quitado = elegido !== null && !esDelHueco(hueco, elegido.id)
  const admiteNuevas =
    elegido !== null && !ejercicioOculto && !quitado && !hueco.oculto_desde && !bloqueado
  const comodines = hueco.alternativas.map((alternativa) => alternativa.ejercicio)

  async function guardarDesdeFormulario(datos: DatosDeSerie) {
    if (editando) {
      // Editar corrige peso, reps o variante; el ejercicio de la serie no cambia.
      await guardar(
        {
          ...datos,
          ejercicio_id: editando.ejercicio_id,
          numero_serie: editando.numero_serie,
        },
        editando.id,
      )
      alEditar(null)
    } else if (elegido) {
      await guardar({
        ...datos,
        ejercicio_id: elegido.id,
        numero_serie: siguiente,
      })
    }
  }

  return (
    <section className="hueco-abierto">
      <div className="hueco-cabecera">
        <span className="hueco-nombre">{titulo}</span>
        {/* En un hueco oculto en la rutina no se apunta nada, con ningún ejercicio: cambiar
            solo borraría sus series. */}
        {elegido && (comodines.length > 0 || quitado) && !bloqueado && !hueco.oculto_desde && (
          <SelectorDeEjercicio
            principal={hueco.ejercicio_principal}
            comodines={comodines}
            elegido={elegido}
            sesion={sesion}
            elegir={elegir}
          />
        )}
      </div>
      <div className="hueco-datos">
        {objetivoDelEjercicio(hueco, elegido?.id) && (
          <span className="objetivo num">{objetivoDelEjercicio(hueco, elegido?.id)}</span>
        )}
        {hueco.oculto_desde ? (
          <span className="etiqueta-chica">oculto en la rutina</span>
        ) : (
          ejercicioOculto && <span className="etiqueta-chica">oculto</span>
        )}
      </div>

      {/* Sin ninguna vez anterior, se dice, como en el día del historial: si no, el hueco de la
          última vez desaparece sin explicación. */}
      {ultima === null && (
        <div className="ultima-vez">
          <span className="rotulo">Primera vez con este ejercicio</span>
        </div>
      )}
      {ultima && ultima.series.length > 0 && (
        <div className="ultima-vez">
          <span className="rotulo">Última vez · {fechaCorta(ultima.fecha)}</span>
          <FichasUltimaVez
            tipo={(elegido ?? hueco.ejercicio_principal).tipo_registro}
            series={ultima.series}
          />
        </div>
      )}

      {series.length > 0 && (
        <div className="hoy">
          <span className="rotulo hoy-rotulo">{deOtroDia ? 'Este día' : 'Hoy'}</span>
          <ul>
            {series.map((serie, indice) => (
              <li key={serie.id} className={serie.id === editandoId ? 'serie editando' : 'serie'}>
                <span className="serie-numero num">{indice + 1}</span>
                <span className="serie-texto">
                  <span className="serie-carga num">
                    {serieLarga(serie.ejercicio.tipo_registro, serie)}
                  </span>
                  {serie.variante && <span className="serie-variante">{serie.variante}</span>}
                  {pesoCorporalLegible(serie) && (
                    <span className="serie-corporal">{pesoCorporalLegible(serie)}</span>
                  )}
                  {ritmoDeLaSerie(serie) && (
                    <span className="serie-corporal">{ritmoDeLaSerie(serie)}</span>
                  )}
                </span>
                <button
                  type="button"
                  className="boton-icono"
                  aria-label={`Editar la serie ${indice + 1}`}
                  onClick={() => alEditar(serie.id)}
                  disabled={bloqueado}
                >
                  <Icono nombre="editar" pequeno />
                </button>
                <button
                  type="button"
                  className="boton-icono quitar"
                  aria-label={`Borrar la serie ${indice + 1}`}
                  onClick={() => pedirBorrar(serie, indice + 1)}
                  disabled={bloqueado}
                >
                  <Icono nombre="quitar" pequeno />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(editando || admiteNuevas) && semillaLista && (
        <FormularioDeSerie
          key={`${idElegido}-${editando?.id ?? 'nueva'}`}
          numero={editando ? series.indexOf(editando) + 1 : series.length + 1}
          orden={editando?.numero_serie ?? siguiente}
          // Al editar, el tipo de la serie: el elegido puede ser otro si la rutina cambió
          // a mitad de la sesión.
          tipo={(editando?.ejercicio ?? elegido ?? hueco.ejercicio_principal).tipo_registro}
          semilla={semilla}
          editando={editando !== null}
          alGuardar={guardarDesdeFormulario}
          alCancelar={() => alEditar(null)}
        />
      )}

      {quitado && !hueco.oculto_desde && !editando && (
        <p className="nota">
          {elegido.nombre} ya no está en la rutina. Puedes corregir sus series, pero no apuntar más.
          Si eliges otro ejercicio con la flecha, estas series se borrarán.
        </p>
      )}

      {ejercicioOculto && !quitado && !hueco.oculto_desde && !editando && (
        <p className="nota">
          {elegido.nombre} está oculto. Puedes corregir sus series, pero para apuntar más muéstralo
          desde la pestaña Ejercicios.
        </p>
      )}

      {!elegido && (
        <p className="nota">
          Este ejercicio y sus alternativas están ocultos. Muestra alguno desde la pestaña
          Ejercicios para usarlo.
        </p>
      )}
    </section>
  )
}
