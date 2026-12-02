"""Exportar, importar y borrar todos los datos.

Exportar e importar sirven para pasar los datos de un dispositivo a otro (la web y el
móvil no se conectan entre sí) y como copia de seguridad. Importar **sustituye todo**:
se borra todo lo que hay y se carga lo del archivo, en una sola transacción. Borrar es
empezar de cero.

Los ids del archivo solo enlazan cosas dentro del archivo: al importar se asignan otros
(las secuencias siguen donde estaban). Los ejercicios predefinidos y los
grupos musculares van por nombre, porque los siembra una migración y su id cambia de
una instalación a otra.
"""

from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.fechas import (
    fecha_en_texto,
    hoy,
    hoy_en,
    nombre_del_dia,
    zona_actual,
    zona_horaria,
)
from app.medidas import validar_medidas, validar_objetivo
from app.models import (
    Ejercicio,
    Entrenamiento,
    ExcepcionDelPlan,
    GrupoMuscular,
    NotaEjercicio,
    Programa,
    ProgramaDia,
    ProgramaPeriodo,
    Rutina,
    RutinaPeriodoOculto,
    RutinaSlot,
    Serie,
    SlotAlternativa,
)
from app.schemas import ArchivoDeDatos, ResumenDeDatos
from app.seguimiento import descartable_sql, plazo

# Más no ayudan a arreglar nada y alargan la respuesta.
MAXIMO_DE_ERRORES = 20


# --- Exportar --------------------------------------------------------------------


def _objetivo(origen) -> dict:
    """Los cinco campos del objetivo de un hueco o de una alternativa."""
    return {
        "series_objetivo": origen.series_objetivo,
        "reps_min": origen.reps_min,
        "reps_max": origen.reps_max,
        "duracion_min_s": origen.duracion_min_s,
        "duracion_max_s": origen.duracion_max_s,
    }


