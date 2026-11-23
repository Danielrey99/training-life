/**
 * Los archivos de la copia de tus datos: elegir uno para importarlo, y el que se exporta,
 * guardarlo en Descargas o compartirlo (a Drive, al correo, a WhatsApp…) con el
 * menú de compartir de Android.
 */
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

import { descargas } from '../../modules/descargas'

/**
 * El texto del archivo que elija la persona, o `null` si cancela. Con cualquier tipo:
 * Android suele etiquetar un `.json` como `application/octet-stream`, y filtrar por JSON lo
 * escondería.
 */
export async function elegirArchivo(): Promise<string | null> {
  const resultado = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (resultado.canceled) return null
  const texto = await new File(resultado.assets[0].uri).text()
  // Sin la marca BOM que añaden algunos editores de Windows al guardar: con ella, el archivo
  // no se reconocería como una copia (la web la quita sola al leer el archivo).
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto
}

/**
 * Abre el menú de compartir con el archivo de la base (el `.db`, no la copia en texto): es
 * lo que se manda cuando la app no puede abrir los datos y no sabe sacar la copia de siempre.
 */
export async function compartirArchivoDeDatos(archivo: File): Promise<void> {
  await Sharing.shareAsync(archivo.uri, {
    mimeType: 'application/octet-stream',
    dialogTitle: 'Mandar el archivo de tus datos',
  })
}

/**
 * Escribe `texto` en un archivo de la caché con ese nombre y abre el menú de compartir.
 * Termina cuando se cierra el menú, se haya compartido o no.
 */
export async function compartirArchivo(nombre: string, texto: string): Promise<void> {
  const archivo = new File(Paths.cache, nombre)
  if (archivo.exists) archivo.delete()
  archivo.create()
  await archivo.write(texto)
  await Sharing.shareAsync(archivo.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Guardar la copia de tus datos',
  })
}

/**
 * Guarda el archivo en la carpeta Descargas del teléfono, sin preguntar dónde, y devuelve el
 * nombre con el que quedó (« (1)» si ya había uno igual). Fuera de la app, así que sigue ahí
 * aunque se desinstale. `null` si este teléfono no lo permite (Android anterior al 10): quien
 * llama abre entonces el menú de compartir.
 */
export async function guardarEnDescargas(nombre: string, texto: string): Promise<string | null> {
  const modulo = descargas()
  return modulo ? modulo.guardar(nombre, 'application/json', texto) : null
}
