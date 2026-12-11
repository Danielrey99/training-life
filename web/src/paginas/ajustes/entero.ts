/** Un número entero de 1 al máximo; lo demás no vale. */
export const entero = (valor: number | null, maximo: number): valor is number =>
  valor !== null && Number.isInteger(valor) && valor >= 1 && valor <= maximo