def exportar(db: Session) -> ArchivoDeDatos:
    """Todo lo que hay, cada lista por id. Un número fijo de consultas. De los
    ejercicios, solo los propios: los predefinidos vienen con la app.
    """
    ejercicios = db.scalars(
        select(Ejercicio).where(Ejercicio.es_predefinido.is_(False)).order_by(Ejercicio.id)
    ).all()
    notas = db.scalars(select(NotaEjercicio).order_by(NotaEjercicio.id)).all()
    rutinas = db.scalars(select(Rutina).order_by(Rutina.id)).all()
    tramos = db.scalars(select(RutinaPeriodoOculto).order_by(RutinaPeriodoOculto.id)).all()
    huecos = db.scalars(select(RutinaSlot).order_by(RutinaSlot.id)).all()
    alternativas = db.scalars(select(SlotAlternativa).order_by(SlotAlternativa.id)).all()
    programas = db.scalars(select(Programa).order_by(Programa.id)).all()
    dias = db.scalars(select(ProgramaDia).order_by(ProgramaDia.id)).all()
    periodos = db.scalars(select(ProgramaPeriodo).order_by(ProgramaPeriodo.id)).all()
    excepciones = db.scalars(select(ExcepcionDelPlan).order_by(ExcepcionDelPlan.id)).all()
    # Sin las descartables (canceladas sin nota): no queda nada de ellas.
    sesiones = db.scalars(
        select(Entrenamiento).where(~descartable_sql()).order_by(Entrenamiento.id)
    ).all()
    series = db.scalars(select(Serie).order_by(Serie.id)).all()
    grupos = dict(db.execute(select(GrupoMuscular.id, GrupoMuscular.nombre)).all())

    # Solo los predefinidos que usa algo: los demás vienen con la app.
    usados = (
        {hueco.ejercicio_principal_id for hueco in huecos}
        | {alternativa.ejercicio_id for alternativa in alternativas}
        | {serie.ejercicio_id for serie in series}
        | {nota.ejercicio_id for nota in notas}
    )
    predefinidos = db.scalars(
        select(Ejercicio)
        .where(Ejercicio.id.in_(usados), Ejercicio.es_predefinido.is_(True))
        .order_by(Ejercicio.id)
    ).all()

    tramos_de: dict[int, list[dict]] = {}
    for tramo in tramos:
        tramos_de.setdefault(tramo.rutina_id, []).append(
            {"desde": tramo.desde, "hasta": tramo.hasta}
        )
    alternativas_de: dict[int, list[dict]] = {}
    for alternativa in alternativas:
        alternativas_de.setdefault(alternativa.slot_id, []).append(
            {"ejercicio_id": alternativa.ejercicio_id, **_objetivo(alternativa)}
        )
    huecos_de: dict[int, list[dict]] = {}
    for hueco in huecos:
        huecos_de.setdefault(hueco.rutina_id, []).append(
            {
                "id": hueco.id,
                "ejercicio_principal_id": hueco.ejercicio_principal_id,
                "orden": hueco.orden,
                **_objetivo(hueco),
                "alternativas": alternativas_de.get(hueco.id, []),
                "oculto_desde": hueco.oculto_desde,
                "created_at": hueco.created_at,
                "updated_at": hueco.updated_at,
            }
        )
    dias_de: dict[int, list[dict]] = {}
    for dia in dias:
        dias_de.setdefault(dia.programa_id, []).append(
            {
                "dia_semana": dia.dia_semana,
                "rutina_id": dia.rutina_id,
                "desde": dia.desde,
                "hasta": dia.hasta,
            }
        )
    periodos_de: dict[int, list[dict]] = {}
    for periodo in periodos:
        periodos_de.setdefault(periodo.programa_id, []).append(
            {"desde": periodo.desde, "hasta": periodo.hasta}
        )
    series_de: dict[int, list[dict]] = {}
    for serie in series:
        series_de.setdefault(serie.entrenamiento_id, []).append(
            {
                "ejercicio_id": serie.ejercicio_id,
                "slot_id": serie.slot_id,
                "numero_serie": serie.numero_serie,
                "peso": serie.peso,
                "repeticiones": serie.repeticiones,
                "duracion_s": serie.duracion_s,
                "distancia_m": serie.distancia_m,
                "peso_corporal": serie.peso_corporal,
                "variante": serie.variante,
                "created_at": serie.created_at,
                "updated_at": serie.updated_at,
            }
        )

    return ArchivoDeDatos.model_validate(
        {
            "exportado_en": datetime.now(timezone.utc),
            "zona_horaria": zona_actual().key,
            "predefinidos": [{"id": e.id, "nombre": e.nombre} for e in predefinidos],
            "ejercicios": [
                {
                    "id": e.id,
                    "nombre": e.nombre,
                    "grupo_muscular": grupos[e.grupo_muscular_id],
                    "tipo_registro": e.tipo_registro,
                    "descripcion": e.descripcion,
                    "oculto_desde": e.oculto_desde,
                    "created_at": e.created_at,
                    "updated_at": e.updated_at,
                }
                for e in ejercicios
            ],
            "notas": [
                {
                    "ejercicio_id": n.ejercicio_id,
                    "nota": n.nota,
                    "created_at": n.created_at,
                    "updated_at": n.updated_at,
                }
                for n in notas
            ],
            "rutinas": [
                {
                    "id": r.id,
                    "nombre": r.nombre,
                    "oculto_desde": r.oculto_desde,
                    "created_at": r.created_at,
                    "updated_at": r.updated_at,
                    "slots": huecos_de.get(r.id, []),
                    "periodos_ocultos": tramos_de.get(r.id, []),
                }
                for r in rutinas
            ],
            "programas": [
                {
                    "nombre": p.nombre,
                    "oculto_desde": p.oculto_desde,
                    "created_at": p.created_at,
                    "updated_at": p.updated_at,
                    "dias": dias_de.get(p.id, []),
                    "periodos": periodos_de.get(p.id, []),
                }
                for p in programas
            ],
            "excepciones": [
                {
                    "fecha": x.fecha,
                    "rutina_id": x.rutina_id,
                    "created_at": x.created_at,
                    "updated_at": x.updated_at,
                }
                for x in excepciones
            ],
            "entrenamientos": [
                {
                    "rutina_id": s.rutina_id,
                    "fecha": s.fecha,
                    "cubre_fecha": s.cubre_fecha,
                    "notas": s.notas,
                    "terminada_en": s.terminada_en,
                    "created_at": s.created_at,
                    "updated_at": s.updated_at,
                    "series": series_de.get(s.id, []),
                }
                for s in sesiones
            ],
        }
    )


