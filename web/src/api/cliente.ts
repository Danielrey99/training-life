/**
 * Único punto por el que la web habla con la API.
 *
 * Todas las llamadas pasan por aquí para que las pantallas no repartan URLs ni
 * manejo de errores por su cuenta: si cambia la forma de un endpoint, se toca
 * un archivo. También es lo que permitiría cambiar `fetch` por otra cosa —o
 * reintentar peticiones fallidas— sin recorrer toda la aplicación.
 */

import type {
  AvisoDeRestablecer,
  AvisoDeBorrarEjercicio,
  AvisoDeBorrarEntrenamiento,
  AvisoDeBorrarHueco,
  AvisoDeBorrarRutina,
  CambiosDeHueco,
  ComprobacionDeImportar,
  DiaSeguimiento,
  DiaSemana,
  Ejercicio,
  Entrenamiento,
  EntrenamientoCorregido,
  Excepcion,
  GrupoMuscular,
  Hoy,
  HuecoDeRutina,
  ModoBorrado,
  Nota,
  NuevaRutina,
  NuevaSerie,
  NuevoEjercicio,
  NuevoEntrenamiento,
  NuevoHueco,
  NuevoPrograma,
  Programa,
  Resumen,
  ResumenDeDatos,
  Rutina,
  Serie,
  SesionHistorial,
  UsoEnRutina,
} from './tipos'

// Configurable por si la API no está en localhost:8000 (otro puerto u otra máquina).
const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

/**
 * Un fallo de la API con lo que hace falta para reaccionar a él: el código de
 * estado y el `detail` tal cual llegó. El mensaje legible basta para enseñarlo,
 * pero algunos 409 traen datos que la pantalla usa (la sesión que ya está en
 * curso, dónde se usa un ejercicio que se quiere borrar).
 */
export class ErrorDeApi extends Error {
  readonly estado: number
  readonly detalle: unknown

  constructor(mensaje: string, estado: number, detalle: unknown) {
    super(mensaje)
    this.name = 'ErrorDeApi'
    this.estado = estado
    this.detalle = detalle
  }
}

/**
 * Saca del `detail` el motivo real del fallo.
 *
 * FastAPI no siempre lo manda como texto: un 422 de validación trae una lista
 * de fallos y algún 409 trae un objeto con datos de más. Sin esto la pantalla
 * solo sabría decir "la API respondió 409", que es justo lo que no ayuda cuando
 * estás en el gimnasio con el móvil en la mano.
 */
function motivoDelFallo(detail: unknown): string | null {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    // Los fallos de una comprobación del servidor (`value_error`) traen una frase para
    // quien usa la app, tras un «Value error, » que sobra. Los demás («Input should be a
    // valid integer») son de Pydantic, en inglés y con nombres de campo: se dice lo mismo
    // con palabras de la app.
    const frases = detail.map((fallo: { type?: string; msg?: string }) =>
      fallo.type === 'value_error' && fallo.msg
        ? fallo.msg.replace(/^Value error, /, '')
        : DATO_NO_VALIDO,
    )
    return [...new Set(frases)].join(' ')
  }
  if (detail && typeof detail === 'object' && 'mensaje' in detail) {
    return String(detail.mensaje)
  }
  return null
}

// Lo que se enseña cuando no hay un motivo que contar: qué pasa y qué hacer, sin jerga.
const SIN_CONEXION =
  'No se puede conectar con el servidor de la app. Comprueba que está en marcha e inténtalo de nuevo.'
const FALLO_DEL_SERVIDOR = 'Algo ha fallado en el servidor. Inténtalo de nuevo.'
const DATO_NO_VALIDO = 'Algún dato no es válido. Revísalo e inténtalo de nuevo.'

/**
 * Lo que se enseña de un fallo cualquiera. Los de la API ya traen una frase para quien
 * usa la app; los demás son fallos de la propia web, en inglés y
 * técnicos («Cannot read properties of undefined»), y no le dicen nada: van a la consola
 * del navegador, para que quede rastro de qué pasó.
 */
