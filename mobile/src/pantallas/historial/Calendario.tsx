/**
 * H1 · Calendario: el mes, con lo que se hizo y lo que tocaba cada día. Puerto de
 * `web/src/paginas/historial/Calendario.tsx`.
 *
 * El estado de cada día lo calcula la lógica (`api.seguimiento`); aquí solo se pinta, con las
 * mismas marcas que la tira de la semana de Entrenar. El mes va en la ruta (`?mes=2026-09`)
 * para que volver de un día no devuelva al mes actual.
 */
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'

import { Boton } from '../../componentes/Boton'
import { FalloAlCargar } from '../../componentes/FalloAlCargar'
import { Icono } from '../../componentes/Icono'
import { MesConMarcas } from '../../componentes/MesConMarcas'
import type { DiaSemana, DiaSeguimiento, Programa } from '../../logica/tipos'
import { api } from '../../plataforma/api'
import { RADIO, TOPE_LETRA_FIJA, useColores, type Colores } from '../../tema'
import { useAjustes } from '../../utiles/ajustes'
import { colorDelDia } from '../../utiles/colores'
import {
  fechaCompleta,
  finDeMes,
  inicioDeMes,
  mesDeLaUrl,
  sumarMeses,
  tituloDeMes,
} from '../../utiles/fechas'
import { useAlSalirDeLaPestana } from '../../utiles/pestanas'
import { useHoy } from '../../utiles/useHoy'
import { HojaRegistrar } from './HojaRegistrar'
import { TextoCentrado } from '../../componentes/TextoCentrado'

const NOMBRES_DIA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

type Cifras = { entrenados: number; planificados: number; movidos: number; noHechos: number }

/**
 * Las cifras del mes. Un día cuenta como entrenado si está hecho o movido, y como
 * planificado si además no se hizo pero ya pasó. Lo de hoy sin hacer todavía no es un fallo.
 */
function cifras(dias: DiaSeguimiento[]): Cifras {
  const entrenados = dias.filter((d) => d.estado === 'hecho' || d.estado === 'movido').length
  const noHechos = dias.filter((d) => d.estado === 'sin_hacer').length
  return {
    entrenados,
    planificados: entrenados + noHechos,
    movidos: dias.filter((d) => d.estado === 'movido').length,
    noHechos,
  }
}

