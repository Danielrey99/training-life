/**
 * El temporizador de descanso por dentro de Android (`src/plataforma/descanso.ts`), con
 * expo-notifications, expo-audio y `Vibration` simulados: los cuatro canales del aviso (que
 * tienen que ser los que pide `canalDelAviso`), el permiso, el aviso programado para cuando
 * acaba el descanso (uno solo, sin repetirlo, y reintentado si Android no lo deja programar),
 * que ese aviso no salga con la app delante (avisaría dos veces) y la vibración y el pitido con
 * la app delante.
 *
 * Cada test carga el módulo de nuevo (`cargar`): guarda el aviso programado y el reproductor,
 * como la app mientras está abierta.
 */
import { canalDelAviso } from '../../src/reglasDePantalla/avisoDelDescanso'
import type * as ModuloDelDescanso from '../../src/plataforma/descanso'

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: jest.fn().mockResolvedValue('descanso'),
}))
jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  createAudioPlayer: jest.fn(() => ({
    seekTo: jest.fn().mockResolvedValue(undefined),
    play: jest.fn(),
  })),
}))
jest.mock('react-native', () => ({ Vibration: { vibrate: jest.fn() } }))
jest.mock('../../assets/sonidos/descanso.wav', () => 'sonido-del-descanso')

const AHORA = 1_700_000_000_000
const AVISO = { cuando: AHORA + 180_000, cuerpo: 'El descanso ha terminado.' }

type Simulados = {
  avisos: Record<string, jest.Mock> & { setNotificationHandler: jest.Mock }
  audio: { setAudioModeAsync: jest.Mock; createAudioPlayer: jest.Mock }
  vibrar: jest.Mock
}

