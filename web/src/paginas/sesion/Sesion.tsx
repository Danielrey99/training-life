import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { api, ErrorDeApi } from '../../api/cliente'
import type {
  Ejercicio,
  Entrenamiento,
  HuecoDeRutina,
  Intercambio,
  Rutina,
  Serie,
} from '../../api/tipos'
import { AvisoDeshacer } from '../../componentes/AvisoDeshacer'
import { Dialogo } from '../../componentes/Dialogo'
import { Icono } from '../../componentes/Icono'
import { NotaDeSesion } from '../../componentes/NotaDeSesion'
import { Ocultos } from '../../componentes/Ocultos'
import { PantallaEncendida } from '../../componentes/PantallaEncendida'
import { FalloAlCargar } from '../../componentes/Proteccion'
import { ajustes, useAjustes } from '../../utiles/ajustes'
import { seriesALaVista, tituloDeSerieBorrada } from '../../utiles/deshacer'
import { fechaCompleta, fechaTitulo, hoy } from '../../utiles/fechas'
import { serieLarga } from '../../utiles/medidas'
import { arrancarDescanso, descanso, pararDescanso, useDescanso } from '../../utiles/temporizador'
import { seriesObjetivoDe } from '../programas/textos'
import { useVolver } from '../../utiles/volver'
import { BarraDescanso } from './BarraDescanso'
import { BloqueDeHueco, type SerieAGuardar } from './BloqueDeHueco'
import { useBorradoAplazado } from './borradoAplazado'
import { cuerpoDeCancelar } from './cancelar'
import './sesion.css'

// Adónde se va al cancelar una sesión de hoy, y la flecha si no hay pantalla anterior:
// la pantalla de Hoy. *Terminar* lleva en cambio al día en el historial.
const SALIDA = '/'

/**
 * «12/21 series»: las apuntadas sobre la suma de las series del objetivo de cada ejercicio,
 * como el «2/3» de cada uno. Pasarse se lee igual («28/21 series»).
 */
function cuentaDeSeries(hechas: number, objetivo: number) {
  return `${hechas}/${objetivo} series`
}

/**
 * «6 de 7 ejercicios»: los que tienen al menos una serie. El objetivo es una recomendación,
 * así que un ejercicio con menos series de las que pide cuenta como hecho (decisión del autor).
 */
function cuentaDeEjercicios(hechos: number, total: number) {
  return `${hechos} de ${total} ${total === 1 ? 'ejercicio' : 'ejercicios'}`
}

/**
 * El ejercicio con el que arranca un hueco: el de la última serie de hoy si ya
 * se empezó (quien cambió al comodín sigue con él); si no, el principal; y si el
 * principal está oculto, el primer comodín visible. Nulo si no queda ninguno.
 */
function ejercicioInicial(hueco: HuecoDeRutina, series: Serie[]): Ejercicio | null {
  const opciones = [
    hueco.ejercicio_principal,
    ...hueco.alternativas.map((alternativa) => alternativa.ejercicio),
  ]
  const ultima = series.filter((serie) => serie.slot_id === hueco.id).at(-1)
  const deHoy = opciones.find((ejercicio) => ejercicio.id === ultima?.ejercicio_id)
  // El de una serie que ya no está en el hueco (se quitó de la rutina a mitad de la sesión)
  // sigue siendo el suyo: con el principal, sus series parecerían de otro ejercicio.
  return (
    deHoy ??
    ultima?.ejercicio ??
    opciones.find((ejercicio) => ejercicio.oculto_desde === null) ??
    null
  )
}

/**
 * E2 · La sesión en curso: se registra serie a serie, hueco a hueco.
 *
 * Cada serie viaja a la API en cuanto se guarda, en vez de acumularlas para el
 * final: una sesión dura más de una hora y cerrar la pestaña sin querer no puede
 * llevarse el entrenamiento. Por lo mismo, la sesión va en la URL
 * (`/sesion/{id}`): se puede salir a otras pantallas, recargar o volver más
 * tarde, y todo sigue ahí hasta *Terminar* o *Cancelar*.
 */
