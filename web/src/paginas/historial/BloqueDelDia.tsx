import { esDelHueco, objetivoDelEjercicio } from '../programas/textos'
import { Link } from 'react-router-dom'

import type { Ejercicio, HuecoDeRutina, Serie, SesionHistorial } from '../../api/tipos'
import { Icono } from '../../componentes/Icono'
import { fechaCompleta } from '../../utiles/fechas'
import { pesoCorporalLegible, ritmoDeLaSerie, serieLarga } from '../../utiles/medidas'
import { FichasUltimaVez } from '../sesion/FichasUltimaVez'
import { FormularioDeSerie, type DatosDeSerie } from '../sesion/FormularioDeSerie'
import { SelectorDeEjercicio } from '../sesion/SelectorDeEjercicio'
import type { Abierta } from './Dia'

/** Un bloque del día: un hueco de la rutina. */
export type Bloque = {
  clave: string
  hueco: HuecoDeRutina
  // El de sus series; en un hueco que ese día se quedó sin series, el elegido en el
  // borrador o, si no, el primero que se puede elegir (el principal, o el primer comodín
  // si está oculto).
  ejercicio: Ejercicio
  series: Serie[]
  // La última vez con ese ejercicio, en la rutina que fuera, antes de este día; nula si no hay.
  ultima: SesionHistorial | null
}

export type Insignia = { texto: string; clase: 'mejor' | 'igual' | 'peor' }

// `clase`: si el ejercicio mejoró (lo decide el 1RM); `insignias`: qué cambió, una por
// cosa ("+1 kg", "−3 reps"), y al final la del 1RM con su flecha.
export type Mejora = { clase: Insignia['clase']; insignias: Insignia[] }

type Props = {
  bloque: Bloque
  // La posición entre los huecos visibles; 0 si no lleva número.
  numero: number
  mejora: Mejora | null
  sesion: { id: number; fecha: string }
  editando: boolean
  // Lo que hay abierto en el día: una sola cosa a la vez, y con otra abierta todo lo de
  // este bloque se queda en gris.
  abierta: Abierta | null
  alAbrir: (abierta: Abierta) => void
  alCerrar: () => void
  alBorrarSerie: (serie: Serie, numero: number) => void
  // Elegir otro ejercicio en un hueco sin series: no hay nada que confirmar.
  alElegir: (ejercicio: Ejercicio) => void
  // Elegir otro ejercicio en un hueco que ya tiene series: lo confirma el día, que borra esas series.
  alPedirCambiar: (ejercicio: Ejercicio) => void
  // Cambiar o añadir una serie solo toca el borrador del día: se guarda con Guardar arriba.
  alCambiarSerie: (serie: Serie, datos: DatosDeSerie) => void
  alAnadirSerie: (ejercicio: Ejercicio, numero: number, datos: DatosDeSerie) => void
}

/**
 * Un hueco en el día del historial: sus series, cómo le fue frente a la última vez y
 * esa última vez en fichas.
 *
 * Con Editar, cada serie gana su lápiz y su ✕, y el bloque un *+ Añadir serie* para
 * la que se olvidó apuntar. Las ediciones van de una en una: con un formulario abierto
 * en cualquier parte del día, lo de este bloque se queda en gris. Un hueco que ese día se quedó sin series solo sale al
 * editar, para poder añadírselas, y si tiene comodines lleva la misma flecha que en
 * la sesión para elegir con qué ejercicio.
 */
