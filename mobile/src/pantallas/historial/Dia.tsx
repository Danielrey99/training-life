/**
 * H2 · Un día: cifras arriba y, por hueco, qué ejercicio se hizo, sus series, cómo le fue
 * comparado con la última vez y esa última vez en fichas. Puerto de
 * `web/src/paginas/historial/Dia.tsx` (la mejora está en `reglasDePantalla/mejora.ts`).
 *
 * Con *Editar*, la flecha de volver pasa a ser *Cancelar* y *Editar* pasa a ser *Guardar*. Lo
 * que se cambia (la fecha, las series, la nota) va a un borrador, y *Guardar* lo envía todo
 * de golpe; *Cancelar* lo descarta entero. Los formularios de una serie o de la nota dicen
 * *Añadir* o *Aplicar* y solo cambian el borrador. Las ediciones van de una en una.
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { AvisoDeshacer } from '../../componentes/AvisoDeshacer'
import { Boton } from '../../componentes/Boton'
import { Desplazable } from '../../componentes/Desplazable'
import { Dialogo } from '../../componentes/Dialogo'
import { FalloAlCargar } from '../../componentes/FalloAlCargar'
import { Icono } from '../../componentes/Icono'
import { NotaDeSesion } from '../../componentes/NotaDeSesion'
import type { Ejercicio, Entrenamiento, Rutina, Serie, SesionHistorial } from '../../logica/tipos'
import { api, esDelCampo, textoDelFallo } from '../../plataforma/api'
import { devolverSerie, tituloDeSerieBorrada } from '../../reglasDePantalla/deshacer'
import { juntarSeries } from '../../reglasDePantalla/dia'
import { mejora, volumenDe } from '../../reglasDePantalla/mejora'
import { RADIO, RADIO_PEQUENO, TOPE_LETRA_FIJA, useColores, type Colores } from '../../tema'
import { fechaCompleta, fechaEnFrase, fechaLarga, hoy, sumarDias } from '../../utiles/fechas'
import { useSinGuardar } from '../../utiles/sinGuardar'
import { kilos, kilosCorporales, serieLarga } from '../../utiles/medidas'
import { conMiles, enUnidad, unidad } from '../../utiles/numeros'
import { seriesObjetivoDe } from '../../utiles/textos'
import { descanso, pararDescanso } from '../../utiles/temporizador'
import { quitarAvisoDeSesionSiEs } from '../../plataforma/avisoDeSesion'
import type { DatosDeSerie } from '../sesion/FormularioDeSerie'
import { BloqueDelDia, type Abierta, type Bloque } from './BloqueDelDia'
import { HojaDeFecha } from './HojaDeFecha'

function contar(cuantos: number, singular: string, plural: string) {
  return `${cuantos} ${cuantos === 1 ? singular : plural}`
}

/** «20 kg × 9 reps · sentado» (o en lb). */
function carga(serie: Serie) {
  const texto = serieLarga(serie.ejercicio.tipo_registro, serie)
  return serie.variante ? `${texto} · ${serie.variante}` : texto
}

/**
 * Agrupa las series del día: una por hueco, en el orden de la rutina. Los huecos visibles que
 * ese día se quedaron sin series también entran, para poder añadírselas al editar. Pide a la
 * vez la última vez de cada bloque, mirando hacia atrás desde este día.
 */
async function bloquesDelDia(sesion: Entrenamiento, rutina: Rutina): Promise<Bloque[]> {
  const bloques: Omit<Bloque, 'ultima'>[] = []
  const huecos = [...rutina.slots].sort((uno, otro) => uno.orden - otro.orden)
  for (const hueco of huecos) {
    const series = sesion.series.filter((serie) => serie.slot_id === hueco.id)
    if (series.length > 0) {
      bloques.push({ clave: `hueco-${hueco.id}`, hueco, ejercicio: series[0].ejercicio, series })
    } else if (!hueco.oculto_desde) {
      const elegible = [
        hueco.ejercicio_principal,
        ...hueco.alternativas.map((alternativa) => alternativa.ejercicio),
      ].find((ejercicio) => !ejercicio.oculto_desde)
      if (elegible) bloques.push({ clave: `hueco-${hueco.id}`, hueco, ejercicio: elegible, series })
    }
  }
  const ultimas = await Promise.all(bloques.map((bloque) => ultimaVezDe(bloque.ejercicio, sesion)))
  return bloques.map((bloque, indice) => ({ ...bloque, ultima: ultimas[indice] }))
}