# --- Validar -----------------------------------------------------------------------


@dataclass
class Mapas:
    """Lo que `validar` resuelve y `cargar` necesita: a qué id de esta instalación
    corresponde cada predefinido del archivo y cada grupo por su nombre.
    """

    predefinidos: dict[int, int] = field(default_factory=dict)
    grupos: dict[str, int] = field(default_factory=dict)


def _repetidos(valores) -> list:
    return [valor for valor, veces in Counter(valores).items() if veces > 1]


def _dos_rutinas_a_la_vez(filas: list) -> tuple | None:
    """El primer par de filas del mismo día de un programa que valen a la vez, o `None`.

    Cada fila vale de `desde` (nulo, desde siempre) a `hasta` sin incluirlo (nulo, sigue
    vigente). Que una acabe el día en que empieza otra no es solape: es lo que deja
    cambiar la rutina de un día.
    """
    for i, una in enumerate(filas):
        for otra in filas[i + 1 :]:
            if (una.desde is None or otra.hasta is None or una.desde < otra.hasta) and (
                otra.desde is None or una.hasta is None or otra.desde < una.hasta
            ):
                return una, otra
    return None


def validar(db: Session, datos: ArchivoDeDatos) -> tuple[list[str], Mapas]:
    """Todo lo que impediría cargar el archivo tal cual, para decirlo de una vez y no
    tocar nada: ids repetidos, referencias a algo que no está en el archivo,
    predefinidos o grupos que no existen aquí y las restricciones de la base.

    No se valida a propósito lo que no rompe nada y podría venir de una copia legítima
    (periodos de uso de dos programas que se solapan), ni que la fecha de una sesión y el
    día que cuenta sean del mismo programa: la app lo deja así al activar otro programa con un adelanto
    pendiente. Sí las fechas que la app nunca crea: un periodo de programa, una
    sesión o algo oculto que empieza después de hoy, y un día que cuenta una sesión fuera de su
    plazo. Vienen de un dispositivo con la fecha mal puesta y rompen cosas más tarde
    (desactivar el programa, el estado de los días). Y cuatro estados que la app nunca
    guarda: un periodo de uso que empieza y acaba el mismo día, dos rutinas a la vez en un
    día del programa, un programa oculto y activo, y uno que se dejó de usar después de
    ocultarse. "Hoy" es el mayor entre hoy aquí y
    hoy en la zona de quien exportó, con el reloj de ahora y no con `exportado_en`, que
    lo escribió el mismo reloj que puede estar mal: así un archivo hecho pasada la
    medianoche en una zona más adelantada no da error.
    """
    errores: list[str] = []
    mapas = Mapas()

    # Ids repetidos.
    ids_de_ejercicio = [e.id for e in datos.ejercicios] + [p.id for p in datos.predefinidos]
    if _repetidos(ids_de_ejercicio):
        errores.append("Hay dos ejercicios con el mismo identificador.")
    # Dos ids con el mismo nombre serían el mismo ejercicio de aquí: dos alternativas de un
    # hueco chocarían en la base, o una alternativa sería su propio principal.
    for nombre in _repetidos(p.nombre for p in datos.predefinidos):
        errores.append(f"El ejercicio predefinido «{nombre}» está dos veces en el archivo.")
    if _repetidos(r.id for r in datos.rutinas):
        errores.append("Hay dos rutinas con el mismo identificador.")
    huecos = [(rutina, hueco) for rutina in datos.rutinas for hueco in rutina.slots]
    if _repetidos(hueco.id for _, hueco in huecos):
        errores.append("Hay dos ejercicios de una rutina con el mismo identificador.")

    # Predefinidos y grupos de esta instalación, por nombre.
    nombres = {p.nombre for p in datos.predefinidos}
    existentes: dict[str, int] = {}
    tipo_del_predefinido: dict[str, str] = {}
    for id_, nombre, tipo in db.execute(
        select(Ejercicio.id, Ejercicio.nombre, Ejercicio.tipo_registro)
        .where(
            Ejercicio.es_predefinido.is_(True),
            Ejercicio.nombre.in_(nombres),
        )
        .order_by(Ejercicio.id)
    ):
        # Si hubiera dos con el mismo nombre, el más antiguo.
        if nombre not in existentes:
            existentes[nombre] = id_
            tipo_del_predefinido[nombre] = tipo
    for predefinido in datos.predefinidos:
        if predefinido.nombre in existentes:
            mapas.predefinidos[predefinido.id] = existentes[predefinido.nombre]
        else:
            errores.append(
                f"El ejercicio predefinido «{predefinido.nombre}» no existe en esta versión"
                " de la app."
            )
    mapas.grupos = {
        nombre: id_ for id_, nombre in db.execute(select(GrupoMuscular.id, GrupoMuscular.nombre))
    }
    for ejercicio in datos.ejercicios:
        if ejercicio.grupo_muscular not in mapas.grupos:
            errores.append(
                f"El grupo muscular «{ejercicio.grupo_muscular}» del ejercicio"
                f" «{ejercicio.nombre}» no existe en esta versión de la app."
            )

    # Solo con los ejercicios que se han podido resolver: un predefinido que no existe aquí
    # ya dio su error, y buscar su tipo sería un `KeyError` y un 500 en vez de un 422.
    tipo_de = {e.id: e.tipo_registro for e in datos.ejercicios} | {
        p.id: tipo_del_predefinido[p.nombre]
        for p in datos.predefinidos
        if p.nombre in tipo_del_predefinido
    }
    nombre_de = {e.id: e.nombre for e in datos.ejercicios} | {
        p.id: p.nombre for p in datos.predefinidos
    }
    # Referencias dentro del archivo.
    ejercicios = set(ids_de_ejercicio)
    rutinas = {r.id: r for r in datos.rutinas}
    rutina_del_hueco = {hueco.id: rutina for rutina, hueco in huecos}
    for nota in datos.notas:
        if nota.ejercicio_id not in ejercicios:
            errores.append("Una nota es de un ejercicio que no está en el archivo.")
    for rutina, hueco in huecos:
        elegidos = [(hueco.ejercicio_principal_id, hueco)]
        elegidos += [(a.ejercicio_id, a) for a in hueco.alternativas]
        for ejercicio_id, objetivo in elegidos:
            if ejercicio_id not in ejercicios:
                errores.append(
                    f"La rutina «{rutina.nombre}» usa un ejercicio que no está en el archivo."
                )
            elif ejercicio_id in tipo_de:
                # El objetivo es de la familia del ejercicio (`app/medidas.py`).
                mal = validar_objetivo(
                    nombre_de[ejercicio_id], tipo_de[ejercicio_id], objetivo.model_dump()
                )
                if mal:
                    errores.append(
                        f"La rutina «{rutina.nombre}» tiene un objetivo mal puesto. {mal}"
                    )
    # UNIQUE(rutina_id, orden).
    for rutina in datos.rutinas:
        for orden in _repetidos(hueco.orden for hueco in rutina.slots):
            errores.append(
                f"La rutina «{rutina.nombre}» tiene dos ejercicios en la posición {orden}."
            )
    for programa in datos.programas:
        for dia in programa.dias:
            if dia.rutina_id not in rutinas:
                errores.append(
                    f"El programa «{programa.nombre}» usa una rutina que no está en el archivo."
                )
        # Una sola rutina a la vez en cada día de la semana: un error por día.
        for dia_semana in sorted({d.dia_semana for d in programa.dias}):
            filas = [d for d in programa.dias if d.dia_semana == dia_semana]
            choque = _dos_rutinas_a_la_vez(filas)
            if choque is None:
                continue
            dia = nombre_del_dia(dia_semana)
            # «los lunes», pero «los sábados».
            dias = f"{dia}s" if dia.endswith("o") else dia
            if sum(d.hasta is None for d in filas) > 1:
                errores.append(
                    f"El programa «{programa.nombre}» tiene dos rutinas a la vez los {dias}."
                )
                continue
            inicios = [d.desde for d in choque if d.desde is not None]
            desde_cuando = (
                f"desde el {fecha_en_texto(max(inicios))}" if inicios else "desde que se creó"
            )
            errores.append(
                f"El programa «{programa.nombre}» tiene dos rutinas a la vez los {dias}"
                f" {desde_cuando}, y la app nunca lo guarda así."
            )
    hoy_ = hoy()
    if datos.zona_horaria is not None:
        zona = zona_horaria(datos.zona_horaria)
        if zona is None:
            errores.append(
                f"La zona horaria del archivo («{datos.zona_horaria}») no la conoce esta"
                " versión de la app."
            )
        else:
            hoy_ = max(hoy_, hoy_en(zona))
    for programa in datos.programas:
        for periodo in programa.periodos:
            if periodo.desde > hoy_ or (periodo.hasta is not None and periodo.hasta > hoy_):
                cuando = "se empezó a usar" if periodo.desde > hoy_ else "se dejó de usar"
                fecha = periodo.desde if periodo.desde > hoy_ else periodo.hasta
                errores.append(
                    f"El programa «{programa.nombre}» {cuando} el {fecha_en_texto(fecha)}, un día"
                    " que todavía no ha llegado. Comprueba la fecha del teléfono o del ordenador"
                    " que hizo la copia."
                )
            if periodo.hasta == periodo.desde:
                errores.append(
                    f"El programa «{programa.nombre}» se empezó a usar y se dejó de usar el"
                    f" mismo día, el {fecha_en_texto(periodo.desde)}, y la app nunca lo guarda"
                    " así."
                )
    ocultos = (
        [(f"El ejercicio «{e.nombre}»", e.oculto_desde) for e in datos.ejercicios]
        + [(f"La rutina «{r.nombre}»", r.oculto_desde) for r in datos.rutinas]
        + [
            (
                f"El ejercicio «{nombre_de.get(h.ejercicio_principal_id, '')}» de la rutina"
                f" «{r.nombre}»",
                h.oculto_desde,
            )
            for r, h in huecos
        ]
        + [(f"El programa «{p.nombre}»", p.oculto_desde) for p in datos.programas]
    )
    for rutina in datos.rutinas:
        for tramo in rutina.periodos_ocultos:
            if tramo.hasta > hoy_:
                errores.append(
                    f"La rutina «{rutina.nombre}» se volvió a mostrar el"
                    f" {fecha_en_texto(tramo.hasta)}, un día que todavía no ha llegado."
                    " Comprueba la fecha del teléfono o del ordenador que hizo la copia."
                )
    for quien, desde in ocultos:
        if desde is not None and desde > hoy_:
            errores.append(
                f"{quien} se ocultó el {fecha_en_texto(desde)}, un día que todavía no ha"
                " llegado. Comprueba la fecha del teléfono o del ordenador que hizo la copia."
            )
    abiertos = [
        p.nombre for p in datos.programas for periodo in p.periodos if periodo.hasta is None
    ]
    if len(abiertos) > 1:
        errores.append("Hay más de un programa activo a la vez.")
    for programa in datos.programas:
        if programa.oculto_desde is None:
            continue
        for periodo in programa.periodos:
            if periodo.hasta is None:
                errores.append(
                    f"El programa «{programa.nombre}» está oculto y a la vez activo, y la app"
                    " nunca lo deja así."
                )
            # El mismo día sí: ocultar el programa activo lo deja de usar ese día.
            elif periodo.hasta > programa.oculto_desde:
                errores.append(
                    f"El programa «{programa.nombre}» se dejó de usar el"
                    f" {fecha_en_texto(periodo.hasta)}, después de ocultarse el"
                    f" {fecha_en_texto(programa.oculto_desde)}, y la app nunca lo guarda así."
                )
    for excepcion in datos.excepciones:
        if excepcion.rutina_id is not None and excepcion.rutina_id not in rutinas:
            errores.append(
                f"El {fecha_en_texto(excepcion.fecha)} tiene una rutina que no está en el archivo."
            )
    for fecha in _repetidos(x.fecha for x in datos.excepciones):
        errores.append(f"El {fecha_en_texto(fecha)} está planificado dos veces.")

    for sesion in datos.entrenamientos:
        rutina = rutinas.get(sesion.rutina_id)
        del_dia = fecha_en_texto(sesion.fecha)
        if rutina is None:
            errores.append(f"La sesión del {del_dia} es de una rutina que no está en el archivo.")
        if sesion.fecha > hoy_:
            errores.append(
                f"La sesión del {del_dia} es de un día que todavía no ha llegado."
                " Comprueba la fecha del teléfono o del ordenador que hizo la copia."
            )
        if sesion.cubre_fecha is not None:
            primero, ultimo = plazo(sesion.cubre_fecha)
            if not primero <= sesion.fecha <= ultimo:
                errores.append(
                    f"La sesión del {del_dia} cuenta como la del"
                    f" {fecha_en_texto(sesion.cubre_fecha)}, fuera de su plazo, que va del"
                    f" {fecha_en_texto(primero)} al {fecha_en_texto(ultimo)}."
                )
        for serie in sesion.series:
            if serie.ejercicio_id in tipo_de:
                # Las medidas que pide el tipo de su ejercicio (`app/medidas.py`).
                mal = validar_medidas(
                    nombre_de[serie.ejercicio_id], tipo_de[serie.ejercicio_id], serie.model_dump()
                )
                if mal:
                    errores.append(f"La sesión del {del_dia} tiene una serie mal apuntada. {mal}")
            if serie.ejercicio_id not in ejercicios:
                errores.append(
                    f"La sesión del {del_dia} tiene una serie de un ejercicio que no está"
                    " en el archivo."
                )
            # Toda serie va en un hueco de la rutina de su sesión.
            if rutina is not None and rutina_del_hueco.get(serie.slot_id) is not rutina:
                errores.append(
                    f"La sesión del {del_dia} tiene una serie fuera de los ejercicios de"
                    f" «{rutina.nombre}»."
                )
        # En una sesión, cada hueco se hace con un solo ejercicio.
        ejercicios_de_hueco: dict[int, dict[int, None]] = {}
        for serie in sesion.series:
            ejercicios_de_hueco.setdefault(serie.slot_id, {})[serie.ejercicio_id] = None
        for ids in ejercicios_de_hueco.values():
            if len(ids) > 1:
                partes = [f"de «{nombre_de.get(id_, id_)}»" for id_ in ids]
                cuales = ", ".join(partes[:-1]) + " y " + partes[-1]
                donde = f" de «{rutina.nombre}»" if rutina is not None else ""
                errores.append(
                    f"La sesión del {del_dia} tiene series {cuales} en el mismo ejercicio"
                    f"{donde}. En una sesión, cada uno se hace con un solo ejercicio."
                )
    for fecha in _repetidos(s.fecha for s in datos.entrenamientos):
        errores.append(f"Hay dos sesiones el {fecha_en_texto(fecha)}.")
    for fecha in _repetidos(s.cubre_fecha for s in datos.entrenamientos if s.cubre_fecha):
        errores.append(f"Hay dos sesiones que cuentan como la del {fecha_en_texto(fecha)}.")

    # Sin repetir un mismo error (una sesión con varias series malas).
    return list(dict.fromkeys(errores))[:MAXIMO_DE_ERRORES], mapas


