/**
 * Un `localStorage` en memoria, con lo guardado a la vista (`guardado`): el que usan los
 * ajustes y el descanso en curso, que en el teléfono es el de expo-sqlite.
 */
export function almacen(inicial: Record<string, string> = {}) {
  const guardado = new Map(Object.entries(inicial))
  return {
    guardado,
    getItem: (clave: string) => guardado.get(clave) ?? null,
    setItem: (clave: string, valor: string) => {
      guardado.set(clave, valor)
    },
    removeItem: (clave: string) => {
      guardado.delete(clave)
    },
  }
}
