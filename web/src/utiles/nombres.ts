/**
 * Cuándo dos nombres son el mismo y cómo se llama una copia. Copia de
 * `mobile/src/logica/reglas/nombres.ts`, que la prueba; el servidor es quien manda al
 * guardar (409 si el nombre se repite), esto solo elige un nombre libre de partida.
 */

// Los caracteres para los que `str.isspace()` de Python da True: los que el servidor
// quita y junta al comparar.
const ESPACIOS = '\t\n\v\f\r \x1c\x1d\x1e\x1f\x85\xa0                　'

function esEspacio(letra: string): boolean {
  return letra.length === 1 && ESPACIOS.includes(letra)
}

/** `texto.split()` de Python: las palabras, partiendo por cualquier tanda de espacios. */
function palabras(texto: string): string[] {
  const lista: string[] = []
  let actual = ''
  for (const letra of texto) {
    if (esEspacio(letra)) {
      if (actual) lista.push(actual)
      actual = ''
    } else {
      actual += letra
    }
  }
  if (actual) lista.push(actual)
  return lista
}

// Una tabla explícita y no `normalize('NFD')`: NFD también quitaría la tilde de la ñ y la
// cedilla de la ç, y «Año» y «Ano» son nombres distintos.
const CON_TILDE = 'áàâäéèêëíìîïóòôöúùûü'
const SIN_TILDE = 'aaaaeeeeiiiioooouuuu'

/**
 * «Press  Banca» y «press banca» son el mismo nombre: sin bordes, con los espacios
 * seguidos como uno, en minúsculas y sin tildes ni diéresis.
 */
export function claveDeNombre(nombre: string): string {
  let clave = ''
  for (const letra of palabras(nombre).join(' ').toLowerCase()) {
    const i = CON_TILDE.indexOf(letra)
    clave += i === -1 ? letra : SIN_TILDE[i]
  }
  return clave
}

/**
 * El nombre de la copia de una rutina o de un ejercicio, como lo pone Windows: «Push -
 * copia», «Push - copia (2)»… El primero cuya clave no esté en `ocupados`. Si no cabe en
 * 100 caracteres, se recorta el nombre y no el sufijo.
 */
export function nombreDeCopia(nombre: string, ocupados: ReadonlySet<string>): string {
  for (let numero = 1; ; numero++) {
    const sufijo = numero === 1 ? ' - copia' : ` - copia (${numero})`
    const letras = [...nombre].slice(0, 100 - sufijo.length)
    while (letras.length > 0 && esEspacio(letras[letras.length - 1])) letras.pop()
    const candidato = letras.join('') + sufijo
    if (!ocupados.has(claveDeNombre(candidato))) return candidato
  }
}