# --- Resumir ------------------------------------------------------------------------


def resumir_archivo(datos: ArchivoDeDatos) -> ResumenDeDatos:
    con_series = [s for s in datos.entrenamientos if s.series]
    fechas = [s.fecha for s in con_series]
    return ResumenDeDatos(
        ejercicios=len(datos.ejercicios),
        notas=len(datos.notas),
        rutinas=len(datos.rutinas),
        programas=len(datos.programas),
        sesiones=len(con_series),
        series=sum(len(s.series) for s in datos.entrenamientos),
        primera_sesion=min(fechas, default=None),
        ultima_sesion=max(fechas, default=None),
    )


def resumir_actual(db: Session) -> ResumenDeDatos:
    def contar(modelo, *condiciones):
        return db.scalar(select(func.count()).select_from(modelo).where(*condiciones))

    sesiones, primera, ultima = db.execute(
        select(
            func.count(func.distinct(Entrenamiento.id)),
            func.min(Entrenamiento.fecha),
            func.max(Entrenamiento.fecha),
        ).join(Serie, Serie.entrenamiento_id == Entrenamiento.id)
    ).one()
    series = contar(Serie)
    return ResumenDeDatos(
        # Solo los propios: los predefinidos vienen con la app y no se pierden al importar.
        ejercicios=contar(Ejercicio, Ejercicio.es_predefinido.is_(False)),
        notas=contar(NotaEjercicio),
        rutinas=contar(Rutina),
        programas=contar(Programa),
        sesiones=sesiones,
        series=series,
        primera_sesion=primera,
        ultima_sesion=ultima,
    )


