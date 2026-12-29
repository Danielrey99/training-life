/**
 * E2 · La sesión: se registra serie a serie, hueco a hueco. Puerto de
 * `web/src/paginas/sesion/Sesion.tsx`: mismo estado, mismas llamadas y mismos textos.
 *
 * Cada serie se guarda en cuanto se apunta, en vez de acumularlas para el final: una sesión
 * dura más de una hora, y cerrar la app sin querer no puede llevarse el entrenamiento. Se
 * puede salir a otras pantallas o cerrar la app, y todo sigue ahí hasta Terminar o Cancelar.
 *
 * Como en la web: terminar lleva al día en el historial; cancelar, a Entrenar o, si la sesión
 * es de un día pasado, a su mes del calendario; y la flecha, a la pantalla de la que cuelga.
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, BackHandler, Pressable, StyleSheet, Text, Vibration, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { AvisoDeshacer } from '../../componentes/AvisoDeshacer'
import { Boton } from '../../componentes/Boton'
import { Desplazable } from '../../componentes/Desplazable'
import { Dialogo } from '../../componentes/Dialogo'
import { FalloAlCargar } from '../../componentes/FalloAlCargar'
import { Icono } from '../../componentes/Icono'
import { NotaDeSesion } from '../../componentes/NotaDeSesion'
import { Ocultos } from '../../componentes/Ocultos'
import { PantallaEncendida } from '../../componentes/PantallaEncendida'
import type {
  Ejercicio,
  Entrenamiento,
  HuecoDeRutina,
  Intercambio,
  Rutina,
  Serie,
} from '../../logica/tipos'
import { api, ErrorDeApi } from '../../plataforma/api'
import { useColores } from '../../tema'
import { fechaCompleta, fechaTitulo, hoy } from '../../utiles/fechas'
import { ajustes, useAjustes } from '../../utiles/ajustes'
import { serieLarga } from '../../utiles/medidas'
import { arrancarDescanso, descanso, pararDescanso, useDescanso } from '../../utiles/temporizador'
import { seriesObjetivoDe } from '../../utiles/textos'
import {
  cuentaDeEjercicios,
  cuentaDeSeries,
  cuerpoDeCancelar,
  ejercicioInicial,
} from '../../reglasDePantalla/sesion'
import { seriesALaVista, tituloDeSerieBorrada } from '../../reglasDePantalla/deshacer'
import { quitarAvisoDeSesion } from '../../plataforma/avisoDeSesion'
import { avisoDeLaSesion } from '../../reglasDePantalla/avisoDeSesion'
import { AvisoFijo } from './AvisoFijo'
import { BarraDescanso } from './BarraDescanso'
import { BloqueDeHueco, type SerieAGuardar } from './BloqueDeHueco'
import { useBorradoAplazado } from './borradoAplazado'

/** Vuelve a Entrenar: la pantalla de la que cuelga la sesión de hoy. */
function aEntrenar() {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** Al calendario, en el mes de esa fecha. */
function alMes(fecha: string) {
  router.navigate({ pathname: '/historial', params: { mes: fecha.slice(0, 7) } })
}

// Lo que vibra al guardar una serie, en milisegundos: un golpecito que se nota en la mano o en
// el bolsillo, sin confundirse con el aviso del descanso, que es más largo.
const VIBRACION_AL_GUARDAR = 60

/**
 * Salir de la sesión de un día pasado sin ninguna serie ni nota: no se hizo nada, así que no
 * se guarda. Se borra antes de navegar, para que lo de debajo no la lea, y solo si sigue
 * vacía: una serie o una nota a medio guardar da 409 y se queda. Si falla, se sale igual. Con
 * nota no se llega aquí: se pregunta antes si borrarla o conservarla.
 */
async function salirSinNada(sesionId: number, fecha: string) {
  try {
    await api.borrarSesionVacia(sesionId)
  } catch {
    // La sesión se queda como estaba; no es motivo para no dejar salir.
  }
  alMes(fecha)
}

/**
 * Al día del historial de esa fecha. `desdeEntrenar`, si la sesión era la de hoy: la flecha
 * del día vuelve entonces a Entrenar, como en la web, que vuelve a la pantalla de antes.
 */
function alDia(fecha: string, desdeEntrenar = false) {
  router.navigate(
    {
      pathname: '/historial/[fecha]',
      params: desdeEntrenar ? { fecha, desde: 'entrenar' } : { fecha },
    },
    { withAnchor: true },
  )
}

export function Sesion() {
  const c = useColores()
  const { id } = useLocalSearchParams<{ id: string }>()

  const [sesion, setSesion] = useState<Entrenamiento | null>(null)
  const [rutina, setRutina] = useState<Rutina | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [lectura, setLectura] = useState(0)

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
  // ejercicio de esas series, guardado al preguntar.
  const [aCambiar, setACambiar] = useState<{
    hueco: HuecoDeRutina
    ejercicio: Ejercicio
    de: string
  } | null>(null)
  // `salir`: la flecha o el atrás en un día pasado sin series pero con nota (se pregunta).
  const [confirmando, setConfirmando] = useState<'terminar' | 'cancelar' | 'salir' | null>(null)
  // Las ediciones van de una en una: una serie o la nota, y mientras tanto el resto se
  // queda en gris.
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
    avisoDeSesion: conAvisoFijo,
  } = useAjustes()
  const enMarcha = useDescanso()

  useEffect(() => {
    let vigente = true
    async function cargar() {
      try {
        const leida = await api.entrenamiento(Number(id))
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
        setError(null)
      } catch (fallo) {
        if (!vigente) return
        // Una sesión que ya no existe (se canceló) no puede dejar la pantalla en blanco.
        if (fallo instanceof ErrorDeApi && fallo.estado === 404) router.replace('/')
        else setError(fallo)
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [id, lectura])

  // El atrás de Android, en una sesión de un día pasado, hace lo mismo que la flecha (decisión
  // del autor): al día o al mes, y no a Entrenar, que es la pila en la que vive la sesión.
  // Solo mientras se ve: con otra pantalla encima, el atrás es suyo.
  const fechaPasada = sesion && sesion.fecha < hoy() ? sesion.fecha : null
  // Las que se ven: la que espera a borrarse ya no cuenta.
  const conSeries = seriesALaVista(sesion?.series ?? [], pendiente?.serie.id ?? null).length > 0
  const conNota = sesion?.notas != null
  const sesionId = sesion?.id
  useFocusEffect(
    useCallback(() => {
      if (!fechaPasada || sesionId === undefined) return
      const suscripcion = BackHandler.addEventListener('hardwareBackPress', () => {
        void (async () => {
          // La que esperaba se borra antes: salir sin series borra la sesión, y solo si
          // de verdad está vacía.
          await confirmar()
          if (conSeries) alDia(fechaPasada)
          else if (conNota) setConfirmando('salir')
          else await salirSinNada(sesionId, fechaPasada)
        })()
        return true
      })
      return () => suscripcion.remove()
    }, [fechaPasada, conSeries, conNota, sesionId, confirmar]),
  )

  // Al dejar de verse la pantalla (otra pestaña, otra pantalla encima) o al pasar la app a
  // segundo plano, la serie que esperaba se borra ya: el aviso ya no se ve, y el sistema puede
  // cerrar la app sin dar tiempo a acabarlo.
  useFocusEffect(
    useCallback(() => {
      const suscripcion = AppState.addEventListener('change', (estado) => {
        if (estado !== 'active') void confirmar()
      })
      return () => {
        suscripcion.remove()
        void confirmar()
      }
    }, [confirmar]),
  )

  const fondo = { flex: 1, backgroundColor: c.fondo }
  if (error) {
    return (
      <SafeAreaView edges={['top']} style={fondo}>
        <FalloAlCargar fallo={error} alReintentar={() => setLectura((n) => n + 1)} />
      </SafeAreaView>
    )
  }
  if (!sesion || !rutina) {
    return (
      <SafeAreaView edges={['top']} style={fondo}>
        <Text style={[estilos.cargando, { color: c.textoTenue }]}>Cargando…</Text>
      </SafeAreaView>
    )
  }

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
  // El siguiente ejercicio del aviso fijo: el primero sin terminar, como el que se abre al
  // entrar en la sesión.
  const siguiente = visibles.find(
    (hueco) => deHueco(hueco).length < seriesObjetivoDe(hueco, elegidos[hueco.id]?.id),
  )

  // La pantalla de la que cuelga, para la flecha y para cancelar. Una sesión de un día pasado
  // se apunta desde el calendario: la flecha va a su día (o al mes, si aún no tiene series y
  // no hay día que ver, borrándola: `salirSinNada`; con nota, preguntando), y cancelarla, al
  // mes.
  const deOtroDia = activa.fecha < hoy()
  const sinSeriesConNota = series.length === 0 && activa.notas !== null
  async function volver() {
    // La que esperaba se borra antes: salir sin series borra la sesión, y solo si está vacía.
    await confirmar()
    if (!deOtroDia) aEntrenar()
    else if (series.length > 0) alDia(activa.fecha)
    else if (sinSeriesConNota) setConfirmando('salir')
    else await salirSinNada(activa.id, activa.fecha)
  }
  const alCancelar = () => (deOtroDia ? alMes(activa.fecha) : aEntrenar())
  const cifras = `${textoDeSeries} · ${textoDeEjercicios}`

  // La barra del descanso, solo en la sesión de hoy y si el descanso es de ella. Con el
  // temporizador apagado no sale nada (decisión del autor).
  // `en_curso` se leyó al abrir la pantalla: si sigue abierta pasada la medianoche, la sesión
  // ya no es la de hoy aunque lo diga.
  const deHoy = activa.en_curso && activa.fecha === hoy()
  const conBarra = conTemporizador && deHoy && enMarcha?.sesionId === activa.id

  /**
   * Quita el descanso si es de esta sesión, y su aviso fijo: al terminarla, cancelarla o
   * borrarla.
   */
  function pararElDescanso() {
    if (descanso()?.sesionId === activa.id) pararDescanso()
    void quitarAvisoDeSesion()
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
    // Después de guardarla y no al pulsar: vibra solo si de verdad se ha guardado.
    if (!serieId && ajustes().vibrarAlGuardar) Vibration.vibrate(VIBRACION_AL_GUARDAR)
    // Sobre el estado más reciente y no sobre `activa`: quien llama viene de un await.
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
    setConfirmando(null)
    alCancelar()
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
   * Borra de una vez las series que había en el hueco y pasa al ejercicio elegido. Si falla,
   * no se ha borrado ninguna: el diálogo lo dice y todo sigue como estaba.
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
    // La posición entre los visibles: uno oculto que ya tiene series sale sin número.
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

  const tenue = { color: c.textoTenue }
  return (
    <SafeAreaView edges={['top']} style={fondo}>
      <View style={estilos.cabecera}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver"
          onPress={() => void volver()}
          style={estilos.volver}
        >
          <Icono nombre="volver" color={c.texto} />
        </Pressable>
        <View style={estilos.titulo}>
          <Text style={[estilos.tituloTexto, { color: c.texto }]} accessibilityRole="header">
            {rutina.nombre}
          </Text>
          {/* La fecha de un día pasado es larga y no cabe con las cifras: va en su línea. */}
          {deOtroDia ? (
            <>
              <Text style={[estilos.subtitulo, tenue]}>{fechaTitulo(activa.fecha)}</Text>
              <Text style={[estilos.subtitulo, tenue]}>{cifras}</Text>
            </>
          ) : (
            <Text style={[estilos.subtitulo, tenue]}>
              {fechaTitulo(activa.fecha)} · {cifras}
            </Text>
          )}
          {/* Si la sesión cuenta otro día, que se note: es «el Push del lunes». */}
          {activa.cubre_fecha && activa.cubre_fecha !== activa.fecha && (
            <Text style={[estilos.subtitulo, { color: c.acento }]}>
              {activa.cubre_fecha < activa.fecha ? 'Recuperado' : 'Adelantado'} del{' '}
              {fechaCompleta(activa.cubre_fecha)}
            </Text>
          )}
        </View>
        {/* Del ancho de la flecha de volver, para que el título quede centrado. */}
        <View style={estilos.volver} />
      </View>

      <Desplazable contentContainerStyle={estilos.contenido}>
        <View style={estilos.huecos}>{visibles.map((hueco) => bloque(hueco))}</View>

        {/* Los ocultos en la rutina con series de hoy, al final y plegados. */}
        <Ocultos
          cuantos={ocultosConSeries.length}
          singular="ejercicio oculto en la rutina"
          plural="ejercicios ocultos en la rutina"
          abierto={verOcultos}
          alAlternar={() => setVerOcultos(!verOcultos)}
        />
        {verOcultos && ocultosConSeries.length > 0 && (
          <View style={estilos.huecos}>{ocultosConSeries.map((hueco) => bloque(hueco))}</View>
        )}

        {/* La nota se puede escribir en cualquier momento, no solo al terminar. */}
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

        {/* Una sesión terminada se corrige desde el historial: aquí no se termina ni se cancela. */}
        {activa.terminada_en === null && (
          <View style={estilos.pie}>
            <Boton
              texto="Terminar sesión"
              alPulsar={() => setConfirmando('terminar')}
              desactivado={hayAbierta}
            />
            <Boton
              texto="Cancelar sesión"
              variante="peligro"
              alPulsar={() => void pedirCancelar()}
              desactivado={hayAbierta}
            />
          </View>
        )}
      </Desplazable>

      {/* Fuera de lo que se desplaza: se quedan fijos encima de las pestañas, el aviso de la
          serie borrada sobre la barra del descanso. */}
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
      {/* Solo en la sesión de hoy: al apuntar un día pasado no hace falta. */}
      {pantallaEncendida && deHoy && <PantallaEncendida />}
      {/* El aviso fijo de Android, solo en la sesión de hoy y mientras no se termine. */}
      {conAvisoFijo && deHoy && activa.terminada_en === null && (
        <AvisoFijo
          aviso={avisoDeLaSesion(
            activa.id,
            activa.fecha,
            rutina.nombre,
            textoDeSeries,
            textoDeEjercicios,
            siguiente
              ? (elegidos[siguiente.id]?.nombre ?? siguiente.ejercicio_principal.nombre)
              : null,
          )}
        />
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
          alConfirmar={async () => {
            setConfirmando(null)
            alCancelar()
          }}
          otra={{
            texto: 'Borrar',
            peligro: true,
            alElegir: async () => {
              if (!(await borrarLaSesion())) return
              pararElDescanso()
              setConfirmando(null)
              alCancelar()
            },
          }}
          // No «Cancelar»: junto a «Borrar» y «Conservar» no se sabría qué cancela.
          cancelar="Seguir apuntando"
          alCancelar={() => setConfirmando(null)}
        />
      )}

      {confirmando === 'terminar' && series.length === 0 && activa.notas === null && (
        // Una sesión sin series no se hizo: se cancela en vez de quedar como un día vacío en
        // el historial, y el diálogo lo avisa (decisión del autor).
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
            setConfirmando(null)
            alCancelar()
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
            setConfirmando(null)
            alDia(activa.fecha, !deOtroDia)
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
    </SafeAreaView>
  )
}

const estilos = StyleSheet.create({
  cargando: { fontSize: 14, padding: 16 },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 },
  volver: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titulo: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  tituloTexto: { fontSize: 20, fontWeight: '700', lineHeight: 24, textAlign: 'center' },
  subtitulo: { fontSize: 13, textAlign: 'center' },
  contenido: { padding: 16, paddingTop: 8, gap: 12 },
  huecos: { gap: 10 },
  pie: { gap: 12, marginTop: 6 },
})
