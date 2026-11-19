/**
 * El mínimo de `react-native` que necesita `src/utiles/ajustes.ts` (importa `Appearance`) para
 * cargarse en Node. Se usa con
 * `jest.mock('react-native', () => jest.requireActual('../apoyo/reactNative').falso)`.
 *
 * `cambiosDelSistema` guarda quién escucha los cambios del tema del sistema: un test llama a
 * cada uno para hacer como si el teléfono pasara de claro a oscuro.
 */
const cambiosDelSistema: (() => void)[] = []

export const falso = {
  Appearance: {
    getColorScheme: (): string => 'dark',
    addChangeListener: (oyente: () => void) => {
      cambiosDelSistema.push(oyente)
      return { remove: () => undefined }
    },
    cambiosDelSistema,
  },
}
