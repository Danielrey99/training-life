# Training Life 🏋️

App de entrenamiento de gimnasio para uso personal — pensada para sustituir el bloc de notas donde apunto mis entrenamientos, con una web y una app móvil que se pasan los datos exportándolos e importándolos en un archivo.

## Stack

| Capa | Tecnología |
|---|---|
| Backend | FastAPI (Python) + PostgreSQL, con SQLAlchemy (ORM) y Alembic (migraciones) |
| Web | React + TypeScript, con Vite |
| Móvil | React Native + Expo |
| Infraestructura | Docker Compose |

La web habla con el backend a través de su API REST: nunca accede directamente a la base de datos. La app móvil funciona por su cuenta, sin conectarse al PC: guarda los datos en el propio teléfono, con la misma lógica que el backend escrita en TypeScript.

## Estructura del repositorio

Monorepo: backend, web y móvil viven en un único repo porque comparten el diseño y el formato de los datos, y porque un único `docker-compose.yml` levanta todo el entorno de golpe.

```
training-life/
├── backend/                                 # API REST (FastAPI + PostgreSQL)
├── web/                                     # Frontend web (React)
├── mobile/                                  # App móvil (React Native + Expo)
├── shared/                                  # lo que comparten backend y móvil: la lista de ejercicios predefinidos
├── docker-compose.yml                       # orquesta los contenedores (backend + PostgreSQL)
├── .env.example                             # plantilla de variables de entorno para docker-compose.yml
├── .gitignore                               # qué no subir a git, por carpeta
├── docs/                                    # diagramas y diseño de la app (ver más abajo)
└── README.md                                # este archivo
```

Cómo se conectan: `docker-compose.yml` es el que junta todo en tiempo de ejecución — lee las credenciales de `.env` (la copia real de `.env.example`, sin subir a git) y levanta `backend/` junto a PostgreSQL con un solo comando. `web/` no accede a la base de datos ni al `docker-compose.yml` directamente: habla con el backend ya levantado, por HTTP.

## Arquitectura

![Arquitectura completa de Training Life](docs/arquitectura_completa_training_life.svg)

Diagrama de la arquitectura **completa y final** del proyecto: el recorrido de una petición de la web de principio a fin, y el móvil por su cuenta, que pasa los datos con un archivo exportado. Sirve para entender de un vistazo cómo encajan todas las piezas entre sí.

## Modelo de datos

![Esquema de la base de datos de Training Life](docs/esquema_base_datos.svg)

Las 13 tablas de la app, con lo que más condiciona el diseño: qué relaciones arrastran el borrado (`CASCADE`), cuáles lo impiden mientras exista historial (`RESTRICT`), y qué tablas se pueden ocultar, cuáles son historial y cuáles son accesorios que se borran con su padre. Además de la biblioteca de ejercicios, las rutinas y lo entrenado, están los programas semanales, en qué fechas estuvo activo cada uno y los días que se cambian a mano.

## Diseño de la app

Antes de construir las pantallas de verdad, la app entera se diseñó en bocetos de móvil (390 px de ancho, pensada para usarse con una mano en el gimnasio). La web y el móvil tienen las mismas pantallas y funciones; en el PC, la web es por ahora la misma con más aire, y tendrá su propio diseño más adelante.

- **[Bocetos de todas las pantallas](docs/bocetos-movil-training-life.png)**: las 17 pantallas de la app en todos sus estados (editando, confirmaciones, elementos ocultos, primera vez…), cada una con una nota que explica qué hace y desde dónde se llega.
- **[Mapa de navegación](docs/mapa-navegacion-training-life.png)**: cómo se pasa de una pantalla a otra, agrupado por las cuatro secciones de la barra de pestañas (Entrenar, Historial, Programas y Ejercicios).
- **[Guía de producto](docs/guia_de_producto.md)**: el texto que acompaña a los bocetos — qué hace cada pantalla, las reglas que siguen todas (confirmaciones, ocultar frente a borrar, qué toca cada día) y lo que el diseño pide al backend.

Los bocetos y el mapa son imágenes grandes: se leen mejor abriéndolas y ampliando. Junto a cada una está su versión interactiva (`.html`), que se abre en el navegador y permite moverse y hacer zoom por el lienzo.

## Estado actual

