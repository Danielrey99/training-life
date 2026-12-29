# Móvil 📱

App móvil del proyecto, construida con **React Native** usando **Expo** (SDK 58, Expo Router y TypeScript).

> Todas las pantallas del diseño están hechas: el APK firmado e instalado en el teléfono, la base de datos del teléfono, toda la lógica del backend en TypeScript con sus tests portados, importar y exportar tus datos, las pantallas de entrenar (qué toca hoy y la sesión), el historial (el calendario, apuntar un día pasado y ver o corregir cada día), las rutinas y programas, que ya se crean y se editan en el propio teléfono, la biblioteca de ejercicios (buscar, la ficha de cada uno con sus notas y dónde se usa, y crear, editar, ocultar o borrar los tuyos, y duplicar cualquiera), la progresión de cada ejercicio en una gráfica, planificar los próximos días, el resumen de volumen y constancia y los ajustes, en un menú por apartados (kilos o libras, kilómetros o millas, el paso de los botones del peso y del tiempo, el peso corporal, el objetivo con el que empieza un ejercicio nuevo de cada tipo, cómo se calcula el 1RM, el tema y el color de cada día), y el temporizador de descanso entre series, que avisa también con la pantalla apagada. Cada pantalla se ha probado también con nombres de 90 caracteres, para que un texto largo pase a otra línea sin salirse ni cortarse. Lo siguiente es revisarla entera.

Es donde se va a usar la app de verdad, en el gimnasio: **solo Android**, repartida como APK, sin pasar por la tienda.

