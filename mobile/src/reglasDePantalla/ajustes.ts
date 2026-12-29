/**
 * Lo que vale en cada campo de Ajustes y lo que resume su menú, sin React para poder
 * probarlo. Copia de las comprobaciones de las pantallas de `web/src/paginas/ajustes`, que
 * allí van dentro de cada campo, y de su `textos.ts`. Si cambian allí, se cambian aquí.
 */
import type { TipoRegistro } from '../logica/tipos'
import type { Ajustes, ObjetivoNuevo } from '../utiles/ajustes'
import { duracionLegible, leerNumero, pesoLegible } from '../utiles/numeros'
import { objetivo } from '../utiles/textos'
import { aObjetivo, familiaDe } from './objetivos'

/** Lo que cabe en cada campo: los mismos límites que la API pone a un ejercicio de rutina. */
export const MAXIMO_SERIES = 50
export const MAXIMO_REPS = 1000
export const MAXIMO_SEGUNDOS = 86400
// El peso corporal que vale, en kg.
export const MINIMO_PESO_CORPORAL = 20
export const MAXIMO_PESO_CORPORAL = 400

/** Un número entero de 1 al máximo; lo demás no vale. */
export const entero = (valor: number | null, maximo: number): valor is number =>
  valor !== null && Number.isInteger(valor) && valor >= 1 && valor <= maximo

/** El paso de los botones − / + del peso: mayor que 0 y hasta 100, en la unidad elegida. */
export function pasoDelPesoValido(valor: number | null): valor is number {
  return valor !== null && valor > 0 && valor <= 100
}

/** El paso de los segundos de una duración: un número entero de segundos, de 1 a 59. */
export function pasoDelTiempoValido(valor: number | null): valor is number {
  return entero(valor, 59)
}

/** Los textos de los tres campos del objetivo de un ejercicio nuevo. */
export type TextosDelObjetivo = { series: string; min: string; max: string }

/**
 * Por qué no vale el objetivo de un ejercicio nuevo, o `null` si vale: series y reps (o
 * duración, en segundos) enteras dentro de los límites, y el máximo no menor que el mínimo.
 */
export function falloDelObjetivo(textos: TextosDelObjetivo, porDuracion: boolean): string | null {
  const series = leerNumero(textos.series)
  const min = leerNumero(textos.min)
  const max = leerNumero(textos.max)
  const maximo = porDuracion ? MAXIMO_SEGUNDOS : MAXIMO_REPS
  if (!entero(series, MAXIMO_SERIES)) {
    return `Las series, un número entero del 1 al ${MAXIMO_SERIES}.`
  }
  if (!entero(min, maximo) || !entero(max, maximo)) {
    return porDuracion
      ? 'La duración, de 1 segundo a 24 horas.'
      : 'Las reps, números enteros mayores que 0.'
  }
  if (max < min) {
    return porDuracion
      ? 'La duración máxima no puede ser menos que la mínima.'
      : 'Las reps máximas no pueden ser menos que las mínimas.'
  }
  return null
}

const TEMAS = { oscuro: 'Tema oscuro', claro: 'Tema claro', sistema: 'Tema automático' }

/**
 * «Durante la sesión», en el menú: lo que está encendido («Descanso de 3 min, pantalla
 * encendida») o «Apagado».
 */
function resumenDeLaSesion(ajustes: Ajustes) {
  const partes = []
  if (ajustes.descanso.activo)
    partes.push(`Descanso de ${duracionLegible(ajustes.descanso.duracion)}`)
  if (ajustes.pantallaEncendida)
    partes.push(partes.length ? 'pantalla encendida' : 'Pantalla encendida')
  if (ajustes.vibrarAlGuardar)
    partes.push(partes.length ? 'vibrar al guardar' : 'Vibrar al guardar')
  if (ajustes.avisoDeSesion)
    partes.push(partes.length ? 'aviso de la sesión' : 'Aviso de la sesión')
  return partes.length ? partes.join(', ') : 'Apagado'
}

/** Lo que dice cada fila del menú de Ajustes debajo de su nombre: lo que está puesto. */
export function resumenDeAjustes(ajustes: Ajustes) {
  const peso = ajustes.unidad === 'kg' ? 'Kilos' : 'Libras'
  const distancia = ajustes.distancia === 'km' ? 'kilómetros' : 'millas'
  return {
    unidades:
      ajustes.pesoCorporal === null
        ? `${peso} y ${distancia}`
        : `${peso}, ${distancia} y ${pesoLegible(ajustes.pesoCorporal)} ${ajustes.unidad} de peso corporal`,
    sesion: resumenDeLaSesion(ajustes),
    unoRM: ajustes.unoRM === 'media' ? 'Media de las series' : 'Mejor serie',
    apariencia: `${TEMAS[ajustes.tema]} y colores de los días`,
  }
}

/** «3 × 8-12»: con lo que empieza un ejercicio nuevo de ese tipo. */
export function objetivoNuevoEnTexto(tipo: TipoRegistro, { series, min, max }: ObjetivoNuevo) {
  const texto = { series: String(series), min: String(min), max: String(max) }
  return objetivo(aObjetivo(familiaDe({ tipo_registro: tipo }), texto))
}
