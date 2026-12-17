/**
 * El temporizador de descanso entre series (`src/reglasDePantalla/descanso.ts`, copia literal
 * de la web) y el aviso con la pantalla apagada (`src/reglasDePantalla/avisoDelDescanso.ts`).
 * La especificación es el plan del temporizador y los comentarios del código: el tiempo que se
 * ve (cuenta atrás redondeada hacia arriba, lo descansado al acabar), las tres fases, −15, +15,
 * Aplicar, Reiniciar, pausa y cuándo se avisa.
 *
 * Todas las funciones reciben `ahora`: los tests usan un instante fijo `T0` y le suman ms.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { avisoAProgramar, canalDelAviso } from '../../src/reglasDePantalla/avisoDelDescanso'
import {
  cambiarDuracion,
  type Descanso,
  duracionDelDescansoValida,
  duracionElegida,
  empezar,
  enReloj,
  fase,
  hayQueAvisar,
  MARGEN_DEL_AVISO,
  marcarAvisado,
  pausar,
  progreso,
  reanudar,
  reiniciar,
  restante,
  rotuloDeLaBarra,
  sumar,
  textoDeLaHoja,
  textoDelTiempo,
} from '../../src/reglasDePantalla/descanso'

const T0 = 1_700_000_000_000
const s = (segundos: number) => T0 + segundos * 1000

/** Un descanso de 180 s empezado en `T0`. */
function deTresMinutos(): Descanso {
  return empezar(7, 180, T0)
}

/** Uno de 180 s, pausado a los `segundos` de empezar. */
function pausadoA(segundos: number): Descanso {
  return pausar(deTresMinutos(), s(segundos))
}