/** La última vez que se hizo un ejercicio antes de este día, sin contar la propia sesión. */
function ultimaVezDe(ejercicio: Ejercicio, sesion: Entrenamiento) {
  return (
    api
      .historialDeEjercicio(ejercicio.id, { hasta: sesion.fecha, limite: 2 })
      .then((lista) => lista.find((otra) => otra.entrenamiento_id !== sesion.id) ?? null)
      // Sin última vez el día se puede ver igual: no merece un error en pantalla.
      .catch(() => null)
  )
}

/** Al calendario del mes de ese día: el de detrás si se vino de él, o uno nuevo. */
function alCalendario(fecha: string) {
  if (router.canGoBack()) router.back()
  else router.replace({ pathname: '/historial', params: { mes: fecha.slice(0, 7) } })
}

/**
 * La flecha: a la pantalla de la que se vino, como en la web. Desde Entrenar (la última
 * sesión, o al terminar la de hoy) vuelve a Entrenar; al salir de la pestaña, su pila vuelve
 * sola al calendario (`popToTopOnBlur`). Si no, al calendario.
 */
function volverDelDia(fecha: string, desde: string | undefined) {
  if (desde === 'entrenar') router.navigate('/')
  else alCalendario(fecha)
}

export function Dia() {
  const c = useColores()
  const e = useEstilos(c)
  const { fecha = '', desde } = useLocalSearchParams<{ fecha: string; desde?: string }>()

  const [sesion, setSesion] = useState<Entrenamiento | null | undefined>(undefined)
  const [rutina, setRutina] = useState<Rutina | null>(null)
  const [bloques, setBloques] = useState<Bloque[]>([])
  // La sesión anterior de la misma rutina con volumen, para su cambio; nula si no hay.
  const [anterior, setAnterior] = useState<Entrenamiento | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [editando, setEditando] = useState(false)
  const [abierta, setAbierta] = useState<Abierta | null>(null)
  // El borrador del modo editar: nada se guarda hasta pulsar Guardar. Las series nuevas
  // llevan un id negativo hasta crearse.
  const [fechaNueva, setFechaNueva] = useState(fecha)
  const [eligiendoFecha, setEligiendoFecha] = useState(false)
  const [notasNuevas, setNotasNuevas] = useState<string | null>(null)
  const [seriesNuevas, setSeriesNuevas] = useState<Serie[]>([])
  // Los ids que tenía el día al empezar a editar: se mandan al guardar, y si tiene otra serie
  // (añadida en otro sitio) la API no borra nada. No los de `sesion`, que se puede releer
  // mientras se edita.
  const [conocidas, setConocidas] = useState<number[]>([])
  const [haCambiado, setHaCambiado] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // La última serie quitada del borrador con la ✕, que no pregunta: su aviso ofrece
  // *Deshacer* unos segundos y la devuelve a su sitio (`indice`, en `seriesNuevas`).
  const [quitada, setQuitada] = useState<{
    serie: Serie
    numero: number
    indice: number
    clave: number
  } | null>(null)
  // Elegir otro ejercicio en un hueco que ya tiene series: se pregunta, porque cambiar quita
  // las series que había (al guardar).
  const [aCambiar, setACambiar] = useState<{ bloque: Bloque; ejercicio: Ejercicio } | null>(null)
  // Los ejercicios elegidos en el borrador para huecos sin series, y la última vez de cada
  // uno, para compararlo con la suya y no con la del ejercicio que tenía el hueco.
  const [ejerciciosNuevos, setEjerciciosNuevos] = useState<Record<number, Ejercicio>>({})
  const [ultimasElegidas, setUltimasElegidas] = useState<Record<number, SesionHistorial | null>>({})
  const [borrandoDia, setBorrandoDia] = useState(false)
  // Guardar sin ninguna serie borra el día entero, y pregunta antes (decisión del autor).
  const [guardandoVacio, setGuardandoVacio] = useState(false)
  const [falloFecha, setFalloFecha] = useState<string | null>(null)
  const [falloGuardar, setFalloGuardar] = useState<string | null>(null)

  // El atrás de Android hace lo mismo que la flecha (decisión del autor). Mientras se edita,
  // con algo cambiado, pregunta antes de descartarlo, porque ese gesto se hace sin querer.
  const [descartando, setDescartando] = useState(false)
  const hayCambios =
    editando &&
    !!sesion &&
    (fechaNueva !== sesion.fecha ||
      notasNuevas !== sesion.notas ||
      seriesNuevas !== sesion.series ||
      Object.keys(ejerciciosNuevos).length > 0 ||
      abierta !== null)
  useSinGuardar(hayCambios)
  // Solo mientras se ve: con la progresión de un ejercicio abierta encima, el atrás es suyo.
  useFocusEffect(
    useCallback(() => {
      // Sin cambios y viniendo del calendario, el atrás normal ya vuelve a él.
      if (!hayCambios && desde !== 'entrenar') return
      const suscripcion = BackHandler.addEventListener('hardwareBackPress', () => {
        if (hayCambios) setDescartando(true)
        else volverDelDia(fecha, desde)
        return true
      })
      return () => suscripcion.remove()
    }, [hayCambios, desde, fecha]),
  )

  // Cada cambio guardado sube la versión, y eso vuelve a leer el día.
  const [version, setVersion] = useState(0)
  const recargar = () => setVersion((actual) => actual + 1)

  // Al volver a esta pantalla se lee de nuevo: se queda montada debajo, y lo que se abre encima
  // puede haber cambiado este mismo día (abierto otra vez desde la progresión).
  useFocusEffect(
    useCallback(() => {
      setVersion((n) => n + 1)
    }, []),
  )

  useEffect(() => {
    // La primera lectura la pide `useFocusEffect` al montarse; sin esto se leería dos veces.
    if (version === 0) return
    let vigente = true
    async function cargar() {
      try {
        const [leida] = await api.entrenamientos({ desde: fecha, hasta: fecha })
        // La rutina se pide aunque esté oculta: el día se tiene que poder ver.
        const suRutina = leida ? await api.rutina(leida.rutina_id) : null
        const [suyos, previas] = await Promise.all([
          leida && suRutina ? bloquesDelDia(leida, suRutina) : [],
          // Para comparar el volumen: la sesión anterior de la misma rutina que lo tuvo, con
          // margen por si alguna no tuvo ninguna serie de peso y repeticiones.
          leida
            ? api.entrenamientos({
                rutina_id: leida.rutina_id,
                hasta: sumarDias(fecha, -1),
                limite: 20,
              })
            : [],
        ])
        if (!vigente) return
        setSesion(leida ?? null)
        setRutina(suRutina)
        setBloques(suyos)
        setAnterior(previas.find((otra) => volumenDe(otra.series) > 0) ?? null)
        setError(null)
      } catch (fallo) {
        if (vigente) setError(fallo)
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [fecha, version])

  if (error) {
    return (
      <SafeAreaView edges={['top']} style={e.pantalla}>
        <FalloAlCargar fallo={error} alReintentar={recargar} />
      </SafeAreaView>
    )
  }
  if (sesion === undefined || (sesion && !rutina)) {
    return (
      <SafeAreaView edges={['top']} style={e.pantalla}>
        <Text style={e.aviso}>Cargando…</Text>
      </SafeAreaView>
    )
  }
  if (sesion === null) {
    return (
      <SafeAreaView edges={['top']} style={e.pantalla}>
        <View style={e.contenido}>
          <Text style={e.aviso}>El {fechaEnFrase(fecha, false)} no tiene ninguna sesión.</Text>
          <Boton texto="Volver al calendario" alPulsar={() => alCalendario(fecha)} />
        </View>
      </SafeAreaView>
    )
  }

  const dia = sesion
  const suRutina = rutina!
  const huecosVisibles = suRutina.slots.filter((hueco) => !hueco.oculto_desde)
  // Editando, todo se pinta desde el borrador.
  const series = editando ? seriesNuevas : dia.series
  const volumen = enUnidad(volumenDe(series))
  // Frente a la sesión anterior de la rutina: cuánto trabajo, no fuerza (eso lo dice el 1RM).
  const cambioVolumen = anterior ? Math.round(volumen - enUnidad(volumenDe(anterior.series))) : null
  const actuales = bloques.map((bloque) => {
    const suyas = series.filter((serie) => serie.slot_id === bloque.hueco.id)
    const ejercicio = suyas[0]?.ejercicio ?? ejerciciosNuevos[bloque.hueco.id] ?? bloque.ejercicio
    // Mientras llega la del elegido, ninguna: mejor sin comparar que con la de otro.
    const ultima =
      ejercicio.id === bloque.ejercicio.id ? bloque.ultima : (ultimasElegidas[ejercicio.id] ?? null)
    return { ...bloque, series: suyas, ejercicio, ultima }
  })
  // Lo que pide la rutina ese día. Uno oculto en la rutina después cuenta si se hizo.
  const objetivo = actuales
    .filter((bloque) => !bloque.hueco.oculto_desde || bloque.series.length > 0)
    .reduce((total, bloque) => total + seriesObjetivoDe(bloque.hueco, bloque.ejercicio.id), 0)
  const hayVolumen = series.some((serie) => serie.ejercicio.tipo_registro === 'peso_reps')
  const mejoras = actuales.map((bloque) =>
    mejora(bloque.ejercicio.tipo_registro, bloque.series, bloque.ultima),
  )
  const mejorados = mejoras.filter((una) => una?.clase === 'mejor').length
  // Con un formulario abierto, el resto se queda en gris.
  const hayAbierta = abierta !== null

  // Lo que pasa con lo que contaba la sesión si se borra el día: uno que aún no ha pasado
  // sigue pendiente, no sin hacer.
  const comoQueda = dia.cubre_fecha && dia.cubre_fecha >= hoy() ? 'pendiente' : 'sin hacer'
  const queda =
    dia.cubre_fecha === dia.fecha
      ? `, y este día quedará ${comoQueda}`
      : dia.cubre_fecha
        ? `, y el ${fechaEnFrase(dia.cubre_fecha, false)} quedará ${comoQueda}`
        : ''

  let cuenta: string | null = null
  if (dia.cubre_fecha && dia.cubre_fecha !== dia.fecha) {
    cuenta = `${dia.cubre_fecha < dia.fecha ? 'Recuperado' : 'Adelantado'} del ${fechaCompleta(dia.cubre_fecha)}`
  }

  function empezarAEditar() {
    setFechaNueva(dia.fecha)
    setNotasNuevas(dia.notas)
    setSeriesNuevas(dia.series)
    setConocidas(dia.series.map((serie) => serie.id))
    setEjerciciosNuevos({})
    setFalloFecha(null)
    setFalloGuardar(null)
    setAbierta(null)
    setQuitada(null)
    setEditando(true)
  }

  /** *Cancelar*: sale del modo editar y descarta el borrador entero. */
  function cancelar() {
    setFalloFecha(null)
    setEjerciciosNuevos({})
    setEditando(false)
  }

  /**
   * Si el fallo es que el día tiene series que aquí no se veían, las trae al borrador sin
   * perder lo que se estaba editando, lo dice y devuelve `true`. Nunca repite la acción sola:
   * primero la persona tiene que verlas.
   */
  async function traerLasQueFaltan(fallo: unknown): Promise<boolean> {
    if (!esDelCampo(fallo, 'series')) return false
    let leida: Entrenamiento
    try {
      leida = await api.entrenamiento(dia.id)
    } catch {
      // Sin poder leerlas, vale el aviso tal cual: no se ha borrado nada.
      return false
    }
    setSeriesNuevas((previas) => juntarSeries(previas, conocidas, leida.series))
    setConocidas(leida.series.map((serie) => serie.id))
    setGuardandoVacio(false)
    setBorrandoDia(false)
    setHaCambiado(fallo.message)
    recargar()
    return true
  }

  /**
   * *Guardar*: envía el borrador entero de golpe, y la lógica lo guarda todo o nada. Si algo
   * no vale, el modo editar sigue abierto, y el aviso va bajo la fecha si es de ella.
   */
  async function guardar() {
    const fechaFinal = fechaNueva || dia.fecha
    setGuardando(true)
    setFalloFecha(null)
    setFalloGuardar(null)
    try {
      await api.actualizarEntrenamiento(dia.id, {
        fecha: fechaFinal,
        notas: notasNuevas,
        conocidas,
        series: seriesNuevas.map((serie) => ({
          // Las nuevas llevan un id negativo en el borrador.
          id: serie.id > 0 ? serie.id : null,
          ejercicio_id: serie.ejercicio_id,
          slot_id: serie.slot_id,
          numero_serie: serie.numero_serie,
          peso: kilos(serie),
          repeticiones: serie.repeticiones,
          duracion_s: serie.duracion_s,
          distancia_m: serie.distancia_m,
          peso_corporal: kilosCorporales(serie),
          variante: serie.variante,
        })),
      })
    } catch (fallo) {
      if (await traerLasQueFaltan(fallo)) {
        setGuardando(false)
        return
      }
      if (esDelCampo(fallo, 'fecha')) setFalloFecha(fallo.message)
      else setFalloGuardar(textoDelFallo(fallo))
      setGuardando(false)
      return
    }
    setGuardando(false)
    setEjerciciosNuevos({})
    setEditando(false)
    if (fechaFinal !== dia.fecha) {
      // Con `desde`: abierto desde Entrenar, la flecha tiene que seguir volviendo allí.
      router.replace({ pathname: '/historial/[fecha]', params: { fecha: fechaFinal, desde } })
    } else recargar()
  }

  /**
   * La ✕ de una serie: sale del borrador sin preguntar, como en la sesión. Aquí no se borra
   * nada hasta *Guardar*, así que *Deshacer* solo la devuelve a la lista.
   */
  function quitarSerie(serie: Serie, numero: number) {
    setQuitada({
      serie,
      numero,
      indice: seriesNuevas.findIndex((otra) => otra.id === serie.id),
      clave: Date.now(),
    })
    setSeriesNuevas((previas) => previas.filter((otra) => otra.id !== serie.id))
  }

  function cambiarSerie(serie: Serie, datos: DatosDeSerie) {
    setSeriesNuevas((previas) =>
      previas.map((otra) =>
        otra.id === serie.id
          ? {
              ...otra,
              peso: datos.peso === null ? null : String(datos.peso),
              repeticiones: datos.repeticiones,
              duracion_s: datos.duracion_s,
              distancia_m: datos.distancia_m,
              peso_corporal: datos.peso_corporal === null ? null : String(datos.peso_corporal),
              variante: datos.variante,
            }
          : otra,
      ),
    )
    setAbierta(null)
  }

  /** Elige el ejercicio de un hueco en el borrador y pide su última vez si no la tiene. */
  function elegirEjercicio(bloque: Bloque, ejercicio: Ejercicio) {
    setEjerciciosNuevos((previos) => ({ ...previos, [bloque.hueco.id]: ejercicio }))
    const original = bloques.find((otro) => otro.clave === bloque.clave)
    if (ejercicio.id === original?.ejercicio.id || ejercicio.id in ultimasElegidas) return
    void ultimaVezDe(ejercicio, dia).then((ultima) =>
      setUltimasElegidas((previas) => ({ ...previas, [ejercicio.id]: ultima })),
    )
  }

  /** Confirmado el cambio: se quitan del borrador las series del hueco y se elige el nuevo. */
  function cambiarDeEjercicio(bloque: Bloque, ejercicio: Ejercicio) {
    setSeriesNuevas((previas) => previas.filter((serie) => serie.slot_id !== bloque.hueco.id))
    elegirEjercicio(bloque, ejercicio)
    setACambiar(null)
  }

  function anadirSerie(bloque: Bloque, ejercicio: Ejercicio, numero: number, datos: DatosDeSerie) {
    setSeriesNuevas((previas) => [
      ...previas,
      {
        // Por debajo del más bajo y no por cuántas hay: tras borrar una, contarlas repetiría
        // el id de otra nueva.
        id: Math.min(0, ...previas.map((serie) => serie.id)) - 1,
        entrenamiento_id: dia.id,
        ejercicio_id: ejercicio.id,
        ejercicio,
        slot_id: bloque.hueco.id,
        numero_serie: numero,
        peso: datos.peso === null ? null : String(datos.peso),
        repeticiones: datos.repeticiones,
        duracion_s: datos.duracion_s,
        distancia_m: datos.distancia_m,
        peso_corporal: datos.peso_corporal === null ? null : String(datos.peso_corporal),
        variante: datos.variante,
        created_at: '',
        updated_at: '',
      },
    ])
    setAbierta(null)
  }

  const botonCabecera = (
    texto: string,
    alPulsar: () => void,
    desactivado: boolean,
    color: string,
  ) => (
    <Pressable
      accessibilityRole="button"
      onPress={alPulsar}
      disabled={desactivado}
      style={[e.cabeceraBoton, desactivado && { opacity: 0.35 }]}
    >
      <Text style={[e.cabeceraBotonTexto, { color }]}>{texto}</Text>
    </Pressable>
  )

  async function borrarYSalir(ids: number[]) {
    try {
      await api.borrarEntrenamiento(dia.id, ids)
    } catch (fallo) {
      if (await traerLasQueFaltan(fallo)) return
      throw fallo
    }
    // Si era la sesión de hoy con un descanso en marcha, ya no tiene sesión.
    if (descanso()?.sesionId === dia.id) pararDescanso()
    // Y su aviso fijo, si lo tenía.
    void quitarAvisoDeSesionSiEs(dia.id)
    // Al mes de ese día, como la web: volver atrás podría llevar a la progresión o a otro mes.
    router.dismissTo({ pathname: '/historial', params: { mes: dia.fecha.slice(0, 7) } })
  }

  return (
    <SafeAreaView edges={['top']} style={e.pantalla}>
      <View style={e.cabecera}>
        {editando ? (
          // Mientras se edita no se sale de la pantalla: o se guarda o se cancela.
          botonCabecera('Cancelar', cancelar, hayAbierta || guardando, c.textoTenue)
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver"
            onPress={() => volverDelDia(fecha, desde)}
            style={e.volver}
          >
            <Icono nombre="volver" color={c.texto} />
          </Pressable>
        )}
        <View style={e.titulo}>
          <Text style={e.tituloTexto} accessibilityRole="header">
            {suRutina.nombre}
          </Text>
          <Text style={e.subtitulo}>{fechaLarga(dia.fecha)}</Text>
          {cuenta && <Text style={[e.subtitulo, { color: c.acento }]}>{cuenta}</Text>}
        </View>
        {botonCabecera(
          editando ? 'Guardar' : 'Editar',
          () => {
            if (!editando) empezarAEditar()
            else if (seriesNuevas.length === 0) setGuardandoVacio(true)
            else void guardar()
          },
          editando && (hayAbierta || guardando),
          c.acento,
        )}
      </View>

      <Desplazable contentContainerStyle={e.contenido}>
        {editando && (
          <View style={e.campo}>
            <Text style={e.campoEtiqueta}>Fecha</Text>
            {/* No el selector del sistema: la hoja enseña el mes con sus marcas. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Fecha, ${fechaLarga(fechaNueva)}`}
              disabled={hayAbierta}
              onPress={() => setEligiendoFecha(true)}
              style={[
                e.fechaBoton,
                { borderColor: falloFecha ? c.error : c.borde },
                hayAbierta && { opacity: 0.45 },
              ]}
            >
              <Text style={e.fechaTexto}>{fechaLarga(fechaNueva)}</Text>
              <Icono nombre="historial" color={c.textoTenue} pequeno />
            </Pressable>
            {falloFecha && <Text style={e.fallo}>{falloFecha}</Text>}
          </View>
        )}

        {falloGuardar && <Text style={e.fallo}>{falloGuardar}</Text>}

        <View style={e.cifras}>
          <View style={e.cifra}>
            <Text
              style={[e.cifraValor, { color: c.acento }]}
              maxFontSizeMultiplier={TOPE_LETRA_FIJA}
            >
              {series.length}
              {objetivo > 0 && <Text style={e.cifraPequena}> / {objetivo}</Text>}
            </Text>
            <Text style={e.cifraTexto} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
              series
            </Text>
          </View>
          {/* Siempre tres cifras (decisión del autor): un día sin ejercicios de peso y
              repeticiones tiene volumen 0, sin comparación. */}
          <View style={e.cifra}>
            <Text
              // Con cinco cifras («10.110 kg») no cabe en un teléfono estrecho.
              style={[e.cifraValor, volumen >= 9999.5 && { fontSize: 20 }]}
              maxFontSizeMultiplier={TOPE_LETRA_FIJA}
              // Con la letra grande, la unidad bajaba a otra línea: encoge lo justo para caber.
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {conMiles(volumen)}
              <Text style={e.cifraPequena}> {unidad()}</Text>
            </Text>
            <Text style={e.cifraTexto} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
              volumen
            </Text>
            {hayVolumen && cambioVolumen !== null && (
              <Text
                style={[e.cifraTexto, e.cifraCambio, cambioVolumen > 0 && { color: c.acento }]}
                maxFontSizeMultiplier={TOPE_LETRA_FIJA}
              >
                {cambioVolumen > 0 ? '↑ +' : cambioVolumen < 0 ? '↓ −' : ''}
                {cambioVolumen === 0 ? 'igual' : `${conMiles(cambioVolumen)} ${unidad()}`}
              </Text>
            )}
          </View>
          <View style={e.cifra}>
            <Text style={e.cifraValor} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
              {mejorados}
            </Text>
            <Text style={e.cifraTexto} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
              {mejorados === 1 ? 'ejercicio mejorado' : 'ejercicios mejorados'}
            </Text>
          </View>
        </View>

        {actuales.map((bloque, indice) => {
          // Un hueco que ese día se quedó sin series solo sale al editar.
          if (bloque.series.length === 0 && !editando) return null
          // La posición entre los huecos visibles; uno oculto no lleva número.
          const numero = huecosVisibles.indexOf(bloque.hueco) + 1
          return (
            <BloqueDelDia
              key={`${bloque.clave}-${editando}-${bloque.series.length === 0 ? bloque.ejercicio.id : ''}`}
              bloque={bloque}
              numero={numero}
              mejora={mejoras[indice]}
              sesion={dia}
              editando={editando}
              abierta={abierta}
              alAbrir={setAbierta}
              alCerrar={() => setAbierta(null)}
              alBorrarSerie={(serie, numeroSerie) => quitarSerie(serie, numeroSerie)}
              alElegir={(ejercicio) => elegirEjercicio(bloque, ejercicio)}
              alPedirCambiar={(ejercicio) => setACambiar({ bloque, ejercicio })}
              alCambiarSerie={cambiarSerie}
              alAnadirSerie={(ejercicio, numeroSerie, datos) =>
                anadirSerie(bloque, ejercicio, numeroSerie, datos)
              }
            />
          )
        })}

        {series.length === 0 && !editando && (
          <Text style={e.aviso}>Este día no tiene ninguna serie apuntada.</Text>
        )}

        <NotaDeSesion
          nota={editando ? notasNuevas : dia.notas}
          editable={editando}
          enBorrador
          abierta={abierta?.tipo === 'nota'}
          alAbrir={() => setAbierta({ tipo: 'nota' })}
          alCerrar={() => setAbierta(null)}
          bloqueada={hayAbierta}
          alGuardar={async (nota) => setNotasNuevas(nota)}
        />

        {/* Una sesión de un día pasado sin terminar se estaba apuntando desde el calendario:
            aquí está su «Continuar», como el de Entrenar para la de hoy. */}
        {!editando && dia.terminada_en === null && (
          <Boton
            texto="Seguir apuntando"
            alPulsar={() =>
              router.navigate(
                { pathname: '/sesion/[id]', params: { id: String(dia.id) } },
                { withAnchor: true },
              )
            }
          />
        )}

        {editando && (
          <View style={e.borrar}>
            <Boton
              texto="Borrar este día"
              variante="peligro"
              alPulsar={() => setBorrandoDia(true)}
              desactivado={hayAbierta}
            />
          </View>
        )}

        {series.length > 0 && (
          // Una lista, un tipo de ejercicio por línea: va siempre a la izquierda.
          <View style={e.leyenda}>
            <Text style={e.leyendaTexto}>
              {[
                'La mejora, frente a la última vez con ese ejercicio:',
                '- Peso y repeticiones, el 1RM.',
                '- Peso corporal, la carga y luego las reps.',
                '- Tiempo, el peso y luego la duración.',
                '- Cardio, la distancia y luego el ritmo.',
              ].join('\n')}
            </Text>
            {anterior && hayVolumen && (
              <Text style={e.leyendaTexto}>
                El volumen solo cuenta peso y repeticiones, frente a la sesión anterior de esta
                rutina.
              </Text>
            )}
            {!hayVolumen && (
              <Text style={e.leyendaTexto}>El volumen solo cuenta peso y repeticiones.</Text>
            )}
          </View>
        )}
      </Desplazable>

      {/* Fijo al pie, fuera de lo que se desplaza, como en la sesión. Solo mientras se edita:
          al guardar o cancelar ya no hay nada que deshacer. */}
      {editando && quitada && (
        <AvisoDeshacer
          titulo={tituloDeSerieBorrada(quitada.numero)}
          detalle={carga(quitada.serie)}
          clave={quitada.clave}
          alDeshacer={() => {
            setSeriesNuevas((previas) => devolverSerie(previas, quitada.serie, quitada.indice))
            setQuitada(null)
          }}
          alAcabar={() => setQuitada(null)}
        />
      )}

      {eligiendoFecha && (
        <HojaDeFecha
          fecha={fechaNueva}
          alElegir={(elegida) => {
            setFechaNueva(elegida)
            setFalloFecha(null)
            setEligiendoFecha(false)
          }}
          alCerrar={() => setEligiendoFecha(false)}
        />
      )}

      {haCambiado && (
        <Dialogo
          titulo="El día ha cambiado"
          cuerpo={haCambiado}
          soloAviso="Entendido"
          alCancelar={() => setHaCambiado(null)}
        />
      )}

      {descartando && (
        <Dialogo
          titulo="¿Descartar los cambios?"
          cuerpo="Lo que has cambiado en este día no se guardará."
          confirmar="Descartar"
          cancelar="Seguir editando"
          peligro
          alConfirmar={async () => {
            setDescartando(false)
            cancelar()
            volverDelDia(fecha, desde)
          }}
          alCancelar={() => setDescartando(false)}
        />
      )}

      {aCambiar && (
        <Dialogo
          titulo={`¿Cambiar a ${aCambiar.ejercicio.nombre}?`}
          cuerpo={`${
            aCambiar.bloque.series.length === 1
              ? 'Se borrará la serie'
              : `Se borrarán las ${aCambiar.bloque.series.length} series`
          } de ${aCambiar.bloque.ejercicio.nombre} de este día al guardar.`}
          confirmar="Cambiar"
          peligro
          alConfirmar={async () => cambiarDeEjercicio(aCambiar.bloque, aCambiar.ejercicio)}
          alCancelar={() => setACambiar(null)}
        />
      )}

      {borrandoDia && (
        <Dialogo
          titulo="¿Borrar este día?"
          cuerpo={
            // El día ya está en la cabecera: solo se nombra el que cuenta si es otro.
            (dia.series.length === 0
              ? 'Se borrará la sesión, que no tiene ninguna serie'
              : `Se borrarán la sesión y ${dia.series.length === 1 ? 'su serie' : `sus ${contar(dia.series.length, 'serie', 'series')}`}`) +
            `${queda}.`
          }
          confirmar="Borrar"
          peligro
          alConfirmar={() => borrarYSalir(dia.series.map((serie) => serie.id))}
          alCancelar={() => setBorrandoDia(false)}
        />
      )}

      {guardandoVacio && (
        <Dialogo
          titulo="¿Borrar este día?"
          cuerpo={`No queda ninguna serie, así que al guardar se borrará la sesión entera${queda}.`}
          confirmar="Borrar"
          peligro
          alConfirmar={() => borrarYSalir(conocidas)}
          alCancelar={() => setGuardandoVacio(false)}
        />
      )}
    </SafeAreaView>
  )
}

function useEstilos(c: Colores) {
  return StyleSheet.create({
    pantalla: { flex: 1, backgroundColor: c.fondo },
    contenido: { padding: 16, paddingTop: 8, gap: 10 },
    aviso: { fontSize: 14, lineHeight: 20, color: c.textoTenue, padding: 16 },
    cabecera: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 },
    volver: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    cabeceraBoton: { minWidth: 44, height: 44, paddingHorizontal: 4, justifyContent: 'center' },
    cabeceraBotonTexto: { fontSize: 14, fontWeight: '600' },
    titulo: { flex: 1, alignItems: 'center', paddingVertical: 6 },
    tituloTexto: {
      fontSize: 20,
      fontWeight: '700',
      lineHeight: 24,
      color: c.texto,
      textAlign: 'center',
    },
    subtitulo: { fontSize: 13, color: c.textoTenue, textAlign: 'center' },
    campo: { gap: 4 },
    campoEtiqueta: { fontSize: 12.5, color: c.textoTenue },
    fechaBoton: {
      height: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderRadius: RADIO_PEQUENO,
      backgroundColor: c.fondo,
    },
    fechaTexto: { fontSize: 15, color: c.texto },
    fallo: { fontSize: 13, lineHeight: 19, color: c.error },
    cifras: { flexDirection: 'row', gap: 8, marginTop: 4 },
    cifra: {
      flex: 1,
      alignItems: 'center',
      backgroundColor: c.superficie,
      borderWidth: 1,
      borderColor: c.borde,
      borderRadius: RADIO,
      paddingVertical: 12,
      paddingHorizontal: 8,
    },
    cifraValor: {
      fontSize: 24,
      fontWeight: '700',
      lineHeight: 29,
      color: c.texto,
      textAlign: 'center',
    },
    cifraPequena: { fontSize: 14, fontWeight: '500', color: c.textoTenue },
    cifraTexto: { fontSize: 12.5, color: c.textoTenue, textAlign: 'center' },
    cifraCambio: { marginTop: 2 },
    borrar: { marginTop: 2 },
    // A la izquierda, en un bloque estrecho y centrado, como un texto explicativo que no
    // cabe en una línea.
    leyenda: { marginTop: 6, gap: 8, width: '100%', maxWidth: 320, alignSelf: 'center' },
    leyendaTexto: { fontSize: 12.5, lineHeight: 18, color: c.textoTenue },
  })
}