🚧 **El backend, la web y la app móvil tienen todas las pantallas del diseño; falta revisar el móvil.** El backend cubre todo el diseño de la app: ejercicios (con 153 predefinidos en 19 grupos musculares, de peso y repeticiones, de peso corporal, de tiempo o de cardio), rutinas, programas semanales, qué toca cada día y su planificación, entrenamientos y series, notas e historial de progresión. Encima del plan está su seguimiento (qué días se hicieron, se movieron o se faltaron, qué se puede recuperar o adelantar), las estadísticas del resumen (volumen por semana y por mes y constancia del año) y exportar, importar y borrar todos los datos. La web tiene todas las pantallas del diseño: la de hoy, la sesión de entrenamiento, el historial, los programas con sus rutinas, la biblioteca de ejercicios y los ajustes.

Antes de construir las pantallas se definió la app entera —qué pantallas hay, cómo se navega entre ellas y qué hace cada una— para implementarla con criterio en vez de a trozos (ver [Diseño de la app](#diseño-de-la-app)).

La **app móvil para Android**, que es donde se va a usar de verdad (cada teléfono con sus propios datos, sin servidor y sin conexión), ya está completa: **ahora toca** revisarla entera. Después, un diseño propio de la web para el PC.

- [x] Estructura de carpetas del monorepo (`backend/`, `web/`, `mobile/`) y Docker Compose (FastAPI + PostgreSQL) funcionando
- [x] Esquema completo de base de datos diseñado (todas las tablas del MVP, relaciones y estrategia de borrado)
- [x] Backend: CRUD completo de `Ejercicio` (crear/listar/ver/editar/borrar con borrado lógico y definitivo, ocultar y volver a mostrar) y `GrupoMuscular` (listar)
- [x] Backend: CRUD completo de `Rutina` (con sus huecos y comodines anidados, creables de una vez con la rutina; mismo patrón de borrado)
- [x] Backend: `Entrenamiento` y `Serie` (registro real, con las medidas de su tipo de ejercicio y el apunte, base del historial de progresión)
- [x] Ejercicios de cuatro tipos: peso y repeticiones, peso corporal (con lastre o con ayuda), tiempo y cardio (tiempo y distancia), cada uno con su formulario, su objetivo, sus insignias de mejora y su gráfica. Cada alternativa de un ejercicio de una rutina lleva su propio objetivo
- [x] Backend: notas personales por ejercicio (también sobre los ejercicios predefinidos)
- [x] Backend: historial de progresión de cada ejercicio (hasta una fecha y con un límite de sesiones)
- [x] Backend: tests automáticos con pytest sobre PostgreSQL real (borrados en cascada, restricciones de la base, CRUD)
- [x] Web: proyecto React + TypeScript (Vite) hablando con la API
- [x] Diseño de la app completo: pantallas, navegación y comportamiento, en móvil primero
- [x] Backend: ampliar el modelo según el diseño — programas semanales (qué rutina toca cada día), planificación por fecha, sesiones abiertas y una biblioteca de ejercicios predefinidos
- [x] Backend: una sesión por día, y que editar un programa no cambie los días pasados
- [x] Backend: seguimiento del plan — qué día cuenta cada sesión, hecho, movido o sin hacer, y qué se puede recuperar o adelantar
- [x] Web: armazón del diseño (las cuatro secciones), la pantalla de hoy y la sesión de entrenamiento
- [x] Backend: el resumen — volumen por semana y por mes con su desglose, y constancia del año
- [x] Web: el historial — calendario, cada día, progresión de un ejercicio, planificación y resumen
- [x] Web: programas y rutinas — la semana de un programa, crear un programa, y una rutina con sus ejercicios y alternativas (también para crear una rutina nueva)
- [x] Web: la biblioteca de ejercicios (buscador, ficha, notas y formulario)
- [x] Exportar e importar los datos en un archivo, para pasarlos de un dispositivo a otro
- [x] Ajustes, en un menú por apartados: kilos o libras, kilómetros o millas, el paso de los botones del peso y del tiempo, el peso corporal, el objetivo con el que empieza un ejercicio nuevo de cada tipo, cómo se calcula el 1RM, tema claro u oscuro, el color de cada día y borrar todos los datos
- [x] Repaso final del diseño, pantalla a pantalla
- [x] Una sola persona por instalación: sin usuarios en el backend (la app no va a ser una red social)
- [x] Repaso completo: código, tests, documentación y diseño
- [x] Móvil: React Native + Expo, para Android, con los datos en el propio teléfono (sin servidor ni conexión)
- [x] Móvil: el proyecto Expo y el APK firmado, construido en local e instalado en el teléfono (también actualizando encima sin perder nada)
- [x] Móvil: la base de datos del teléfono (SQLite) con su esquema, sus versiones y los ejercicios predefinidos, y las reglas del backend en TypeScript, con sus tests
- [x] Móvil: toda la lógica del backend dentro del teléfono, probada con las mismas pruebas que el backend
- [x] Móvil: importar y exportar los datos, entrenar (qué toca hoy y la sesión) y el historial (el calendario, apuntar un día pasado y ver o corregir cada día)
- [x] Móvil: las rutinas y los programas, creados y editados en el teléfono (con los ejercicios de cada rutina, sus alternativas y su orden, que se cambia arrastrando)
- [x] Móvil: la biblioteca de ejercicios, con la ficha de cada uno, sus notas y dónde se usa, y los tuyos creados y editados en el teléfono
- [x] Móvil: la progresión de cada ejercicio en una gráfica, planificar los próximos días y el resumen de volumen y constancia
- [x] Móvil: los ajustes completos, y cada pantalla probada con nombres de 90 caracteres para que un texto largo nunca se salga ni se corte
- [x] Móvil: poner al día la base del teléfono sin poder perder datos (copia antes, todo o nada, comprobación de filas y claves ajenas) y un aviso para compartir el archivo si no se puede abrir
- [x] Repaso completo antes del APK 0.5.0: probado como un usuario (también miles de acciones al azar contra el backend y la lógica del móvil, y toques al azar en el emulador), sin cierres de la app ni series que desaparezcan sin borrarlas
- [ ] Móvil: revisión completa de la app en el teléfono
- [ ] Web: un diseño propio para el PC, aprovechando el ancho de la pantalla

El orden de desarrollo es intencional: primero el backend, probado de forma aislada (FastAPI genera una documentación interactiva en `/docs` donde se puede probar cada endpoint sin necesidad de frontend), después la web, y al final el móvil.

## Cómo levantar el proyecto

Requiere [Docker](https://www.docker.com/) instalado.

1. Copia `.env.example` a `.env` en la raíz del repo (las credenciales de ahí son solo para desarrollo local).
2. Levanta los contenedores:

   ```bash
   docker compose up -d --build
   ```

3. Comprueba que la API responde en [http://localhost:8000/health](http://localhost:8000/health), y explora los endpoints disponibles en [http://localhost:8000/docs](http://localhost:8000/docs).

Al arrancar, el propio backend aplica automáticamente las migraciones de base de datos pendientes (con Alembic) antes de levantar la API — no hace falta ningún paso manual para tener las tablas creadas.

La base de datos PostgreSQL queda expuesta en el puerto `5433` del host (no el `5432` por defecto, para no chocar con una instalación nativa de PostgreSQL).

Para detener todo: `docker compose down` (los datos de la base de datos persisten en un volumen; añade `-v` si además quieres borrarlos).

## Roadmap de funcionalidades

**MVP**
- Registro de entrenamientos por día (ejercicio, series, y por tipo: peso y repeticiones, repeticiones con lastre o ayuda, tiempo o distancia, y un apunte opcional como «sentado»)
- Biblioteca de ejercicios, con ejercicios predefinidos y propios
- Historial de progresión por ejercicio
- Rutinas reutilizables y programas semanales que las reparten en la semana

**Nivel medio**
- Gráficas de progresión según el tipo (peso, volumen y 1RM estimado; repeticiones y carga; tiempo y peso; distancia, tiempo y ritmo) y resumen de volumen y constancia
- Calendario de lo entrenado y planificación de los próximos días
- Exportar e importar los datos, para pasarlos de la web al móvil, cambiar de teléfono o guardar una copia
- Ajustes de cada dispositivo: kilos o libras, tema claro u oscuro, el color de cada día y cómo se calcula el 1RM

**Nivel avanzado**
- Sugerencias automáticas de progresión de carga