/** El módulo recién cargado, con sus simulados también nuevos. */
function cargar(): typeof ModuloDelDescanso & Simulados {
  jest.resetModules()
  const modulo = jest.requireActual<typeof ModuloDelDescanso>('../../src/plataforma/descanso')
  return {
    ...modulo,
    avisos: jest.requireMock('expo-notifications'),
    audio: jest.requireMock('expo-audio'),
    vibrar: jest.requireMock('react-native').Vibration.vibrate,
  }
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(AHORA)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('el aviso programado', () => {
  test('se_programa_para_el_fin_del_descanso_por_su_canal_tras_quitar_el_anterior', async () => {
    const d = cargar()

    await d.sincronizarAviso(AVISO, 'descanso-vibra')

    const {
      cancelScheduledNotificationAsync,
      dismissNotificationAsync,
      scheduleNotificationAsync,
    } = d.avisos
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith('descanso')
    // Uno que ya salió y sigue en la barra de avisos es de otro descanso.
    expect(dismissNotificationAsync).toHaveBeenCalledWith('descanso')
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1)
    expect(scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'descanso',
      content: { title: 'Descanso hecho', body: AVISO.cuerpo },
      trigger: { type: 'date', date: AVISO.cuando, channelId: 'descanso-vibra' },
    })
    expect(scheduleNotificationAsync.mock.invocationCallOrder[0]).toBeGreaterThan(
      dismissNotificationAsync.mock.invocationCallOrder[0],
    )
  })

  test('el_mismo_aviso_otra_vez_no_se_vuelve_a_programar', async () => {
    const d = cargar()

    await d.sincronizarAviso(AVISO, 'descanso-vibra')
    await d.sincronizarAviso({ ...AVISO }, 'descanso-vibra')

    expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1)
    expect(d.avisos.scheduleNotificationAsync).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['otra hora', { ...AVISO, cuando: AVISO.cuando + 15_000 }, 'descanso-vibra'],
    ['otro texto', { ...AVISO, cuerpo: 'Otro texto.' }, 'descanso-vibra'],
    ['otro canal', AVISO, 'descanso-silencio'],
  ])('un_aviso_con_%s_sustituye_al_programado', async (_, otro, canal) => {
    const d = cargar()

    await d.sincronizarAviso(AVISO, 'descanso-vibra')
    await d.sincronizarAviso(otro, canal)

    expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(2)
    expect(d.avisos.scheduleNotificationAsync).toHaveBeenCalledTimes(2)
    expect(d.avisos.scheduleNotificationAsync).toHaveBeenLastCalledWith({
      identifier: 'descanso',
      content: { title: 'Descanso hecho', body: otro.cuerpo },
      trigger: { type: 'date', date: otro.cuando, channelId: canal },
    })
  })

  test('sin_aviso_se_quitan_el_programado_y_el_que_ya_salio_una_sola_vez', async () => {
    const d = cargar()
    await d.sincronizarAviso(AVISO, 'descanso-vibra')

    await d.sincronizarAviso(null, 'descanso-vibra')
    await d.sincronizarAviso(null, 'descanso-vibra')

    expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(2)
    expect(d.avisos.dismissNotificationAsync).toHaveBeenCalledTimes(2)
    expect(d.avisos.scheduleNotificationAsync).toHaveBeenCalledTimes(1)
  })

  test('al_abrir_la_app_la_primera_vez_sin_aviso_quita_el_programado_y_el_que_ya_salio', async () => {
    // Bug real: el módulo empezaba creyendo que no había nada programado (`null`), así que sin
    // descanso la primera llamada no hacía nada, y el aviso de un descanso que acabó con la app
    // cerrada se quedaba en la barra de avisos al abrirla de cero.
    for (let apertura = 0; apertura < 2; apertura++) {
      const d = cargar()

      await d.sincronizarAviso(null, 'descanso-vibra')
      await d.sincronizarAviso(null, 'descanso-vibra')

      expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1)
      expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledWith('descanso')
      expect(d.avisos.dismissNotificationAsync).toHaveBeenCalledTimes(1)
      expect(d.avisos.dismissNotificationAsync).toHaveBeenCalledWith('descanso')
      expect(d.avisos.scheduleNotificationAsync).not.toHaveBeenCalled()
    }
  })

  test.each([
    ['ahora mismo', AHORA],
    ['hace un rato', AHORA - 60_000],
  ])('un_aviso_para_%s_no_se_programa', async (_, cuando) => {
    // Android lo mandaría al momento: el descanso ya acabó y avisa la app.
    const d = cargar()

    await d.sincronizarAviso({ ...AVISO, cuando }, 'descanso-vibra')

    expect(d.avisos.cancelScheduledNotificationAsync).toHaveBeenCalledWith('descanso')
    expect(d.avisos.scheduleNotificationAsync).not.toHaveBeenCalled()
  })

  test('si_android_no_deja_programarlo_no_falla_y_la_siguiente_vez_lo_vuelve_a_intentar', async () => {
    const d = cargar()
    d.avisos.scheduleNotificationAsync.mockRejectedValueOnce(new Error('sin permiso'))

    await expect(d.sincronizarAviso(AVISO, 'descanso-vibra')).resolves.toBeUndefined()
    await d.sincronizarAviso(AVISO, 'descanso-vibra')

    expect(d.avisos.scheduleNotificationAsync).toHaveBeenCalledTimes(2)
  })

  test('quitar_el_aviso_que_ya_salio_no_falla_si_no_hay_ninguno', async () => {
    const d = cargar()
    d.avisos.dismissNotificationAsync.mockRejectedValueOnce(new Error('no existe'))

    await expect(d.quitarAvisoMostrado()).resolves.toBeUndefined()
    expect(d.avisos.dismissNotificationAsync).toHaveBeenCalledWith('descanso')
  })
})

describe('con la app delante', () => {
  type Manejador = {
    handleNotification: (aviso: { request: { identifier: string } }) => Promise<unknown>
  }

  test.each([
    ['descanso', false],
    ['otro', true],
  ])('el_aviso_%s_sale_y_suena_%p', async (identificador, sale) => {
    // Sin esto, al acabar el descanso con la app abierta llegaban dos avisos: el de Android y
    // el de la app.
    const d = cargar()
    expect(d.avisos.setNotificationHandler).toHaveBeenCalledTimes(1)
    const manejador = d.avisos.setNotificationHandler.mock.calls[0][0] as Manejador

    const respuesta = await manejador.handleNotification({ request: { identifier: identificador } })

    expect(respuesta).toEqual({
      shouldShowBanner: sale,
      shouldShowList: sale,
      shouldPlaySound: sale,
      shouldSetBadge: false,
    })
  })
})