export function Calendario() {
  const c = useColores()
  const e = useEstilos(c)
  const parametros = useLocalSearchParams<{ mes?: string }>()
  const hoy = useHoy()
  const mes = mesDeLaUrl(parametros.mes ?? null, hoy)

  // Cada carga recuerda de qué mes es: al cambiar de mes, los datos del anterior no se
  // pintan mientras llegan los nuevos.
  const [cargado, setCargado] = useState<{
    mes: string
    dias: DiaSeguimiento[]
    series: number
  } | null>(null)
  const [programa, setPrograma] = useState<Programa | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [leyenda, setLeyenda] = useState(false)
  const [registrando, setRegistrando] = useState<string | null>(null)
  const [lectura, setLectura] = useState(0)

  useEffect(() => {
    // La primera lectura la pide `useFocusEffect` al montarse; sin esto se leería dos veces.
    if (lectura === 0) return
    let vigente = true
    async function cargar() {
      try {
        const fin = finDeMes(mes)
        const hastaHoy = fin < hoy ? fin : hoy
        const [seguimiento, programas, sesiones] = await Promise.all([
          api.seguimiento(mes, fin),
          api.programas(),
          mes <= hoy ? api.entrenamientos({ desde: mes, hasta: hastaHoy }) : Promise.resolve([]),
        ])
        if (!vigente) return
        setCargado({
          mes,
          dias: seguimiento,
          series: sesiones.reduce((total, sesion) => total + sesion.series.length, 0),
        })
        setPrograma(programas.find((uno) => uno.activo) ?? null)
        setError(null)
      } catch (fallo) {
        if (vigente) setError(fallo)
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [mes, hoy, lectura])

  // Al volver de un día (que se puede haber editado o borrado), se lee de nuevo: en la web la
  // pantalla se vuelve a montar; aquí se queda montada debajo.
  useFocusEffect(
    useCallback(() => {
      setLectura((n) => n + 1)
    }, []),
  )

  // Al volver de otra pestaña, el mes actual y sin la leyenda, como en la web. Al volver de un
  // día, el mes que se miraba.
  const navegacion = useNavigation<{ setParams: (parametros: { mes?: string }) => void }>()
  useAlSalirDeLaPestana(
    'historial',
    useCallback(() => {
      setLeyenda(false)
      // Un momento después: a la vez que se deja la pestaña, este cambio anulaba el de
      // `popToTopOnBlur`, y al volver seguía abierto el día o la progresión.
      setTimeout(() => navegacion.setParams({ mes: undefined }), 300)
    }, [navegacion]),
  )

  // Al volver a la app, también el mes actual (decisión del autor, 28-12-2026): Android no la
  // cierra al salir, la deja en segundo plano, y el calendario seguía en el último mes mirado
  // aunque hubieran pasado días. Solo desde segundo plano: bajar la cortina de avisos o un
  // diálogo del sistema la dejan inactiva, no en segundo plano, y no cuentan como salir.
  useEffect(() => {
    let fuera = false
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'background') fuera = true
      if (estado === 'active' && fuera) {
        fuera = false
        setLeyenda(false)
        navegacion.setParams({ mes: undefined })
      }
    })
    return () => suscripcion.remove()
  }, [navegacion])

  function irAlMes(meses: number) {
    router.setParams({ mes: sumarMeses(mes, meses).slice(0, 7) })
  }

  /**
   * Tocar un día enseña lo que se hizo ESE día. La sesión de hoy a medias se abre para seguir
   * apuntando; una pasada sin terminar cuenta como hecha y va a su día.
   */
  function tocar(dia: DiaSeguimiento) {
    if (dia.sesion?.en_curso) {
      // Con su ancla (Hoy debajo), como todo salto a otra pestaña: ver `_layout` de la pila.
      router.navigate(
        { pathname: '/sesion/[id]', params: { id: String(dia.sesion.entrenamiento_id) } },
        { withAnchor: true },
      )
    } else if (dia.sesion) {
      router.push({ pathname: '/historial/[fecha]', params: { fecha: dia.fecha } })
    } else if (dia.fecha === hoy) router.navigate('/')
    else if (dia.fecha < hoy) setRegistrando(dia.fecha)
  }

  if (error) {
    return (
      <SafeAreaView edges={['top']} style={e.pantalla}>
        <FalloAlCargar fallo={error} alReintentar={() => setLectura((n) => n + 1)} />
      </SafeAreaView>
    )
  }

  const dias = cargado?.mes === mes ? cargado.dias : null
  const series = cargado?.series ?? 0
  const resumen = dias && cifras(dias)
  const esteMes = inicioDeMes(hoy) === mes

  return (
    <SafeAreaView edges={['top']} style={e.pantalla}>
      <ScrollView contentContainerStyle={e.contenido}>
        <Text style={e.titulo} accessibilityRole="header">
          Historial
        </Text>

        <View style={e.mes}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mes anterior"
            onPress={() => irAlMes(-1)}
            style={e.flecha}
          >
            <Icono nombre="volver" color={c.texto} />
          </Pressable>
          <Text style={e.mesTitulo}>{tituloDeMes(mes)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mes siguiente"
            onPress={() => irAlMes(1)}
            style={e.flecha}
          >
            <Icono nombre="abrir" color={c.texto} />
          </Pressable>
        </View>

        <MesConMarcas
          mes={mes}
          dias={dias}
          hoy={hoy}
          programa={programa}
          tocado={registrando ?? undefined}
          alTocar={tocar}
        />

        {resumen && mes <= hoy && (
          <>
            <View style={e.cifras}>
              <View style={e.cifra}>
                <Text
                  style={[e.cifraValor, { color: c.acento }]}
                  maxFontSizeMultiplier={TOPE_LETRA_FIJA}
                >
                  {resumen.entrenados}
                  <Text style={e.cifraPequena}> / {resumen.planificados}</Text>
                </Text>
                {/* Con la letra grande se partía en «entrenado / s»: encoge lo justo para caber. */}
                <Text
                  style={e.cifraTexto}
                  maxFontSizeMultiplier={TOPE_LETRA_FIJA}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  entrenados
                </Text>
              </View>
              <View style={e.cifra}>
                <Text style={e.cifraValor} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
                  {resumen.movidos}
                </Text>
                <Text style={e.cifraTexto} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
                  {resumen.movidos === 1 ? 'movido' : 'movidos'}
                </Text>
              </View>
              <View style={e.cifra}>
                <Text style={e.cifraValor} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
                  {resumen.noHechos}
                </Text>
                <Text style={e.cifraTexto} maxFontSizeMultiplier={TOPE_LETRA_FIJA}>
                  no hecho{resumen.noHechos === 1 ? '' : 's'}
                </Text>
              </View>
            </View>
            <TextoCentrado style={e.cifrasPie}>
              {esteMes ? `Hasta hoy, ${fechaCompleta(hoy)} · ` : ''}
              {series === 1 ? '1 serie registrada' : `${series} series registradas`}
            </TextoCentrado>
          </>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: leyenda }}
          onPress={() => setLeyenda(!leyenda)}
          style={e.verLeyenda}
        >
          <Text style={e.verLeyendaTexto}>{leyenda ? 'Ocultar leyenda' : 'Ver leyenda'}</Text>
          <Icono nombre={leyenda ? 'arriba' : 'abajo'} color={c.textoTenue} pequeno />
        </Pressable>
        {leyenda && <Leyenda programa={programa} />}

        <Boton
          texto="Planificar los próximos días"
          alPulsar={() => router.push('/historial/planificar')}
        />
        {/* Un mes que no ha empezado no tiene nada que resumir. */}
        {mes <= hoy && (
          <Boton
            texto="Ver resumen"
            alPulsar={() =>
              router.push({ pathname: '/historial/resumen', params: { mes: mes.slice(0, 7) } })
            }
          />
        )}
      </ScrollView>

      {registrando && <HojaRegistrar fecha={registrando} alCerrar={() => setRegistrando(null)} />}
    </SafeAreaView>
  )
}

/** Una marca de ejemplo, con el color de un día. */
function Punto({
  lleno = false,
  color,
  apagado = false,
}: {
  lleno?: boolean
  color: string
  apagado?: boolean
}) {
  return (
    <View
      style={[
        estilosLeyenda.punto,
        lleno ? { backgroundColor: color } : { borderWidth: 1.5, borderColor: color },
        apagado && { opacity: 0.35 },
      ]}
    />
  )
}

function Flecha({ haciaAtras = false, color }: { haciaAtras?: boolean; color: string }) {
  return (
    <Svg
      width={10}
      height={10}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={haciaAtras ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6'} />
    </Svg>
  )
}

/** Qué significa cada marca y cada color. Plegada por defecto: se consulta poco. */
function Leyenda({ programa }: { programa: Programa | null }) {
  const c = useColores()
  // Los colores dependen de los ajustes: se vuelve a pintar al cambiarlos.
  const actuales = useAjustes()
  // Los colores de los ejemplos: los de los dos primeros días del programa; si no llega a
  // dos, se completan con el lunes y el miércoles. Siempre de la paleta, nunca el gris.
  const dias = (programa?.dias ?? []).map((dia) => dia.dia_semana).sort((a, b) => a - b)
  for (const relleno of [1, 3, 2] as DiaSemana[]) {
    if (dias.length < 2 && !dias.includes(relleno)) dias.push(relleno)
  }
  const [uno, otro] = dias.map((dia) => colorDelDia(dia, actuales))
  const filas = [
    { marca: <Punto lleno color={uno} />, texto: 'Hecho ese día' },
    { marca: <Punto color={uno} />, texto: 'Sin hacer' },
    {
      marca: (
        <>
          <Punto color={uno} />
          <Flecha color={uno} />
        </>
      ),
      texto: 'Hecho otro día, más tarde (recuperado)',
    },
    {
      marca: (
        <>
          <Flecha haciaAtras color={uno} />
          <Punto color={uno} />
        </>
      ),
      texto: 'Hecho otro día, antes (adelantado)',
    },
    {
      marca: (
        <>
          <Punto lleno color={uno} />
          <Flecha color={otro} />
        </>
      ),
      texto: 'Ese día se hizo otra rutina y la suya, otro día',
    },
    {
      marca: (
        <>
          <Punto lleno color={uno} />
          <Punto color={otro} />
        </>
      ),
      texto: 'Ese día se hizo otra rutina y la suya se quedó sin hacer',
    },
    { marca: <Punto lleno apagado color={uno} />, texto: 'Próximo' },
  ]
  const texto = { color: c.textoTenue, fontSize: 13, flexShrink: 1 } as const

  return (
    <View style={[estilosLeyenda.caja, { backgroundColor: c.superficie, borderColor: c.borde }]}>
      {programa && programa.dias.length > 0 && (
        <View style={[estilosLeyenda.colores, { borderBottomColor: c.borde }]}>
          {programa.dias.map((dia) => (
            <View key={dia.dia_semana} style={estilosLeyenda.color}>
              <Punto lleno color={colorDelDia(dia.dia_semana, actuales)} />
              <Text style={texto}>
                {NOMBRES_DIA[dia.dia_semana - 1]} · {dia.rutina.nombre}
              </Text>
            </View>
          ))}
        </View>
      )}
      {filas.map((fila) => (
        <View key={fila.texto} style={estilosLeyenda.fila}>
          <View style={estilosLeyenda.marca}>{fila.marca}</View>
          <Text style={texto}>{fila.texto}</Text>
        </View>
      ))}
    </View>
  )
}

const estilosLeyenda = StyleSheet.create({
  caja: { gap: 8, marginTop: -6, padding: 14, borderWidth: 1, borderRadius: RADIO },
  colores: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 6,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  // Con el tope, un nombre largo pasa a otra línea dentro de la caja: en una fila que se
  // reparte en varias, nada limita el ancho de cada elemento.
  color: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  marca: {
    width: 34,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 2,
  },
  punto: { width: 8, height: 8, borderRadius: 999 },
})

function useEstilos(c: Colores) {
  return StyleSheet.create({
    pantalla: { flex: 1, backgroundColor: c.fondo },
    contenido: { padding: 16, gap: 12 },
    titulo: { fontSize: 22, fontWeight: '700', textAlign: 'center', color: c.texto },
    mes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    flecha: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    mesTitulo: { fontSize: 17, fontWeight: '600', color: c.texto },
    cifras: { flexDirection: 'row', gap: 8, marginTop: 4 },
    cifra: {
      flex: 1,
      alignItems: 'center',
      backgroundColor: c.superficie,
      borderWidth: 1,
      borderColor: c.borde,
      borderRadius: RADIO,
      paddingVertical: 12,
      paddingHorizontal: 10,
    },
    cifraValor: { fontSize: 24, fontWeight: '700', lineHeight: 29, color: c.texto },
    cifraPequena: { fontSize: 14, fontWeight: '500', color: c.textoTenue },
    cifraTexto: { fontSize: 12.5, color: c.textoTenue, textAlign: 'center' },
    cifrasPie: { marginTop: -6, fontSize: 12.5, color: c.textoTenue, textAlign: 'center' },
    verLeyenda: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    verLeyendaTexto: { fontSize: 14, fontWeight: '600', color: c.textoTenue },
  })
}
