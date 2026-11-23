package expo.modules.descargas

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Guarda un archivo de texto en la carpeta Descargas del teléfono, como una descarga del
 * navegador: sin preguntar dónde y sin pedir permisos. Fuera de la app, así que sigue ahí
 * aunque se desinstale.
 *
 * Existe porque el selector de carpetas de Android no deja elegir Descargas desde Android 11.
 * Usa MediaStore, que solo tiene la colección de descargas desde Android 10: en uno anterior
 * `guardar` falla y la app abre el menú de compartir.
 */
class DescargasModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Descargas")

    /** Si este Android deja guardar en Descargas sin permisos (10 o más). */
    Function("disponible") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    /**
     * Guarda `texto` (en UTF-8) en Descargas con ese nombre y devuelve el nombre con el que
     * quedó: si ya había uno igual, Android le añade « (1)» y no pisa el anterior.
     */
    AsyncFunction("guardar") { nombre: String, tipo: String, texto: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        throw CodedException("ERR_SIN_DESCARGAS", "Este Android no deja guardar en Descargas.", null)
      }
      val resolver = (appContext.reactContext ?: throw CodedException(
        "ERR_SIN_CONTEXTO", "La app no está lista para guardar archivos.", null
      )).contentResolver
      val valores = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, nombre)
        put(MediaStore.MediaColumns.MIME_TYPE, tipo)
        // Pendiente mientras se escribe: si algo falla a medias, no queda un archivo a trozos.
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val coleccion = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val uri: Uri = resolver.insert(coleccion, valores)
        ?: throw CodedException("ERR_NO_SE_CREA", "No se ha podido crear el archivo en Descargas.", null)
      try {
        val salida = resolver.openOutputStream(uri)
          ?: throw CodedException("ERR_NO_SE_ESCRIBE", "No se ha podido escribir el archivo.", null)
        salida.use { it.write(texto.toByteArray(Charsets.UTF_8)) }
        resolver.update(
          uri,
          ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) },
          null,
          null
        )
      } catch (error: Exception) {
        resolver.delete(uri, null, null)
        throw error
      }
      resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      } ?: nombre
    }
  }
}