describe('los canales y el permiso', () => {
  test('pedir_el_permiso_crea_antes_los_cuatro_canales_que_puede_elegir_el_aviso', async () => {
    const d = cargar()

    await d.pedirPermisoDeAvisos()

    const creados = d.avisos.setNotificationChannelAsync.mock.calls as [
      string,
      { sound: string | null; enableVibrate: boolean; vibrationPattern: number[] | null },
    ][]
    const esperados = [true, false].flatMap((vibrar) =>
      [true, false].map((sonar) => ({ id: canalDelAviso(vibrar, sonar), vibrar, sonar })),
    )
    expect(creados.map(([id]) => id).sort()).toEqual(esperados.map(({ id }) => id).sort())
    for (const { id, vibrar, sonar } of esperados) {
      const [, canal] = creados.find(([creado]) => creado === id)!
      expect(canal).toMatchObject({
        importance: 4,
        sound: sonar ? 'descanso.wav' : null,
        enableVibrate: vibrar,
      })
      expect(canal.vibrationPattern !== null).toBe(vibrar)
    }
    // Android 13 pide crear el canal antes de preguntar.
    const ultimoCanal = Math.max(...d.avisos.setNotificationChannelAsync.mock.invocationCallOrder)
    expect(d.avisos.getPermissionsAsync.mock.invocationCallOrder[0]).toBeGreaterThan(ultimoCanal)
  })

  test('con_el_permiso_ya_dado_no_se_vuelve_a_preguntar', async () => {
    const d = cargar()

    await expect(d.pedirPermisoDeAvisos()).resolves.toBe(true)

    expect(d.avisos.requestPermissionsAsync).not.toHaveBeenCalled()
  })

  test.each([true, false])('sin_el_permiso_se_pregunta_y_vale_lo_que_conteste_%p', async (da) => {
    const d = cargar()
    d.avisos.getPermissionsAsync.mockResolvedValue({ granted: false })
    d.avisos.requestPermissionsAsync.mockResolvedValue({ granted: da })

    await expect(d.pedirPermisoDeAvisos()).resolves.toBe(da)

    expect(d.avisos.requestPermissionsAsync).toHaveBeenCalledTimes(1)
  })

  test.each([true, false])('tiene_permiso_de_avisos_dice_lo_que_dice_android_%p', async (dado) => {
    const d = cargar()
    d.avisos.getPermissionsAsync.mockResolvedValue({ granted: dado })

    await expect(d.tienePermisoDeAvisos()).resolves.toBe(dado)
  })
})

describe('avisar con la app delante', () => {
  test.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])('con_vibrar_%p_y_sonar_%p_hace_solo_eso', async (vibrar, sonar) => {
    const d = cargar()

    await d.avisarAhora({ vibrar, sonar })

    expect(d.vibrar).toHaveBeenCalledTimes(vibrar ? 1 : 0)
    const reproductores = d.audio.createAudioPlayer.mock.results.map((r) => r.value)
    expect(reproductores.length).toBe(sonar ? 1 : 0)
    if (sonar) {
      // Baja la música un momento en vez de pararla.
      expect(d.audio.setAudioModeAsync).toHaveBeenCalledWith(
        expect.objectContaining({ interruptionMode: 'duckOthers' }),
      )
      expect(d.audio.createAudioPlayer).toHaveBeenCalledWith('sonido-del-descanso')
      expect(reproductores[0].seekTo).toHaveBeenCalledWith(0)
      expect(reproductores[0].play).toHaveBeenCalledTimes(1)
    }
  })

  test('el_pitido_reutiliza_el_reproductor_y_empieza_desde_el_principio', async () => {
    const d = cargar()

    await d.avisarAhora({ vibrar: false, sonar: true })
    await d.avisarAhora({ vibrar: false, sonar: true })

    expect(d.audio.createAudioPlayer).toHaveBeenCalledTimes(1)
    const [reproductor] = d.audio.createAudioPlayer.mock.results.map((r) => r.value)
    expect(reproductor.seekTo).toHaveBeenCalledTimes(2)
    expect(reproductor.play).toHaveBeenCalledTimes(2)
  })

  test('sin_poder_sonar_vibra_igual_y_no_falla', async () => {
    const d = cargar()
    d.audio.setAudioModeAsync.mockRejectedValueOnce(new Error('audio ocupado'))

    await expect(d.avisarAhora({ vibrar: true, sonar: true })).resolves.toBeUndefined()

    expect(d.vibrar).toHaveBeenCalledTimes(1)
  })
})