- **Cada teléfono, sus datos.** Sin servidor, sin conexión y sin cuentas: los datos se guardan en el propio móvil (SQLite), así que funciona sin cobertura y cada persona que la instala tiene los suyos.
- **La misma lógica que el backend, dentro de la app.** Qué toca cada día, recuperar y adelantar, el seguimiento del plan y el resumen se escriben en TypeScript, y los tests del backend sirven de especificación para no perder ningún caso.
- **El archivo de exportación hace de puente**: lo que se apunta en la [web](../web) se exporta y se importa en el móvil, y sirve también de copia de seguridad o para cambiar de teléfono. En el móvil, exportar abre el menú de compartir de Android (Drive, correo, WhatsApp…), y el botón de la flecha, junto a él, lo guarda en la carpeta Descargas del teléfono sin preguntar dónde (con un módulo nativo propio, porque el selector de carpetas de Android no deja elegir Descargas desde Android 11); importar abre el selector de archivos; antes de sustituir nada, dice qué hay en el archivo y qué hay ahora. La copia automática de Android en la cuenta de Google está desactivada (`allowBackup: false`): podía devolver al reinstalar unos datos de hasta un día antes sin avisar, así que los datos solo salen del teléfono cuando se exportan.
- **La pantalla no se apaga durante la sesión de hoy**, si se activa en Ajustes (viene apagado, porque gasta batería), con `expo-keep-awake`: no pide ningún permiso y se suelta al salir de la sesión.
- **Vibra al guardar una serie**, si se activa en Ajustes (también viene apagado): un golpecito corto con la `Vibration` de React Native, después de guardarla, para saber que se ha guardado sin mirar la pantalla. Corregir una serie no vibra.
- **Un aviso fijo de la sesión en curso**, si se activa en Ajustes: mientras dura la sesión de hoy, la cortina de avisos dice la rutina, las series y los ejercicios hechos y el siguiente ejercicio, y tocarlo abre la sesión desde cualquier sitio, también con la app cerrada. Es un aviso normal marcado como fijo (`expo-notifications`, en un canal sin sonido), no un servicio en primer plano, que pediría un permiso especial para algo que solo enseña unas cifras. Como un aviso de Android sigue en la cortina aunque la app se cierre, al volver a ella y a medianoche la app comprueba que su sesión sigue siendo la de hoy y sin terminar, y si no, lo quita.
- **Borrar una serie se puede deshacer.** La ✕ no pregunta: la serie desaparece y sale un aviso con *Deshacer* durante 5 segundos. No se borra de verdad hasta que acaba el aviso, o antes si se sale de la sesión o la app pasa a segundo plano, porque Android puede cerrarla sin avisar: si se cierra de golpe, la serie sigue ahí y no se pierde nada que no se quisiera borrar.
- **El temporizador de descanso avisa también con la pantalla apagada.** Al guardar una serie, la app programa un aviso de Android para la hora a la que acaba el descanso (con `expo-notifications`, solo avisos locales, sin servidor). Con la app delante ese aviso no sale: vibra y suena la propia app (`expo-audio`, bajando la música un momento en vez de pararla). Por eso pide estos permisos, y solo estos:
  - **Avisos** (`POST_NOTIFICATIONS`), que se piden al activar el temporizador en Ajustes. Si no se dan, el temporizador funciona igual, sin el aviso con la pantalla apagada.
  - **Alarmas exactas** (`USE_EXACT_ALARM` y `SCHEDULE_EXACT_ALARM`): sin ellas Android puede retrasar el aviso varios minutos para ahorrar batería, y un descanso de 3 minutos no puede llegar a los 6.
  - **Vibración**, que ya estaba.
  - Se bloquean a propósito el **micrófono** (`RECORD_AUDIO`, que la librería de audio añade aunque solo se reproduzca), el de las **notificaciones push de Google**, el de **dibujar encima de otras apps** (`SYSTEM_ALERT_WINDOW`) y los de **leer y escribir el almacenamiento** (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`): los añaden las librerías y la app no los usa.
  - Android no deja cambiar el sonido ni la vibración de un canal de avisos ya creado, así que hay uno por cada combinación de vibrar y sonar.
- **Las mismas pantallas que la web**: la app se diseñó en móvil primero, y los [bocetos](../docs/bocetos-movil-training-life.png) son la referencia.
- **Los ejercicios predefinidos salen de [`shared/predefinidos.json`](../shared/predefinidos.json)**, la misma lista que usa el backend. Metro la ve gracias a `watchFolders` en `metro.config.js`.

## Cómo está organizada

```
mobile/
  src/
    app/            rutas de Expo Router: qué pantalla va en cada dirección y en qué pestaña
    pantallas/      las pantallas, puertos de las de la web con sus mismos textos
    componentes/    las piezas que comparten: botones, diálogos, hojas, campos con − y +…
    utiles/         copias de las de la web: fechas, números, medidas, colores, ajustes
    reglasDePantalla/  las cuentas de las pantallas sin React, para probarlas en Node
    logica/         la lógica del backend en TypeScript puro, sin React ni Expo
      bd/           la base: interfaz, esquema SQLite, migraciones, copias y siembra
      reglas/       fechas, zonas, pesos, textos, nombres, medidas, ediciones, orden
      validacion/   lo que valida Pydantic en el backend, con sus mismos mensajes
      servicios/    un archivo por router del backend: ejercicios, rutinas, sesiones, plan…
      rutas.ts      las rutas de la API, dentro del teléfono
      api.ts        los mismos métodos que el cliente de la web
    plataforma/     lo único que toca el teléfono: SQLite de Expo, el reloj, el arranque
  modules/
    descargas/      módulo nativo propio (Kotlin): guarda el archivo exportado en Descargas
  tests/            Jest en Node
```

**La lógica no depende del teléfono.** `src/logica/` no importa nada de React, React Native, Expo ni Node (lo impide una regla de ESLint): recibe la base y el reloj desde fuera. Así la misma lógica corre en el teléfono con expo-sqlite y en los tests con el SQLite de Node.

**La API, sin servidor.** No hay backend en el teléfono, pero la lógica se llama igual que si lo hubiera: `rutas.ts` recibe un método, una URL y un cuerpo (`POST /entrenamientos`) y contesta con el mismo código y el mismo JSON que la API, incluidos los errores de validación. Cada llamada es una transacción, así que un *Guardar* que falla no deja nada a medias. `api.ts` tiene los mismos métodos que el cliente de la web, para que sus pantallas se porten sin tocar sus llamadas, y los tests mandan las mismas peticiones que los del backend: lo que se prueba es lo que usa la app.

**La app no se cierra por un fallo suelto.** Si algo inesperado falla al pulsar un botón, sale un aviso y se sigue donde se estaba; si falla al pintar una pantalla, un mensaje con una salida. Cada serie se escribe en disco al guardarla, en su propia transacción. Y los cambios de Android que volverían a crear la pantalla (el tamaño de letra, el idioma, la red al viajar) los recibe la app sin reiniciarse (`plugins/sinRecrear.js`): con la pantalla recreada, la navegación se quedaba sin conectar.

**La base de datos copia la del backend** con las adaptaciones de SQLite: las 13 tablas con las mismas restricciones y los mismos nombres; tablas `STRICT`, para que un decimal no se cuele en una columna de enteros; los pesos en centésimas enteras (80,5 kg es 8050), para que no haya errores de coma flotante; y `updated_at` lo pone un disparador. Las versiones del esquema van en `PRAGMA user_version`, como las migraciones de Alembic, y los ejercicios predefinidos se ponen al día al arrancar si la lista de `shared/` cambió.

**Comprobado en el teléfono.** Los tests corren en Node, con otro SQLite y otro motor de JavaScript. Una pantalla oculta (se llega tocando la versión) repite en el teléfono, sobre una base en memoria, las comprobaciones que los tests dan por hechas: claves ajenas, borrados en cascada y prohibidos, restricciones, transacciones, zonas horarias y orden alfabético en español. Esa pantalla guarda también el último fallo inesperado, con su hora y su pila, aunque la app se haya cerrado: en el resto de la app solo sale «Algo ha fallado».

## Poner al día la base del teléfono

Los datos solo existen en el teléfono, así que cambiar la forma de la base en una versión nueva de la app es el momento más delicado: se toca todo el historial de golpe. Por eso cada puesta al día va con red:

- **Todo o nada.** Los pasos pendientes se aplican en una sola transacción: si uno falla, la base se queda exactamente como estaba.
- **Una copia antes.** Antes de tocar nada se guarda una copia del archivo en una carpeta propia de la app, y se comprueba que tiene las mismas filas. Si no se puede copiar (por ejemplo, sin espacio), no se pone al día. Se conservan las dos últimas.
- **Nada se pierde sin querer.** Antes de confirmar se compara la base con cómo estaba: filas de cada tabla, índices, disparadores, secuencias de ids y claves ajenas. Si algo no cuadra, se deshace. Rehacer una tabla (en SQLite, la única forma de cambiar una restricción) se hace con una receta que apaga las claves ajenas fuera de la transacción, para que borrar la tabla vieja no se lleve en cascada sus hijas, y los pasos que borran o renombran tablas sin declararlo se rechazan antes de empezar.
- **Un aviso si algo sale mal.** Si los datos no se pueden abrir, en vez de la app sale una pantalla que explica qué ha pasado, pide no desinstalar (se borrarían los datos) y deja compartir el archivo de la base por el menú de compartir de Android para recuperarlo desde el PC.
- **Ensayado antes de publicar.** Los tests aplican cada versión nueva a una base congelada de la versión 1 (en el repositorio) y comprueban que la app la lee entera; una pantalla oculta repite en el teléfono las comprobaciones de la copia y de rehacer tablas.

## Tests

```bash
npm test         # Jest
npm run tipos    # TypeScript, la app y los tests por separado
npm run lint     # ESLint
```

**Los tests del backend son la especificación.** Cada uno se porta con el mismo nombre, los mismos casos y los mismos textos de error, y un test de inventario lee los del backend y falla si alguno no está portado, ni apuntado como pendiente (con la etapa en que se portará) ni como que no aplica (con su motivo; por ejemplo, los que cuentan consultas a PostgreSQL). Además, el móvil tiene los suyos propios: el esquema, las migraciones, la siembra, las cuentas de fechas en los bordes del calendario y lo que calculan las pantallas (la mejora de cada ejercicio, los textos de las series, los números en kilos y en libras, los objetivos de cada ejercicio de una rutina, lo que avisa que se pierde al borrar, las medidas de la gráfica de progresión, los avisos de planificar, lo que vale en cada campo de los ajustes, lo que resume su menú y los textos de la pantalla de cuando los datos no se pueden abrir). Las puestas al día de la base tienen sus propios tests: la red que impide perder datos, rehacer tablas, la copia y el arranque, y una base de la versión 1 congelada en el repositorio que cada versión nueva tiene que poner al día sin perder nada.

## Construir el APK

Se construye en local, sin cuenta de Expo ni servicios en la nube.

**Lo que hace falta una vez**: Node 22, un JDK (17 o posterior) y el Android SDK con `platforms/android-37.0`, `build-tools/37.0.0`, `platform-tools` y `ndk/27.1.12297006`, con `ANDROID_HOME` apuntando a él.

**La firma.** Android solo deja actualizar una app si el APK nuevo está firmado con la misma clave que el instalado; si no, hay que desinstalarla y se pierden los datos del teléfono. La clave no está en el repositorio: Gradle lee su ruta y sus contraseñas de `~/.gradle/gradle.properties`:

```properties
TRAINING_LIFE_STORE_FILE=C:/ruta/a/training-life.jks
TRAINING_LIFE_KEY_ALIAS=training-life
TRAINING_LIFE_STORE_PASSWORD=...
TRAINING_LIFE_KEY_PASSWORD=...
```

El plugin [`plugins/firma.js`](plugins/firma.js) añade esa firma al `build.gradle` cada vez que Expo genera la carpeta `android/`, que no se sube a git.

**Cada versión**: subir `version` y `android.versionCode` en `app.json`, y después:

```bash
npm install
npx expo prebuild -p android
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

El APK sale en `android/app/build/outputs/apk/release/app-release.apk`. Se pasa al teléfono (cable, Drive…) y se instala desde allí.

> **En Windows**, el `ninja` 1.10 que trae el CMake del SDK no admite rutas largas y la compilación de C++ falla con `mkdir(...): No such file or directory`. Se arregla sustituyendo `cmake/3.22.1/bin/ninja.exe` por una versión 1.12 o posterior (con las rutas largas activadas en Windows).

## Scripts

| Comando | Qué hace |
|---|---|
| `npm start` | Servidor de desarrollo de Expo |
| `npm run android` | Compila e instala en un teléfono conectado o en el emulador |
| `npm test` | Tests con Jest |
| `npm run tipos` | Comprueba los tipos con TypeScript |
| `npm run lint` | ESLint |