export function Sesion() {
  const { entrenamientoId } = useParams()
  const navegar = useNavigate()
  const volverAtras = useVolver()
  const desdeSuDia = (useLocation().state as { desdeSuDia?: boolean } | null)?.desdeSuDia ?? false

  const [sesion, setSesion] = useState<Entrenamiento | null>(null)
  const [rutina, setRutina] = useState<Rutina | null>(null)
  const [error, setError] = useState<unknown>(null)

  const [abierto, setAbierto] = useState<number | null>(null)
  const [elegidos, setElegidos] = useState<Record<number, Ejercicio | null>>({})
  // Si borrar de verdad una serie falla, vuelve a la lista y se dice por qué.
  const [falloAlBorrar, setFalloAlBorrar] = useState<string | null>(null)
  // La ✕ de una serie no pregunta: la esconde y la borra al acabar el aviso de *Deshacer*.
  const { pendiente, aplazar, confirmar, olvidar } = useBorradoAplazado(async (serie: Serie) => {
    try {
      await api.borrarSerie(serie.entrenamiento_id, serie.id)
    } catch (fallo) {
      // Ya no estaba (se borró en otro sitio): el resultado es el que se quería.
      if (!(fallo instanceof ErrorDeApi && fallo.estado === 404)) {
        setFalloAlBorrar(fallo instanceof Error ? fallo.message : String(fallo))
        return
      }
    }
    setSesion(
      (previa) => previa && { ...previa, series: previa.series.filter((s) => s.id !== serie.id) },
    )
  })
  // Elegir otro ejercicio en un hueco que ya tiene series: se pregunta, porque en cada hueco
  // se hace un solo ejercicio por sesión y cambiar borra las series que había. `de` es el
  // ejercicio de esas series, guardado al preguntar: mientras se borran, el diálogo sigue
  // abierto y pueden no quedar series de las que sacarlo.
  const [aCambiar, setACambiar] = useState<{
    hueco: HuecoDeRutina
    ejercicio: Ejercicio
    de: string
  } | null>(null)
  // `salir`: la flecha en un día pasado sin series pero con nota (se pregunta antes de borrar).
  const [confirmando, setConfirmando] = useState<'terminar' | 'cancelar' | 'salir' | null>(null)
  // Las ediciones van de una en una: una serie o la nota, y mientras tanto el resto se
  // queda en gris (otros lápices, las ✕, los demás huecos, Terminar y Cancelar).
  const [editandoSerie, setEditandoSerie] = useState<number | null>(null)
  const [notaAbierta, setNotaAbierta] = useState(false)
  // El aviso de que la sesión tenía series que aquí no se veían, y no se ha borrado nada.
  const [haCambiado, setHaCambiado] = useState<string | null>(null)
  // El intercambio que se puede deshacer al cancelar, leído al pulsar *Cancelar sesión*.
  const [intercambio, setIntercambio] = useState<Intercambio | null>(null)
  const [verOcultos, setVerOcultos] = useState(false)
  const hayAbierta = editandoSerie !== null || notaAbierta
  const {
    descanso: { activo: conTemporizador },
    pantallaEncendida,
  } = useAjustes()
  const enMarcha = useDescanso()

  useEffect(() => {
    let vigente = true
    async function cargar() {
      try {
        const leida = await api.entrenamiento(Number(entrenamientoId))
        // La rutina se pide aunque esté oculta: la sesión se tiene que poder terminar.
        const suRutina = await api.rutina(leida.rutina_id)
        if (!vigente) return

        const huecos = suRutina.slots
        const iniciales: Record<number, Ejercicio | null> = {}
        for (const hueco of huecos) iniciales[hueco.id] = ejercicioInicial(hueco, leida.series)

        // Se abre el primer hueco sin terminar: es por donde se va.
        const pendiente = huecos
          .filter((hueco) => !hueco.oculto_desde)
          .sort((uno, otro) => uno.orden - otro.orden)
          .find(
            (hueco) =>
              leida.series.filter((s) => s.slot_id === hueco.id).length <
              seriesObjetivoDe(hueco, iniciales[hueco.id]?.id),
          )

        setSesion(leida)
        setRutina(suRutina)
        setElegidos(iniciales)
        setAbierto(pendiente?.id ?? null)
      } catch (fallo) {
        if (!vigente) return
        // Una sesión que ya no existe (se canceló, o la URL viene mal copiada) no
        // puede dejar la pantalla en blanco: se vuelve a la salida.
        if (fallo instanceof ErrorDeApi && fallo.estado === 404) navegar(SALIDA, { replace: true })
        else setError(fallo)
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [entrenamientoId, navegar])

  // Al ocultarse la pestaña del navegador, la serie que esperaba se borra ya: puede que no se
  // vuelva a ella, o que el navegador la cierre. Al cerrar la pantalla, ya lo hace el borrado
  // aplazado.
  useEffect(() => {
    function alOcultarse() {
      if (document.visibilityState === 'hidden') void confirmar()
    }
    document.addEventListener('visibilitychange', alOcultarse)
    return () => document.removeEventListener('visibilitychange', alOcultarse)
  }, [confirmar])

  if (error) return <FalloAlCargar fallo={error} />
  if (!sesion || !rutina) return <p className="aviso">Cargando…</p>

  const activa = sesion
  // Las que se ven y cuentan: todas menos la que espera a borrarse, que ya ha desaparecido de
  // la pantalla. Para la API, en cambio, sigue existiendo hasta que se borre de verdad.
  const series = seriesALaVista(activa.series, pendiente?.serie.id ?? null)

  // Un hueco oculto no se ofrece, pero si ya tiene series de esta sesión se sigue
  // enseñando: si no, desaparecerían sin explicación.
  const huecos = rutina.slots
    .filter((hueco) => !hueco.oculto_desde || series.some((serie) => serie.slot_id === hueco.id))
    .sort((uno, otro) => uno.orden - otro.orden)

  const deHueco = (hueco: HuecoDeRutina) =>
    series
      .filter((serie) => serie.slot_id === hueco.id)
      .sort((una, otra) => una.numero_serie - otra.numero_serie)
  const visibles = huecos.filter((hueco) => !hueco.oculto_desde)
  const ocultosConSeries = huecos.filter((hueco) => hueco.oculto_desde)
  const hechos = visibles.filter((hueco) => deHueco(hueco).length > 0).length
  const objetivo = visibles.reduce(
    (suma, hueco) => suma + seriesObjetivoDe(hueco, elegidos[hueco.id]?.id),
    0,
  )
  const textoDeSeries = cuentaDeSeries(series.length, objetivo)
  const textoDeEjercicios = cuentaDeEjercicios(hechos, visibles.length)

  // La pantalla de la que cuelga, para cancelar y para la flecha si no hay pantalla
  // anterior. Una sesión de un día pasado se apunta desde el calendario: va a su día (o
  // al mes, si aún no tiene series y no hay día que ver).
  const deOtroDia = activa.fecha < hoy()
  const mes = `/historial?mes=${activa.fecha.slice(0, 7)}`
  const padre = !deOtroDia ? SALIDA : series.length > 0 ? `/historial/${activa.fecha}` : mes
  const alCancelar = deOtroDia ? mes : SALIDA

  // Salir de la sesión de un día pasado sin ninguna serie: no se hizo nada, así que no se
  // guarda. Sin nota se borra sin preguntar, antes de navegar para que la pantalla de destino
  // no la lea, y solo si sigue vacía: una serie o una nota a medio guardar da 409 y se queda.
  // Si falla, se sale igual. Con nota se pregunta si borrarla o conservarla.
  const sinSeriesConNota = series.length === 0 && activa.notas !== null
  async function volver() {
    // La que esperaba se borra antes: salir sin series borra la sesión, y solo si está vacía.
    await confirmar()
    if (deOtroDia && sinSeriesConNota) {
      setConfirmando('salir')
      return
    }
    if (deOtroDia && series.length === 0) {
      try {
        await api.borrarSesionVacia(activa.id)
      } catch {
        // La sesión se queda como estaba; no es motivo para no dejar salir.
      }
    }
    volverAtras(padre)
  }

  const cifras = `${textoDeSeries} · ${textoDeEjercicios}`

  // La barra del descanso, solo en la sesión de hoy y si el descanso es de ella. Con el
  // temporizador apagado no sale nada (decisión del autor).
  // `en_curso` se leyó al abrir la pantalla: si sigue abierta pasada la medianoche, la sesión
  // ya no es la de hoy aunque lo diga.
  const deHoy = activa.en_curso && activa.fecha === hoy()
  const conBarra = conTemporizador && deHoy && enMarcha?.sesionId === activa.id

  /** Quita el descanso si es de esta sesión: al terminarla, cancelarla o borrarla. */
  function pararElDescanso() {
    if (descanso()?.sesionId === activa.id) pararDescanso()
  }

  async function guardar(huecoId: number, datos: SerieAGuardar, serieId?: number) {
    const cuerpo = { ...datos, slot_id: huecoId }
    const guardada = serieId
      ? await api.actualizarSerie(activa.id, serieId, cuerpo)
      : await api.crearSerie(activa.id, cuerpo)
    // Una serie nueva de la sesión de hoy empieza el descanso hasta la siguiente; corregir
    // una ya guardada no.
    // El día se mira ahora y no al pintar: puede haber pasado la medianoche.
    const sigueSiendoHoy = activa.en_curso && activa.fecha === hoy()
    if (!serieId && sigueSiendoHoy && ajustes().descanso.activo) arrancarDescanso(activa.id)
    // Sobre el estado más reciente y no sobre `activa`: quien llama viene de un
    // await, y otra serie guardada entretanto se perdería.
    setSesion(
      (previa) =>
        previa && {
          ...previa,
          series: serieId
            ? previa.series.map((serie) => (serie.id === serieId ? guardada : serie))
            : [...previa.series, guardada],
        },
    )
  }

  /**
   * Borra algo de la sesión solo si tiene las series que se ven aquí. Si tiene otras (la misma
   * sesión abierta en otro sitio), no se borra nada: las trae, lo dice y devuelve `false`. No
   * repite la acción sola: primero la persona tiene que verlas.
   */
  async function borrarLoQueSeVe(accion: () => Promise<void>): Promise<boolean> {
    try {
      await accion()
      return true
    } catch (fallo) {
      if (!(fallo instanceof ErrorDeApi) || fallo.estado !== 409) throw fallo
      try {
        const leida = await api.entrenamiento(activa.id)
        const suRutina = await api.rutina(leida.rutina_id)
        setSesion(leida)
        setRutina(suRutina)
        // Solo los huecos con series: en los demás, el elegido es lo que se iba a hacer.
        setElegidos((previos) => {
          const nuevos = { ...previos }
          for (const hueco of suRutina.slots) {
            if (leida.series.some((serie) => serie.slot_id === hueco.id)) {
              nuevos[hueco.id] = ejercicioInicial(hueco, leida.series)
            }
          }
          return nuevos
        })
      } catch {
        // Sin poder leerlas, el motivo sale en el propio diálogo: no se ha borrado nada.
        throw fallo
      }
      setConfirmando(null)
      setACambiar(null)
      setHaCambiado(fallo.message)
      return false
    }
  }

  /**
   * Borra la sesión entera. Con todas sus series, también la que espera a borrarse: sigue en
   * la sesión hasta entonces. Si se borra, ya no queda nada que borrar al salir.
   */
  async function borrarLaSesion(deshacerIntercambio = false) {
    const borrada = await borrarLoQueSeVe(() =>
      api.borrarEntrenamiento(
        activa.id,
        activa.series.map((serie) => serie.id),
        deshacerIntercambio,
      ),
    )
    if (borrada) olvidar()
    return borrada
  }

  /** *Cancelar sesión*: pregunta, y si se empezó intercambiando, ofrece deshacerlo. */
  async function pedirCancelar() {
    let aviso: Intercambio | null = null
    if (!deOtroDia) {
      try {
        aviso = (await api.avisoDeBorrarEntrenamiento(activa.id)).intercambio
      } catch {
        // Sin saberlo se pregunta como siempre: no es motivo para no dejar cancelar.
      }
    }
    setIntercambio(aviso)
    setConfirmando('cancelar')
  }

  /** Confirmado: se borra y se sale. */
  async function cancelarLaSesion(deshacerIntercambio = false) {
    if (!(await borrarLaSesion(deshacerIntercambio))) return
    pararElDescanso()
    navegar(alCancelar, { replace: true })
  }

  function elegirEjercicio(hueco: HuecoDeRutina, ejercicio: Ejercicio) {
    setElegidos((previos) => ({ ...previos, [hueco.id]: ejercicio }))
  }

  function pedirElegir(hueco: HuecoDeRutina, ejercicio: Ejercicio) {
    if (elegidos[hueco.id]?.id === ejercicio.id) return
    // Sin series no hay nada que perder: se cambia sin preguntar.
    if (deHueco(hueco).length === 0) elegirEjercicio(hueco, ejercicio)
    else setACambiar({ hueco, ejercicio, de: deHueco(hueco)[0].ejercicio.nombre })
  }

  /**
   * Borra de una vez las series que había en el hueco y pasa al ejercicio elegido. Si
   * falla, no se ha borrado ninguna: el diálogo lo dice y todo sigue como estaba.
   */
  async function cambiarDeEjercicio(hueco: HuecoDeRutina, ejercicio: Ejercicio) {
    // La que esperaba, antes: si es de este hueco, la API pide las que quedan, sin ella.
    await confirmar()
    const suyas = deHueco(hueco).map((serie) => serie.id)
    if (!(await borrarLoQueSeVe(() => api.borrarSeriesDelHueco(activa.id, hueco.id, suyas)))) return
    setSesion(
      (previa) =>
        previa && { ...previa, series: previa.series.filter((s) => s.slot_id !== hueco.id) },
    )
    elegirEjercicio(hueco, ejercicio)
    setACambiar(null)
  }

  function bloque(hueco: HuecoDeRutina) {
    const clave = hueco.id
    const elegido = elegidos[clave] ?? null
    // La posición entre los visibles, como en el día del historial: uno oculto que ya
    // tiene series sale sin número (y al final, plegado) y no mueve el de los demás.
    const posicion = visibles.indexOf(hueco) + 1
    const nombre = elegido?.nombre ?? hueco.ejercicio_principal.nombre
    const titulo = posicion > 0 ? `${posicion} · ${nombre}` : nombre
    return (
      <BloqueDeHueco
        key={clave}
        hueco={hueco}
        titulo={titulo}
        series={deHueco(hueco)}
        elegido={elegido}
        elegir={(ejercicio) => pedirElegir(hueco, ejercicio)}
        abierto={abierto === clave}
        abrir={() => setAbierto(clave)}
        editandoId={editandoSerie}
        alEditar={setEditandoSerie}
        bloqueado={hayAbierta}
        deOtroDia={deOtroDia}
        sesion={activa}
        guardar={(datos, serieId) => guardar(hueco.id, datos, serieId)}
        pedirBorrar={(serie, numero) => void aplazar(serie, numero)}
      />
    )
  }

  return (
    <div
      className={['sesion', conBarra && 'con-descanso', pendiente && 'con-aviso']
        .filter(Boolean)
        .join(' ')}
    >
      <header className="sesion-cabecera">
        <button
          type="button"
          className="boton-icono"
          aria-label="Volver"
          onClick={() => void volver()}
        >
          <Icono nombre="volver" />
        </button>
        <div className="sesion-titulo">
          <h1>{rutina.nombre}</h1>
          {/* La fecha de un día pasado es larga ("Miércoles 30 de septiembre") y no cabe con
              las cifras: va en su propia línea, en vez de partirse por cualquier sitio. */}
          {deOtroDia ? (
            <>
              <p>{fechaTitulo(activa.fecha)}</p>
              <p>{cifras}</p>
            </>
          ) : (
            <p>
              {fechaTitulo(activa.fecha)} · {cifras}
            </p>
          )}
          {/* Si la sesión cuenta otro día, que se note: es "el Push del lunes", no el de hoy.
              Sin el nombre de la rutina, que ya va en el título (como en el día del historial). */}
          {activa.cubre_fecha && activa.cubre_fecha !== activa.fecha && (
            <span className="sesion-cuenta">
              {activa.cubre_fecha < activa.fecha ? 'Recuperado' : 'Adelantado'} del{' '}
              {fechaCompleta(activa.cubre_fecha)}
            </span>
          )}
        </div>
        {/* Del ancho de la flecha de volver, para que el título quede centrado. */}
        <span className="sesion-hueco-derecho" />
      </header>

      <div className="huecos">{visibles.map((hueco) => bloque(hueco))}</div>

      {/* Los ocultos en la rutina con series de hoy, al final y plegados, como en las demás
          listas: arriba quedan los que se están haciendo, en orden. */}
      <Ocultos
        cuantos={ocultosConSeries.length}
        singular="ejercicio oculto en la rutina"
        plural="ejercicios ocultos en la rutina"
        abierto={verOcultos}
        alAlternar={() => setVerOcultos(!verOcultos)}
      />
      {verOcultos && ocultosConSeries.length > 0 && (
        <div className="huecos">{ocultosConSeries.map((hueco) => bloque(hueco))}</div>
      )}

      {/* La nota se puede escribir en cualquier momento, no solo al terminar: si hay que
          esperar al final, se olvida lo que se quería apuntar. */}
      <NotaDeSesion
        nota={activa.notas}
        editable
        abierta={notaAbierta}
        alAbrir={() => setNotaAbierta(true)}
        alCerrar={() => setNotaAbierta(false)}
        bloqueada={hayAbierta}
        alGuardar={async (nota) => {
          const guardada = await api.actualizarEntrenamiento(activa.id, {
            fecha: activa.fecha,
            notas: nota,
          })
          setSesion(guardada)
        }}
      />

      {/* Una sesión terminada se corrige desde el historial: aquí ya no se termina ni se cancela. */}
      {activa.terminada_en === null && (
        <div className="sesion-pie">
          <button
            type="button"
            className="boton"
            onClick={() => setConfirmando('terminar')}
            disabled={hayAbierta}
          >
            Terminar sesión
          </button>
          <button
            type="button"
            className="boton boton-texto peligro"
            onClick={() => void pedirCancelar()}
            disabled={hayAbierta}
          >
            Cancelar sesión
          </button>
        </div>
      )}

      {haCambiado && (
        <Dialogo
          titulo="La sesión ha cambiado"
          cuerpo={haCambiado}
          soloAviso="Entendido"
          alCancelar={() => setHaCambiado(null)}
        />
      )}

      {falloAlBorrar && (
        <Dialogo
          titulo="No se ha borrado la serie"
          cuerpo={falloAlBorrar}
          soloAviso="Entendido"
          alCancelar={() => setFalloAlBorrar(null)}
        />
      )}

      {aCambiar && (
        <Dialogo
          titulo={`¿Cambiar a ${aCambiar.ejercicio.nombre}?`}
          cuerpo={(() => {
            const series = deHueco(aCambiar.hueco)
            const cuantas =
              series.length === 1
                ? 'Se borrará la serie'
                : `Se borrarán las ${series.length} series`
            return `${cuantas} de ${aCambiar.de} de ${deOtroDia ? 'este día' : 'hoy'}.`
          })()}
          confirmar="Cambiar"
          peligro
          alConfirmar={() => cambiarDeEjercicio(aCambiar.hueco, aCambiar.ejercicio)}
          alCancelar={() => setACambiar(null)}
        />
      )}

      {(confirmando === 'salir' || confirmando === 'terminar') && sinSeriesConNota && (
        // Sin series pero con nota: se pregunta, al salir de un día pasado y al terminar,
        // porque borrarla se lleva la nota (decisión del autor).
        <Dialogo
          titulo="¿Borrar la sesión?"
          cuerpo="No has apuntado ninguna serie, pero tiene una nota. Si la conservas, seguirá en la pestaña Entrenar para que apuntes las series más tarde. Si la borras, se pierde también la nota."
          // Conservar, en verde y arriba: no se pierde nada. Borrar, en rojo debajo (decisión
          // del autor, 12-12-2026).
          confirmar="Conservar"
          alConfirmar={async () => volverAtras(padre)}
          otra={{
            texto: 'Borrar',
            peligro: true,
            alElegir: async () => {
              if (!(await borrarLaSesion())) return
              pararElDescanso()
              navegar(alCancelar, { replace: true })
            },
          }}
          // No «Cancelar»: junto a «Borrar» y «Conservar» no se sabría qué cancela.
          cancelar="Seguir apuntando"
          alCancelar={() => setConfirmando(null)}
        />
      )}

      {confirmando === 'terminar' && series.length === 0 && activa.notas === null && (
        // Una sesión sin series no se hizo: se cancela en vez de quedar como un día
        // vacío en el historial, y el diálogo lo avisa (decisión del autor).
        <Dialogo
          titulo="¿Terminar la sesión?"
          cuerpo="No has apuntado ninguna serie, así que la sesión se cancelará, como si no la hubieras empezado."
          confirmar="Terminar"
          alConfirmar={async () => {
            // Solo si de verdad sigue vacía: con la misma sesión abierta en dos sitios, esta
            // pantalla puede no haberse enterado de las series del otro. La que esperaba a
            // borrarse, antes, o no estaría vacía.
            await confirmar()
            if (!(await borrarLoQueSeVe(() => api.borrarSesionVacia(activa.id)))) return
            pararElDescanso()
            navegar(alCancelar, { replace: true })
          }}
          alCancelar={() => setConfirmando(null)}
        />
      )}

      {confirmando === 'terminar' && series.length > 0 && (
        <Dialogo
          titulo="¿Terminar la sesión?"
          cuerpo={`Llevas ${textoDeSeries} en ${textoDeEjercicios}. Podrás revisarla y corregirla después en la pestaña Historial.`}
          confirmar="Terminar"
          alConfirmar={async () => {
            // Terminada, la que esperaba ya no se ve en ningún sitio: se borra antes.
            await confirmar()
            await api.terminarEntrenamiento(activa.id)
            pararElDescanso()
            // Si se abrió desde su día (Seguir apuntando), se vuelve a él; si no, el día
            // sustituye a la sesión, para que volver desde él no lleve a ella ya terminada.
            if (desdeSuDia) navegar(-1)
            else navegar(`/historial/${activa.fecha}`, { replace: true })
          }}
          alCancelar={() => setConfirmando(null)}
        />
      )}

      {confirmando === 'cancelar' && (
        <Dialogo
          titulo="¿Cancelar la sesión?"
          cuerpo={cuerpoDeCancelar(series.length, rutina.nombre, intercambio)}
          confirmar={
            intercambio ? `Cancelar y volver a ${intercambio.tocaba.nombre}` : 'Cancelar sesión'
          }
          // No «Cancelar»: junto a «Cancelar sesión» no se sabría cuál cancela qué.
          cancelar="Seguir"
          peligro
          alConfirmar={() => cancelarLaSesion(intercambio !== null)}
          otra={
            intercambio
              ? {
                  texto: `Cancelar y dejar ${rutina.nombre}`,
                  peligro: true,
                  alElegir: () => cancelarLaSesion(),
                }
              : undefined
          }
          alCancelar={() => setConfirmando(null)}
        />
      )}

      {/* Fijos encima de las pestañas: el aviso de la serie borrada sobre la barra del
          descanso. */}
      {(pendiente || conBarra) && (
        <div className="pie-fijo">
          {pendiente && (
            <AvisoDeshacer
              titulo={tituloDeSerieBorrada(pendiente.numero)}
              detalle={`${serieLarga(pendiente.serie.ejercicio.tipo_registro, pendiente.serie)}${
                pendiente.serie.variante ? ` · ${pendiente.serie.variante}` : ''
              }`}
              clave={pendiente.clave}
              alDeshacer={olvidar}
              alAcabar={() => void confirmar()}
            />
          )}
          {conBarra && <BarraDescanso descanso={enMarcha} />}
        </div>
      )}
      {/* Solo en la sesión de hoy: al apuntar un día pasado no hace falta. */}
      {pantallaEncendida && deHoy && <PantallaEncendida />}
    </div>
  )
}