# --- Borrar e importar -------------------------------------------------------------


def borrar_todo(db: Session) -> None:
    """Borra todo lo que hay, menos los ejercicios predefinidos. La usan
    importar y `DELETE /datos`: un cambio aquí cambia los dos.

    Sentencias directas, en el orden que piden las FK: lo que es RESTRICT hacia algo se
    borra antes que ese algo (series → huecos, rutinas y ejercicios; huecos → rutinas
    y ejercicios). Lo que es CASCADE se va solo (días y periodos con su programa,
    series con su sesión, comodines con su hueco, tramos ocultos con su rutina).
    """
    db.execute(delete(ExcepcionDelPlan))
    db.execute(delete(Programa))
    db.execute(delete(Entrenamiento))
    # También las notas de predefinidos, que no se irían con ningún ejercicio.
    db.execute(delete(NotaEjercicio))
    db.execute(delete(RutinaSlot))
    db.execute(delete(Rutina))
    # ⚠️ Solo los propios: sin esta condición se borrarían también los predefinidos.
    db.execute(delete(Ejercicio).where(Ejercicio.es_predefinido.is_(False)))
    # Las sentencias directas no pasan por la sesión del ORM: lo que tuviera cargado
    # de esas filas ya no existe.
    db.expire_all()


def cargar(db: Session, datos: ArchivoDeDatos, mapas: Mapas) -> None:
    """Inserta el archivo, nivel a nivel y en su orden, con ids nuevos. Cada nivel hace
    `flush()` para tener los ids que necesita el siguiente. Las fechas de creación y
    de cambio se conservan: la copia es idéntica a lo exportado.
    """
    ejercicio_nuevo = dict(mapas.predefinidos)
    ejercicios = []
    for e in datos.ejercicios:
        nuevo = Ejercicio(
            nombre=e.nombre,
            grupo_muscular_id=mapas.grupos[e.grupo_muscular],
            descripcion=e.descripcion,
            tipo_registro=e.tipo_registro,
            es_predefinido=False,
            oculto_desde=e.oculto_desde,
            created_at=e.created_at,
            updated_at=e.updated_at,
        )
        ejercicios.append((e.id, nuevo))
    db.add_all(nuevo for _, nuevo in ejercicios)
    db.flush()
    ejercicio_nuevo.update({viejo: nuevo.id for viejo, nuevo in ejercicios})

    db.add_all(
        NotaEjercicio(
            ejercicio_id=ejercicio_nuevo[n.ejercicio_id],
            nota=n.nota,
            created_at=n.created_at,
            updated_at=n.updated_at,
        )
        for n in datos.notas
    )

    rutinas = [
        (
            r,
            Rutina(
                nombre=r.nombre,
                oculto_desde=r.oculto_desde,
                created_at=r.created_at,
                updated_at=r.updated_at,
            ),
        )
        for r in datos.rutinas
    ]
    db.add_all(nueva for _, nueva in rutinas)
    db.flush()
    rutina_nueva = {r.id: nueva.id for r, nueva in rutinas}
    db.add_all(
        RutinaPeriodoOculto(rutina_id=rutina_nueva[r.id], desde=t.desde, hasta=t.hasta)
        for r in datos.rutinas
        for t in r.periodos_ocultos
    )

    huecos = [
        (
            h,
            RutinaSlot(
                rutina_id=rutina_nueva[r.id],
                ejercicio_principal_id=ejercicio_nuevo[h.ejercicio_principal_id],
                orden=h.orden,
                **_objetivo(h),
                oculto_desde=h.oculto_desde,
                created_at=h.created_at,
                updated_at=h.updated_at,
            ),
        )
        for r, _ in rutinas
        for h in r.slots
    ]
    db.add_all(nuevo for _, nuevo in huecos)
    db.flush()
    hueco_nuevo = {h.id: nuevo.id for h, nuevo in huecos}
    db.add_all(
        SlotAlternativa(
            slot_id=hueco_nuevo[h.id],
            ejercicio_id=ejercicio_nuevo[a.ejercicio_id],
            **_objetivo(a),
        )
        for h, _ in huecos
        for a in h.alternativas
    )

    programas = [
        (
            p,
            Programa(
                nombre=p.nombre,
                oculto_desde=p.oculto_desde,
                created_at=p.created_at,
                updated_at=p.updated_at,
            ),
        )
        for p in datos.programas
    ]
    db.add_all(nuevo for _, nuevo in programas)
    db.flush()
    for p, nuevo in programas:
        db.add_all(
            ProgramaDia(
                programa_id=nuevo.id,
                dia_semana=d.dia_semana,
                rutina_id=rutina_nueva[d.rutina_id],
                desde=d.desde,
                hasta=d.hasta,
            )
            for d in p.dias
        )
        db.add_all(
            ProgramaPeriodo(programa_id=nuevo.id, desde=x.desde, hasta=x.hasta) for x in p.periodos
        )

    db.add_all(
        ExcepcionDelPlan(
            fecha=x.fecha,
            rutina_id=None if x.rutina_id is None else rutina_nueva[x.rutina_id],
            created_at=x.created_at,
            updated_at=x.updated_at,
        )
        for x in datos.excepciones
    )

    sesiones = [
        (
            s,
            Entrenamiento(
                rutina_id=rutina_nueva[s.rutina_id],
                fecha=s.fecha,
                cubre_fecha=s.cubre_fecha,
                notas=s.notas,
                terminada_en=s.terminada_en,
                created_at=s.created_at,
                updated_at=s.updated_at,
            ),
        )
        for s in datos.entrenamientos
    ]
    db.add_all(nueva for _, nueva in sesiones)
    db.flush()
    db.add_all(
        Serie(
            entrenamiento_id=nueva.id,
            slot_id=hueco_nuevo[x.slot_id],
            ejercicio_id=ejercicio_nuevo[x.ejercicio_id],
            numero_serie=x.numero_serie,
            peso=x.peso,
            repeticiones=x.repeticiones,
            duracion_s=x.duracion_s,
            distancia_m=x.distancia_m,
            peso_corporal=x.peso_corporal,
            variante=x.variante,
            created_at=x.created_at,
            updated_at=x.updated_at,
        )
        for s, nueva in sesiones
        for x in s.series
    )
    db.flush()