export function BloqueDelDia({
  bloque,
  numero,
  mejora,
  sesion,
  editando,
  abierta,
  alAbrir,
  alCerrar,
  alBorrarSerie,
  alElegir,
  alPedirCambiar,
  alCambiarSerie,
  alAnadirSerie,
}: Props) {
  const editandoSerie = abierta?.tipo === 'serie' ? abierta.id : null
  const anadiendo = abierta?.tipo === 'anadir' && abierta.clave === bloque.clave
  // Hay algo abierto (aquí o en otra parte): no se puede abrir nada más.
  const bloqueado = abierta !== null

  const { hueco, series, ejercicio } = bloque
  const vacio = series.length === 0
  const principal = hueco.ejercicio_principal
  // Uno que se quitó de la rutina después de hacerlo: ni es alternativa ni admite más series
  // (la API no lo acepta).
  const quitado = !esDelHueco(hueco, ejercicio.id)
  const esComodin = principal.id !== ejercicio.id && !quitado
  // Las series nuevas, solo en un hueco visible y con un ejercicio visible: el backend no
  // admite ninguna de las dos cosas ocultas.
  const admiteNuevas = editando && !hueco.oculto_desde && !ejercicio.oculto_desde && !quitado
  const oculto = Boolean(hueco.oculto_desde || ejercicio.oculto_desde)
  const comodines = hueco.alternativas.map((alternativa) => alternativa.ejercicio)
  // La flecha sale si hay otro ejercicio visible al que cambiar, también con el de este día
  // oculto: es la forma de seguir con el hueco sin volver a mostrarlo, como en la sesión.
  const hayOtro = [principal, ...comodines].some(
    (otro) => otro.id !== ejercicio.id && !otro.oculto_desde,
  )
  // Para guardar, como en la sesión: en pantalla, una serie se numera por su posición.
  const siguiente = series.reduce((mayor, serie) => Math.max(mayor, serie.numero_serie), 0) + 1
  // Arranca con la última serie del bloque o, si no tiene, con la última vez, que el día
  // ya da del ejercicio que se va a apuntar.
  const semilla = series.at(-1) ?? bloque.ultima?.series[0] ?? null

  return (
    <section className={vacio ? 'dia-hueco vacio' : 'dia-hueco'}>
      <div className="dia-hueco-cabecera">
        <h2>
          {numero > 0 && `${numero} · `}
          {ejercicio.nombre}
        </h2>
        {/* Elegir con qué ejercicio se hizo es parte de añadir la serie: la flecha sigue en
            el hueco al que se añade, y solo desaparece si lo abierto es otra cosa. */}
        {editando &&
          !hueco.oculto_desde &&
          (vacio ? !bloqueado || anadiendo : !bloqueado) &&
          hayOtro && (
            <SelectorDeEjercicio
              principal={principal}
              comodines={comodines}
              elegido={ejercicio}
              sesion={sesion}
              elegir={(otro) => (vacio ? alElegir(otro) : alPedirCambiar(otro))}
            />
          )}
        {/* A la gráfica de este ejercicio; con Editar no, que la pantalla se queda quieta. */}
        {!vacio && !editando && (
          <Link
            to={`/progresion/${ejercicio.id}`}
            className="boton-icono dia-progresion"
            aria-label={`Ver la progresión de ${ejercicio.nombre}`}
          >
            <Icono nombre="abrir" pequeno />
          </Link>
        )}
      </div>
      {/* El objetivo, debajo del nombre y aparte de las mejoras: es lo que pide la rutina,
          no cómo fue el día. En su línea, para que no se mueva con el largo del nombre. */}
      {(objetivoDelEjercicio(hueco, ejercicio.id) || oculto) && (
        <div className="dia-objetivo-fila">
          {objetivoDelEjercicio(hueco, ejercicio.id) && (
            <span className="dia-objetivo num">{objetivoDelEjercicio(hueco, ejercicio.id)}</span>
          )}
          {oculto && (
            <span className="etiqueta-chica">
              {hueco.oculto_desde ? 'oculto en la rutina' : 'oculto'}
            </span>
          )}
        </div>
      )}
      {mejora && (
        <div className="dia-insignias">
          {mejora.insignias.map((insignia) => (
            <span key={insignia.texto} className={`dia-mejora num ${insignia.clase}`}>
              {insignia.texto}
            </span>
          ))}
        </div>
      )}

      {vacio && <p className="rotulo dia-primera">Ese día no se apuntó ninguna serie</p>}
      <ul>
        {series.map((serie, indice) => (
          <li key={serie.id}>
            <div className={serie.id === editandoSerie ? 'serie editando' : 'serie'}>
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
              {editando && (
                <>
                  <button
                    type="button"
                    className="boton-icono"
                    aria-label={`Editar la serie ${indice + 1}`}
                    onClick={() => alAbrir({ tipo: 'serie', id: serie.id })}
                    disabled={bloqueado}
                  >
                    <Icono nombre="editar" pequeno />
                  </button>
                  <button
                    type="button"
                    className="boton-icono quitar"
                    aria-label={`Borrar la serie ${indice + 1}`}
                    onClick={() => alBorrarSerie(serie, indice + 1)}
                    disabled={bloqueado}
                  >
                    <Icono nombre="quitar" pequeno />
                  </button>
                </>
              )}
            </div>
            {editando && serie.id === editandoSerie && (
              <FormularioDeSerie
                numero={indice + 1}
                orden={serie.numero_serie}
                tipo={ejercicio.tipo_registro}
                semilla={serie}
                editando
                textoGuardar="Aplicar"
                alGuardar={async (datos) => alCambiarSerie(serie, datos)}
                alCancelar={alCerrar}
              />
            )}
          </li>
        ))}
      </ul>

      {admiteNuevas &&
        (anadiendo ? (
          <FormularioDeSerie
            key={`${ejercicio.id}-${siguiente}`}
            numero={series.length + 1}
            orden={siguiente}
            tipo={ejercicio.tipo_registro}
            semilla={semilla}
            editando={false}
            enLinea
            textoGuardar="Añadir"
            alGuardar={async (datos) => alAnadirSerie(ejercicio, siguiente, datos)}
            alCancelar={alCerrar}
          />
        ) : (
          <button
            type="button"
            className="boton boton-texto atajo dia-anadir-serie"
            onClick={() => alAbrir({ tipo: 'anadir', clave: bloque.clave })}
            disabled={bloqueado}
          >
            + Añadir serie
          </button>
        ))}

      {editando && quitado && !hueco.oculto_desde && (
        <p className="nota">
          {ejercicio.nombre} ya no está en la rutina. Puedes corregir sus series, pero no apuntar
          más. Si eliges otro ejercicio con la flecha, estas series se borrarán.
        </p>
      )}
      {editando && ejercicio.oculto_desde && !quitado && !hueco.oculto_desde && (
        <p className="nota">
          {ejercicio.nombre} está oculto. Puedes corregir sus series, pero para apuntar más
          muéstralo desde la pestaña Ejercicios.
        </p>
      )}
      {editando && hueco.oculto_desde && (
        <p className="nota">
          {ejercicio.nombre} está oculto en esta rutina. Puedes corregir sus series, pero para
          apuntar más muéstralo en la rutina desde la pestaña Programas.
        </p>
      )}

      {!vacio && (
        <div className="dia-vez">
          {bloque.ultima ? (
            <>
              <span className="rotulo">Última vez · {fechaCompleta(bloque.ultima.fecha)}</span>
              <FichasUltimaVez tipo={ejercicio.tipo_registro} series={bloque.ultima.series} />
            </>
          ) : (
            <span className="rotulo dia-primera">Primera vez con este ejercicio</span>
          )}
        </div>
      )}
      {esComodin && (
        <div className="dia-pie">
          <span>En lugar de {principal.nombre}</span>
          <span className="etiqueta-chica">alternativa</span>
        </div>
      )}
    </section>
  )
}
