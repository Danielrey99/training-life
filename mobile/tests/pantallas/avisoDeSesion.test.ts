/**
 * El aviso fijo de la sesión en curso (`src/reglasDePantalla/avisoDeSesion.ts`): qué dice y
 * cuándo ya no vale. Es solo del móvil, así que no tiene equivalente en la web ni en el backend.
 */
import { avisoDeLaSesion, sigueValiendo } from '../../src/reglasDePantalla/avisoDeSesion'

const HOY = '2026-12-29'
const AYER = '2026-12-28'

describe('avisoDeLaSesion', () => {
  const aviso = (siguiente: string | null) =>
    avisoDeLaSesion(7, HOY, 'Push', '12/21 series', '3 de 6 ejercicios', siguiente)

  test('dice_las_cifras_de_la_sesion_y_el_siguiente_ejercicio', () => {
    expect(aviso('Press militar con mancuernas')).toEqual({
      sesionId: 7,
      fecha: HOY,
      titulo: 'Push · 12/21 series · 3 de 6 ejercicios',
      cuerpo: 'Siguiente: Press militar con mancuernas',
    })
  })

  test('sin_siguiente_ejercicio_dice_que_estan_todos_hechos', () => {
    expect(aviso(null).cuerpo).toBe('Has hecho todos los ejercicios. Termínala cuando acabes.')
  })
})

describe('sigueValiendo', () => {
  const enCurso = { fecha: HOY, terminada_en: null }

  test('el_aviso_de_hoy_vale_con_la_sesion_de_hoy_sin_terminar', () => {
    expect(sigueValiendo(HOY, enCurso, HOY)).toBe(true)
  })

  test.each([
    ['la_sesion_se_ha_borrado', HOY, null],
    ['la_sesion_esta_terminada', HOY, { fecha: HOY, terminada_en: `${HOY}T19:30:00` }],
    ['la_sesion_es_de_otro_dia', HOY, { fecha: AYER, terminada_en: null }],
    ['el_aviso_es_de_otro_dia', AYER, enCurso],
    // Pasada la medianoche: aviso y sesión coinciden entre sí, pero ya no son de hoy.
    ['ha_pasado_la_medianoche', AYER, { fecha: AYER, terminada_en: null }],
  ])('no_vale_si_%s', (_caso, fechaDelAviso, sesion) => {
    expect(sigueValiendo(fechaDelAviso, sesion, HOY)).toBe(false)
  })
})