export function textoDelFallo(fallo: unknown): string {
  if (fallo instanceof ErrorDeApi) return fallo.message
  // Una vez por error: una pantalla pide el texto en cada pintado.
  if (fallo !== ultimoEnConsola) {
    ultimoEnConsola = fallo
    console.error(fallo)
  }
  return 'Algo ha fallado. Inténtalo de nuevo.'
}

let ultimoEnConsola: unknown = undefined

/** Si el fallo es de ese campo del formulario: el aviso va bajo él, no arriba. */
export function esDelCampo(
  fallo: unknown,
  campo: 'fecha' | 'nombre' | 'series',
): fallo is ErrorDeApi {
  return (
    fallo instanceof ErrorDeApi && (fallo.detalle as { campo?: string } | null)?.campo === campo
  )
}

/**
 * Falla con un `ErrorDeApi` en vez de dejar que la pantalla se encuentre un
 * JSON inesperado: `fetch` solo lanza si la red se cae, no si la API responde
 * 404 o 500. En los dos casos el mensaje es una frase para quien usa la app
 * («Failed to fetch» o «La API respondió 500» no le dicen qué hacer).
 */
async function peticion<T>(ruta: string, opciones?: RequestInit): Promise<T> {
  let respuesta: Response
  try {
    respuesta = await fetch(`${BASE}${ruta}`, {
      ...opciones,
      // «Hoy» es el de este dispositivo y no el del servidor: si el servidor fuera por
      // delante, una sesión de las 23:00 contaría para el día siguiente. Se calcula en cada
      // petición, por si la zona cambia con la web abierta (un viaje).
      headers: {
        ...(opciones?.headers as Record<string, string> | undefined),
        'X-Zona-Horaria': Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    })
  } catch {
    // Estado 0: no hubo respuesta.
    throw new ErrorDeApi(SIN_CONEXION, 0, undefined)
  }
  if (!respuesta.ok) {
    const detalle = await respuesta
      .json()
      .then((cuerpo: { detail?: unknown }) => cuerpo.detail)
      .catch(() => undefined) // la respuesta no traía JSON
    // Un 500 no trae un motivo para el usuario, aunque traiga texto.
    const mensaje =
      respuesta.status >= 500 ? FALLO_DEL_SERVIDOR : (motivoDelFallo(detalle) ?? FALLO_DEL_SERVIDOR)
    throw new ErrorDeApi(mensaje, respuesta.status, detalle)
  }
  // Los DELETE contestan 204, sin cuerpo: pedirles el JSON reventaría.
  if (respuesta.status === 204) return undefined as T
  return (await respuesta.json()) as T
}

/** Sin la cabecera `Content-Type`, FastAPI no lee el cuerpo como JSON. */
function conCuerpo(metodo: 'POST' | 'PUT', datos?: unknown): RequestInit {
  return {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: datos === undefined ? undefined : JSON.stringify(datos),
  }
}

const BORRAR: RequestInit = { method: 'DELETE' }

/** Los parámetros de consulta, sin los que vienen vacíos. */
function consulta(parametros: Record<string, string | number | boolean | null | undefined>) {
  const pares = Object.entries(parametros).filter(([, valor]) => valor != null && valor !== false)
  if (pares.length === 0) return ''
  return '?' + new URLSearchParams(pares.map(([clave, valor]) => [clave, String(valor)]))
}

type Rango = { desde?: string; hasta?: string }
type RangoConLimite = Rango & { limite?: number }

export const api = {
  // --- Tus datos: exportar, importar y borrar ---
  /** Cuánto hay, para la confirmación de exportar y de borrar (no es `resumen`, el de H5). */
  resumenDeDatos: () => peticion<ResumenDeDatos>('/datos/resumen'),
  /** Todo, tal cual lo da la API: la pantalla lo guarda en un archivo. */
  exportarDatos: () => peticion<unknown>('/datos/exportar'),
  /** Sin escribir nada: si el archivo vale y qué se sustituiría por qué. */
  comprobarImportar: (archivo: unknown) =>
    peticion<ComprobacionDeImportar>(
      `/datos/importar${consulta({ comprobar: true })}`,
      conCuerpo('POST', archivo),
    ),
  /** Sustituye todo por lo del archivo. */
  importarDatos: (archivo: unknown) =>
    peticion<ResumenDeDatos>('/datos/importar', conCuerpo('POST', archivo)),
  /** Borra todo lo tuyo para empezar de cero (los ejercicios de la app se quedan). */
  borrarDatos: () => peticion<void>('/datos', BORRAR),

  gruposMusculares: () => peticion<GrupoMuscular[]>('/grupos-musculares'),

  // --- Ejercicios y sus notas ---
  ejercicios: (filtro: { ocultos?: boolean } = {}) =>
    peticion<Ejercicio[]>(`/ejercicios${consulta(filtro)}`),
  ejercicio: (id: number) => peticion<Ejercicio>(`/ejercicios/${id}`),
  crearEjercicio: (datos: NuevoEjercicio) =>
    peticion<Ejercicio>('/ejercicios', conCuerpo('POST', datos)),
  actualizarEjercicio: (id: number, datos: NuevoEjercicio) =>
    peticion<Ejercicio>(`/ejercicios/${id}`, conCuerpo('PUT', datos)),
  dondeSeUsa: (id: number) => peticion<UsoEnRutina[]>(`/ejercicios/${id}/donde-se-usa`),
  avisoDeBorrarEjercicio: (id: number) =>
    peticion<AvisoDeBorrarEjercicio>(`/ejercicios/${id}/aviso-de-borrado`),
  borrarEjercicio: (id: number, modo?: ModoBorrado) =>
    peticion<void>(`/ejercicios/${id}${consulta({ modo })}`, BORRAR),
  mostrarEjercicio: (id: number) =>
    peticion<Ejercicio>(`/ejercicios/${id}/mostrar`, conCuerpo('POST')),
  historialDeEjercicio: (id: number, filtro: { hasta?: string; limite?: number } = {}) =>
    peticion<SesionHistorial[]>(`/ejercicios/${id}/historial${consulta(filtro)}`),

  notas: (ejercicioId: number) => peticion<Nota[]>(`/ejercicios/${ejercicioId}/notas`),
  crearNota: (ejercicioId: number, nota: string) =>
    peticion<Nota>(`/ejercicios/${ejercicioId}/notas`, conCuerpo('POST', { nota })),
  actualizarNota: (ejercicioId: number, notaId: number, nota: string) =>
    peticion<Nota>(`/ejercicios/${ejercicioId}/notas/${notaId}`, conCuerpo('PUT', { nota })),
  borrarNota: (ejercicioId: number, notaId: number) =>
    peticion<void>(`/ejercicios/${ejercicioId}/notas/${notaId}`, BORRAR),

  // --- Rutinas, huecos y comodines ---
  rutinas: (filtro: { ocultas?: boolean } = {}) =>
    peticion<Rutina[]>(`/rutinas${consulta(filtro)}`),
  rutina: (id: number) => peticion<Rutina>(`/rutinas/${id}`),
  /** Con sus ejercicios (`slots`), todo en una petición: si algo no vale, no se crea nada. */
  crearRutina: (datos: NuevaRutina) => peticion<Rutina>('/rutinas', conCuerpo('POST', datos)),
  /** El *Guardar* de la rutina: el nombre y, si va, el orden de los ejercicios visibles, de golpe. */
  actualizarRutina: (id: number, nombre: string, huecoIds?: number[]) =>
    peticion<Rutina>(`/rutinas/${id}`, conCuerpo('PUT', { nombre, slot_ids: huecoIds })),
  borrarRutina: (id: number, modo?: ModoBorrado) =>
    peticion<void>(`/rutinas/${id}${consulta({ modo })}`, BORRAR),
  mostrarRutina: (id: number) => peticion<Rutina>(`/rutinas/${id}/mostrar`, conCuerpo('POST')),
  /** La copia se llama como en Windows («Push - copia») y nace sin estar en ningún programa. */
  duplicarRutina: (id: number) => peticion<Rutina>(`/rutinas/${id}/duplicar`, conCuerpo('POST')),
  /** Lo que se perdería al borrarla, para enseñarlo antes de preguntar. */
  avisoDeBorrarRutina: (id: number) =>
    peticion<AvisoDeBorrarRutina>(`/rutinas/${id}/aviso-de-borrado`),

  crearHueco: (rutinaId: number, datos: NuevoHueco) =>
    peticion<HuecoDeRutina>(`/rutinas/${rutinaId}/slots`, conCuerpo('POST', datos)),
  actualizarHueco: (rutinaId: number, huecoId: number, datos: CambiosDeHueco) =>
    peticion<HuecoDeRutina>(`/rutinas/${rutinaId}/slots/${huecoId}`, conCuerpo('PUT', datos)),
  borrarHueco: (rutinaId: number, huecoId: number, modo?: ModoBorrado) =>
    peticion<void>(`/rutinas/${rutinaId}/slots/${huecoId}${consulta({ modo })}`, BORRAR),
  /** Lo que se perdería al borrarlo, para enseñarlo antes de preguntar. */
  avisoDeBorrarHueco: (rutinaId: number, huecoId: number) =>
    peticion<AvisoDeBorrarHueco>(`/rutinas/${rutinaId}/slots/${huecoId}/aviso-de-borrado`),
  mostrarHueco: (rutinaId: number, huecoId: number) =>
    peticion<HuecoDeRutina>(`/rutinas/${rutinaId}/slots/${huecoId}/mostrar`, conCuerpo('POST')),

  // --- Entrenamientos y series ---
  /**
   * Con `sin_terminar`, las de días pasados que se dejaron sin terminar, con series o
   * vacías. Con `rutina_id` y `limite`, las últimas sesiones de una rutina.
   */
  entrenamientos: (
    filtro: RangoConLimite & {
      sin_terminar?: boolean
      rutina_id?: number
    } = {},
  ) => peticion<Entrenamiento[]>(`/entrenamientos${consulta(filtro)}`),
  entrenamiento: (id: number) => peticion<Entrenamiento>(`/entrenamientos/${id}`),
  crearEntrenamiento: (datos: NuevoEntrenamiento) =>
    peticion<Entrenamiento>('/entrenamientos', conCuerpo('POST', datos)),
  actualizarEntrenamiento: (id: number, datos: EntrenamientoCorregido) =>
    peticion<Entrenamiento>(`/entrenamientos/${id}`, conCuerpo('PUT', datos)),
  terminarEntrenamiento: (id: number) =>
    peticion<Entrenamiento>(`/entrenamientos/${id}/terminar`, conCuerpo('POST')),
  /** Si se empezó intercambiando y se puede deshacer, para preguntarlo al cancelar. */
  avisoDeBorrarEntrenamiento: (id: number) =>
    peticion<AvisoDeBorrarEntrenamiento>(`/entrenamientos/${id}/aviso-de-borrado`),
  /**
   * *Cancelar sesión*: se lleva la sesión y sus series, como si no se hubiera empezado.
   * `conocidas`: los ids de las que enseña la pantalla; si tiene otra, 409 y no se borra.
   * Con `deshacerIntercambio`, además devuelve a su sitio los días intercambiados.
   */
  borrarEntrenamiento: (id: number, conocidas: number[], deshacerIntercambio = false) =>
    peticion<void>(
      `/entrenamientos/${id}${consulta({ conocidas: conocidas.join(','), deshacer_intercambio: deshacerIntercambio })}`,
      BORRAR,
    ),
  /**
   * Salir de la sesión de un día pasado sin apuntar nada: la borra solo si sigue sin series
   * (si no, 409), para no perder una que se estuviera guardando.
   */
  borrarSesionVacia: (id: number) => peticion<void>(`/entrenamientos/${id}?si_vacia=true`, BORRAR),

  crearSerie: (entrenamientoId: number, datos: NuevaSerie) =>
    peticion<Serie>(`/entrenamientos/${entrenamientoId}/series`, conCuerpo('POST', datos)),
  actualizarSerie: (entrenamientoId: number, serieId: number, datos: NuevaSerie) =>
    peticion<Serie>(
      `/entrenamientos/${entrenamientoId}/series/${serieId}`,
      conCuerpo('PUT', datos),
    ),
  borrarSerie: (entrenamientoId: number, serieId: number) =>
    peticion<void>(`/entrenamientos/${entrenamientoId}/series/${serieId}`, BORRAR),
  /** Todas las series de un ejercicio de la rutina en la sesión, de una vez: cambiar de ejercicio. */
  borrarSeriesDelHueco: (entrenamientoId: number, huecoId: number, conocidas: number[]) =>
    peticion<void>(
      `/entrenamientos/${entrenamientoId}/series${consulta({ slot_id: huecoId, conocidas: conocidas.join(',') })}`,
      BORRAR,
    ),

  // --- Programas ---
  programas: (filtro: { ocultos?: boolean } = {}) =>
    peticion<Programa[]>(`/programas${consulta(filtro)}`),
  programa: (id: number) => peticion<Programa>(`/programas/${id}`),
  crearPrograma: (datos: NuevoPrograma) =>
    peticion<Programa>('/programas', conCuerpo('POST', datos)),
  /** El *Guardar* de la semana: el nombre y, si van, los siete días (los que faltan, descanso), de golpe. */
  actualizarPrograma: (
    id: number,
    nombre: string,
    dias?: { dia_semana: DiaSemana; rutina_id: number }[],
  ) => peticion<Programa>(`/programas/${id}`, conCuerpo('PUT', { nombre, dias })),
  /** Con `quitarExcepciones`, borra lo planificado a mano de hoy en adelante. */
  activarPrograma: (id: number, quitarExcepciones = false) =>
    peticion<Programa>(
      `/programas/${id}/activar`,
      conCuerpo('POST', { quitar_excepciones: quitarExcepciones }),
    ),
  desactivarPrograma: (id: number) =>
    peticion<Programa>(`/programas/${id}/desactivar`, conCuerpo('POST')),
  mostrarPrograma: (id: number) =>
    peticion<Programa>(`/programas/${id}/mostrar`, conCuerpo('POST')),
  borrarPrograma: (id: number, modo?: ModoBorrado) =>
    peticion<void>(`/programas/${id}${consulta({ modo })}`, BORRAR),

  // --- Plan: qué toca cada día ---
  /** Qué tocaba cada día y qué pasó: hecho, movido, sin hacer… */
  seguimiento: (desde: string, hasta: string) =>
    peticion<DiaSeguimiento[]>(`/plan/seguimiento${consulta({ desde, hasta })}`),
  /** La pantalla de hoy; con una fecha pasada, la hoja de registrar ese día. */
  hoy: (fecha?: string) => peticion<Hoy>(`/plan/hoy${consulta({ fecha })}`),
  /** Los días cambiados a mano; con `desde`, de ese día en adelante. */
  excepciones: (filtro: { desde?: string } = {}) =>
    peticion<Excepcion[]>(`/plan/excepciones${consulta(filtro)}`),
  /** Sin rutina, el día queda en descanso. */
  planificarDia: (fecha: string, rutinaId: number | null) =>
    peticion<Excepcion>(`/plan/excepciones/${fecha}`, conCuerpo('PUT', { rutina_id: rutinaId })),
  /** *Restablecer este día*: vuelve a lo que diga el programa. */
  restablecerDia: (fecha: string) => peticion<void>(`/plan/excepciones/${fecha}`, BORRAR),
  /** Qué haría *Restablecer la semana* con estos días, sin hacerlo. */
  avisoDeRestablecer: (desde: string, hasta: string) =>
    peticion<AvisoDeRestablecer>(
      `/plan/excepciones/aviso-de-restablecer${consulta({ desde, hasta })}`,
    ),
  /**
   * *Restablecer la semana*: solo toca los días de hoy en adelante, y deja como están los
   * ya entrenados que se quedarían sin día.
   */
  restablecerRango: (desde: string, hasta: string) =>
    peticion<void>(`/plan/excepciones${consulta({ desde, hasta })}`, BORRAR),
  // --- Resumen ---
  /** `mes` como `2026-09`; sin él, el de hoy. */
  resumen: (mes?: string) => peticion<Resumen>(`/resumen${consulta({ mes })}`),
}
