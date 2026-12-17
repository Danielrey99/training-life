# Backend ⚙️

API REST del proyecto, construida con **FastAPI** (Python) sobre **PostgreSQL**, usando **SQLAlchemy** como ORM y **Alembic** para gestionar los cambios del esquema de base de datos.

La web nunca accede directamente a la base de datos: siempre pasa por esta API.

**Índice:** [Estado actual](#estado-actual) · [Estructura](#estructura) ·
[Cómo ejecutarlo](#cómo-ejecutarlo) · [Modelos y migraciones](#modelos-y-migraciones-alembic) ·
[Tests](#tests) · [Convenciones de código](#convenciones-de-código) ·
[Variables de entorno](#variables-de-entorno) · [Una persona por instalación](#una-persona-por-instalación) ·
[Endpoints](#endpoints-disponibles)

## Estado actual

✅ **Backend completo para todo el diseño de la app.** Están implementados el CRUD de `Ejercicio`, el de `Rutina` (con sus huecos y comodines), el de `Entrenamiento`/`Serie` —el registro real, con las medidas del tipo de cada ejercicio y la variante— y las notas personales por ejercicio. Encima de las rutinas están los **programas**, que dicen qué rutina toca cada día de la semana. Y todos los datos se pueden **exportar e importar** en un archivo, o borrar para empezar de cero (ver más abajo).

El borrado con historial (`?modo=ocultar` / `?modo=definitivo`) cubre ya todos los usos cruzados reales:

- un ejercicio usado en una rutina, o con series registradas
- una rutina con huecos definidos, con entrenamientos, o que ya tocó días pasados del plan
- un hueco con series registradas

Ocultar guarda desde cuándo está oculta cada cosa (`oculto_desde`, nula si está visible), no un simple sí/no: la app enseña esa fecha, y el sí/no se deduce de ella. Lo contrario de ocultar es *mostrar* (`POST .../mostrar`). Lo oculto se puede abrir, borrar y volver a mostrar, pero no editar: eso da 409 hasta que se muestre. Y no se puede **elegir** en otro sitio (un ejercicio oculto para una serie nueva, una rutina oculta para un día del programa): eso da 404, porque lo oculto deja de ofrecerse y para elegirlo es como si no existiera. Lo que ya se apuntó con algo oculto sí se puede corregir: el peso o las repeticiones de una serie de un ejercicio oculto, o las notas y la fecha de una sesión de una rutina oculta. Las notas son la excepción: se pueden añadir, editar y borrar también en un ejercicio oculto, porque son tuyas y no lo usan (y son un buen sitio para apuntar por qué se ocultó).

`Entrenamiento` y `Serie` se quedan fuera de ese mecanismo a propósito: son el propio historial, no algo que otras tablas tengan que proteger, así que se borran directo.

Cada sesión sabe si está **en curso**: abierta (sin `terminada_en`) y de hoy. Una que se quedó abierta de un día para otro cuenta como terminada sin que nadie tenga que cerrarla. "Hoy" se calcula en la zona horaria de quien la usa, no en la del servidor: la web la manda en cada petición, en la cabecera `X-Zona-Horaria` (por ejemplo `Europe/Madrid`).

**Se entrena una rutina al día**: como mucho una sesión por día, sea de la rutina que sea, y la base de datos lo garantiza con una restricción única. Una sesión sin ninguna serie que ya no está en curso cuenta como cancelada: no cuenta para ningún día ni ocupa el suyo, no cuenta como historial al borrar su rutina, y se borra en cuanto otra sesión necesita su fecha, al borrar su rutina, o al borrar el hueco o el ejercicio que la dejaron vacía. La pantalla de hoy la avisa para que se complete o se cancele. Las que tampoco tienen nota no se acumulan: salir de la de un día pasado sin apuntar nada la borra (`DELETE /entrenamientos/{id}?si_vacia=true`), el archivo de exportación no las lleva y, al importar, las que traiga un archivo antiguo se descartan. Una cancelada con nota se conserva hasta que se borre a mano (se exporta y se importa), y si otra sesión ocupa su fecha, su nota pasa a esa sesión cuando no trae una propia.

Sobre ese historial se consulta la **progresión** de un ejercicio (`/ejercicios/{id}/historial`): los días en que se hizo, en la rutina que fuera y como principal o como comodín. Es también la "última vez" con la que se compara al entrenar, y sigue respondiendo aunque el ejercicio esté ocultado: ocultar retira algo de circulación, no borra lo que ya entrenaste con ello.

La API es de **una sola persona por instalación**: no hay usuarios, ni login, ni `usuario_id` en ninguna tabla. Cada instalación guarda sus datos (este backend, en su PostgreSQL; la app móvil, en el teléfono) y se los pasa a otra con un archivo (ver más abajo).

La biblioteca viene con **153 ejercicios predefinidos**, sembrados por migración y repartidos por los 19 grupos musculares (cada uno con su forma de apuntarse: peso y repeticiones, peso corporal, tiempo o cardio), para que la app no arranque vacía: se puede montar una rutina sin crear ningún ejercicio antes. Están los habituales de cualquier rutina y, de cada uno, las formas de hacerlo que se siguen por separado (con barra, mancuernas, máquina, polea o multipower; el jalón y el remo en polea baja con agarre abierto o cerrado, el remo en T con agarre diagonal u horizontal; a una mano); los matices pequeños, como una pausa, se apuntan en la variante de la serie. Cada uno trae una descripción que explica cómo se hace: cómo colocarse, el movimiento y un punto clave de técnica. Son de todos y de nadie, así que no se pueden editar, ocultar ni borrar; las notas sobre ellos, en cambio, son tuyas.

Los **grupos musculares** tampoco se crean desde la API: son 19 fijos, sembrados por migración, los que se usan para clasificar ejercicios de gimnasio: Pecho, Espalda, Trapecio, Lumbar, Hombro, Bíceps, Tríceps, Antebrazo, Abdomen, Oblicuos, Cuádriceps, Isquiotibiales, Glúteo, Aductores, Abductores, Pantorrilla, Cuello, Cardio y Cuerpo completo (los que trabajan todo el cuerpo a la vez, como los burpees o la arrancada). No se baja a músculos sueltos a propósito: cada ejercicio tiene un solo grupo, y con grupos muy finos cualquier elección sería engañosa.

### Seguimiento del plan

Encima del plan (qué tocaba cada día) está el **seguimiento**: qué se hizo con cada día. Cada sesión guarda **qué día del plan cuenta** (`cubre_fecha`), según el botón con el que se empezó:

- *Empezar* cuenta el día de hoy.
- *Recuperar* cuenta un día pasado que se quedó sin hacer. Se puede hasta el día antes del mismo día de la semana siguiente: lo del lunes, hasta el domingo.
- *Adelantar* cuenta un día de esta semana que aún no ha llegado.

No se deduce a posteriori a propósito: con dos días de Push en la semana, la misma sesión puede ser una cosa u otra, y adivinarlo fallaba en casos reales. Guardarlo hace que cada día tenga un estado claro: **hecho** (lo cuenta una sesión de ese mismo día), **movido** (lo cuenta una de otro día), o **sin hacer**, **pendiente** o **próximo** si no lo cuenta nadie, según sea pasado, hoy o futuro.

Un día lo cuenta una sesión como mucho, y para contarlo tiene que tocar esa rutina, estar en plazo y caer en el mismo programa que la sesión: lo que se faltó con un programa que ya no está activo no se recupera. Una sesión cancelada (sin series y ya fuera de curso) no cuenta ni retiene su día.

Lo hecho por adelantado se respeta al cambiar el plan:

- **En Planificar**, la sesión sigue a su rutina: si el Leg del viernes se hizo el martes y el Leg pasa al sábado, la sesión pasa a contar el sábado. Si el cambio la dejara sin ningún día de esta semana con su rutina, no se permite (409) y no se guarda nada.
- **Al editar el programa**, ese día se queda como estaba y el cambio empieza la semana siguiente.
- **Borrar una rutina que ya tocó días pasados** pide elegir entre ocultarla y borrarla, porque borrarla dejaría esos días como descanso en el calendario.

La pantalla de hoy tiene su propio endpoint (`/plan/hoy`), que junta en una sola respuesta todo lo que necesita: la situación del día, la semana, lo que se puede recuperar, lo que se ofrece entrenar, el próximo entrenamiento y la última sesión. El resumen (`/resumen`) hace lo mismo con las estadísticas: el volumen por semana y por mes, su desglose por rutina y por grupo muscular, y la constancia del año, calculados en el servidor para que la web solo tenga que pintarlos.

### Exportar, importar y borrar

La web y la app móvil no se conectan entre sí: los datos pasan de una a otra en un archivo JSON con versión, que también sirve de copia. **Importar sustituye todo** lo que hay, en una sola transacción. Antes, la propia API comprueba el archivo sin escribir nada (formato, versión, referencias internas, las restricciones de la base y las fechas que la app nunca crea: un programa o una sesión que empieza después de hoy, o un día que cuenta una sesión fuera de su plazo, que suelen venir de un dispositivo con la fecha mal puesta; y estados que la app nunca guarda, como un programa oculto y activo a la vez o dos rutinas el mismo día de la semana) y, si algo no vale, lo dice en español y no toca nada. "Hoy" es el más adelantado entre el de aquí y el de la zona horaria que trae el archivo, con el reloj de ahora: así una copia hecha pasada la medianoche en un sitio con más horas no da error, y un reloj mal puesto se sigue notando. Los ids del archivo solo enlazan cosas dentro de él (al importar se asignan otros), y los ejercicios predefinidos y los grupos musculares van por nombre, porque su id cambia de una instalación a otra.

**Borrar todos los datos** reutiliza el mismo borrado que importar (una sola función, `borrar_todo`), así que las dos operaciones no pueden separarse: un cambio en qué se borra cambia las dos, y los tests de los ejercicios predefinidos (que ninguna de las dos debe tocar) cubren ambas.

## Estructura

```
backend/
├── app/
│   ├── __init__.py         # marca app/ como paquete Python importable (vacío)
│   ├── main.py             # crea la app FastAPI y registra los routers
│   ├── database.py         # conexión a PostgreSQL: engine, sesión, dependencia get_db
│   ├── models.py           # tablas (modelos SQLAlchemy)
│   ├── schemas.py          # forma de los datos que entran/salen de la API (Pydantic)
│   ├── historial.py        # la consulta de progresión, compartida por dos endpoints
│   ├── fechas.py           # qué día es "hoy" en la zona horaria de quien lo usa, y las fechas de los mensajes
│   ├── nombres.py          # cuándo dos nombres (de ejercicio, rutina o programa) son el mismo
│   ├── medidas.py          # qué medidas lleva una serie según el tipo de su ejercicio
│   ├── ediciones.py        # qué cambia al guardar de golpe una semana, una rutina o un día
│   ├── ocultos.py          # qué se puede hacer con algo oculto (leer y borrar sí, editar no)
│   ├── plan.py             # qué toca cada día, según el programa activo en esa fecha
│   ├── seguimiento.py      # qué se hizo con cada día del plan, y lo que necesita la pantalla de hoy
│   ├── resumen.py          # las estadísticas: volumen, series por grupo y constancia
│   ├── datos.py            # exportar, importar y borrar todos los datos
│   └── routers/            # los endpoints en sí, un archivo por entidad
│       ├── ejercicios.py          # CRUD de ejercicios, y las notas de cada uno
│       ├── grupos_musculares.py   # solo lectura: listar el catálogo de grupos musculares
│       ├── rutinas.py             # CRUD de rutinas, huecos (slots) y comodines, todo anidado
│       ├── entrenamientos.py      # CRUD de entrenamientos y series, anidado
│       ├── programas.py           # programas y qué rutina toca cada día de la semana
│       ├── plan.py                # el plan, su seguimiento, la pantalla de hoy y Planificar
│       ├── resumen.py             # el resumen de volumen y constancia
│       └── datos.py               # exportar, importar y borrar, y lo que hay para confirmarlo
├── alembic/
│   ├── env.py              # configuración de Alembic (a qué BD conectarse, qué modelos vigilar)
│   └── versions/           # historial de migraciones, una por cambio de esquema
├── tests/                   # tests automáticos (pytest)
│   ├── conftest.py          # base de datos de tests, cliente HTTP, reloj congelado y limpieza
│   ├── ayudas.py            # montar rutinas, huecos y series, y contar consultas SQL
│   ├── semana.py            # la semana de ejemplo que comparten los tests del seguimiento
│   ├── test_borrados.py     # borrado con historial y cascadas
│   ├── test_crud.py         # camino feliz y validaciones de entrada
│   ├── test_ejercicios.py   # dónde se usa cada ejercicio y que los nombres no se repitan
│   ├── test_rutinas.py      # duplicar, reordenar y crear una rutina con sus huecos
│   ├── test_huecos.py       # el orden de un hueco nuevo y sustituir sus comodines
│   ├── test_historial.py    # la progresión de un ejercicio
│   ├── test_sesiones.py     # la sesión en curso y una sesión por día
│   ├── test_programas.py    # programas, sus días y cómo conviven con las rutinas
│   ├── test_relaciones.py   # borrar un padre con sus hijos ya cargados en memoria
│   ├── test_plan.py         # qué toca cada día, también en el pasado
│   ├── test_cubre_fecha.py  # qué día del plan cuenta cada sesión, y el plazo para moverla
│   ├── test_seguimiento.py  # el estado de cada día (hecho, movido, sin hacer…)
│   ├── test_hoy.py          # lo que necesita la pantalla de hoy
│   ├── test_replanificar.py # qué pasa con lo hecho por adelantado al cambiar el plan
│   ├── test_resumen.py      # el volumen por semana y por mes, su desglose y la constancia
│   ├── test_datos.py        # exportar, importar y borrar los datos
│   ├── test_tramos_ocultos.py # los días en que una rutina estuvo oculta
│   ├── test_nombres_de_rutinas_y_programas.py # que dos rutinas o dos programas no se llamen igual
│   ├── test_guardar_un_dia.py  # guardar de golpe un día del historial y cambiar de ejercicio en la sesión
│   ├── test_ediciones.py    # las cuentas de guardar de golpe, sin base de datos
│   ├── test_medidas.py      # las medidas de cada serie según el tipo de su ejercicio
│   ├── test_objetivos.py    # el objetivo propio de cada ejercicio de un hueco
│   ├── test_intercambiar.py # empezar hoy lo que toca otro día, intercambiando los dos
│   ├── test_fechas.py       # cómo se escriben las fechas en los mensajes
│   └── test_infraestructura.py
├── alembic.ini              # configuración general de Alembic
├── requirements.txt         # dependencias Python
├── requirements-dev.txt     # dependencias solo de desarrollo (tests, linter)
├── ruff.toml                # estilo del código: ancho de línea y qué queda fuera del formateo
├── CONVENCIONES.md          # cómo se comenta y se formatea el código
├── Dockerfile                # receta para construir la imagen del backend
├── .dockerignore             # qué no copiar a la imagen al construirla (igual que .gitignore, pero para Docker)
└── .env.example              # plantilla del .env para ejecutar el backend fuera de Docker
```

Cómo dependen unos de otros, de arriba abajo:

```
main.py         registra los routers (y traduce el JSON ilegible al importar), sin lógica de negocio
   ↑
routers/        los endpoints: juntan las piezas de abajo
   ↑
schemas.py      qué JSON entra y sale
models.py       las tablas
   ↑
database.py     la sesión y la conexión — no depende de nada más del proyecto
```

Los `routers/` no son del todo independientes entre sí: `rutinas.py` y `entrenamientos.py` reutilizan una función de `ejercicios.py` (comprobar que un ejercicio existe y no está oculto) en vez de repetir esa lógica. Tiene sentido: tanto un hueco de rutina como una serie siempre referencian un ejercicio ya existente.

`alembic/` va aparte. Solo lee `models.py` (qué tablas debería haber) y `database.py` (a qué Postgres conectarse), y la API no lo usa en tiempo de ejecución: se ejecuta puntualmente, para crear o actualizar tablas.

## Cómo ejecutarlo

Lo normal es levantarlo junto con la base de datos desde la raíz del repo con `docker compose up` (ver el [README raíz](../README.md)). Ese comando, de una vez:

1. construye la imagen,
2. instala `requirements.txt`,
3. **aplica las migraciones pendientes**,
4. y arranca `uvicorn` con recarga automática.

### Sin Docker, por ejemplo para usar Alembic desde tu propio editor

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # en Windows
pip install -r requirements.txt
```

Copia `backend/.env.example` a `backend/.env`: apunta a `localhost:5433`, el puerto que Postgres expone al host. Necesitas el contenedor de la base de datos levantado (`docker compose up -d postgres`), aunque no uses el del backend.

```bash
uvicorn app.main:app --reload
```

## Modelos y migraciones (Alembic)

![Esquema de la base de datos de Training Life](../docs/esquema_base_datos.svg)

Las 13 tablas y sus claves ajenas, con la regla de borrado de cada una —`CASCADE` arrastra al hijo, `RESTRICT` impide borrar al padre mientras exista— y qué tablas se pueden ocultar (columna `oculto_desde`), cuáles son historial y cuáles son accesorios que se borran con su padre. El diagrama se mantiene a mano: al añadir o cambiar una tabla hay que actualizarlo.

Cada tabla se define primero como una clase Python en `app/models.py`. Para que ese cambio llegue de verdad a PostgreSQL hace falta generar y aplicar una migración:

```bash
# 1. Genera un archivo de migración comparando los modelos actuales contra la base de datos real
.venv\Scripts\python -m alembic revision --autogenerate -m "descripción del cambio"

# 2. Revisa el archivo generado en alembic/versions/ (Alembic no siempre acierta al 100%)

# 3. Aplica la migración a la base de datos
.venv\Scripts\python -m alembic upgrade head
```

Con Docker el paso 3 no hace falta: el contenedor ejecuta `alembic upgrade head` cada vez que arranca.

El paso 1 sí es manual, y puedes hacerlo sin Docker contra el Postgres de `localhost:5433`. La migración que generes llega al contenedor al instante, sin reconstruir la imagen, porque el bind mount cubre toda la carpeta `backend/`.

## Tests

```bash
cd backend
.venv\Scripts\python -m pip install -r requirements-dev.txt   # solo la primera vez
.venv\Scripts\python -m pytest tests/
```

Para ver qué líneas del código no ejecuta ningún test:

```bash
.venv\Scripts\python -m pytest tests/ --cov=app --cov-branch --cov-report=term-missing
```

La cobertura es del 100 % de líneas y ramas. No se persigue por el número, sino porque cada regla del backend debe tener un test que falle si se rompe; y como la cobertura mide líneas y no escenarios, que cada id hijo cuadre con su padre en la ruta se revisa aparte. Cuando un test nuevo solo repite lo que ya comprueba otro, se quita: la tanda se revisa para que ninguno ocupe sitio sin probar nada.

Corren contra **PostgreSQL de verdad**, en una base de datos aparte (`training_life_test`) dentro del mismo contenedor que la de desarrollo, así que hace falta tener Postgres levantado (`docker compose up -d postgres`).

No se usa SQLite a propósito: buena parte de la lógica del backend son cascadas de borrado y restricciones `ON DELETE`, que SQLite no reproduce. Unos tests sobre SQLite pasarían en verde con esos fallos vivos.

No hay ningún paso previo que recordar:

- Si la base de tests no existe todavía —la primera vez, o tras un `docker compose down -v`— la propia tanda la crea.
- Su esquema se construye aplicando las migraciones, así que cada ejecución comprueba de paso que la cadena funciona desde cero.
- La base de desarrollo no se toca nunca: si la conexión no apunta a `training_life_test`, los tests abortan antes de ejecutar nada.

| Archivo | Qué cubre |
|---|---|
| `test_borrados.py` | El borrado con historial (`modo=ocultar`/`definitivo`) y sus cascadas, las sesiones canceladas que no cuentan como historial, las que se van con el hueco o el ejercicio que las vació, y los avisos de borrado de rutina, hueco y ejercicio (que lo que anuncian es lo que se borra) |
| `test_rutinas.py` | Duplicar una rutina (el nombre de la copia, qué se copia y qué no), reordenar sus huecos, crear una rutina con sus huecos y comodines de una vez (y que un fallo no deje nada a medias) y que el listado no haga una consulta por rutina |
| `test_huecos.py` | El orden automático de un hueco nuevo, y sustituir sus comodines con una lista: que se conserven las filas de los que siguen, la lista repetida, un comodín oculto que se conserva, quitar uno con series, e intercambiar el principal con un comodín (aunque estén ocultos, sin tocar las series y en su sitio) |
| `test_crud.py` | Camino feliz de cada CRUD y las validaciones de entrada |
| `test_ejercicios.py` | Dónde se usa un ejercicio: su número en cada rutina contando solo los visibles, los huecos y rutinas ocultos, los programas donde está y cuál es el activo, y que las consultas no crezcan con los datos. Que dos ejercicios no se llamen igual (sin distinguir mayúsculas, tildes ni espacios) al crear y al renombrar, con el mensaje que dice con cuál choca, y que uno importado que ya choca se pueda seguir editando |
| `test_historial.py` | La progresión de un ejercicio: agrupación por sesión, límite por sesiones, filtros de fecha, que cruce rutinas y papeles (principal o comodín) y que ocultar no la esconda |
| `test_sesiones.py` | La sesión en curso: terminarla, que una abierta de otro día no cuente, una sesión por día (y que una vacía no ocupe el suyo), los filtros del listado y que borrar una sesión no se lleve series que la pantalla no enseñaba |
| `test_programas.py` | Los programas y sus días: una rutina en varios días y programas, un día con una sola rutina, que editar un día no cambie los días pasados, qué les pasa a los días cuando su rutina se oculta o se borra, y activar, ocultar y borrar programas sin dejar nunca dos activos, y su último periodo de uso y que el listado no haga una consulta por programa |
| `test_relaciones.py` | Qué pasa al borrar un padre con la lista de hijos ya cargada en memoria: que los hijos que se borran con él se borren, y que los que lo impiden lo sigan impidiendo |
| `test_plan.py` | Qué toca cada día: con y sin programa, un mes pasado comparado con el programa de entonces, una rutina oculta que cuenta como descanso desde su fecha, los días cambiados a mano (que el pasado no se toca) y el intercambio de dos días |
| `test_cubre_fecha.py` | Qué día cuenta cada sesión: empezar, recuperar y adelantar, el plazo en sus dos extremos, días que no tocan esa rutina, el programa anterior, un día contado por dos sesiones, las sesiones canceladas, y mover una sesión solo dentro de su plazo y de su programa (salvo la que ya cruzaba programas) |
| `test_seguimiento.py` | El estado de cada día, las marcas combinadas (se hizo otra rutina y la suya otro día, o sigue sin hacer), que un día salga igual se pida solo o en un rango, y que las consultas no crezcan con el rango |
| `test_hoy.py` | La pantalla de hoy en cada situación (día de entrenamiento, descanso, sesión en curso, ya entrenado, día hecho por adelantado, primera vez y sin programa), lo que se puede recuperar y hasta cuándo, lo que se ofrece, y la hoja de registrar un día pasado |
| `test_replanificar.py` | Lo hecho por adelantado al cambiar el plan: que siga a su rutina en Planificar (o que el cambio no se guarde si la deja sin día), que restablecer la semana deje como está el día ya entrenado sin otro sitio y lo cuente antes, y que editar el programa lo respete |
| `test_resumen.py` | El resumen: qué semanas y meses salen según el mes pedido y el día de hoy (también la barra en curso y las que cruzan de mes o de año), el volumen y su cambio frente al último periodo con entrenamiento aunque quede fuera de la gráfica, el desglose de cada barra por rutina y por grupo muscular (el del ejercicio que se hizo), la constancia mes a mes y que las consultas no crezcan con los datos |
| `test_datos.py` | Exportar e importar: qué sale en el archivo (también lo oculto, lo cancelado y lo cerrado, y solo los predefinidos que se usan), que exportar, importar y volver a exportar da lo mismo y deja igual el plan, el seguimiento y el resumen, que importar sustituye todo, un caso por cada archivo que no vale (sin tocar nada), la comprobación previa, la zona horaria del archivo (que una copia de una zona más adelantada no dé fechas «del futuro»), que los predefinidos no cambian, que ninguna columna nueva se quede sin exportar, y que borrar todo no deja nada (tampoco lo que el resumen no cuenta) ni toca los predefinidos |
| `test_objetivos.py` | El objetivo de cada ejercicio de un hueco: el esquema (un par completo, repeticiones o duración), la familia del ejercicio en crear y editar huecos, las alternativas con su propio objetivo, sustituirlas en su sitio, duplicar, los CHECK de las dos tablas y exportar e importar |
| `test_medidas.py` | Las medidas de una serie según el tipo de su ejercicio (peso y repeticiones, peso corporal con lastre o ayuda, tiempo, cardio con distancia opcional): qué falta o sobra con su frase, los topes, el peso corporal que ningún cálculo usa, el orden de las comprobaciones y los CHECK de la base |
| `test_intercambiar.py` | Empezar hoy lo que toca otro día (`intercambiar_con`): que se intercambien los dos días y se cree la sesión en una sola transacción, cada error sin dejar nada cambiado, los cruces con lo hecho por adelantado, y deshacerlo al cancelar la sesión (solo si los dos días siguen como los dejó el intercambio) |
| `test_fechas.py` | Cómo se escribe una fecha en los mensajes de error («martes 27 de octubre»), con el año solo si no es el de hoy, también en los bordes del calendario |
| `test_tramos_ocultos.py` | Los días en que una rutina estuvo oculta: que al mostrarla sigan siendo descanso (y no salgan en «Por recuperar»), que ocultar y mostrar el mismo día no guarde nada, que volver a ocultarla el día en que se mostró reabra el tramo, y que lo ya entrenado o adelantado antes de ocultarla siga contando |
| `test_nombres_de_rutinas_y_programas.py` | Que dos rutinas o dos programas no se llamen igual, sin distinguir mayúsculas, tildes ni espacios: crear y renombrar (solo si cambia el nombre), contra uno oculto, el orden de los errores, que una rutina y un programa sí puedan llamarse igual, y que los repetidos que trae un archivo importado se carguen y se puedan seguir editando |
| `test_guardar_un_dia.py` | Guardar de golpe un día del historial: la fecha, la nota y las series en una petición, todo o nada (una serie mal apuntada o un día ocupado no dejan nada a medias), cambiar de ejercicio en un hueco, no mezclar dos en uno, lo oculto que se puede corregir y lo que no se puede elegir; y borrar de una vez las series de un ejercicio en la sesión; en los dos casos, sin borrar series que la pantalla no enseñaba |
| `test_ediciones.py` | Las cuentas de guardar de golpe, sin base de datos: qué días de la semana cambian, el reparto del orden de los huecos, qué series se borran, cambian o crean, la mezcla de dos ejercicios en un hueco, las series que se borrarían sin haberlas visto y el aviso de la fecha |
| `test_infraestructura.py` | Que el propio andamiaje de los tests funciona (la limpieza entre tests), que la cadena entera de migraciones baja y sube desde cero, y que lo sembrado (los grupos musculares y los ejercicios predefinidos con su tipo y su descripción) coincide exactamente con la lista compartida `shared/predefinidos.json`, la misma que siembra el móvil |

## Convenciones de código

Cómo se comenta y se formatea el código está en **[CONVENCIONES.md](CONVENCIONES.md)**. En resumen:

- **Docstring y `#` no se eligen por longitud, sino por posición**: el docstring documenta un módulo, una clase o una función (y FastAPI publica el de cada endpoint en `/docs`); el `#` explica por qué una línea concreta está así.
- Docstrings según [PEP 257](https://peps.python.org/pep-0257/), en español, y **solo cuando el nombre no basta**: repetir el nombre en prosa es ruido.
- Comentarios lo más cortos que se entiendan, explicando el **porqué** y nunca el qué.
- El formato lo aplica `ruff` a 100 columnas (`ruff.toml`).

## Variables de entorno

| Variable | Dónde se define | Descripción |
|---|---|---|
| `DATABASE_URL` | Inyectada por `docker-compose.yml` (raíz) cuando se ejecuta en Docker; o por `backend/.env` cuando se ejecuta suelto | Cadena de conexión a PostgreSQL. Dentro de Docker el host es `postgres` (nombre del servicio); fuera de Docker es `localhost:5433` (puerto publicado al host). |
| `ZONA_HORARIA` | Opcional; por defecto `Europe/Madrid` | En qué zona horaria se calcula qué día es "hoy" (la sesión en curso, lo que se puede planificar) cuando una petición no trae la cabecera `X-Zona-Horaria`, o trae una zona que no existe. El contenedor corre en UTC, y sin esto una sesión empezada pasada la medianoche en España caería en el día anterior. |

## Una persona por instalación

No hay usuarios, login ni JWT, y no se prevén: la app es de una sola persona y cada instalación guarda sus datos (en el móvil, en el propio teléfono). Para llevarlos de un dispositivo a otro se exportan a un archivo y se importan en el otro (ver `/datos`). Una red social, con cuentas y servidor, sería otro proyecto. Por eso ninguna tabla lleva `usuario_id` y la API no tiene que decidir de quién es cada cosa: lo único que distingue a un ejercicio es si viene con la app (`es_predefinido`) o lo creó quien la usa.

## Endpoints disponibles

Los errores dicen qué ha pasado con frases para quien usa la app, en `detail`. Cuando el fallo es de un campo del formulario, `detail` es un objeto que lo indica, para enseñarlo junto a ese campo: `{"mensaje": "Ya tienes una rutina que se llama «Push». Elige otro nombre.", "campo": "nombre"}` en un nombre repetido, y `"campo": "fecha"` al mover un día del historial a una fecha que no vale.

### General

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health` | Comprobación de que la API está viva. Devuelve `{"status": "ok"}`. |
| `GET` | `/docs` | Documentación interactiva (Swagger UI), autogenerada por FastAPI. |
| `GET` | `/grupos-musculares` | Lista el catálogo de grupos musculares (sembrado por migración, sin CRUD propio). |

### Tus datos: exportar, importar y borrar

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/datos/exportar` | Todos los datos en un archivo JSON con versión y la zona horaria de quien lo exporta (`training-life-<fecha>.json`), para pasarlos a otro dispositivo o guardarlos como copia. Los ejercicios predefinidos y los grupos van por nombre, porque su id cambia de una instalación a otra. Las sesiones canceladas sin nota (sin series y ya fuera de curso) no van: no queda nada de ellas. |
| `GET` | `/datos/resumen` | Cuánto hay (rutinas, programas, ejercicios propios, notas, sesiones con series y entre qué fechas), para que la confirmación de exportar diga qué se va a guardar y la de borrar, qué se pierde. Son las mismas cifras que la comprobación de importar da como «lo que tienes ahora». |
| `POST` | `/datos/importar` | **Sustituye todos los datos** por los del archivo, en una sola transacción: si algo no vale (no es una copia, es de una versión más nueva, está dañado, un id repetido, una referencia que no está, un predefinido que no existe aquí, una zona horaria que no conoce, dos sesiones el mismo día…), responde 422 con la lista en español y no toca nada. Con `?comprobar=true` no escribe: dice qué hay en el archivo y qué hay ahora, para la confirmación. Las sesiones canceladas sin nota que traiga el archivo se descartan. |
| `DELETE` | `/datos` | **Borra todos los datos** para empezar de cero: rutinas, programas, sesiones, notas y ejercicios propios. Los predefinidos no se tocan. 204, también si no había nada. |

### Ejercicios

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/ejercicios` | Lista los ejercicios visibles (predefinidos + propios, sin los ocultos). Con `?ocultos=true`, lista en cambio los ocultados. |
| `GET` | `/ejercicios/{id}` | Obtiene un ejercicio por id, también si está oculto (404 si no existe). |
| `GET` | `/ejercicios/{id}/donde-se-usa` | Las rutinas donde aparece, una fila por hueco: si es el principal o un comodín, su número entre los huecos visibles de la rutina, si el hueco o la rutina están ocultos y en qué programas está la rutina (cuál es el activo y en qué días). También para un predefinido. |
| `GET` | `/ejercicios/{id}/aviso-de-borrado` | Lo que se perdería al borrarlo, para enseñarlo antes de preguntar: de cuántas sesiones son las series que se irían (también las hechas con un comodín en los huecos donde es el principal), cuántas notas tuyas, los huecos donde está y cuántas sesiones se quedarían sin series. 404 en un predefinido, que no se puede borrar. |
| `POST` | `/ejercicios` | Crea un ejercicio propio. Lleva `tipo_registro` (`peso_reps` por defecto, `corporal`, `tiempo` o `cardio`): cómo se apunta cada serie suya, y no se puede cambiar después (el `PUT` lo ignora). 409 si ya hay un ejercicio con ese nombre, sin distinguir mayúsculas, tildes ni espacios, y el mensaje dice cuál es. |
| `PUT` | `/ejercicios/{id}` | Edita un ejercicio propio (403 si es predefinido, 409 si está oculto: hay que mostrarlo antes, y 409 si el nombre nuevo es el de otro ejercicio; solo se comprueba si cambia). |
| `DELETE` | `/ejercicios/{id}` | Borra un ejercicio propio. Sin uso asociado, lo borra de verdad; en uso, hace falta `?modo=ocultar` (borrado lógico) o `?modo=definitivo` (pierde el historial) — sin ninguno de los dos, 409 con una frase que pide elegir; lo que se perdería lo cuenta `GET /ejercicios/{id}/aviso-de-borrado`. Con `?modo=definitivo` se van los huecos donde es el principal enteros, también con las series que se hicieron en ellos con un comodín, y las sesiones que se quedan sin ninguna serie (menos la abierta hoy). Tus notas nunca bloquean el borrado: se van siempre con el ejercicio, y `?modo=ocultar` las conserva. |
| `POST` | `/ejercicios/{id}/mostrar` | Deshace un `?modo=ocultar`: el ejercicio vuelve a ofrecerse para usarlo. |
| `GET` | `/ejercicios/{id}/historial` | Los días en que se hizo este ejercicio, del más reciente al más antiguo, con las series de cada día. Acepta `?hasta=` (fecha incluida) y `?limite=`, que cuenta **sesiones**, no series — 50 por defecto, 500 como máximo. Sigue funcionando aunque el ejercicio esté ocultado: ocultar no borra el historial. |

### Notas de un ejercicio

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/ejercicios/{id}/notas` | Lista tus notas personales sobre ese ejercicio, de la más reciente a la más antigua, también si el ejercicio es predefinido. Funciona también con el ejercicio oculto, igual que añadir, editar o borrar notas. |
| `POST` | `/ejercicios/{id}/notas` | Añade una nota. Se pueden acumular varias sobre el mismo ejercicio: son independientes, no se sobreescriben. |
| `PUT` | `/ejercicios/{id}/notas/{nota_id}` | Edita una nota (404 si no es de ese ejercicio). |
| `DELETE` | `/ejercicios/{id}/notas/{nota_id}` | Borra una nota suelta. Sin `?modo`: nada depende de una nota. |

### Rutinas, huecos y comodines

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/rutinas` | Lista las rutinas visibles. Con `?ocultas=true`, lista en cambio las ocultadas. |
| `GET` | `/rutinas/{id}` | Obtiene una rutina con sus huecos y comodines anidados, también si está oculta, y con sus huecos ocultos incluidos. |
| `POST` | `/rutinas` | Crea una rutina, vacía o con sus huecos y comodines de una vez (`slots`, cada uno con su objetivo y sus `alternativas`, cada una con el suyo; su orden es su posición en la lista). Todo en una transacción: si un ejercicio no vale (inexistente u oculto: 404) o el cuerpo es incoherente (422: un comodín igual al principal o repetido, `reps_max` menor que `reps_min`, un objetivo que no es de la familia del ejercicio —repeticiones o duración—, más de 100 huecos), no se crea nada. 409 si ya hay una rutina con ese nombre, sin distinguir mayúsculas, tildes ni espacios. |
| `PUT` | `/rutinas/{id}` | El *Guardar* de la rutina: el nombre y, con `slot_ids`, el orden de sus huecos visibles (todos, cada uno una vez, en el orden nuevo; 422 si no), de una vez y todo o nada. Los visibles se reparten los `orden` que ya tenían y los ocultos conservan el suyo; con `PUT` sueltos no se podría, porque intercambiar dos huecos choca a medias con `UNIQUE(rutina_id, orden)`. 409 si está oculta, y si el nombre nuevo es el de otra rutina (solo se comprueba si cambia). |
| `DELETE` | `/rutinas/{id}` | Borra una rutina. Mismo patrón que `Ejercicio`: directo si no tiene huecos ni sesiones registradas (las canceladas no cuentan y se van con ella) y nunca tocó un día pasado del plan; si no, exige `?modo=ocultar` o `?modo=definitivo` (que borra también sus huecos, comodines y sesiones, en transacción, y deja en descanso los días del plan que tenía); sin ninguno, 409 con una frase que pide elegir. |
| `GET` | `/rutinas/{id}/aviso-de-borrado` | Lo que se perdería al borrarla, para enseñarlo antes de preguntar (el 409 del `DELETE` solo pide elegir `modo`, y sin historial borraría sin preguntar): si tiene historial, cuántos huecos, sesiones con series, días de programa y días planificados a mano, si tocó días pasados y si hay una sesión suya abierta hoy, que se borraría con ella. También de una rutina oculta. |
| `POST` | `/rutinas/{id}/duplicar` | Una copia independiente, que se llama como hace Windows con los archivos (`Push - copia`, `Push - copia (2)`…). Copia los huecos visibles con sus comodines; no copia los ocultos, los días de programa ni el historial. Se puede duplicar una rutina oculta; la copia nace visible. |
| `POST` | `/rutinas/{id}/mostrar` | Deshace un `?modo=ocultar`: la rutina vuelve a ofrecerse para usarla. Guarda el tramo en que estuvo oculta (`rutina_periodos_ocultos`): los días que le tocaban entonces siguen siendo descanso, salvo los que ya contaba una sesión suya de antes de ocultarla. |
| `POST` | `/rutinas/{id}/slots` | Añade un hueco a una rutina, con sus comodines si llegan en `alternativas` (cada una con su objetivo: el objetivo es de repeticiones o de duración según el tipo del ejercicio, y 422 si no cuadra). Va siempre al final (el mayor `orden` de todos los huecos, también los ocultos, más uno; 409 si pasara de 100): el orden solo se cambia ordenando la rutina, con `slot_ids` en `PUT /rutinas/{id}`. |
| `PUT` | `/rutinas/{id}/slots/{slot_id}` | Edita un hueco (409 si el hueco o su rutina están ocultos), sin cambiar su orden. Los ejercicios que ya estaban en el hueco no se vuelven a validar: si uno se ocultó después, el hueco se puede seguir corrigiendo, y puede pasar de principal a comodín o al revés. Con `alternativas`, la lista sustituye a los comodines actuales (vacía, los quita todos): los que siguen cambian de objetivo en su sitio, sin borrarlos, y solo se valida lo que se añade, así que un comodín oculto que se conserva no da error; sin ella, los comodines y sus objetivos no se tocan y no se puede pasar a principal un ejercicio que ya es comodín del hueco (409). Al intercambiar el principal con un comodín, el principal viejo ocupa el sitio del que sube. |
| `DELETE` | `/rutinas/{id}/slots/{slot_id}` | Borra un hueco. Mismo patrón que `Ejercicio`/`Rutina`: directo si no tiene series registradas; si tiene, exige `?modo=ocultar` o `?modo=definitivo`, que borra también esas series y las sesiones que se quedan sin ninguna (la de hoy en curso se conserva); sin ninguno, 409 con una frase que pide elegir. |
| `GET` | `/rutinas/{id}/slots/{slot_id}/aviso-de-borrado` | Lo que se perdería al borrarlo: cuántas series, desde cuándo y cuántas sesiones se borrarían con ellas. También con el hueco oculto. |
| `POST` | `/rutinas/{id}/slots/{slot_id}/mostrar` | Deshace un `?modo=ocultar`: el hueco vuelve a su rutina, en el mismo sitio. |

### Programas

Un programa reparte rutinas en la semana: qué rutina toca cada día (1 = lunes … 7 = domingo). Las rutinas no pertenecen a ningún programa: la misma puede estar en varios programas y en varios días de uno, y cada rutina dice en cuántos programas aparece (`num_programas`). Un día sin rutina es descanso.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/programas` | Lista los programas visibles. Con `?ocultos=true`, los ocultos. Cada uno trae su `ultimo_periodo` (el abierto si está activo; si no, el último en que lo estuvo; nulo si nunca se usó), que es lo que dice cuándo se usó. |
| `GET` | `/programas/{id}` | Un programa con sus días, también si está oculto. Cada día trae su rutina con su `oculto_desde`: una rutina oculta sigue en el día (se enseña en gris y cuenta como descanso), para que mostrarla de nuevo lo deje como estaba. |
| `POST` | `/programas` | Crea un programa con sus días de una vez (`{nombre, dias: [{dia_semana, rutina_id}], activar}`): o se guarda todo o nada. Con `activar: true` queda en uso desde hoy, y con `quitar_excepciones: true` (solo junto a `activar`, si no 422) borra además los días cambiados a mano de hoy en adelante. 422 si un día se repite, 404 si una rutina no existe o está oculta, 409 si ya hay un programa con ese nombre. |
| `PUT` | `/programas/{id}` | El *Guardar* de la semana: el nombre y, con `dias`, la semana entera (los días que no van, descanso), de una vez y todo o nada. Cada día que cambia lo hace desde hoy, o desde el día siguiente si la próxima vez que toca ya se hizo por adelantado, sin cambiar los días pasados; un día que llega igual no se comprueba, aunque su rutina esté oculta. 404 si una rutina nueva no existe o está oculta, 409 si el programa está oculto o si el nombre nuevo es el de otro programa (solo se comprueba si cambia). |
| `POST` | `/programas/{id}/activar` | Lo pone en uso desde hoy; el que estuviera activo deja de estarlo en la misma transacción. Con `{quitar_excepciones: true}` borra además los días cambiados a mano de hoy en adelante, que se planificaron pensando en el programa anterior. Activar el que ya lo está no cambia nada, y uno oculto no se puede activar (409). |
| `POST` | `/programas/{id}/desactivar` | Lo saca de uso y deja sin programa activo. |
| `DELETE` | `/programas/{id}` | Si nunca estuvo activo, se borra directo. Si lo estuvo, exige `?modo=ocultar` (conserva todo; si era el activo, deja de serlo) o `?modo=definitivo` (se van también sus días y sus periodos); sin ninguno, 409 con una frase que pide elegir (cuándo se usó lo dice `ultimo_periodo`). Las sesiones nunca se tocan. |
| `POST` | `/programas/{id}/mostrar` | Deshace un `?modo=ocultar`. No lo vuelve a activar aunque lo estuviera. |

**Solo puede haber un programa activo**, o ninguno. Se guarda en qué periodos estuvo activo cada uno (de `desde` a `hasta`, sin incluir `hasta`), para que el calendario compare cada mes con el programa que tocaba entonces y no con el de hoy; por eso, para borrar uno que estuvo activo hay que elegir. Activar y desactivar un programa el mismo día no deja rastro, y volver a activarlo el día en que se desactivó retoma el mismo periodo. Además de comprobarlo el backend, un índice único parcial en la base de datos impide que haya dos periodos abiertos a la vez.

Borrar una rutina que está en un programa deja sus días en descanso. Si alguno de esos días ya pasó con el programa activo, borrarla pide elegir entre ocultarla y borrarla, como si tuviera historial: el calendario lo pintaría como descanso. El aviso dice también cuántos días de programa perdería.

### Plan: qué toca cada día

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/plan/excepciones` | Los días cambiados a mano, con `?desde=` opcional. Con `desde` = hoy, los que se perderían al activar otro programa quitándolos. |
| `PUT` | `/plan/excepciones/{fecha}` | Cambia lo que toca un día: otra rutina, o descanso con `rutina_id` nulo. Sustituye si ya estaba cambiado, y se guarda aunque coincida con el programa (queda marcado como cambiado). Solo de hoy en adelante (422 si la fecha ya pasó); 404 si la rutina no existe o está oculta. Si ese día ya se hizo por adelantado, la sesión se va con su rutina a otro día de esta semana, y si no le queda ninguno, 409 sin cambiar nada. |
| `DELETE` | `/plan/excepciones/{fecha}` | *Restablecer este día*: vuelve a lo que diga el programa (404 si no estaba cambiado; 409, como el `PUT`, si un día ya hecho por adelantado se quedaría sin sitio). |
| `GET` | `/plan/excepciones/aviso-de-restablecer?desde=&hasta=` | Lo que haría *Restablecer la semana* con ese rango, sin hacerlo: `se_restablecen` (las fechas que vuelven al programa) y `se_quedan` (cada día que se queda como está, con su rutina y la sesión que lo cuenta). Así la confirmación lo dice antes. |
| `DELETE` | `/plan/excepciones?desde=&hasta=` | *Restablecer la semana*: devuelve al programa los días del rango, sin tocar los que ya pasaron. No se bloquea: un día ya entrenado que, vuelto al programa, dejaría lo hecho sin ningún día de esta semana en el que contar se queda como está, y los demás vuelven (los mismos que cuenta el aviso). |
| `GET` | `/plan/seguimiento?desde=&hasta=` | Qué toca cada día (lo que se haya cambiado a mano o, si no, lo que diga el programa de ese día; como mucho 400 días) y, además, qué pasó con cada día: `estado` (`descanso`, `hecho`, `movido`, `sin_hacer`, `pendiente` o `proximo`), `cubierto_por` (la sesión que lo cuenta y en qué fecha se hizo) y `sesion` (lo que se hizo ese día, cuente o no, y si cuenta de verdad). Con `estado` y `sesion` juntos se pintan todas las marcas del calendario. Siempre hace las mismas consultas, pida el rango que pida. |
| `GET` | `/plan/hoy` | Todo lo que necesita la pantalla de hoy: `situacion` (`en_curso`, `hecho`, `primera_vez`, `sin_programa`, `movido`, `descanso` o `entrenamiento`; sin programa activo, un descanso planificado a mano sigue siendo `sin_programa`), `semana`, `por_recuperar` (cada día con su plazo, y si se puede recuperar ya), `ofrecidas` (intercambiar, adelantar o entrenar sin que cuente; cada una con `se_puede_hoy`, que es falso cuando hoy ya hay sesión: entonces sale lo que queda de la semana como recordatorio, sin nada que pulsar), `proximo`, `ultima_sesion` (la última con algo apuntado, sin contar la que está a medias, con sus series, sus ejercicios y el día que recuperaba o adelantaba) y `rutinas` (cada rutina visible con cuántos ejercicios tiene y cuándo se hizo por última vez). Con `?fecha=` de un día pasado sirve para la hoja de registrar ese día desde el calendario (sin intercambiar ni adelantar); una fecha futura da 422. |

Lo que toca un día es, por orden: lo que se cambió a mano para ese día, o lo que diga el programa que estaba activo ese día, o nada. Si una rutina se borra, sus días planificados vuelven al programa.

Cambiar, restablecer o intercambiar días reubica lo hecho por adelantado: la sesión pasa al primer día de hoy al domingo que toque su rutina y que no cuente otra. Si no queda ninguno, 409 con la sesión afectada y no se guarda el cambio. *Restablecer la semana* es la excepción: en vez de rechazarlo todo, deja como está el día que lo provocaría. Como dejar un día con su rutina se la quita al programa ese día, puede dejar sin sitio a otra sesión; por eso el cálculo se repite hasta que todas caben.

### Resumen

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/resumen?mes=2026-09` | Todo lo de la pantalla de resumen de un mes (sin `mes`, el actual; uno que aún no ha llegado da 422). `por_semana` y `por_mes` traen cada uno las 8 barras terminadas de la gráfica de volumen y, si el periodo de hoy cae en ella, la barra `en_curso` con lo que va. Cada barra lleva su volumen (Σ peso × repeticiones), su `cambio` en % frente a `comparado_con` (el último periodo anterior con volumen, aunque quede fuera de la gráfica: una semana sin entrenar no deja a la siguiente sin con qué compararse) y su desglose: `volumen_por_rutina` y `series_por_grupo` (por el grupo del ejercicio que se hizo, no el del principal del hueco). `constancia` da, mes a mes del año, los días entrenados, los planificados hasta hoy y los que aún no han llegado. Todo va en una respuesta: elegir otra barra no pide nada. Siempre hace las mismas consultas. |

El volumen va por la fecha real de cada sesión y cuenta también las abiertas, las que no cuentan para ningún día y las de rutinas o ejercicios ocultos. La constancia, en cambio, va por el día del plan: lo recuperado y lo adelantado cuentan en el mes del día que tocaba.

### Entrenamientos y series

`numero_serie` da el orden de una serie dentro de su hueco, y no se reescribe al borrar otra: la pantalla la numera por su posición.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/entrenamientos` | Lista los entrenamientos, más recientes primero, cada uno con su rutina (`rutina`: id, nombre y si está oculta). Acepta `?desde=` y `?hasta=` (fechas incluidas) para pedir una semana o un mes; `?sin_terminar=true` para las de días pasados que se dejaron sin terminar, con series (cuentan como hechas, pero quizá se dejaron a medias sin querer) o sin ellas (canceladas: quizá se quedaron abiertas sin querer); y `?rutina_id=` junto con `?limite=` (de 1 a 500) para las últimas sesiones de una rutina. |
| `GET` | `/entrenamientos/{id}` | Obtiene un entrenamiento con sus series anidadas (cada una con su ejercicio ya resuelto). |
| `POST` | `/entrenamientos` | Crea un entrenamiento (sin series todavía): siempre es de una rutina, así que `rutina_id` es obligatorio. `cubre_fecha` (opcional) es el día del plan que cuenta: hoy, uno pasado que se recupera o uno de esta semana que se adelanta. Ese día tiene que tocar esa rutina, estar en plazo y caer en el mismo programa (422 si no), y no puede contarlo ya otra sesión (409 con su `entrenamiento_id`); si lo retenía una que no lo contaba, se lo quita. Si ese día ya tiene una sesión, devuelve 409 con `entrenamiento_id` y `en_curso` de esa sesión; si la otra no tiene series y ya no está en curso, se borra y el día queda libre, y su nota pasa a la nueva si esta no trae una propia (también al mover la fecha de una sesión con `PUT`). Un día futuro da 422, porque se registra lo entrenado y el futuro se planifica. `intercambiar_con` (opcional, solo al empezar hoy) intercambia antes lo que toca hoy con lo que toca ese día y crea la sesión, todo en una sola transacción: si algo falla, no queda ningún día cambiado (422 si el día no toca esa rutina, ya pasó, es de otra semana o no es el de hoy; 409 si hoy ya hay sesión). |
| `POST` | `/entrenamientos/{id}/terminar` | Da la sesión por terminada. Terminarla otra vez no cambia nada: se conserva la hora de la primera. Una sesión terminada admite todavía series nuevas o corregidas, para poder editar un día ya pasado. |
| `PUT` | `/entrenamientos/{id}` | El *Guardar* de un día del historial: la fecha, las notas y, con `series`, todas sus series como deben quedar (las guardadas que no van se borran, las que llevan `id` se corrigen y las que no, se crean), de una vez y todo o nada. Cada serie nueva o cambiada se valida como al apuntarla suelta, y la que llega igual no; si en un ejercicio de la rutina quedarían series de dos ejercicios, 422. La rutina y el día que cuenta se fijan al crearlo: la fecha solo se mueve dentro de su plazo y a un día del mismo programa que él (422), y a un día libre (409); esos avisos llevan `campo: "fecha"` para enseñarlos bajo la fecha. Una sesión que ya cruzaba programas se puede seguir corrigiendo. Sin `series`, solo la fecha y las notas. Con `series` hace falta `conocidas`, los ids que tenía el día al empezar a editarlo: si se fuera a borrar otra, añadida mientras tanto en otra pestaña, no se guarda nada y da 409 con `campo: "series"`. |
| `GET` | `/entrenamientos/{id}/aviso-de-borrado` | Si la sesión de hoy se empezó con `intercambiar_con` y todavía se puede deshacer: con qué día se cambió y qué tocaba hoy (`intercambio`, o nulo). Se pide al cancelarla. |
| `DELETE` | `/entrenamientos/{id}` | Borra un entrenamiento, con todas sus series. Sin `?modo`: nada más depende de un entrenamiento concreto. `?conocidas=12,13` (obligatorio, vacío si ninguna) son las series que enseñaba la pantalla: si tiene otra, 409 y no se borra, porque una serie guardada no desaparece sin que se haya visto. Con `?deshacer_intercambio=true`, los dos días intercambiados vuelven además a como estaban, todo en una transacción (409 si ya no se puede). Con `?si_vacia=true`, solo si no tiene ninguna serie ni nota (si no, 409): es lo que usa salir de la sesión de un día pasado sin apuntar nada, y protege una serie o una nota que se estuviera guardando en ese momento. |
| `POST` | `/entrenamientos/{id}/series` | Registra una serie real (ejercicio, sus medidas, variante opcional y el `slot_id` del hueco, que es obligatorio). Las medidas son las que pide el tipo del ejercicio, y si no cuadran, 422 con una frase que nombra el ejercicio: de peso y repeticiones, `peso` (0 o más) y `repeticiones`; de peso corporal, `repeticiones` y `peso` como carga (0 sin carga, positivo con lastre, negativo con ayuda), y opcionalmente `peso_corporal` (lo que pesaba la persona ese día, que ningún cálculo usa); por tiempo, `duracion_s` (en segundos) y, si se quiere, `peso`; de cardio, `duracion_s` y, si se quiere, `distancia_m` (en metros). El hueco tiene que ser de la rutina de ese entrenamiento y estar visible (404 si no), y el ejercicio tiene que ser su principal o uno de sus comodines (422 si no). La variante en blanco se guarda como nula. Los números tienen tope (peso hasta 9999,99; repeticiones hasta 1000; duración hasta un día): fuera de él, 422. **En una sesión, cada hueco se hace con un solo ejercicio**: si ya hay series de otro ejercicio en ese hueco, 409 que dice cuántas son y de cuál (hay que borrarlas antes). |
| `PUT` | `/entrenamientos/{id}/series/{serie_id}` | Edita una serie, con las mismas reglas. Corregir lo ya apuntado sin cambiar de ejercicio ni de hueco vale aunque el hueco se ocultara o el ejercicio dejara de ser comodín. Cambiarle el ejercicio o el hueco pasa por la misma regla del 409 (vale si es la única serie del hueco). |
| `DELETE` | `/entrenamientos/{id}/series?slot_id=N` | Borra de una vez todas las series de la sesión en un hueco: cambiar de ejercicio en la sesión en curso, todo o nada. 404 si el hueco no es de la rutina de la sesión; uno oculto vale. No borra la sesión aunque se quede vacía. Lleva también `conocidas`, con la misma regla. |
| `DELETE` | `/entrenamientos/{id}/series/{serie_id}` | Borra una serie. |
