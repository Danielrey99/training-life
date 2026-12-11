import type { TipoRegistro } from '../../api/tipos'
import type { Ajustes, ObjetivoNuevo } from '../../utiles/ajustes'
import { duracionLegible, pesoLegible } from '../../utiles/numeros'
import { aObjetivo, familiaDe } from '../programas/objetivos'
import { objetivo } from '../programas/textos'

const TEMAS = { oscuro: 'Tema oscuro', claro: 'Tema claro', sistema: 'Tema automático' }

/** Lo que dice cada fila del menú de Ajustes debajo de su nombre: lo que está puesto. */
export function resumenDeAjustes(ajustes: Ajustes) {
  const peso = ajustes.unidad === 'kg' ? 'Kilos' : 'Libras'
  const distancia = ajustes.distancia === 'km' ? 'kilómetros' : 'millas'
  return {
    unidades:
      ajustes.pesoCorporal === null
        ? `${peso} y ${distancia}`
        : `${peso}, ${distancia} y ${pesoLegible(ajustes.pesoCorporal)} ${ajustes.unidad} de peso corporal`,
    descanso: ajustes.descanso.activo ? duracionLegible(ajustes.descanso.duracion) : 'Apagado',
    unoRM: ajustes.unoRM === 'media' ? 'Media de las series' : 'Mejor serie',
    apariencia: `${TEMAS[ajustes.tema]} y colores de los días`,
  }
}

/** «3 × 8-12»: con lo que empieza un ejercicio nuevo de ese tipo. */
export function objetivoNuevoEnTexto(tipo: TipoRegistro, { series, min, max }: ObjetivoNuevo) {
  const texto = { series: String(series), min: String(min), max: String(max) }
  return objetivo(aObjetivo(familiaDe({ tipo_registro: tipo }), texto))
}
