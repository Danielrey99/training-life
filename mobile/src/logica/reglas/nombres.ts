/**
 * La forma de un nombre (de ejercicio, de rutina o de programa) con la que se compara si
 * ya existe otro igual. Copia de `backend/app/nombres.py`.
 */
import { esEspacio, palabras } from './textos'

// Una tabla explícita y no `normalize('NFD')`: NFD también quitaría la tilde de la ñ y la
// cedilla de la ç, y «Año» y «Ano» son nombres distintos. Es la misma tabla del backend.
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