describe('el tiempo que se ve', () => {
  test('al_empezar_enseña_la_duracion_entera', () => {
    expect(textoDelTiempo(deTresMinutos(), T0)).toBe('3:00')
  })

  test('con_una_hora_de_un_instante_antes_de_empezar_no_enseña_mas_que_la_duracion', () => {
    // La barra repinta con la hora de su último tic, que puede ser anterior a la serie: sin el
    // tope saldría «3:01».
    expect(textoDelTiempo(deTresMinutos(), T0 - 200)).toBe('3:00')
    expect(progreso(deTresMinutos(), T0 - 200)).toBe(0)
  })

  test('a_los_15_segundos_quedan_2_45', () => {
    expect(textoDelTiempo(deTresMinutos(), s(15))).toBe('2:45')
  })

  test('a_un_instante_del_final_redondea_hacia_arriba_y_nunca_enseña_0_00', () => {
    const d = deTresMinutos()
    expect(textoDelTiempo(d, s(180) - 999)).toBe('0:01')
    expect(textoDelTiempo(d, s(180) - 1)).toBe('0:01')
  })

  test('justo_al_cero_pasa_a_hecho_y_enseña_lo_descansado', () => {
    const d = deTresMinutos()
    expect(fase(d, s(180))).toBe('hecho')
    expect(textoDelTiempo(d, s(180))).toBe('3:00')
  })

  test('hecho_sigue_contando_lo_descansado_desde_la_serie', () => {
    expect(textoDelTiempo(deTresMinutos(), s(200))).toBe('3:20')
  })

  test('hecho_tras_sumar_15_enseña_todo_lo_descansado_desde_la_serie', () => {
    // Bug real: +15 en hecho subía la duración solo en 15 (180 → 195) y olvidaba los 20 s que
    // ya se llevaban de más, así que al volver a acabar enseñaba «3:15» en vez de «3:35».
    // A los 200 s (hecho, «3:20»), +15 vuelve a contar 15 s. Al acabar otra vez se lleva
    // 215 s desde la serie, y hecho enseña «todo lo descansado desde la serie».
    const d = sumar(deTresMinutos(), 15, s(200))
    expect(d.duracion).toBe(215)
    expect(fase(d, s(215))).toBe('hecho')
    expect(textoDelTiempo(d, s(215))).toBe('3:35')
    expect(textoDeLaHoja(d, s(215))).toBe('Descanso de 3:35 hecho')
  })

  test.each([
    [0, '0:00'],
    [45, '0:45'],
    [180, '3:00'],
    [3599, '59:59'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
    [-5, '0:00'],
  ])('en_reloj_%p_segundos_es_%p', (segundos, texto) => {
    expect(enReloj(segundos)).toBe(texto)
  })
})

describe('fase y progreso', () => {
  test('en_marcha_el_progreso_va_de_0_a_1', () => {
    const d = deTresMinutos()
    expect(fase(d, T0)).toBe('marcha')
    expect(progreso(d, T0)).toBe(0)
    expect(progreso(d, s(90))).toBeCloseTo(0.5)
    expect(fase(d, s(179))).toBe('marcha')
  })

  test('hecho_el_progreso_es_1_aunque_siga_pasando_el_tiempo', () => {
    const d = deTresMinutos()
    expect(progreso(d, s(180))).toBe(1)
    expect(progreso(d, s(600))).toBe(1)
  })

  test('en_pausa_se_queda_quieto_aunque_pase_el_tiempo', () => {
    const d = pausadoA(90)
    expect(fase(d, s(90))).toBe('pausa')
    expect(fase(d, s(1000))).toBe('pausa')
    expect(progreso(d, s(1000))).toBeCloseTo(0.5)
    expect(textoDelTiempo(d, s(1000))).toBe('1:30')
  })
})

describe('pausar y reanudar', () => {
  test('pausar_guarda_lo_que_quedaba', () => {
    const d = pausadoA(60)
    expect(d.fin).toBeNull()
    expect(d.restanteEnPausa).toBe(120_000)
    expect(restante(d, s(500))).toBe(120_000)
  })

  test('pausar_en_hecho_no_hace_nada', () => {
    const d = deTresMinutos()
    expect(pausar(d, s(200))).toBe(d)
  })

  test('pausar_lo_que_ya_esta_en_pausa_no_hace_nada', () => {
    const d = pausadoA(60)
    expect(pausar(d, s(100))).toBe(d)
  })

  test('reanudar_sigue_con_lo_que_quedaba', () => {
    const d = reanudar(pausadoA(60), s(500))
    expect(fase(d, s(500))).toBe('marcha')
    expect(d.restanteEnPausa).toBeNull()
    expect(textoDelTiempo(d, s(500))).toBe('2:00')
    expect(fase(d, s(620))).toBe('hecho')
  })

  test('reanudar_lo_que_no_esta_en_pausa_no_hace_nada', () => {
    const d = deTresMinutos()
    expect(reanudar(d, s(30))).toBe(d)
  })
})

describe('reiniciar', () => {
  test.each([
    ['marcha', () => deTresMinutos(), 60],
    ['pausa', () => pausadoA(60), 100],
    ['hecho', () => marcarAvisado(deTresMinutos()), 400],
  ])('desde_%s_vuelve_a_la_duracion_elegida_en_marcha', (_, crear, segundos) => {
    const d = reiniciar(crear(), s(segundos))
    expect(d).toEqual({
      sesionId: 7,
      duracion: 180,
      elegida: 180,
      fin: s(segundos + 180),
      restanteEnPausa: null,
      avisado: false,
    })
    expect(fase(d, s(segundos))).toBe('marcha')
  })

  test.each([
    ['+15 en marcha', () => sumar(deTresMinutos(), 15, s(10))],
    ['−15 en marcha', () => sumar(deTresMinutos(), -15, s(10))],
    ['+15 y +15 en pausa', () => sumar(sumar(pausadoA(60), 15, s(70)), 15, s(80))],
    // +15 en hecho a medio segundo: la duración queda con sus milisegundos (215,5 s).
    ['+15 en hecho', () => sumar(marcarAvisado(deTresMinutos()), 15, s(200) + 500)],
  ])('tras_%s_vuelve_a_la_duracion_elegida_y_no_a_la_cambiada', (_, crear) => {
    // Antes (hasta el 8-12-2026) heredaba los ±15: tras un +15, Reiniciar daba 3:15.
    const d = reiniciar(crear(), s(3000))

    expect(d.duracion).toBe(180)
    expect(d.elegida).toBe(180)
    expect(textoDelTiempo(d, s(3000))).toBe('3:00')
  })

  test('tras_mas_15_en_hecho_a_los_30_minutos_vuelve_a_los_30_minutos', () => {
    const d = reiniciar(sumar(marcarAvisado(empezar(7, 1800, T0)), 15, s(1850)), s(3000))
    expect(d.duracion).toBe(1800)
    expect(restante(d, s(3000))).toBe(1_800_000)
  })

  test('tras_aplicar_vuelve_a_la_duracion_aplicada_sin_los_15_de_despues', () => {
    const aplicado = cambiarDuracion(deTresMinutos(), 120, s(30))
    const d = reiniciar(sumar(aplicado, 15, s(40)), s(50))

    expect(d.duracion).toBe(120)
    expect(d.elegida).toBe(120)
    expect(restante(d, s(50))).toBe(120_000)
  })

  test.each([
    ['más de 30 minutos', 1865, 1800],
    ['con decimales', 215.5, 216],
    ['menos de 15 segundos', 5, 15],
    ['normal', 195, 195],
  ])(
    'un_descanso_guardado_sin_elegida_de_%s_vuelve_a_la_suya_dentro_de_lo_que_vale',
    (_, duracion, esperada) => {
      // Los guardados antes de que existiera `elegida` no la llevan.
      const viejo: Descanso = {
        sesionId: 7,
        duracion,
        fin: s(100),
        restanteEnPausa: null,
        avisado: false,
      }

      expect(duracionElegida(viejo)).toBe(esperada)
      const d = reiniciar(viejo, s(3000))
      expect(d.duracion).toBe(esperada)
      expect(d.elegida).toBe(esperada)
      expect(duracionDelDescansoValida(d.duracion)).toBe(true)
      expect(restante(d, s(3000))).toBe(esperada * 1000)
    },
  )
})

describe('la duración elegida (la que propone la hoja)', () => {
  test('al_empezar_es_la_de_ajustes', () => {
    expect(deTresMinutos().elegida).toBe(180)
    expect(duracionElegida(deTresMinutos())).toBe(180)
  })

  test.each([
    ['+15', () => sumar(deTresMinutos(), 15, s(10))],
    ['−15', () => sumar(deTresMinutos(), -15, s(10))],
    ['pausar', () => pausadoA(60)],
    ['pausar y reanudar', () => reanudar(pausadoA(60), s(100))],
    ['+15 en hecho', () => sumar(marcarAvisado(deTresMinutos()), 15, s(200) + 500)],
    ['−15 hasta acabar', () => sumar(deTresMinutos(), -15, s(170))],
  ])('no_cambia_con_%s', (_, crear) => {
    expect(duracionElegida(crear())).toBe(180)
  })

  test.each([
    ['en marcha', () => deTresMinutos(), 30],
    ['en pausa', () => pausadoA(60), 100],
    ['hecho', () => marcarAvisado(deTresMinutos()), 400],
  ])('aplicar_%s_la_cambia_por_la_aplicada', (_, crear, segundos) => {
    expect(duracionElegida(cambiarDuracion(crear(), 240, s(segundos)))).toBe(240)
  })
})

describe('sumar −15 y +15', () => {
  test('mas_15_en_marcha_da_15_segundos_mas', () => {
    const d = sumar(deTresMinutos(), 15, s(30))
    expect(d.duracion).toBe(195)
    expect(restante(d, s(30))).toBe(165_000)
    expect(textoDelTiempo(d, s(30))).toBe('2:45')
    expect(fase(d, s(30))).toBe('marcha')
  })

  test('menos_15_en_marcha_quita_15_segundos', () => {
    const d = sumar(deTresMinutos(), -15, s(30))
    expect(d.duracion).toBe(165)
    expect(restante(d, s(30))).toBe(135_000)
  })

  test('mas_15_en_pausa_sigue_en_pausa', () => {
    const d = sumar(pausadoA(60), 15, s(100))
    expect(fase(d, s(100))).toBe('pausa')
    expect(d.restanteEnPausa).toBe(135_000)
    expect(d.duracion).toBe(195)
  })

  test('mas_15_en_hecho_vuelve_a_marcha_con_15_segundos', () => {
    const d = sumar(marcarAvisado(deTresMinutos()), 15, s(200))
    expect(fase(d, s(200))).toBe('marcha')
    expect(restante(d, s(200))).toBe(15_000)
    expect(d.avisado).toBe(false)
    expect(hayQueAvisar(d, s(215))).toBe(true)
  })

  test.each([
    ['deja justo a cero', 165],
    ['se pasa del cero', 170],
  ])('menos_15_que_%s_pasa_a_hecho_sin_avisar', (_, segundos) => {
    const d = sumar(deTresMinutos(), -15, s(segundos))
    expect(fase(d, s(segundos))).toBe('hecho')
    expect(d.avisado).toBe(true)
    expect(hayQueAvisar(d, s(segundos))).toBe(false)
    expect(hayQueAvisar(d, s(segundos + 1))).toBe(false)
    // Lo descansado no cambia por quitar tiempo.
    expect(textoDelTiempo(d, s(segundos))).toBe(enReloj(segundos))
  })

  test('menos_15_en_pausa_que_deja_a_cero_pasa_a_hecho_sin_avisar', () => {
    const d = sumar(pausadoA(170), -15, s(300))
    expect(fase(d, s(300))).toBe('hecho')
    expect(d.restanteEnPausa).toBeNull()
    expect(d.avisado).toBe(true)
    expect(textoDelTiempo(d, s(300))).toBe('2:50')
  })

  test('menos_15_en_hecho_no_cambia_nada', () => {
    const d = deTresMinutos()
    expect(sumar(d, -15, s(200))).toBe(d)
  })

  test('mas_15_nunca_deja_mas_de_30_minutos_por_delante', () => {
    // A los 10 s de uno de 1800 s quedan 1790: +15 lo recorta a 1800 y la duración pasa de
    // 1800 (lo llevado sigue contando).
    const d = sumar(empezar(7, 1800, T0), 15, s(10))
    expect(restante(d, s(10))).toBe(1800_000)
    expect(d.duracion).toBe(1810)
  })

  test('mas_15_con_30_minutos_por_delante_no_cambia_nada', () => {
    const tope = empezar(7, 1800, T0)
    expect(sumar(tope, 15, T0)).toBe(tope)

    const enPausa = pausar(tope, T0)
    expect(sumar(enPausa, 15, s(60))).toBe(enPausa)
  })

  test('mas_15_en_pausa_tambien_se_recorta_a_30_minutos', () => {
    const d = sumar(pausar(empezar(7, 1800, T0), s(5)), 15, s(60))
    expect(fase(d, s(60))).toBe('pausa')
    expect(d.restanteEnPausa).toBe(1800_000)
  })

  test('mas_15_en_hecho_vuelve_a_marcha_aunque_la_duracion_ya_sea_de_30_minutos', () => {
    const d = sumar(marcarAvisado(empezar(7, 1800, T0)), 15, s(1850))
    expect(fase(d, s(1850))).toBe('marcha')
    expect(restante(d, s(1850))).toBe(15_000)
    expect(d.duracion).toBe(1865)
    expect(d.avisado).toBe(false)
  })
})

describe('cambiar la duración (Aplicar)', () => {
  test('conserva_lo_transcurrido', () => {
    const d = cambiarDuracion(deTresMinutos(), 120, s(30))
    expect(d.duracion).toBe(120)
    expect(restante(d, s(30))).toBe(90_000)
    expect(fase(d, s(30))).toBe('marcha')
    expect(textoDeLaHoja(d, s(30))).toBe('Quedan de 2:00')
  })

  test('mas_corta_que_lo_transcurrido_queda_hecho_sin_avisar', () => {
    const d = cambiarDuracion(deTresMinutos(), 60, s(90))
    expect(d.duracion).toBe(60)
    expect(fase(d, s(90))).toBe('hecho')
    expect(d.avisado).toBe(true)
    expect(hayQueAvisar(d, s(90))).toBe(false)
    expect(textoDelTiempo(d, s(90))).toBe('1:30')
  })

  test('en_pausa_sigue_en_pausa', () => {
    const d = cambiarDuracion(pausadoA(60), 240, s(500))
    expect(fase(d, s(500))).toBe('pausa')
    expect(d.duracion).toBe(240)
    expect(d.restanteEnPausa).toBe(180_000)
  })

  test('en_pausa_mas_corta_que_lo_transcurrido_queda_hecho_sin_avisar', () => {
    const d = cambiarDuracion(pausadoA(60), 30, s(500))
    expect(fase(d, s(500))).toBe('hecho')
    expect(hayQueAvisar(d, s(500))).toBe(false)
    expect(d.duracion).toBe(30)
    // El minuto que ya se llevaba al pausar, no los 500 s del reloj, y desde ahí sigue.
    expect(textoDelTiempo(d, s(500))).toBe('1:00')
    expect(textoDelTiempo(d, s(510))).toBe('1:10')
  })

  test('desde_hecho_con_tiempo_de_sobra_vuelve_a_marcha', () => {
    const d = cambiarDuracion(marcarAvisado(deTresMinutos()), 240, s(200))
    expect(fase(d, s(200))).toBe('marcha')
    expect(d.avisado).toBe(false)
    expect(restante(d, s(200))).toBe(40_000)
  })
})

describe('cuándo se avisa', () => {
  test('al_cruzar_el_fin_hay_que_avisar', () => {
    const d = deTresMinutos()
    expect(hayQueAvisar(d, s(180) - 1)).toBe(false)
    expect(hayQueAvisar(d, s(180))).toBe(true)
  })

  test('poco_despues_del_fin_todavia_se_avisa', () => {
    expect(hayQueAvisar(deTresMinutos(), s(180) + MARGEN_DEL_AVISO - 1)).toBe(true)
  })

  test('pasado_el_margen_ya_no_se_avisa', () => {
    expect(MARGEN_DEL_AVISO).toBe(5000)
    expect(hayQueAvisar(deTresMinutos(), s(180) + MARGEN_DEL_AVISO)).toBe(false)
    expect(hayQueAvisar(deTresMinutos(), s(3600))).toBe(false)
  })

  test('lo_ya_avisado_no_se_vuelve_a_avisar', () => {
    const d = marcarAvisado(deTresMinutos())
    expect(d.avisado).toBe(true)
    expect(hayQueAvisar(d, s(180))).toBe(false)
    expect(marcarAvisado(d)).toBe(d)
  })

  test('en_pausa_no_se_avisa', () => {
    expect(hayQueAvisar(pausadoA(60), s(300))).toBe(false)
  })
})

describe('textos de la barra y de la hoja', () => {
  test.each([
    ['marcha', () => deTresMinutos(), 'Quedan de 3:00', 'Descanso'],
    ['pausa', () => pausadoA(60), 'En pausa, quedan de 3:00', 'En pausa'],
    ['hecho', () => deTresMinutos(), 'Descanso de 3:00 hecho', 'Descanso hecho'],
  ])('en_%s', (nombre, crear, hoja, barra) => {
    const ahora = nombre === 'hecho' ? s(250) : s(90)
    expect(textoDeLaHoja(crear(), ahora)).toBe(hoja)
    expect(rotuloDeLaBarra(crear(), ahora)).toBe(barra)
  })
})

test('al_acabar_la_hoja_dice_el_mismo_tiempo_que_el_numero_grande', () => {
  // Bug real: +15 en hecho deja la duración con milisegundos de más (215,5 s) y la hoja la
  // redondeaba mientras el tiempo grande la trunca: al acabar se veía «3:35» encima de
  // «Descanso de 3:36 hecho».
  const d = sumar(marcarAvisado(deTresMinutos()), 15, s(200) + 500)
  const alAcabar = d.fin!

  const grande = textoDelTiempo(d, alAcabar)

  expect(grande).toBe('3:35')
  expect(textoDeLaHoja(d, alAcabar)).toBe(`Descanso de ${grande} hecho`)
})

test.each([
  [null, false],
  [14, false],
  [15, true],
  [180, true],
  [1800, true],
  [1801, false],
  [15.5, false],
  [0, false],
  [-15, false],
])('duracion_del_descanso_%p_valida_%p', (segundos, valida) => {
  expect(duracionDelDescansoValida(segundos)).toBe(valida)
})

describe('el aviso con la pantalla apagada', () => {
  const activo = { activo: true, aviso: true }

  test('en_marcha_se_programa_para_el_fin', () => {
    expect(avisoAProgramar(deTresMinutos(), activo, s(30))).toEqual({
      cuando: s(180),
      cuerpo: 'El descanso ha terminado.',
    })
  })

  test.each([
    ['tras +15', () => sumar(deTresMinutos(), 15, s(10)), s(195)],
    ['tras pausar y reanudar', () => reanudar(pausadoA(60), s(100)), s(220)],
    ['tras reiniciar', () => reiniciar(deTresMinutos(), s(60)), s(240)],
  ])('%s_no_dice_ningun_tiempo', (_, crear, cuando) => {
    // Tras pausar o reiniciar, «Han pasado 3:00» ya no sería cierto (decisión del autor,
    // 8-12-2026).
    expect(avisoAProgramar(crear(), activo, s(100))).toEqual({
      cuando,
      cuerpo: 'El descanso ha terminado.',
    })
  })

  test.each([
    ['sin descanso', null, activo, 30],
    ['con el temporizador desactivado', deTresMinutos(), { activo: false, aviso: true }, 30],
    ['con el aviso desactivado', deTresMinutos(), { activo: true, aviso: false }, 30],
    ['en pausa', pausadoA(60), activo, 100],
    ['en hecho', deTresMinutos(), activo, 200],
  ])('%s_no_hay_aviso', (_, d, ajustes, segundos) => {
    expect(avisoAProgramar(d, ajustes, s(segundos))).toBeNull()
  })

  test.each([
    [true, true, 'descanso-vibra-suena'],
    [true, false, 'descanso-vibra'],
    [false, true, 'descanso-suena'],
    [false, false, 'descanso-silencio'],
  ])('vibrar_%p_y_sonar_%p_van_por_el_canal_%p', (vibrar, sonar, canal) => {
    expect(canalDelAviso(vibrar, sonar)).toBe(canal)
  })
})

test('la_web_tiene_una_copia_literal_salvo_el_primer_comentario', () => {
  const raiz = join(__dirname, '..', '..', '..')
  const sinCabecera = (ruta: string) => {
    const texto = readFileSync(join(raiz, ruta), 'utf8').replace(/\r\n/g, '\n')
    expect(texto.startsWith('/**')).toBe(true)
    return texto.slice(texto.indexOf('*/') + 2)
  }

  expect(sinCabecera('web/src/utiles/descanso.ts')).toBe(
    sinCabecera('mobile/src/reglasDePantalla/descanso.ts'),
  )
})
