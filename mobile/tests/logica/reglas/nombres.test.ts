/**
 * La clave con la que se compara si un nombre ya existe. Puerto de los tests de
 * `clave_de_nombre` de `backend/tests/test_ejercicios.py`.
 */
import { claveDeNombre, nombreDeCopia } from '../../../src/logica/reglas/nombres'

test.each([
  ['PRESS BANCA', 'press banca'],
  ['ÁÉÍÓÚ àèìòù âêîôû äëïöü ÄËÏÖÜ', 'aeiou aeiou aeiou aeiou aeiou'],
  ['  Press \t  banca\n inclinado  ', 'press banca inclinado'],
])('la_clave_de_un_nombre_ignora_mayusculas_tildes_y_espacios (%j)', (nombre, clave) => {
  expect(claveDeNombre(nombre)).toBe(clave)
})

test('la_clave_de_un_nombre_distingue_la_enie_y_la_cedilla', () => {
  // La ñ y la ç son letras, no una n o una c con tilde: «Año» y «Ano» son nombres distintos
  // (por eso la clave usa una tabla y no NFD, que las quitaría).
  expect(claveDeNombre('AÑO')).toBe('año')
  expect(claveDeNombre('Año')).toBe('año')
  expect(claveDeNombre('Año')).not.toBe(claveDeNombre('Ano'))
  expect(claveDeNombre('Ç')).toBe('ç')
  expect(claveDeNombre('Ç')).not.toBe(claveDeNombre('c'))
})

test('la_clave_parte_por_los_mismos_espacios_que_python', () => {
  // Propio del móvil: `str.split()` parte por \x1c y \x85, y no por el BOM (U+FEFF).
  expect(claveDeNombre('Press\x1cBanca\x85 Plano')).toBe('press banca plano')
  expect(claveDeNombre('Press\ufeffBanca')).toBe('press\ufeffbanca')
})

// Propios del móvil: `nombreDeCopia` sirve a duplicar una rutina y a duplicar un ejercicio.
const ocupar = (...nombres: string[]) => new Set(nombres.map(claveDeNombre))
const largo = (texto: string) => [...texto].length

test('la_copia_de_un_nombre_libre_lleva_solo_el_sufijo', () => {
  expect(nombreDeCopia('Press banca', new Set())).toBe('Press banca - copia')
})

test('la_copia_ocupada_pasa_a_la_siguiente_numerada_sin_distinguir_mayusculas_ni_tildes', () => {
  expect(nombreDeCopia('Press banca', ocupar('press BANCA - copia'))).toBe(
    'Press banca - copia (2)',
  )
  expect(
    nombreDeCopia('Press banca', ocupar('press BANCA - cópia', 'PRESS banca - copia (2)')),
  ).toBe('Press banca - copia (3)')
})

test('la_copia_de_un_nombre_de_100_caracteres_sigue_midiendo_100', () => {
  const copia = nombreDeCopia('a'.repeat(100), new Set())
  expect(largo(copia)).toBe(100)
  expect(copia).toBe('a'.repeat(92) + ' - copia')
})

test('la_copia_recortada_no_deja_doble_espacio_antes_del_guion', () => {
  // El corte cae justo tras un espacio: 91 letras, un espacio y más texto.
  const copia = nombreDeCopia('a'.repeat(91) + ' bbbbbbbb', new Set())
  expect(copia).toBe('a'.repeat(91) + ' - copia')
  expect(copia).not.toContain('  ')
})

test('la_copia_cuenta_un_emoji_como_un_caracter_y_no_lo_parte', () => {
  // 91 letras y un emoji (dos unidades UTF-16) en el último hueco antes del sufijo.
  const copia = nombreDeCopia('a'.repeat(91) + '💪' + 'bbbb', new Set())
  expect(copia).toBe('a'.repeat(91) + '💪 - copia')
  expect(largo(copia)).toBe(100)
})
