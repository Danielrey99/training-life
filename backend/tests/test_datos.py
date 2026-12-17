"""Tests de exportar, importar y borrar todos los datos (`/datos`).

Importar **sustituye todo** por lo del archivo, así que lo que más importa es que la
copia sea idéntica (nada se pierde por el camino, ni una fecha de creación, ni el
orden de los comodines), que un archivo malo no toque nada y que nada de esto
alcance a los ejercicios predefinidos, que vienen con la app y no son datos de nadie.
"""

import copy
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app.database import Base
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
from app.schemas import (
    AlternativaDeHueco,
    ArchivoDeDatos,
    DiaDeArchivo,
    EjercicioDeArchivo,
    EntrenamientoDeArchivo,
    ExcepcionDeArchivo,
    NotaDeArchivo,
    PeriodoDeArchivo,
    PeriodoOcultoDeArchivo,
    ProgramaDeArchivo,
    RutinaDeArchivo,
    SerieDeArchivo,
    SlotDeArchivo,
)
from tests.ayudas import (
    borrar_sesion,
    consultas_de,
    crear_ejercicio,
    crear_programa,
    dias_cambiados,
    en_texto,
    entrenar,
    intercambio_que_se_ofrece,
    lista_de_predefinidos,
    objetivo,
    planificar,
    serie_en,
    sesiones_en_curso,
)
from tests.semana import hecha

HOY = date(2026, 9, 16)

NO_ES_UNA_COPIA = "Este archivo no es una copia de los datos de Training Life."
MAS_NUEVA = "Este archivo es de una versión más nueva de la app. Actualízala para cargarlo."
ANTERIOR = "Este archivo es de una versión anterior de la app y ya no se puede cargar."
DANADO = "El archivo está dañado."
_AHORA = "2026-09-16T10:00:00+00:00"
MARCA = {"created_at": _AHORA, "updated_at": _AHORA}
# Lo mínimo que es un archivo: sin ninguna lista, todas valen vacías.
VACIO = {"formato": "training-life", "version": 3, "exportado_en": _AHORA}
NO_SE_CAMBIA_NADA = "No se puede cargar el archivo, así que no se ha cambiado nada."
# Lo que dicen `GET /datos/resumen` y la comprobación de importar sin datos.
CERO = {
    "ejercicios": 0,
    "notas": 0,
    "rutinas": 0,
    "programas": 0,
    "sesiones": 0,
    "series": 0,
    "primera_sesion": None,
    "ultima_sesion": None,
}


def instante(texto: str) -> datetime:
    return datetime.fromisoformat(texto)


# --- El escenario ------------------------------------------------------------


def _predefinidos(sesion_bd, cuantos: int) -> list[tuple[int, str]]:
    """Predefinidos sembrados (id, nombre), sin la sentadilla de la fixture."""
    return [
        tuple(fila)
        for fila in sesion_bd.execute(
            select(Ejercicio.id, Ejercicio.nombre)
            .where(
                Ejercicio.es_predefinido.is_(True),
                Ejercicio.nombre != "Sentadilla con barra",
            )
            .order_by(Ejercicio.id)
            .limit(cuantos)
        )
    ]


def montar_datos(sesion_bd, sentadilla_id, sesiones_extra=0) -> dict:
    """Todo lo que pueden tener los datos, directamente en la base y con cada campo
    opcional relleno en algún sitio (si no, una ida y vuelta que perdiera ese campo
    pasaría igual): ejercicios propios (uno oculto), notas (una de un predefinido que
    no se usa en nada más), una rutina visible con un hueco oculto y comodines en un
    orden que no es el de sus ids y un tramo ya cerrado en que estuvo oculta, una
    rutina oculta, un programa activo con un periodo cerrado y un día cambiado de
    rutina (fila cerrada), otro programa oculto, excepciones (una de descanso),
    sesiones terminadas, una cancelada y la de hoy en curso. Las marcas de tiempo llevan
    microsegundos para ver que se conservan.

    Los predefinidos: la sentadilla es principal; `comodin` solo comodín; `de_nota`
    solo tiene una nota; `de_serie` solo aparece en una serie (un comodín que se
    quitó) y `sin_usar` no lo usa nada.

    En una sesión, cada hueco se hace con un solo ejercicio (si no, importar su
    propio archivo daría 422): el press, el remo (comodín) y `de_serie` van cada uno
    en un hueco o una sesión distintos.

    Todo es de peso y repeticiones y sin peso corporal, y cada comodín tiene el
    objetivo de su principal: lo que solo existe con los tipos de ejercicio (otros
    tipos, el peso corporal, un objetivo distinto por alternativa) está en
    `montar_datos_por_tipo`, que se monta encima.
    """
    (comodin, de_nota, de_serie, sin_usar) = _predefinidos(sesion_bd, 4)
    grupo_id, grupo = sesion_bd.execute(
        select(GrupoMuscular.id, GrupoMuscular.nombre).order_by(GrupoMuscular.id)
    ).first()

    def ejercicio(nombre, **campos):
        fila = Ejercicio(
            nombre=nombre,
            grupo_muscular_id=grupo_id,
            created_at=instante("2026-08-01T09:15:00.123456+00:00"),
            updated_at=instante("2026-08-02T10:20:30.654321+00:00"),
            **campos,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        return fila.id

    press = ejercicio("Press inclinado con mancuernas", descripcion="Banco a 30 grados")
    remo = ejercicio("Remo en máquina vieja", oculto_desde=date(2026, 8, 20))

    sesion_bd.add_all(
        [
            NotaEjercicio(
                ejercicio_id=press,
                nota="El banco del fondo cojea",
                created_at=instante("2026-08-03T08:00:00.000001+00:00"),
                updated_at=instante("2026-08-04T08:00:00.000002+00:00"),
            ),
            NotaEjercicio(
                ejercicio_id=de_nota[0],
                nota="Asiento en el 4",
                created_at=instante("2026-08-05T08:00:00+00:00"),
                updated_at=instante("2026-08-05T08:00:00+00:00"),
            ),
        ]
    )

    def rutina(nombre, **campos):
        fila = Rutina(
            nombre=nombre,
            created_at=instante("2026-08-06T07:00:00.111111+00:00"),
            updated_at=instante("2026-08-07T07:00:00.222222+00:00"),
            **campos,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        return fila.id

    push = rutina("Push")
    pull = rutina("Pull", oculto_desde=date(2026, 9, 14))
    # Push estuvo oculta del lunes 3 al martes 4 de agosto (se mostró el 5): ese lunes
    # le tocaba con PPL y es descanso. Si la ida y vuelta perdiera el tramo, el
    # seguimiento de `lo_que_se_ve` lo daría por «sin hacer».
    sesion_bd.add(
        RutinaPeriodoOculto(rutina_id=push, desde=date(2026, 8, 3), hasta=date(2026, 8, 5))
    )

    def hueco(rutina_id, principal, orden, **campos):
        fila = RutinaSlot(
            rutina_id=rutina_id,
            ejercicio_principal_id=principal,
            orden=orden,
            series_objetivo=4,
            reps_min=6,
            reps_max=10,
            created_at=instante("2026-08-08T06:00:00.333333+00:00"),
            updated_at=instante("2026-08-09T06:00:00.444444+00:00"),
            **campos,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        return fila.id

    h1 = hueco(push, press, 1)
    h2 = hueco(push, sentadilla_id, 2)
    h3 = hueco(push, remo, 3, oculto_desde=date(2026, 9, 1))
    h4 = hueco(pull, press, 1)
    # El remo (id alto, propio) antes que el predefinido (id bajo): el orden de los
    # comodines es el de sus filas, no el de los ids de sus ejercicios. Con el mismo
    # objetivo que su principal (uno distinto, en `montar_datos_por_tipo`).
    objetivo_del_principal = {"series_objetivo": 4, "reps_min": 6, "reps_max": 10}
    sesion_bd.add(SlotAlternativa(slot_id=h1, ejercicio_id=remo, **objetivo_del_principal))
    sesion_bd.flush()
    sesion_bd.add(SlotAlternativa(slot_id=h1, ejercicio_id=comodin[0], **objetivo_del_principal))
    sesion_bd.flush()

    ppl = Programa(
        nombre="PPL",
        created_at=instante("2026-07-30T12:00:00.5+00:00"),
        updated_at=instante("2026-09-07T12:00:00.5+00:00"),
    )
    viejo = Programa(
        nombre="Viejo",
        oculto_desde=date(2026, 9, 1),
        created_at=instante("2026-07-01T12:00:00+00:00"),
        updated_at=instante("2026-09-01T12:00:00+00:00"),
    )
    sesion_bd.add_all([ppl, viejo])
    sesion_bd.flush()
    sesion_bd.add_all(
        [
            ProgramaDia(programa_id=ppl.id, dia_semana=1, rutina_id=push),
            ProgramaDia(programa_id=ppl.id, dia_semana=3, rutina_id=pull, hasta=date(2026, 9, 7)),
            ProgramaDia(programa_id=ppl.id, dia_semana=3, rutina_id=push, desde=date(2026, 9, 7)),
            ProgramaDia(programa_id=viejo.id, dia_semana=5, rutina_id=pull),
        ]
    )
    sesion_bd.flush()
    sesion_bd.add_all(
        [
            ProgramaPeriodo(
                programa_id=ppl.id,
                desde=date(2026, 8, 1),
                hasta=date(2026, 8, 15),
            ),
            ProgramaPeriodo(programa_id=ppl.id, desde=date(2026, 8, 31)),
            ProgramaPeriodo(
                programa_id=viejo.id,
                desde=date(2026, 8, 15),
                hasta=date(2026, 8, 31),
            ),
        ]
    )
    sesion_bd.flush()
    sesion_bd.add_all(
        [
            ExcepcionDelPlan(
                fecha=date(2026, 9, 12),
                rutina_id=push,
                created_at=instante("2026-09-10T20:00:00.777777+00:00"),
                updated_at=instante("2026-09-11T20:00:00.888888+00:00"),
            ),
            ExcepcionDelPlan(
                fecha=date(2026, 9, 13),
                rutina_id=None,
                created_at=instante("2026-09-10T20:00:00+00:00"),
                updated_at=instante("2026-09-10T20:00:00+00:00"),
            ),
        ]
    )
    sesion_bd.flush()

    def sesion(fecha, rutina_id, series=(), **campos):
        fila = Entrenamiento(
            rutina_id=rutina_id,
            fecha=fecha,
            created_at=datetime(fecha.year, fecha.month, fecha.day, 16, 0, 0, 1, timezone.utc),
            updated_at=datetime(fecha.year, fecha.month, fecha.day, 18, 0, 0, 2, timezone.utc),
            **campos,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        for slot_id, ejercicio_id, numero, peso, reps, *resto in series:
            sesion_bd.add(
                Serie(
                    entrenamiento_id=fila.id,
                    slot_id=slot_id,
                    ejercicio_id=ejercicio_id,
                    numero_serie=numero,
                    peso=Decimal(peso),
                    repeticiones=reps,
                    created_at=instante("2026-09-07T17:01:02.030405+00:00"),
                    updated_at=instante("2026-09-07T17:05:06.070809+00:00"),
                    **(resto[0] if resto else {}),
                )
            )
            sesion_bd.flush()
        return fila.id

    terminada = instante("2026-09-07T18:30:12.345678+00:00")
    sesion(
        date(2026, 9, 7),
        push,
        [
            (h1, press, 1, "60", 8, {"variante": "agarre cerrado"}),
            (h2, sentadilla_id, 1, "100", 5),
            # Un comodín que se quitó, en el hueco del remo (el oculto).
            (h3, de_serie[0], 1, "40", 12),
        ],
        cubre_fecha=date(2026, 9, 7),
        notas="Buen día",
        terminada_en=terminada,
    )
    sesion(
        date(2026, 9, 9),
        push,
        # La sentadilla, la primera: los archivos malos de abajo estropean esa serie.
        [(h2, sentadilla_id, 1, "102.5", 5), (h1, remo, 1, "50", 10)],
        cubre_fecha=date(2026, 9, 9),
        terminada_en=terminada,
    )
    # Cancelada: terminó sin series.
    sesion(date(2026, 9, 10), pull, terminada_en=terminada)
    sesion(date(2026, 9, 11), pull, [(h4, press, 1, "62.5", 6)], terminada_en=terminada)
    for extra in range(sesiones_extra):
        sesion(date(2026, 6, 1 + extra), push, [(h2, sentadilla_id, 1, "90", 5)])
    # La de hoy, en curso.
    sesion(HOY, push, [(h1, press, 1, "62", 8)], cubre_fecha=HOY)
    sesion_bd.commit()

    return {
        "push": push,
        "pull": pull,
        "press": press,
        "remo": remo,
        "huecos": (h1, h2, h3, h4),
        "grupo": grupo,
        "comodin": comodin,
        "de_nota": de_nota,
        "de_serie": de_serie,
        "sin_usar": sin_usar,
        "ppl": ppl.id,
        "viejo": viejo.id,
    }


def montar_datos_por_tipo(sesion_bd, sentadilla_id) -> dict:
    """Lo que solo existe con los tipos de ejercicio, para montar encima de
    `montar_datos` (o solo): un ejercicio propio de cada tipo y una rutina «Core» con
    un hueco de cada uno, más uno de la sentadilla (predefinido, de peso y
    repeticiones). El de la plancha, con su objetivo en segundos y las dominadas de
    alternativa (otra familia, con objetivo de repeticiones); el del remo, con la
    plancha de alternativa y un objetivo en segundos distinto del de su hueco. Dos
    sesiones (el 2 y el 3 de septiembre, días que `montar_datos` no usa) con dominadas
    con ayuda y con peso corporal, con lastre y sin carga, una plancha sin peso y otra
    con peso, y la sentadilla. Y un ejercicio de cardio con su hueco (objetivo en
    segundos), con dos series el día 3: una con distancia y otra sin ella.
    """
    grupo_id = sesion_bd.scalar(select(GrupoMuscular.id).order_by(GrupoMuscular.id))
    marca = {
        "created_at": instante("2026-08-20T09:00:00.000123+00:00"),
        "updated_at": instante("2026-08-21T09:00:00.000456+00:00"),
    }

    def ejercicio(nombre, tipo):
        fila = Ejercicio(nombre=nombre, grupo_muscular_id=grupo_id, tipo_registro=tipo, **marca)
        sesion_bd.add(fila)
        sesion_bd.flush()
        return fila.id

    dominadas = ejercicio("Dominadas lastradas", "corporal")
    plancha = ejercicio("Plancha con disco", "tiempo")
    remo = ejercicio("Remo con barra", "peso_reps")
    cinta = ejercicio("Cinta con inclinación", "cardio")
    core = Rutina(nombre="Core", **marca)
    sesion_bd.add(core)
    sesion_bd.flush()
    en_reps = {"series_objetivo": 3, "reps_min": 6, "reps_max": 10}
    en_segundos = {"series_objetivo": 3, "duracion_min_s": 30, "duracion_max_s": 60}
    huecos = {}
    for orden, principal in enumerate((dominadas, plancha, remo, sentadilla_id, cinta), start=1):
        fila = RutinaSlot(
            rutina_id=core.id,
            ejercicio_principal_id=principal,
            orden=orden,
            **(en_segundos if principal in (plancha, cinta) else en_reps),
            **marca,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        huecos[principal] = fila.id
    sesion_bd.add_all(
        [
            SlotAlternativa(
                slot_id=huecos[plancha],
                ejercicio_id=dominadas,
                series_objetivo=2,
                reps_min=5,
                reps_max=8,
            ),
            SlotAlternativa(
                slot_id=huecos[remo],
                ejercicio_id=plancha,
                series_objetivo=4,
                duracion_min_s=20,
                duracion_max_s=40,
            ),
        ]
    )
    sesion_bd.flush()

    def sesion(dia, *series):
        fila = Entrenamiento(
            rutina_id=core.id,
            fecha=date(2026, 9, dia),
            terminada_en=instante(f"2026-09-0{dia}T19:00:00+00:00"),
            **marca,
        )
        sesion_bd.add(fila)
        sesion_bd.flush()
        for numero, (ejercicio_id, medidas) in enumerate(series, start=1):
            sesion_bd.add(
                Serie(
                    entrenamiento_id=fila.id,
                    slot_id=huecos[ejercicio_id],
                    ejercicio_id=ejercicio_id,
                    numero_serie=numero,
                    **medidas,
                    **marca,
                )
            )
            sesion_bd.flush()

    sesion(
        2,
        (
            dominadas,
            {"peso": Decimal("-20"), "repeticiones": 8, "peso_corporal": Decimal("78.5")},
        ),
        (dominadas, {"peso": Decimal("10"), "repeticiones": 6}),
        (plancha, {"duracion_s": 45}),
        (sentadilla_id, {"peso": Decimal("80"), "repeticiones": 5}),
    )
    sesion(
        3,
        (dominadas, {"peso": Decimal("0"), "repeticiones": 12, "peso_corporal": Decimal("79")}),
        (plancha, {"duracion_s": 90, "peso": Decimal("10")}),
        (remo, {"peso": Decimal("70"), "repeticiones": 8}),
        (cinta, {"duracion_s": 1800, "distancia_m": 5200}),
        (cinta, {"duracion_s": 600}),
    )
    sesion_bd.commit()
    return {"core": core.id, "dominadas": dominadas, "plancha": plancha, "remo_con_barra": remo}


def exportado(cliente) -> dict:
    respuesta = cliente.get("/datos/exportar")
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def sin_marca(archivo: dict) -> dict:
    """El archivo sin `exportado_en`, que cambia en cada exportación."""
    return {clave: valor for clave, valor in archivo.items() if clave != "exportado_en"}


def importar(cliente, archivo, **params):
    return cliente.post("/datos/importar", json=archivo, params=params)


def _foto(sesion_bd) -> dict:
    """Cada fila de las 12 tablas de datos, enteras y con todas sus columnas. De los
    ejercicios, solo los propios: los predefinidos no son datos de nadie.
    """
    sesion_bd.expire_all()

    def todo(modelo, *condiciones):
        consulta = select(*modelo.__table__.columns).where(*condiciones).order_by(modelo.id)
        return [tuple(fila) for fila in sesion_bd.execute(consulta)]

    return {
        "ejercicios": todo(Ejercicio, Ejercicio.es_predefinido.is_(False)),
        "notas": todo(NotaEjercicio),
        "rutinas": todo(Rutina),
        "tramos_ocultos": todo(RutinaPeriodoOculto),
        "huecos": todo(RutinaSlot),
        "comodines": todo(SlotAlternativa),
        "programas": todo(Programa),
        "dias": todo(ProgramaDia),
        "periodos": todo(ProgramaPeriodo),
        "excepciones": todo(ExcepcionDelPlan),
        "sesiones": todo(Entrenamiento),
        "series": todo(Serie),
    }


def _nada(sesion_bd) -> bool:
    return all(filas == [] for filas in _foto(sesion_bd).values())


# --- Comparar sin los ids ----------------------------------------------------
#
# Importar asigna ids nuevos, así que dos exportaciones (o dos respuestas del plan)
# solo se comparan cambiando cada id por su orden de aparición, por separado para
# cada clase de cosa: así dos copias son iguales si y solo si enlazan lo mismo con
# lo mismo.

ESPACIO_DE_CLAVE = {
    "ejercicio_id": "ejercicio",
    "ejercicio_principal_id": "ejercicio",
    "rutina_id": "rutina",
    "slot_id": "hueco",
}
ESPACIO_DEL_ID = {
    "ejercicios": "ejercicio",
    "predefinidos": "ejercicio",
    "ejercicio": "ejercicio",
    "ejercicio_principal": "ejercicio",
    "rutinas": "rutina",
    "rutina": "rutina",
    "slots": "hueco",
}


def sin_ids(datos):
    vistos: dict[tuple[str, int], int] = {}

    def renumerar(espacio, valor):
        if not isinstance(valor, int) or isinstance(valor, bool):
            return valor
        return vistos.setdefault((espacio, valor), len(vistos))

    def recorrer(valor, padre):
        if isinstance(valor, list):
            return [recorrer(elemento, padre) for elemento in valor]
        if not isinstance(valor, dict):
            return valor
        resultado = {}
        for clave, dentro in valor.items():
            if clave == "exportado_en":
                continue
            if clave == "id":
                resultado[clave] = renumerar(ESPACIO_DEL_ID.get(padre, padre), dentro)
            elif clave.endswith("_id") or clave.endswith("_ids"):
                espacio = ESPACIO_DE_CLAVE.get(clave, clave.removesuffix("s").removesuffix("_id"))
                if isinstance(dentro, list):
                    resultado[clave] = [renumerar(espacio, x) for x in dentro]
                else:
                    resultado[clave] = renumerar(espacio, dentro)
            else:
                resultado[clave] = recorrer(dentro, clave)
        return resultado

    return recorrer(datos, None)


def lo_que_se_ve(cliente) -> dict:
    """Lo que enseñan las pantallas que dependen de todo a la vez: el seguimiento del
    plan (qué toca cada día y qué se hizo), la pantalla de hoy y el resumen del mes.
    """
    rango = {"desde": "2026-07-27", "hasta": "2026-09-27"}
    respuestas = {
        "seguimiento": cliente.get("/plan/seguimiento", params=rango),
        "resumen": cliente.get("/resumen", params={"mes": "2026-09"}),
        "hoy": cliente.get("/plan/hoy"),
        "rutinas": cliente.get("/rutinas"),
        "rutinas_ocultas": cliente.get("/rutinas", params={"ocultas": True}),
        "programas": cliente.get("/programas"),
        "programas_ocultos": cliente.get("/programas", params={"ocultos": True}),
    }
    for nombre, respuesta in respuestas.items():
        assert respuesta.status_code == 200, (nombre, respuesta.text)
    return sin_ids({nombre: respuesta.json() for nombre, respuesta in respuestas.items()})


@pytest.fixture
def datos(sesion_bd, hoy_es, ejercicio_predefinido_id) -> dict:
    hoy_es(HOY)
    return montar_datos(sesion_bd, ejercicio_predefinido_id)


@pytest.fixture
def datos_por_tipo(sesion_bd, datos, ejercicio_predefinido_id) -> dict:
    """Todo: el escenario de siempre y, encima, el de los tipos de ejercicio."""
    return {**datos, **montar_datos_por_tipo(sesion_bd, ejercicio_predefinido_id)}


# --- 1. Exportar sin datos -------------------------------------------------------


def test_exportar_sin_datos_da_el_formato_con_las_listas_vacias(cliente, hoy_es):
    hoy_es(HOY)

    respuesta = cliente.get("/datos/exportar")

    assert respuesta.status_code == 200
    archivo = respuesta.json()
    assert sin_marca(archivo) == {
        "formato": "training-life",
        "version": 3,
        "zona_horaria": "Europe/Madrid",
        "predefinidos": [],
        "ejercicios": [],
        "notas": [],
        "rutinas": [],
        "programas": [],
        "excepciones": [],
        "entrenamientos": [],
    }
    # Con zona: sin ella, al importar se rechazaría su propio archivo.
    assert instante(archivo["exportado_en"]).tzinfo is not None
    assert respuesta.headers["content-disposition"] == (
        'attachment; filename="training-life-2026-09-16.json"'
    )


def test_el_nombre_del_archivo_lleva_el_dia_de_madrid_y_no_el_de_utc(cliente, hoy_es):
    """A las 00:30 del 17 en Madrid son las 22:30 del 16 en UTC."""
    hoy_es(date(2026, 9, 17), time(0, 30))

    respuesta = cliente.get("/datos/exportar")

    assert respuesta.headers["content-disposition"] == (
        'attachment; filename="training-life-2026-09-17.json"'
    )


# --- 2. Exportar con datos ---------------------------------------------------


def test_se_exporta_lo_oculto_y_lo_cerrado_pero_no_lo_cancelado(cliente, datos):
    archivo = exportado(cliente)

    ejercicios = {e["nombre"]: e for e in archivo["ejercicios"]}
    assert ejercicios["Remo en máquina vieja"]["oculto_desde"] == "2026-08-20"
    assert ejercicios["Press inclinado con mancuernas"]["descripcion"] == "Banco a 30 grados"
    assert ejercicios["Press inclinado con mancuernas"]["grupo_muscular"] == datos["grupo"]

    rutinas = {r["nombre"]: r for r in archivo["rutinas"]}
    assert rutinas["Pull"]["oculto_desde"] == "2026-09-14"
    # Los tramos ya cerrados en que estuvo oculta, dentro de su rutina.
    assert rutinas["Push"]["periodos_ocultos"] == [{"desde": "2026-08-03", "hasta": "2026-08-05"}]
    assert rutinas["Pull"]["periodos_ocultos"] == []
    assert [h["oculto_desde"] for h in rutinas["Push"]["slots"]] == [None, None, "2026-09-01"]

    programas = {p["nombre"]: p for p in archivo["programas"]}
    assert programas["Viejo"]["oculto_desde"] == "2026-09-01"
    assert programas["PPL"]["periodos"] == [
        {"desde": "2026-08-01", "hasta": "2026-08-15"},
        {"desde": "2026-08-31", "hasta": None},
    ]
    assert {"dia_semana": 3, "rutina_id": datos["pull"], "desde": None, "hasta": "2026-09-07"} in (
        programas["PPL"]["dias"]
    )

    assert [x["rutina_id"] for x in archivo["excepciones"]] == [datos["push"], None]

    sesiones = {s["fecha"]: s for s in archivo["entrenamientos"]}
    # La del 10 (terminada sin series) está en la base y no viaja en el archivo.
    assert "2026-09-10" not in sesiones
    assert instante(sesiones["2026-09-07"]["terminada_en"]) == instante(
        "2026-09-07T18:30:12.345678+00:00"
    )
    assert sesiones[HOY.isoformat()]["terminada_en"] is None
    assert len(archivo["entrenamientos"]) == 4


def test_el_archivo_no_lleva_las_canceladas_pero_si_la_vacia_en_curso_de_hoy(
    cliente, hoy_es, grupo_muscular_id
):
    """Una sesión sin series que ya no está en curso no viaja en el archivo (la de un
    día pasado, abierta o terminada); la de hoy, vacía y en curso, sí: se acaba de
    empezar. La que tiene series, siempre.
    """
    hoy_es(HOY)
    ejercicio_id = crear_ejercicio(cliente, grupo_muscular_id)
    rutina_id = cliente.post("/rutinas", json={"nombre": "Push"}).json()["id"]

    def empezar(fecha):
        respuesta = entrenar(cliente, fecha, rutina_id)
        assert respuesta.status_code == 201, respuesta.text
        return respuesta.json()["id"]

    empezar(HOY - timedelta(days=1))
    terminada = empezar(HOY - timedelta(days=2))
    assert cliente.post(f"/entrenamientos/{terminada}/terminar").status_code == 200
    con_series = empezar(HOY - timedelta(days=3))
    assert serie_en(cliente, con_series, ejercicio_id).status_code == 201
    empezar(HOY)

    fechas = [s["fecha"] for s in exportado(cliente)["entrenamientos"]]

    assert fechas == [(HOY - timedelta(days=3)).isoformat(), HOY.isoformat()]


def test_las_marcas_de_tiempo_se_exportan_exactas_y_con_zona(cliente, datos):
    archivo = exportado(cliente)

    sesion = next(s for s in archivo["entrenamientos"] if s["fecha"] == "2026-09-07")
    assert instante(sesion["terminada_en"]) == instante("2026-09-07T18:30:12.345678+00:00")
    assert instante(sesion["created_at"]) == datetime(2026, 9, 7, 16, 0, 0, 1, timezone.utc)
    serie = sesion["series"][0]
    assert instante(serie["created_at"]) == instante("2026-09-07T17:01:02.030405+00:00")
    assert instante(serie["updated_at"]) == instante("2026-09-07T17:05:06.070809+00:00")
    nota = archivo["notas"][0]
    assert instante(nota["updated_at"]) == instante("2026-08-04T08:00:00.000002+00:00")
    for marca in (sesion["terminada_en"], serie["created_at"], nota["created_at"]):
        assert instante(marca).tzinfo is not None


def test_se_exportan_solo_los_predefinidos_que_usa_algo(cliente, datos, ejercicio_predefinido_id):
    """Principal, comodín, solo una serie y solo una nota cuentan; uno que no usa
    nada no se exporta (viene con la app). De cada uno van su id y su nombre, nada más:
    su tipo y su grupo son los de la instalación que importa.
    """
    archivo = exportado(cliente)

    esperados = sorted(
        [
            (ejercicio_predefinido_id, "Sentadilla con barra"),
            datos["comodin"],
            datos["de_nota"],
            datos["de_serie"],
        ]
    )
    assert archivo["predefinidos"] == [{"id": id_, "nombre": n} for id_, n in esperados]
    assert datos["sin_usar"][0] not in {p["id"] for p in archivo["predefinidos"]}


def test_cada_lista_va_por_id_tambien_dentro_de_cada_padre(cliente, datos):
    archivo = exportado(cliente)

    for lista in ("predefinidos", "ejercicios", "rutinas"):
        ids = [x["id"] for x in archivo[lista]]
        assert ids == sorted(ids), lista
    huecos = [h["id"] for r in archivo["rutinas"] for h in r["slots"]]
    assert huecos == sorted(huecos)
    push = next(r for r in archivo["rutinas"] if r["nombre"] == "Push")
    # Los comodines, en el orden de sus filas: el remo se añadió antes.
    assert [a["ejercicio_id"] for a in push["slots"][0]["alternativas"]] == [
        datos["remo"],
        datos["comodin"][0],
    ]


def test_exportar_hace_las_mismas_consultas_con_poco_que_con_mucho(
    cliente, sesion_bd, hoy_es, ejercicio_predefinido_id
):
    hoy_es(HOY)
    montar_datos(sesion_bd, ejercicio_predefinido_id)
    con_poco = consultas_de(lambda: cliente.get("/datos/exportar"))

    # Se vacía y se monta el mismo escenario con diez sesiones más.
    assert importar(cliente, VACIO).status_code == 200
    montar_datos(sesion_bd, ejercicio_predefinido_id, sesiones_extra=10)
    con_mucho = consultas_de(lambda: cliente.get("/datos/exportar"))

    assert con_mucho == con_poco


# --- 3. Ida y vuelta ---------------------------------------------------------


def test_el_escenario_rellena_cada_campo_del_formato(cliente, datos_por_tipo):
    """Si un campo saliera siempre nulo o vacío, la ida y vuelta no vería que se
    pierde. Esto obliga a que el escenario (con los tipos) lo rellene en algún sitio.
    """
    archivo = exportado(cliente)
    rellenos: dict[str, bool] = {}

    def mirar(valor, ruta):
        if isinstance(valor, dict):
            for clave, dentro in valor.items():
                mirar(dentro, f"{ruta}.{clave}")
        elif isinstance(valor, list):
            rellenos.setdefault(ruta, False)
            if valor:
                rellenos[ruta] = True
            for dentro in valor:
                mirar(dentro, ruta)
        else:
            rellenos[ruta] = rellenos.get(ruta, False) or valor is not None

    mirar(archivo, "")

    assert [ruta for ruta, relleno in rellenos.items() if not relleno] == []


def test_exportar_escribe_la_version_3_con_el_tipo_y_las_medidas_de_cada_serie(
    cliente, datos_por_tipo
):
    archivo = exportado(cliente)

    assert archivo["version"] == 3
    tipos = {e["nombre"]: e["tipo_registro"] for e in archivo["ejercicios"]}
    assert tipos == {
        "Press inclinado con mancuernas": "peso_reps",
        "Remo en máquina vieja": "peso_reps",
        "Dominadas lastradas": "corporal",
        "Plancha con disco": "tiempo",
        "Remo con barra": "peso_reps",
        "Cinta con inclinación": "cardio",
    }
    medidas = [
        (s["peso"], s["repeticiones"], s["duracion_s"], s["peso_corporal"])
        for s in _sesion(archivo, "2026-09-02")["series"]
    ]
    assert medidas == [
        ("-20.00", 8, None, "78.50"),
        ("10.00", 6, None, None),
        (None, None, 45, None),
        ("80.00", 5, None, None),
    ]


def test_exportar_importar_y_exportar_da_el_mismo_archivo(cliente, sesion_bd, datos_por_tipo):
    """Con todo lo que pueden tener los datos (también los tipos y las medidas), el
    segundo archivo es igual que el primero salvo los ids. Como se lee de la base, eso
    ya dice que se guardaron igual el orden de los comodines, las marcas de tiempo, la
    distancia o la sesión de hoy sin terminar. Las series se miran además columna a
    columna en la base.
    """
    antes = exportado(cliente)

    respuesta = importar(cliente, antes)

    assert respuesta.status_code == 200, respuesta.text
    despues = exportado(cliente)
    assert sin_ids(despues) == sin_ids(antes)
    # Los ids sí cambian: si no, la comparación de arriba no probaría nada.
    assert {r["id"] for r in despues["rutinas"]}.isdisjoint({r["id"] for r in antes["rutinas"]})
    sesion_bd.expire_all()
    series = sesion_bd.execute(
        select(Ejercicio.nombre, Ejercicio.tipo_registro, Serie.peso, Serie.repeticiones)
        .add_columns(Serie.duracion_s, Serie.peso_corporal)
        .join(Ejercicio, Ejercicio.id == Serie.ejercicio_id)
        .where(Ejercicio.nombre.in_(["Dominadas lastradas", "Plancha con disco"]))
        .order_by(Serie.id)
    ).all()
    assert [tuple(s) for s in series] == [
        ("Dominadas lastradas", "corporal", Decimal("-20.00"), 8, None, Decimal("78.50")),
        ("Dominadas lastradas", "corporal", Decimal("10.00"), 6, None, None),
        ("Plancha con disco", "tiempo", None, None, 45, None),
        ("Dominadas lastradas", "corporal", Decimal("0.00"), 12, None, Decimal("79.00")),
        ("Plancha con disco", "tiempo", Decimal("10.00"), None, 90, None),
    ]


def test_la_ida_y_vuelta_no_cambia_el_plan_el_calendario_ni_el_resumen(cliente, datos_por_tipo):
    """El resumen, sobre todo: si un ejercicio volviera con otro tipo, su volumen
    contaría (o dejaría de contar) y la gráfica cambiaría.
    """
    antes = lo_que_se_ve(cliente)
    # Que la comparación no sea entre dos listas de descansos: hay de todo.
    origenes = {dia["origen"] for dia in antes["seguimiento"]}
    assert origenes == {"excepcion", "programa", "sin_programa"}
    assert {"hecho", "sin_hacer", "descanso", "proximo"} <= {
        dia["estado"] for dia in antes["seguimiento"]
    }

    assert importar(cliente, exportado(cliente)).status_code == 200

    assert lo_que_se_ve(cliente) == antes


def test_lo_adelantado_antes_de_cambiar_de_programa_va_y_vuelve_contando_su_dia(
    cliente, ppl, grupo_muscular_id
):
    """El sábado se puso Leg a mano, se adelantó el martes y hoy se activó otro
    programa: la sesión y el día que cuenta son de programas distintos. Es un estado
    que crea la app, así que su copia se tiene que poder cargar y verse igual.
    """
    sabado = date(2026, 9, 19)
    assert planificar(cliente, sabado, ppl["Leg"]).status_code == 200
    hecha(cliente, grupo_muscular_id, date(2026, 9, 15), ppl["Leg"], cubre_fecha=sabado)
    crear_programa(cliente, "Otro", [(1, ppl["Push"])], activar=True)
    antes = lo_que_se_ve(cliente)
    [del_sabado] = [d for d in antes["seguimiento"] if d["fecha"] == sabado.isoformat()]
    assert (del_sabado["origen"], del_sabado["estado"]) == ("excepcion", "movido")

    respuesta = importar(cliente, exportado(cliente))

    assert respuesta.status_code == 200, respuesta.text
    assert lo_que_se_ve(cliente) == antes


def test_una_sesion_intercambiada_se_puede_deshacer_tras_importar(cliente, ppl):
    """Lo que dice que hubo un intercambio es que la sesión y los dos días tienen el mismo
    instante, y el archivo lo conserva: en el otro dispositivo también se puede cancelar
    la sesión volviendo a lo que tocaba.
    """
    respuesta = cliente.post(
        "/entrenamientos",
        json={
            "rutina_id": ppl["Leg"],
            "fecha": HOY.isoformat(),
            "cubre_fecha": HOY.isoformat(),
            "intercambiar_con": "2026-09-18",
        },
    )
    assert respuesta.status_code == 201, respuesta.text

    assert importar(cliente, exportado(cliente)).status_code == 200

    [sesion] = sesiones_en_curso(cliente)
    intercambio = intercambio_que_se_ofrece(cliente, sesion["id"])
    assert (intercambio["fecha"], intercambio["tocaba"]["nombre"]) == ("2026-09-18", "Pull")
    assert borrar_sesion(cliente, sesion["id"], deshacer=True).status_code == 204
    assert dias_cambiados(cliente) == []
    assert cliente.get("/entrenamientos").json() == []


def test_importar_acepta_horas_con_otra_zona_y_guarda_el_mismo_instante(cliente, sesion_bd, hoy_es):
    hoy_es(HOY)
    archivo = {
        **VACIO,
        "rutinas": [
            {
                "id": 7,
                "nombre": "Push",
                "created_at": "2026-09-01T20:00:00.5+02:00",
                "updated_at": "2026-09-01T18:00:00.5Z",
            }
        ],
    }

    assert importar(cliente, archivo).status_code == 200

    rutina = sesion_bd.scalar(select(Rutina))
    assert rutina.created_at == rutina.updated_at == instante("2026-09-01T18:00:00.5+00:00")


# --- 4. Importar sustituye ---------------------------------------------------


def _archivo_pequeno(predefinido_id: int, predefinido_nombre: str, grupo: str) -> dict:
    return {
        **VACIO,
        "predefinidos": [{"id": predefinido_id, "nombre": predefinido_nombre}],
        "ejercicios": [
            {
                "id": 500,
                "nombre": "Fondos lastrados",
                "grupo_muscular": grupo,
                "tipo_registro": "corporal",
                **MARCA,
            }
        ],
        "notas": [{"ejercicio_id": 500, "nota": "Con cinturón", **MARCA}],
        "rutinas": [
            {
                "id": 1,
                "nombre": "Torso",
                **MARCA,
                "slots": [
                    {
                        "id": 10,
                        "ejercicio_principal_id": 500,
                        "orden": 1,
                        "series_objetivo": 3,
                        "reps_min": 5,
                        "reps_max": 8,
                        "alternativas": [
                            {
                                "ejercicio_id": predefinido_id,
                                "series_objetivo": 3,
                                "reps_min": 5,
                                "reps_max": 8,
                            }
                        ],
                        **MARCA,
                    }
                ],
            }
        ],
        "entrenamientos": [
            {
                "rutina_id": 1,
                "fecha": "2026-09-14",
                "terminada_en": _AHORA,
                **MARCA,
                "series": [
                    {
                        "ejercicio_id": 500,
                        "slot_id": 10,
                        "numero_serie": 1,
                        "peso": "20.00",
                        "repeticiones": 8,
                        **MARCA,
                    }
                ],
            }
        ],
    }


def test_importar_sustituye_todo_lo_que_habia(cliente, sesion_bd, datos):
    comodin_id, comodin_nombre = datos["comodin"]
    archivo = _archivo_pequeno(comodin_id, comodin_nombre, datos["grupo"])

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {
        "ejercicios": 1,
        "notas": 1,
        "rutinas": 1,
        "programas": 0,
        "sesiones": 1,
        "series": 1,
        "primera_sesion": "2026-09-14",
        "ultima_sesion": "2026-09-14",
    }
    assert resumen(cliente) == respuesta.json()
    # El archivo pasado por el formato, para que tenga sus valores por defecto y las
    # horas escritas igual que al exportar.
    normalizado = ArchivoDeDatos.model_validate(archivo).model_dump(mode="json")
    # El archivo no lleva zona; al exportar se escribe siempre la de esta instalación.
    assert normalizado["zona_horaria"] is None
    normalizado["zona_horaria"] = "Europe/Madrid"
    assert sin_ids(exportado(cliente)) == sin_ids(normalizado)
    # Nada de lo de antes, tampoco la nota del predefinido que no se usaba en nada
    # (no se iría con ningún ejercicio).
    assert [r["nombre"] for r in cliente.get("/rutinas").json()] == ["Torso"]
    assert cliente.get("/rutinas", params={"ocultas": True}).json() == []
    assert cliente.get("/programas", params={"ocultos": True}).json() == []
    assert cliente.get(f"/ejercicios/{datos['de_nota'][0]}/notas").json() == []
    assert cliente.get("/plan/excepciones", params={"desde": "2026-09-01"}).json() == []


def test_importar_un_archivo_vacio_lo_deja_todo_vacio(cliente, sesion_bd, datos):
    respuesta = importar(cliente, VACIO)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["rutinas"] == respuesta.json()["series"] == 0
    assert sin_marca(exportado(cliente)) == {
        **sin_marca(VACIO),
        "zona_horaria": "Europe/Madrid",
        "predefinidos": [],
        "ejercicios": [],
        "notas": [],
        "rutinas": [],
        "programas": [],
        "excepciones": [],
        "entrenamientos": [],
    }
    sesion_bd.expire_all()
    assert _nada(sesion_bd)


def _fechas_de_las_sesiones(cliente) -> list[str]:
    return sorted(s["fecha"] for s in cliente.get("/entrenamientos").json())


def test_importar_descarta_las_sesiones_canceladas_del_archivo(cliente, datos):
    """Un archivo de antes de que la app dejara de guardarlas puede traer sesiones sin
    series que ya no están en curso, sin terminar o terminadas: se importa (200) y no
    se quedan; lo que cuenta el resumen no cambia, porque ya solo contaba las que
    tienen series.
    """
    archivo = exportado(cliente)
    _sesion_sin_series(archivo, "2026-09-12", terminada=False)
    _sesion_sin_series(archivo, "2026-09-13", terminada=True)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["sesiones"] == 4
    assert _fechas_de_las_sesiones(cliente) == [
        "2026-09-07",
        "2026-09-09",
        "2026-09-11",
        HOY.isoformat(),
    ]


def test_una_sesion_cancelada_con_nota_va_y_vuelve_en_el_archivo(cliente, datos):
    """Sin series pero con nota no es descartable: se importa, se exporta y vuelve a
    importarse con su nota. Como no tiene series, no cuenta entre las sesiones del
    resumen, ni al comprobar ni al importar.
    """
    archivo = exportado(cliente)
    _sesion_sin_series(archivo, "2026-09-12")["notas"] = "Me dolía el hombro"

    comprobado = importar(cliente, archivo, comprobar=True)
    assert comprobado.status_code == 200, comprobado.text
    assert comprobado.json()["archivo"]["sesiones"] == 4

    respuesta = importar(cliente, archivo)
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["sesiones"] == 4

    otra_vez = exportado(cliente)
    assert _sesion(otra_vez, "2026-09-12")["notas"] == "Me dolía el hombro"
    assert _sesion(otra_vez, "2026-09-12")["series"] == []
    assert importar(cliente, otra_vez).status_code == 200
    assert "2026-09-12" in _fechas_de_las_sesiones(cliente)
    assert _sesion(exportado(cliente), "2026-09-12")["notas"] == "Me dolía el hombro"


def test_importar_conserva_la_sesion_vacia_de_hoy_en_curso(cliente, datos):
    archivo = exportado(cliente)
    _sesion(archivo, HOY.isoformat())["series"] = []

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    hoy = next(s for s in cliente.get("/entrenamientos").json() if s["fecha"] == HOY.isoformat())
    assert (hoy["series"], hoy["en_curso"]) == ([], True)


def test_importar_no_borra_las_sesiones_que_si_tienen_series(cliente, sesion_bd, datos):
    """Regresión de un fallo posible: la base no hace autoflush, así que sin un
    `flush()` entre cargar y borrar las canceladas el `EXISTS` no vería ninguna serie
    recién cargada y se borraría **toda** sesión importada.
    """
    archivo = exportado(cliente)
    series = sum(len(s["series"]) for s in archivo["entrenamientos"])
    assert series > 0

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    assert len(_fechas_de_las_sesiones(cliente)) == len(archivo["entrenamientos"]) == 4
    assert sesion_bd.scalar(select(func.count()).select_from(Serie)) == series


# --- Campos que el formato no conoce -----------------------------------------
#
# Ningún modelo del formato lleva `extra="forbid"`: lo que sobre en un archivo no
# impide cargarlo.


def test_un_campo_que_el_formato_no_conoce_se_descarta_sin_perder_nada_mas(cliente, datos):
    """Un `esfuerzo` en cada serie (con un número, uno fuera de cualquier escala o
    nulo) se descarta, al importar y al comprobar, y el resto de cada serie queda tal
    cual. Lo que se exporta después ya no lo lleva.
    """
    archivo = _archivo_pequeno(*datos["comodin"], datos["grupo"])
    serie = {"ejercicio_id": 500, "slot_id": 10, **MARCA}
    archivo["entrenamientos"][0]["series"] = [
        {
            **serie,
            "numero_serie": 1,
            "peso": "20.50",
            "repeticiones": 8,
            "esfuerzo": 8.5,
            "variante": "agarre cerrado",
        },
        {**serie, "numero_serie": 2, "peso": "22.50", "repeticiones": 6, "esfuerzo": None},
        {**serie, "numero_serie": 3, "peso": "25.00", "repeticiones": 4, "esfuerzo": 11},
    ]

    comprobado = importar(cliente, archivo, comprobar=True)
    assert comprobado.status_code == 200, comprobado.text
    assert comprobado.json()["archivo"]["series"] == 3

    respuesta = importar(cliente, archivo)
    assert respuesta.status_code == 200, respuesta.text

    series = [s for sesion in exportado(cliente)["entrenamientos"] for s in sesion["series"]]
    assert [
        (s["numero_serie"], Decimal(s["peso"]), s["repeticiones"], s["variante"]) for s in series
    ] == [
        (1, Decimal("20.50"), 8, "agarre cerrado"),
        (2, Decimal("22.50"), 6, None),
        (3, Decimal("25.00"), 4, None),
    ]
    assert not any("esfuerzo" in s for s in series)


# --- 5. Un archivo malo no toca nada -----------------------------------------


def _sesion(archivo, fecha):
    return next(s for s in archivo["entrenamientos"] if s["fecha"] == fecha)


def _rutina(archivo, nombre):
    return next(r for r in archivo["rutinas"] if r["nombre"] == nombre)


def _programa(archivo, nombre):
    return next(p for p in archivo["programas"] if p["nombre"] == nombre)


def _sin_formato(a):
    del a["formato"]


def _otro_formato(a):
    a["formato"] = "otra-app"


def _version_4(a):
    a["version"] = 4


def _version_1(a):
    """La de antes de los tipos de ejercicio: no se convierte (decisión del autor)."""
    a["version"] = 1


def _version_texto(a):
    a["version"] = "3"


def _version_verdadero(a):
    """Antes, `True == 1` hacía que dijera «versión anterior» en vez de «no es una copia»."""
    a["version"] = True


def _sin_version(a):
    del a["version"]


def _peso_roto(a):
    _sesion(a, "2026-09-07")["series"][0]["peso"] = "mucho"


def _ejercicio_sin_tipo(a):
    del a["ejercicios"][0]["tipo_registro"]


def _ejercicio_de_un_tipo_que_no_existe(a):
    a["ejercicios"][0]["tipo_registro"] = "natación"


def _serie_por_tiempo_de_un_predefinido(a):
    # La primera del 9 es de la sentadilla: su tipo es el de esta instalación.
    _sesion(a, "2026-09-09")["series"][0]["duracion_s"] = 30


MAL_APUNTADA = "La sesión del {} tiene una serie mal apuntada. "


def _hora_sin_zona(a):
    _rutina(a, "Push")["created_at"] = "2026-08-06T07:00:00"


def _nombre_vacio(a):
    _rutina(a, "Push")["nombre"] = "   "


def _rutina_con_id_repetido(a):
    _rutina(a, "Pull")["id"] = _rutina(a, "Push")["id"]


def _ejercicio_con_el_id_de_un_predefinido(a):
    a["ejercicios"][0]["id"] = a["predefinidos"][0]["id"]


def _hueco_con_id_repetido(a):
    _rutina(a, "Pull")["slots"][0]["id"] = _rutina(a, "Push")["slots"][0]["id"]


def _nota_de_un_ejercicio_que_no_esta(a):
    a["notas"][0]["ejercicio_id"] = 999_999


def _principal_que_no_esta(a):
    _rutina(a, "Push")["slots"][1]["ejercicio_principal_id"] = 999_999


def _comodin_que_no_esta(a):
    hueco = _rutina(a, "Push")["slots"][0]
    hueco["alternativas"].append({**hueco["alternativas"][0], "ejercicio_id": 999_999})


def _dia_de_una_rutina_que_no_esta(a):
    _programa(a, "PPL")["dias"][0]["rutina_id"] = 999_999


def _excepcion_de_una_rutina_que_no_esta(a):
    a["excepciones"][0]["rutina_id"] = 999_999


def _sesion_sin_series(a, fecha, terminada=True):
    """Mete en el archivo una sesión de Pull sin series (de una copia de la del 11).
    El escenario ya no exporta una así (se descarta), pero un archivo viejo, o escrito
    a mano, puede traerla: es lo que estos casos necesitan para estropearla o importarla.
    """
    sesion = copy.deepcopy(_sesion(a, "2026-09-11"))
    sesion.update(fecha=fecha, cubre_fecha=None, notas=None, series=[])
    if not terminada:
        sesion["terminada_en"] = None
    a["entrenamientos"].insert(a["entrenamientos"].index(_sesion(a, "2026-09-11")), sesion)
    return sesion


def _con_una_sesion_sin_series_el_10(a):
    return _sesion_sin_series(a, "2026-09-10")


def _sesion_de_una_rutina_que_no_esta(a):
    _con_una_sesion_sin_series_el_10(a)["rutina_id"] = 999_999


def _serie_de_un_ejercicio_que_no_esta(a):
    _sesion(a, "2026-09-09")["series"][0]["ejercicio_id"] = 999_999


def _serie_en_un_hueco_de_otra_rutina(a):
    # La sesión es de Push; el hueco, de Pull.
    _sesion(a, "2026-09-09")["series"][0]["slot_id"] = _rutina(a, "Pull")["slots"][0]["id"]


def _serie_en_un_hueco_que_no_esta(a):
    _sesion(a, "2026-09-09")["series"][0]["slot_id"] = 999_999


def _dos_ejercicios_en_un_hueco(a):
    # La del 9 tiene la sentadilla en su hueco y el remo en el del press: la
    # sentadilla pasa al del remo.
    sentadilla, remo = _sesion(a, "2026-09-09")["series"]
    sentadilla["slot_id"], sentadilla["numero_serie"] = remo["slot_id"], 2


def _grupo_que_no_existe(a):
    a["ejercicios"][0]["grupo_muscular"] = "Orejas"


def _sesiones_el_mismo_dia(a):
    _con_una_sesion_sin_series_el_10(a)
    _sesion(a, "2026-09-11")["fecha"] = "2026-09-10"


def _cubre_fecha_repetida(a):
    _sesion(a, "2026-09-11")["cubre_fecha"] = "2026-09-07"


def _excepcion_repetida(a):
    a["excepciones"][1]["fecha"] = a["excepciones"][0]["fecha"]


def _mostrar_viejo(a):
    """«Viejo» está oculto desde el 1: activo, o usado después de ese día, ya es otro
    error (un programa oculto y activo, o usado después de ocultarse). Se muestra
    para que el caso pruebe solo lo suyo.
    """
    _programa(a, "Viejo")["oculto_desde"] = None


def _dos_periodos_abiertos_en_dos_programas(a):
    _mostrar_viejo(a)
    _programa(a, "Viejo")["periodos"][0]["hasta"] = None


def _dos_periodos_abiertos_en_un_programa(a):
    _programa(a, "PPL")["periodos"][0]["hasta"] = None


def _dos_filas_vigentes_el_mismo_dia(a):
    _programa(a, "PPL")["dias"][1]["hasta"] = None


def _dias_de(archivo, programa, dia_semana):
    return [d for d in _programa(archivo, programa)["dias"] if d["dia_semana"] == dia_semana]


def _dos_filas_que_se_solapan_con_fecha(a):
    # Los miércoles, Pull del 3 de agosto al 10 de septiembre y Push desde el 7: a la vez
    # desde el 7, el mayor de los dos «desde».
    pull, push = _dias_de(a, "PPL", 3)
    assert push["desde"] == "2026-09-07"
    pull["desde"], pull["hasta"] = "2026-08-03", "2026-09-10"


def _dos_filas_que_se_solapan_desde_siempre(a):
    # Los lunes, Push desde siempre y vigente, y Pull desde siempre hasta el 1.
    [push] = _dias_de(a, "PPL", 1)
    _programa(a, "PPL")["dias"].append(
        {**push, "rutina_id": _rutina(a, "Pull")["id"], "hasta": "2026-09-01"}
    )


def _tres_filas_que_se_solapan_el_mismo_dia(a):
    """Tres pares a la vez el mismo día: un solo error, el del primer par del archivo
    (Pull y Push, desde el 7), y no el de Pull con la tercera (desde el 1 de agosto).
    """
    pull, push = _dias_de(a, "PPL", 3)
    pull["hasta"] = "2026-09-10"
    _programa(a, "PPL")["dias"].append({**push, "desde": "2026-08-01", "hasta": "2026-09-09"})


def _tres_filas_vigentes_el_mismo_dia(a):
    """Con dos vigentes, el texto de siempre, y una sola vez aunque choquen tres."""
    _dos_filas_vigentes_el_mismo_dia(a)
    _, push = _dias_de(a, "PPL", 3)
    _programa(a, "PPL")["dias"].append({**push, "desde": "2026-08-01", "hasta": "2026-09-09"})


def _periodo_que_empieza_y_acaba_el_mismo_dia(a):
    periodo = _programa(a, "Viejo")["periodos"][0]
    periodo["desde"], periodo["hasta"] = "2026-08-20", "2026-08-20"


def _programa_oculto_y_activo(a):
    # Solo «Viejo» activo: PPL se dejó de usar hoy.
    _periodo_abierto(a)["hasta"] = HOY.isoformat()
    _programa(a, "Viejo")["periodos"][0]["hasta"] = None


def _programa_usado_un_dia_despues_de_ocultarse(a):
    viejo = _programa(a, "Viejo")
    assert viejo["oculto_desde"] == "2026-09-01"
    viejo["periodos"][0]["hasta"] = "2026-09-02"


def _orden_repetido(a):
    _rutina(a, "Push")["slots"][2]["orden"] = 1


def _comodin_repetido(a):
    hueco = _rutina(a, "Push")["slots"][0]
    hueco["alternativas"].append(copy.deepcopy(hueco["alternativas"][0]))


def _dia_con_vigencia_invertida(a):
    dia = _programa(a, "PPL")["dias"][1]
    dia["desde"], dia["hasta"] = "2026-09-07", "2026-09-07"


def _periodo_invertido(a):
    _programa(a, "PPL")["periodos"][0]["hasta"] = "2026-07-01"


def _dia_semana_8(a):
    _programa(a, "PPL")["dias"][0]["dia_semana"] = 8


def _reps_al_reves(a):
    hueco = _rutina(a, "Push")["slots"][0]
    hueco["reps_min"], hueco["reps_max"] = 12, 6


def _comodin_con_el_objetivo_a_medias(a):
    alternativa = _rutina(a, "Push")["slots"][0]["alternativas"][0]
    alternativa["reps_max"] = None


def _periodo_abierto(a):
    return next(p for p in _programa(a, "PPL")["periodos"] if p["hasta"] is None)


def _programa_que_se_deja_de_usar_despues_de_hoy(a):
    _mostrar_viejo(a)
    _programa(a, "Viejo")["periodos"][0]["hasta"] = "2026-09-20"


def _tramo_oculto(a):
    [tramo] = _rutina(a, "Push")["periodos_ocultos"]
    return tramo


def _tramo_oculto_vacio(a):
    tramo = _tramo_oculto(a)
    tramo["hasta"] = tramo["desde"]


def _rutina_mostrada_despues_de_hoy(a):
    _tramo_oculto(a)["hasta"] = "2026-09-17"


def _periodo_cerrado_entero_en_el_futuro(a):
    _mostrar_viejo(a)
    periodo = _programa(a, "Viejo")["periodos"][0]
    periodo["desde"], periodo["hasta"] = "2026-09-20", "2026-09-25"


def _zona_vacia(a):
    a["zona_horaria"] = ""


def _zona_de_65_caracteres(a):
    a["zona_horaria"] = "A" * 65


def _cuenta_un_dia_antes_de_su_plazo(a):
    # Lo del lunes 14 se puede hacer del 14 al 20: el lunes 7 es antes.
    _sesion(a, "2026-09-07")["cubre_fecha"] = "2026-09-14"


def _cuenta_un_dia_despues_de_su_plazo(a):
    # Lo del miércoles 2 se puede hacer del lunes 31 de agosto al martes 8: el 9 es después.
    _sesion(a, "2026-09-09")["cubre_fecha"] = "2026-09-02"


def _cuenta_el_ultimo_dia_que_existe(a):
    """Antes daba 500: el plazo de lo del 9999-12-31 acababa seis días después, una
    fecha que no existe (`OverflowError` en `plazo()`).
    """
    _sesion(a, "2026-09-07")["cubre_fecha"] = "9999-12-31"


def _predefinido_dos_veces(a, como) -> str:
    """Añade al archivo otra entrada, con otro id, de un predefinido que ya está, y
    devuelve su nombre. Las dos entradas son el mismo ejercicio de esta instalación.
    `como` dice para qué se usa la copia:

    - `dos-alternativas`: de alternativa en el hueco donde ya lo es la original. Antes
      daba 500: chocaban con `UNIQUE(slot_id, ejercicio_id)`.
    - `alternativa-de-si-mismo`: de alternativa en el hueco donde la original es el
      principal, que sería su propia alternativa.
    - `sin-usar`: para nada; el archivo sigue sin ser uno que la app pueda hacer.
    """
    ids_predefinidos = {p["id"] for p in a["predefinidos"]}
    primero, segundo = _rutina(a, "Push")["slots"][:2]
    if como == "alternativa-de-si-mismo":
        original_id = segundo["ejercicio_principal_id"]
    else:
        original_id = next(
            c["ejercicio_id"]
            for c in primero["alternativas"]
            if c["ejercicio_id"] in ids_predefinidos
        )
    assert original_id in ids_predefinidos
    nombre = next(p["nombre"] for p in a["predefinidos"] if p["id"] == original_id)
    a["predefinidos"].append({"id": 999_999, "nombre": nombre})
    copia = {**primero["alternativas"][0], "ejercicio_id": 999_999}
    if como == "dos-alternativas":
        primero["alternativas"].append(copia)
    elif como == "alternativa-de-si-mismo":
        segundo["alternativas"].append(copia)
    return nombre


ZONA_CON_BARRA_DE_WINDOWS = "Europe\\Madrid"


def _zona_con_la_barra_de_windows(a):
    """En Windows, `ZoneInfo` abría `Europe\\Madrid` como si fuera `Europe/Madrid`: el
    mismo archivo valía en un ordenador y no en otro. Ahora solo valen los nombres de
    la lista de zonas.
    """
    a["zona_horaria"] = ZONA_CON_BARRA_DE_WINDOWS


def _zona_que_es_una_carpeta(a):
    """Antes daba 500: `ZoneInfo("Europe")` intenta abrir una carpeta y lanza un
    `OSError` (`PermissionError` en Windows, `IsADirectoryError` en Linux).
    """
    a["zona_horaria"] = "Europe"


EN_EL_FUTURO = (
    ", un día que todavía no ha llegado. Comprueba la fecha del teléfono o del"
    " ordenador que hizo la copia."
)
SESION_EN_EL_FUTURO = (
    " es de un día que todavía no ha llegado. Comprueba la fecha del teléfono o del"
    " ordenador que hizo la copia."
)
ZONA_DESCONOCIDA = "La zona horaria del archivo («{}») no la conoce esta versión de la app."

USA_UN_EJERCICIO = "La rutina «Push» usa un ejercicio que no está en el archivo."

MALOS = [
    (_sin_formato, NO_ES_UNA_COPIA, None),
    (_otro_formato, NO_ES_UNA_COPIA, None),
    (_version_4, MAS_NUEVA, None),
    (_version_1, ANTERIOR, None),
    (_version_texto, NO_ES_UNA_COPIA, None),
    (_version_verdadero, NO_ES_UNA_COPIA, None),
    (_sin_version, NO_ES_UNA_COPIA, None),
    # La serie del archivo hereda los topes de la de la API (probados uno a uno en
    # `test_crud.py` y `test_medidas.py`): con uno basta para ver que los hereda.
    (_peso_roto, DANADO, "entrenamientos.0.series.0.peso"),
    (_ejercicio_sin_tipo, DANADO, "ejercicios.0.tipo_registro"),
    (_ejercicio_de_un_tipo_que_no_existe, DANADO, "ejercicios.0.tipo_registro"),
    # Las medidas de cada tipo, en `test_medidas.py`; aquí, lo propio de importar (el tipo
    # de un predefinido es el de esta instalación; el de un propio, el del archivo, en
    # `test_una_serie_que_no_cuadra_con_el_tipo_de_su_ejercicio_no_se_importa`).
    (
        _serie_por_tiempo_de_un_predefinido,
        NO_SE_CAMBIA_NADA,
        MAL_APUNTADA.format("miércoles 9 de septiembre")
        + "«Sentadilla con barra» se apunta con peso y repeticiones. Sobra la duración.",
    ),
    (_hora_sin_zona, DANADO, "rutinas.0.created_at"),
    (_nombre_vacio, DANADO, "rutinas.0.nombre"),
    (_rutina_con_id_repetido, NO_SE_CAMBIA_NADA, "Hay dos rutinas con el mismo identificador."),
    (
        _ejercicio_con_el_id_de_un_predefinido,
        NO_SE_CAMBIA_NADA,
        "Hay dos ejercicios con el mismo identificador.",
    ),
    (
        _hueco_con_id_repetido,
        NO_SE_CAMBIA_NADA,
        "Hay dos ejercicios de una rutina con el mismo identificador.",
    ),
    (
        _nota_de_un_ejercicio_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "Una nota es de un ejercicio que no está en el archivo.",
    ),
    (_principal_que_no_esta, NO_SE_CAMBIA_NADA, USA_UN_EJERCICIO),
    (_comodin_que_no_esta, NO_SE_CAMBIA_NADA, USA_UN_EJERCICIO),
    (
        _dia_de_una_rutina_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» usa una rutina que no está en el archivo.",
    ),
    (
        _excepcion_de_una_rutina_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "El sábado 12 de septiembre tiene una rutina que no está en el archivo.",
    ),
    (
        _sesion_de_una_rutina_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "La sesión del jueves 10 de septiembre es de una rutina que no está en el archivo.",
    ),
    (
        _serie_de_un_ejercicio_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "La sesión del miércoles 9 de septiembre tiene una serie de un ejercicio que no está"
        " en el archivo.",
    ),
    (
        _serie_en_un_hueco_de_otra_rutina,
        NO_SE_CAMBIA_NADA,
        "La sesión del miércoles 9 de septiembre tiene una serie fuera de los ejercicios de"
        " «Push».",
    ),
    (
        _serie_en_un_hueco_que_no_esta,
        NO_SE_CAMBIA_NADA,
        "La sesión del miércoles 9 de septiembre tiene una serie fuera de los ejercicios de"
        " «Push».",
    ),
    # Dos ejercicios en un hueco de una sesión: en sus propios tests, con la frase entera.
    # Un predefinido que aquí no existe, en su propio test (con series y en un hueco).
    (
        _grupo_que_no_existe,
        NO_SE_CAMBIA_NADA,
        "El grupo muscular «Orejas» del ejercicio «Press inclinado con mancuernas» no existe en"
        " esta versión de la app.",
    ),
    (_sesiones_el_mismo_dia, NO_SE_CAMBIA_NADA, "Hay dos sesiones el jueves 10 de septiembre."),
    (
        _cubre_fecha_repetida,
        NO_SE_CAMBIA_NADA,
        "Hay dos sesiones que cuentan como la del lunes 7 de septiembre.",
    ),
    (
        _excepcion_repetida,
        NO_SE_CAMBIA_NADA,
        "El sábado 12 de septiembre está planificado dos veces.",
    ),
    (
        _dos_periodos_abiertos_en_dos_programas,
        NO_SE_CAMBIA_NADA,
        "Hay más de un programa activo a la vez.",
    ),
    (
        _dos_periodos_abiertos_en_un_programa,
        NO_SE_CAMBIA_NADA,
        "Hay más de un programa activo a la vez.",
    ),
    (
        _dos_filas_vigentes_el_mismo_dia,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» tiene dos rutinas a la vez los miércoles.",
    ),
    (
        _tres_filas_vigentes_el_mismo_dia,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» tiene dos rutinas a la vez los miércoles.",
    ),
    (
        _dos_filas_que_se_solapan_con_fecha,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» tiene dos rutinas a la vez los miércoles desde el lunes 7 de"
        " septiembre, y la app nunca lo guarda así.",
    ),
    (
        _dos_filas_que_se_solapan_desde_siempre,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» tiene dos rutinas a la vez los lunes desde que se creó, y la app"
        " nunca lo guarda así.",
    ),
    (
        _tres_filas_que_se_solapan_el_mismo_dia,
        NO_SE_CAMBIA_NADA,
        "El programa «PPL» tiene dos rutinas a la vez los miércoles desde el lunes 7 de"
        " septiembre, y la app nunca lo guarda así.",
    ),
    (
        _periodo_que_empieza_y_acaba_el_mismo_dia,
        NO_SE_CAMBIA_NADA,
        "El programa «Viejo» se empezó a usar y se dejó de usar el mismo día, el jueves 20 de"
        " agosto, y la app nunca lo guarda así.",
    ),
    (
        _programa_oculto_y_activo,
        NO_SE_CAMBIA_NADA,
        "El programa «Viejo» está oculto y a la vez activo, y la app nunca lo deja así.",
    ),
    (
        _programa_usado_un_dia_despues_de_ocultarse,
        NO_SE_CAMBIA_NADA,
        "El programa «Viejo» se dejó de usar el miércoles 2 de septiembre, después de"
        " ocultarse el martes 1 de septiembre, y la app nunca lo guarda así.",
    ),
    (
        _orden_repetido,
        NO_SE_CAMBIA_NADA,
        "La rutina «Push» tiene dos ejercicios en la posición 1.",
    ),
    # El resto de comodines incoherentes y de objetivos mal formados, en `test_huecos.py`
    # y `test_objetivos.py`: el archivo usa las mismas comprobaciones.
    (_comodin_repetido, DANADO, "rutinas.0.slots.0"),
    (_dia_con_vigencia_invertida, DANADO, "programas.0.dias.1"),
    (_periodo_invertido, DANADO, "programas.0.periodos.0"),
    (_dia_semana_8, DANADO, "programas.0.dias.0.dia_semana"),
    (_reps_al_reves, DANADO, "rutinas.0.slots.0"),
    (_comodin_con_el_objetivo_a_medias, DANADO, "rutinas.0.slots.0.alternativas.0"),
    (_tramo_oculto_vacio, DANADO, "rutinas.0.periodos_ocultos.0"),
    # Un programa abierto, una sesión o una rutina mostrada después de hoy, en los tests
    # de la zona horaria, que dicen desde qué «hoy» se mide.
    (
        _programa_que_se_deja_de_usar_despues_de_hoy,
        NO_SE_CAMBIA_NADA,
        "El programa «Viejo» se dejó de usar el domingo 20 de septiembre" + EN_EL_FUTURO,
    ),
    (
        _periodo_cerrado_entero_en_el_futuro,
        NO_SE_CAMBIA_NADA,
        "El programa «Viejo» se empezó a usar el domingo 20 de septiembre" + EN_EL_FUTURO,
    ),
    # Una zona que no existe, en el test de la zona desconocida, más abajo.
    (_zona_vacia, NO_SE_CAMBIA_NADA, ZONA_DESCONOCIDA.format("")),
    (_zona_de_65_caracteres, DANADO, "zona_horaria"),
    (
        _cuenta_un_dia_antes_de_su_plazo,
        NO_SE_CAMBIA_NADA,
        "La sesión del lunes 7 de septiembre cuenta como la del lunes 14 de septiembre, fuera de"
        " su plazo, que va del lunes 14 de septiembre al domingo 20 de septiembre.",
    ),
    (
        _cuenta_un_dia_despues_de_su_plazo,
        NO_SE_CAMBIA_NADA,
        "La sesión del miércoles 9 de septiembre cuenta como la del miércoles 2 de septiembre,"
        " fuera de su plazo, que va del lunes 31 de agosto al martes 8 de septiembre.",
    ),
    (
        _cuenta_el_ultimo_dia_que_existe,
        NO_SE_CAMBIA_NADA,
        "La sesión del lunes 7 de septiembre cuenta como la del viernes 31 de diciembre de 9999,"
        " fuera de su plazo, que va del lunes 27 de diciembre de 9999 al viernes 31 de diciembre"
        " de 9999.",
    ),
    # Un predefinido dos veces con distinto id: su nombre depende de la siembra, así que
    # va en su propio test, con la frase entera.
    (_zona_que_es_una_carpeta, NO_SE_CAMBIA_NADA, ZONA_DESCONOCIDA.format("Europe")),
    (
        _zona_con_la_barra_de_windows,
        NO_SE_CAMBIA_NADA,
        ZONA_DESCONOCIDA.format(ZONA_CON_BARRA_DE_WINDOWS),
    ),
]

# Con `comprobar=true`, importar hace lo mismo hasta que el archivo vale, y es la última
# fase la que lo demuestra: estos dos llegan hasta ella, y daban 500 también al comprobar.
COMPROBADOS = {_cuenta_el_ultimo_dia_que_existe, _zona_que_es_una_carpeta}


# Los que, además de su error, dejan referencias sin su destino.
IDS_REPETIDOS = {
    _rutina_con_id_repetido,
    _ejercicio_con_el_id_de_un_predefinido,
    _hueco_con_id_repetido,
}


def _casos(malos, comprobados):
    """Cada caso al importar y, los de `comprobados`, también al comprobar."""
    return [
        pytest.param(*caso, comprobar, id=f"{caso[0].__name__.lstrip('_')}-{como}")
        for caso in malos
        for comprobar, como in ((False, "importar"), (True, "comprobar"))
        if not comprobar or caso[0] in comprobados
    ]


@pytest.mark.parametrize("estropear, mensaje, error, comprobar", _casos(MALOS, COMPROBADOS))
def test_un_archivo_malo_da_422_en_espanol_y_no_cambia_nada(
    cliente, datos, estropear, mensaje, error, comprobar
):
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    estropear(archivo)

    respuesta = importar(cliente, archivo, comprobar=comprobar)

    assert respuesta.status_code == 422, respuesta.text
    detalle = respuesta.json()["detail"]
    assert detalle["mensaje"] == mensaje
    if error is None:
        assert "errores" not in detalle
    elif mensaje == DANADO:
        # Los errores de Pydantic son técnicos (la web no los enseña): basta con que
        # señalen el sitio.
        assert any(error in e for e in detalle["errores"]), detalle["errores"]
    elif estropear in IDS_REPETIDOS:
        # Un id repetido rompe además lo que lo referencia: va el primero.
        assert detalle["errores"][0] == error, detalle["errores"]
    else:
        # Lo que no cuadra se le enseña a quien importa: la frase entera, y sola.
        assert detalle["errores"] == [error]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


@pytest.mark.parametrize(
    "como, comprobar",
    [
        ("dos-alternativas", False),
        ("dos-alternativas", True),
        ("alternativa-de-si-mismo", False),
        ("sin-usar", False),
    ],
)
def test_un_predefinido_dos_veces_con_distinto_id_da_422_y_no_cambia_nada(
    cliente, datos, como, comprobar
):
    """Antes, comprobar lo daba por bueno en los tres casos; al importar, con las
    dos alternativas en el mismo hueco daba 500, y los otros dos se cargaban (uno,
    con un hueco cuyo principal era también su alternativa). Lo que se rechaza es el
    nombre repetido, se use como se use la copia, y es el único error.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    nombre = _predefinido_dos_veces(archivo, como)

    respuesta = importar(cliente, archivo, comprobar=comprobar)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": NO_SE_CAMBIA_NADA,
        "errores": [f"El ejercicio predefinido «{nombre}» está dos veces en el archivo."],
    }
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_varios_ids_repetidos_se_dicen_una_sola_vez(cliente, datos):
    """La frase no dice el id, así que dos ids repetidos distintos darían dos frases
    iguales: sale una vez por clase de cosa (ejercicios, rutinas y ejercicios de una
    rutina).
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    for n in (0, 1):
        archivo["ejercicios"][n]["id"] = archivo["predefinidos"][n]["id"]
    push, pull = _rutina(archivo, "Push"), _rutina(archivo, "Pull")
    pull["id"] = push["id"]
    push["slots"][1]["id"] = push["slots"][0]["id"]
    pull["slots"][0]["id"] = push["slots"][2]["id"]

    respuesta = importar(cliente, archivo, comprobar=True)

    assert respuesta.status_code == 422, respuesta.text
    errores = respuesta.json()["detail"]["errores"]
    for frase in (
        "Hay dos ejercicios con el mismo identificador.",
        "Hay dos rutinas con el mismo identificador.",
        "Hay dos ejercicios de una rutina con el mismo identificador.",
    ):
        assert errores.count(frase) == 1, errores
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_dos_rutinas_a_la_vez_el_mismo_dia_lo_dice_en_plural(cliente, datos):
    """«Los miércoles» (en la tabla de archivos malos), pero «los sábados»: el día de la
    semana en plural, sin el número.
    """
    archivo = exportado(cliente)
    dias = _programa(archivo, "PPL")["dias"]
    for _ in range(2):
        dias.append({**copy.deepcopy(dias[0]), "dia_semana": 6, "hasta": None})

    respuesta = importar(cliente, archivo, comprobar=True)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [
        "El programa «PPL» tiene dos rutinas a la vez los sábados."
    ]


def test_cada_dia_con_dos_rutinas_a_la_vez_tiene_su_propio_error(cliente, datos):
    """Un error por día, por orden de la semana aunque en el archivo vaya antes el
    miércoles: el lunes, con dos filas que se solapan desde siempre, y el miércoles, con
    dos vigentes. Y nada cambia.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    _dos_filas_vigentes_el_mismo_dia(archivo)
    _dos_filas_que_se_solapan_desde_siempre(archivo)
    dias = _programa(archivo, "PPL")["dias"]
    dias.sort(key=lambda d: -d["dia_semana"])

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [
        "El programa «PPL» tiene dos rutinas a la vez los lunes desde que se creó, y la app"
        " nunca lo guarda así.",
        "El programa «PPL» tiene dos rutinas a la vez los miércoles.",
    ]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def _programa_que_empezo_hoy(a):
    _periodo_abierto(a)["desde"] = HOY.isoformat()


def _programa_que_se_dejo_de_usar_hoy(a):
    _periodo_abierto(a)["hasta"] = HOY.isoformat()


def _adelantada_dentro_de_su_plazo(a):
    # Lo del domingo 13 se hace desde el lunes 7.
    _sesion(a, "2026-09-07")["cubre_fecha"] = "2026-09-13"


def _recuperada_el_ultimo_dia_de_su_plazo(a):
    # Lo del jueves 3 se recupera hasta el miércoles 9.
    _sesion(a, "2026-09-09")["cubre_fecha"] = "2026-09-03"


def _dia_de_programa_que_empieza_dentro_de_tres_dias(a):
    """La app las crea ella misma: cambiar un día que ya está hecho esta semana deja
    el cambio para la semana siguiente (`desde` hasta hoy + 7).
    """
    _programa(a, "PPL")["dias"].append(
        {
            "dia_semana": 5,
            "rutina_id": _rutina(a, "Push")["id"],
            "desde": "2026-09-19",
            "hasta": None,
        }
    )


def _periodo_de_un_solo_dia(a):
    periodo = _programa(a, "Viejo")["periodos"][0]
    periodo["desde"], periodo["hasta"] = "2026-08-20", "2026-08-21"


def _filas_que_se_tocan_sin_solaparse(a):
    """Una acaba el día en que empieza la otra: lo que deja cambiar la rutina de un día
    (los miércoles del escenario ya lo tienen con una vigente; aquí, cerradas). Van de la
    más nueva a la más vieja: los miércoles van al revés, y así se mira el borde por los
    dos lados de la comparación.
    """
    push, pull = _rutina(a, "Push")["id"], _rutina(a, "Pull")["id"]
    _programa(a, "PPL")["dias"] += [
        {"dia_semana": 5, "rutina_id": pull, "desde": "2026-08-10", "hasta": "2026-08-17"},
        {"dia_semana": 5, "rutina_id": push, "desde": "2026-08-03", "hasta": "2026-08-10"},
        {"dia_semana": 5, "rutina_id": pull, "desde": None, "hasta": "2026-08-03"},
    ]


def _el_mismo_dia_en_dos_programas(a):
    # PPL ya tiene Push los lunes, vigente y desde siempre.
    _programa(a, "Viejo")["dias"].append(
        {"dia_semana": 1, "rutina_id": _rutina(a, "Push")["id"], "desde": None, "hasta": None}
    )


def _programa_que_se_deja_de_usar_el_dia_que_se_oculta(a):
    # Ocultar el programa activo lo deja de usar ese mismo día.
    _programa(a, "Viejo")["periodos"][0]["hasta"] = "2026-09-01"


def _rutina_mostrada_hoy(a):
    _tramo_oculto(a)["hasta"] = HOY.isoformat()


def _rutina_oculta_hoy(a):
    _rutina(a, "Pull")["oculto_desde"] = HOY.isoformat()


BUENOS = [
    _rutina_mostrada_hoy,
    _rutina_oculta_hoy,
    _programa_que_empezo_hoy,
    _programa_que_se_dejo_de_usar_hoy,
    _adelantada_dentro_de_su_plazo,
    _recuperada_el_ultimo_dia_de_su_plazo,
    _dia_de_programa_que_empieza_dentro_de_tres_dias,
    _periodo_de_un_solo_dia,
    _filas_que_se_tocan_sin_solaparse,
    _el_mismo_dia_en_dos_programas,
    _programa_que_se_deja_de_usar_el_dia_que_se_oculta,
]


@pytest.mark.parametrize("arreglar", BUENOS, ids=[f.__name__.lstrip("_") for f in BUENOS])
def test_las_fechas_que_la_app_si_crea_se_importan(cliente, datos, arreglar):
    """El borde de las fechas que no han llegado y del plazo de `cubre_fecha`: hoy
    vale (también una sesión de hoy: la tiene el escenario), y lo de un día dentro de su
    plazo también. La copia queda tal cual.
    """
    archivo = exportado(cliente)
    arreglar(archivo)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    assert sin_ids(sin_marca(exportado(cliente))) == sin_ids(sin_marca(archivo))


def test_los_errores_se_dicen_todos_de_una_vez(cliente, datos):
    archivo = exportado(cliente)
    _grupo_que_no_existe(archivo)
    _sesiones_el_mismo_dia(archivo)
    _orden_repetido(archivo)

    detalle = importar(cliente, archivo).json()["detail"]

    assert detalle["errores"] == [
        "El grupo muscular «Orejas» del ejercicio «Press inclinado con mancuernas» no existe en"
        " esta versión de la app.",
        "La rutina «Push» tiene dos ejercicios en la posición 1.",
        "Hay dos sesiones el jueves 10 de septiembre.",
    ]


def test_una_sesion_con_dos_ejercicios_en_un_hueco_no_se_importa(cliente, datos):
    """En una sesión, cada hueco se hace con un solo ejercicio, también en un
    archivo: 422 y no se cambia nada. La frase nombra los dos ejercicios (aquí uno
    propio y uno predefinido), en el orden de sus series, y la rutina.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    _dos_ejercicios_en_un_hueco(archivo)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": NO_SE_CAMBIA_NADA,
        "errores": [
            "La sesión del miércoles 9 de septiembre tiene series de «Sentadilla con barra» y"
            " de «Remo en máquina vieja» en el mismo ejercicio de «Push». En una sesión, cada"
            " uno se hace con un solo ejercicio."
        ],
    }
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_una_sesion_con_tres_ejercicios_en_un_hueco_los_nombra_con_comas(cliente, datos):
    """Con tres o más ejercicios en el mismo hueco, la frase los separa con comas
    y pone «y» solo antes del último, cada uno con su «de», en el orden de sus series.
    """
    archivo = exportado(cliente)
    _dos_ejercicios_en_un_hueco(archivo)
    series = _sesion(archivo, "2026-09-09")["series"]
    press = copy.deepcopy(series[1])
    press["ejercicio_id"], press["numero_serie"] = datos["press"], 3
    series.append(press)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [
        "La sesión del miércoles 9 de septiembre tiene series de «Sentadilla con barra», de"
        " «Remo en máquina vieja» y de «Press inclinado con mancuernas» en el mismo ejercicio"
        " de «Push». En una sesión, cada uno se hace con un solo ejercicio."
    ]


def test_el_mismo_hueco_con_otro_ejercicio_en_otra_sesion_si_se_importa(cliente, datos):
    """El otro lado del anterior: el hueco del press se hizo con press el 7 y con el
    remo el 9 (y en la del 7, cada hueco con el suyo). El escenario ya lo tiene, y
    esto lo fija para que nadie lo «arregle» juntándolos.
    """
    archivo = exportado(cliente)
    hueco_del_press = _rutina(archivo, "Push")["slots"][0]["id"]

    def ejercicios_en(fecha):
        return {
            s["ejercicio_id"]
            for s in _sesion(archivo, fecha)["series"]
            if s["slot_id"] == hueco_del_press
        }

    assert ejercicios_en("2026-09-07") == {datos["press"]}
    assert ejercicios_en("2026-09-09") == {datos["remo"]}
    assert importar(cliente, archivo).status_code == 200


def _de(archivo, nombre):
    return next(e for e in archivo["ejercicios"] if e["nombre"] == nombre)


def _dominadas_por_tiempo(a):
    _de(a, "Dominadas lastradas")["tipo_registro"] = "tiempo"


def _distancia_en_una_serie_de_peso_y_repeticiones(a):
    _sesion(a, "2026-09-03")["series"][2]["distancia_m"] = 100


# Las medidas de cada tipo, una a una, en `test_medidas.py` (importar usa la misma regla).
# Aquí, lo propio de importar: el tipo de un propio es el del archivo, y la distancia
# viaja en él.
MAL_POR_TIPO = [
    (
        _distancia_en_una_serie_de_peso_y_repeticiones,
        MAL_APUNTADA.format("jueves 3 de septiembre")
        + "«Remo con barra» se apunta con peso y repeticiones. Sobra la distancia.",
    ),
    # El tipo del archivo manda: las series de un ejercicio se miran con el suyo.
    (
        _dominadas_por_tiempo,
        MAL_APUNTADA.format("miércoles 2 de septiembre")
        + "«Dominadas lastradas» se apunta por tiempo. Falta la duración y sobran las"
        " repeticiones.",
    ),
]


def _no_se_importa_por(cliente, estropear, error) -> None:
    """Con el archivo estropeado, 422 con esa frase, y no se cambia nada. Cambiar el tipo
    de un ejercicio descuadra también sus otras series o su objetivo: la frase, entera,
    entre los errores.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    estropear(archivo)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    detalle = respuesta.json()["detail"]
    assert detalle["mensaje"] == NO_SE_CAMBIA_NADA
    assert error in detalle["errores"], detalle["errores"]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


@pytest.mark.parametrize(
    "estropear, error", MAL_POR_TIPO, ids=[f.__name__.lstrip("_") for f, _ in MAL_POR_TIPO]
)
def test_una_serie_que_no_cuadra_con_el_tipo_de_su_ejercicio_no_se_importa(
    cliente, datos_por_tipo, estropear, error
):
    _no_se_importa_por(cliente, estropear, error)


def _hueco_de(archivo, rutina, principal):
    return next(
        h
        for h in _rutina(archivo, rutina)["slots"]
        if h["ejercicio_principal_id"] == _de(archivo, principal)["id"]
    )


def _en_reps(objetivo):
    objetivo.update(reps_min=6, reps_max=10, duracion_min_s=None, duracion_max_s=None)


def _en_segundos(objetivo):
    objetivo.update(reps_min=None, reps_max=None, duracion_min_s=30, duracion_max_s=60)


def _plancha_de_principal_en_reps(a):
    _en_reps(_hueco_de(a, "Core", "Plancha con disco"))


def _dominadas_de_alternativa_en_segundos(a):
    [dominadas] = _hueco_de(a, "Core", "Plancha con disco")["alternativas"]
    _en_segundos(dominadas)


def _sentadilla_de_principal_en_segundos(a):
    # Un predefinido va por nombre y su tipo es el de esta instalación (peso y
    # repeticiones), no uno que diga el archivo.
    _en_segundos(_hueco_de_predefinido(a, "Core", "Sentadilla con barra"))


def _hueco_de_predefinido(archivo, rutina, nombre):
    [predefinido] = [p for p in archivo["predefinidos"] if p["nombre"] == nombre]
    return next(
        h
        for h in _rutina(archivo, rutina)["slots"]
        if h["ejercicio_principal_id"] == predefinido["id"]
    )


def _plancha_que_pasa_a_corporal_sin_tocar_su_objetivo(a):
    # El tipo del archivo manda también para el objetivo. Sus series se quedan sin
    # repeticiones, que es otro error: se mira solo el del objetivo.
    _de(a, "Plancha con disco")["tipo_registro"] = "corporal"


MAL_OBJETIVO = "La rutina «Core» tiene un objetivo mal puesto. "
EN_SEGUNDOS = (
    "El objetivo de «Plancha con disco» va en tiempo y no en repeticiones, porque «Plancha con"
    " disco» se apunta por tiempo."
)
OBJETIVOS_QUE_NO_CUADRAN = [
    (_plancha_de_principal_en_reps, MAL_OBJETIVO + EN_SEGUNDOS),
    (
        _dominadas_de_alternativa_en_segundos,
        MAL_OBJETIVO + "El objetivo de «Dominadas lastradas» va en repeticiones y no en tiempo,"
        " porque «Dominadas lastradas» se apunta con repeticiones y carga.",
    ),
    (
        _sentadilla_de_principal_en_segundos,
        MAL_OBJETIVO + "El objetivo de «Sentadilla con barra» va en repeticiones y no en tiempo,"
        " porque «Sentadilla con barra» se apunta con peso y repeticiones.",
    ),
    (
        _plancha_que_pasa_a_corporal_sin_tocar_su_objetivo,
        MAL_OBJETIVO + "El objetivo de «Plancha con disco» va en repeticiones y no en tiempo,"
        " porque «Plancha con disco» se apunta con repeticiones y carga.",
    ),
]


@pytest.mark.parametrize(
    "estropear, error",
    OBJETIVOS_QUE_NO_CUADRAN,
    ids=[f.__name__.lstrip("_") for f, _ in OBJETIVOS_QUE_NO_CUADRAN],
)
def test_un_objetivo_que_no_cuadra_con_el_tipo_de_su_ejercicio_no_se_importa(
    cliente, datos_por_tipo, estropear, error
):
    """El objetivo del principal y el de cada alternativa, cada uno con el tipo de su
    ejercicio (no con el del principal): 422 que nombra la rutina y el ejercicio, y no
    se cambia nada. Cada familia, una a una, en `test_objetivos.py`: importar usa la
    misma regla.
    """
    _no_se_importa_por(cliente, estropear, error)


def test_exportar_escribe_el_objetivo_de_cada_alternativa(cliente, datos_por_tipo):
    archivo = exportado(cliente)

    def alternativas(principal):
        return [
            {k: v for k, v in a.items() if k != "ejercicio_id"}
            for a in _hueco_de(archivo, "Core", principal)["alternativas"]
        ]

    assert alternativas("Plancha con disco") == [
        {
            "series_objetivo": 2,
            "reps_min": 5,
            "reps_max": 8,
            "duracion_min_s": None,
            "duracion_max_s": None,
        }
    ]
    assert alternativas("Remo con barra") == [
        {
            "series_objetivo": 4,
            "reps_min": None,
            "reps_max": None,
            "duracion_min_s": 20,
            "duracion_max_s": 40,
        }
    ]


def test_un_predefinido_que_no_existe_aqui_con_series_da_422_y_no_un_500(cliente, datos):
    """Regresión del plan: el tipo de un predefinido sale de esta instalación, y uno
    que aquí no existe no tiene tipo. Buscarlo para mirar sus series era un
    `KeyError` (un 500) en vez del 422 que dice que no existe. La sentadilla es
    principal de un hueco y tiene series en dos sesiones.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    [sentadilla] = [p for p in archivo["predefinidos"] if p["nombre"] == "Sentadilla con barra"]
    sentadilla["nombre"] = "Sentadilla de cristal"
    assert any(
        s["ejercicio_id"] == sentadilla["id"]
        for x in archivo["entrenamientos"]
        for s in x["series"]
    )

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": NO_SE_CAMBIA_NADA,
        "errores": [
            "El ejercicio predefinido «Sentadilla de cristal» no existe en esta versión de la app."
        ],
    }
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_como_mucho_se_dicen_veinte_errores(cliente, hoy_es):
    hoy_es(HOY)
    archivo = {
        **VACIO,
        # Treinta errores distintos: treinta notas de ejercicios que no están darían
        # un solo error, porque la frase no dice el id y no se repite.
        "excepciones": [
            {"fecha": (HOY - timedelta(days=n)).isoformat(), "rutina_id": 1000 + n, **MARCA}
            for n in range(30)
        ],
    }

    detalle = importar(cliente, archivo).json()["detail"]

    assert detalle["mensaje"] == NO_SE_CAMBIA_NADA
    assert len(detalle["errores"]) == 20


def test_un_archivo_que_no_es_un_objeto_da_el_mismo_422_en_espanol(cliente):
    """Quien elige un .json cualquiera puede mandar una lista.

    Bug real: el cuerpo se declaraba `dict = Body(...)` y FastAPI lo rechazaba antes
    de llegar al endpoint, con su 422 en inglés y `detail` como lista.
    """
    respuesta = cliente.post("/datos/importar", json=[])

    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == {"mensaje": NO_ES_UNA_COPIA}


def test_un_archivo_que_no_es_json_da_el_mismo_422_en_espanol(cliente):
    """Bug real: un archivo que ni siquiera es JSON daba el 422 `json_invalid` de
    FastAPI, en inglés, en vez del mensaje de que no es una copia.
    """
    respuesta = cliente.post(
        "/datos/importar", content=b"esto no es json", headers={"content-type": "application/json"}
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == {"mensaje": NO_ES_UNA_COPIA}


def test_un_json_mal_formado_en_otro_endpoint_sigue_dando_el_422_de_fastapi(cliente):
    """El mensaje de "no es una copia" es solo para importar: el manejador de errores
    de validación es global y no debe cambiar el 422 del resto de la API.
    """
    respuesta = cliente.post(
        "/rutinas", content=b"esto no es json", headers={"content-type": "application/json"}
    )

    assert respuesta.status_code == 422
    assert [fallo["type"] for fallo in respuesta.json()["detail"]] == ["json_invalid"]


# --- La zona horaria del archivo ---------------------------------------------
#
# A las 17:30 del miércoles 16 en Madrid (15:30 en UTC) ya son las 00:30 del jueves
# 17 en Tokio: quien exportó allí pudo entrenar "hoy" el 17. Las fechas del futuro se
# miden con el mayor de los dos "hoy", y siempre con el reloj de ahora.


@pytest.fixture
def a_las_17_30_del_16_en_madrid(datos, hoy_es):
    """Después de `datos`, que deja el reloj a mediodía del 16."""
    hoy_es(date(2026, 9, 16), time(17, 30))


def _con_una_sesion_y_un_periodo_del(archivo, dia, zona):
    """La sesión del viernes 11 pasa a `dia` y el programa activo empieza ese día."""
    if zona is not None:
        archivo["zona_horaria"] = zona
    else:
        archivo.pop("zona_horaria")
    _sesion(archivo, "2026-09-11")["fecha"] = dia
    _periodo_abierto(archivo)["desde"] = dia
    return archivo


def _errores_del_futuro(dia):
    return [
        f"El programa «PPL» se empezó a usar el {en_texto(dia)}" + EN_EL_FUTURO,
        f"La sesión del {en_texto(dia)}" + SESION_EN_EL_FUTURO,
    ]


def test_lo_de_hoy_en_la_zona_del_archivo_se_importa_aunque_aqui_sea_manana(
    cliente, datos, a_las_17_30_del_16_en_madrid
):
    """Con solo el `hoy()` de aquí (el 16 en Madrid), la sesión y el periodo del 17
    darían 422; en Tokio ya es el 17, así que valen. Comprobar dice lo mismo que
    importar, y la copia queda tal cual (salvo la zona, que al exportar es la de quien
    pide: sin cabecera, la de aquí).
    """
    antes = exportado(cliente)
    archivo = _con_una_sesion_y_un_periodo_del(copy.deepcopy(antes), "2026-09-17", "Asia/Tokyo")

    comprobado = importar(cliente, archivo, comprobar=True)
    assert comprobado.status_code == 200, comprobado.text
    assert sin_marca(exportado(cliente)) == sin_marca(antes)

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    despues = exportado(cliente)
    assert despues["zona_horaria"] == "Europe/Madrid"
    assert sin_ids(sin_marca(despues)) == sin_ids(
        sin_marca({**archivo, "zona_horaria": "Europe/Madrid"})
    )


@pytest.mark.parametrize(
    "zona, dia, exportado_en",
    [
        (None, "2026-09-17", None),
        # En Nueva York son las 11:30 del 16: no adelanta nada a Madrid (con la de
        # Madrid sería lo mismo: el mayor de los dos "hoy" sigue siendo el 16).
        ("America/New_York", "2026-09-17", None),
        # En Tokio ya es el 17, pero no el 18.
        ("Asia/Tokyo", "2026-09-18", None),
        # `exportado_en` lo escribió el mismo reloj que puede estar mal: no cuenta como
        # "hoy" de quien exportó, en ninguna zona.
        (None, "2026-09-17", "2026-09-30T12:00:00+00:00"),
    ],
    ids=["sin-zona", "nueva-york", "tokio-pasado-manana", "exportado-en-del-futuro"],
)
def test_lo_que_aun_no_ha_llegado_ni_aqui_ni_en_la_zona_del_archivo_no_se_importa(
    cliente, datos, a_las_17_30_del_16_en_madrid, zona, dia, exportado_en
):
    antes = exportado(cliente)
    archivo = _con_una_sesion_y_un_periodo_del(copy.deepcopy(antes), dia, zona)
    if exportado_en is not None:
        archivo["exportado_en"] = exportado_en

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == _errores_del_futuro(dia)
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def _ocultar_ejercicio(a, dia):
    next(e for e in a["ejercicios"] if e["nombre"] == "Remo en máquina vieja")["oculto_desde"] = dia
    return "El ejercicio «Remo en máquina vieja»"


def _ocultar_rutina(a, dia):
    _rutina(a, "Pull")["oculto_desde"] = dia
    return "La rutina «Pull»"


def _ocultar_hueco(a, dia):
    hueco = _rutina(a, "Push")["slots"][2]
    nombre = next(
        e["nombre"] for e in a["ejercicios"] if e["id"] == hueco["ejercicio_principal_id"]
    )
    assert nombre == "Remo en máquina vieja"
    hueco["oculto_desde"] = dia
    return "El ejercicio «Remo en máquina vieja» de la rutina «Push»"


def _ocultar_programa(a, dia):
    _programa(a, "Viejo")["oculto_desde"] = dia
    return "El programa «Viejo»"


OCULTAR = [_ocultar_ejercicio, _ocultar_rutina, _ocultar_hueco, _ocultar_programa]


@pytest.mark.parametrize("ocultar", OCULTAR)
def test_algo_oculto_desde_un_dia_que_no_ha_llegado_no_se_importa(cliente, datos, ocultar):
    """La app nunca oculta con fecha futura: viene de un reloj mal puesto y dejaría
    el ejercicio, la rutina o el programa visibles y ocultos a la vez según el día.
    """
    antes = exportado(cliente)
    archivo = copy.deepcopy(antes)
    quien = ocultar(archivo, "2026-09-17")

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [
        f"{quien} se ocultó el {en_texto('2026-09-17')}" + EN_EL_FUTURO
    ]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


@pytest.mark.parametrize(
    "cambiar, error",
    [
        (
            lambda a: _ocultar_rutina(a, "2026-09-17"),
            f"La rutina «Pull» se ocultó el {en_texto('2026-09-17')}" + EN_EL_FUTURO,
        ),
        (
            _rutina_mostrada_despues_de_hoy,
            f"La rutina «Push» se volvió a mostrar el {en_texto('2026-09-17')}" + EN_EL_FUTURO,
        ),
    ],
    ids=["ocultada", "mostrada"],
)
def test_lo_ocultado_o_mostrado_en_el_hoy_de_la_zona_del_archivo_se_importa(
    cliente, datos, a_las_17_30_del_16_en_madrid, cambiar, error
):
    """Con el mismo «hoy» que los periodos: en Tokio ya es el 17, y vale; en Nueva York
    aún es el 16, como aquí, y no.
    """
    archivo = copy.deepcopy(exportado(cliente))
    archivo["zona_horaria"] = "Asia/Tokyo"
    cambiar(archivo)

    assert importar(cliente, archivo).status_code == 200

    archivo["zona_horaria"] = "America/New_York"
    antes = exportado(cliente)
    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [error]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_un_archivo_de_la_version_2_se_sigue_cargando_sin_tramos_ocultos(cliente, sesion_bd, datos):
    """La versión 2 no guardaba los tramos en que una rutina estuvo oculta: se carga
    igual, sin ellos, y lo siguiente que se exporta ya es de la versión 3.
    """
    archivo = exportado(cliente)
    archivo["version"] = 2
    for rutina in archivo["rutinas"]:
        del rutina["periodos_ocultos"]

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 200, respuesta.text
    assert _foto(sesion_bd)["tramos_ocultos"] == []
    de_nuevo = exportado(cliente)
    assert de_nuevo["version"] == 3
    assert [r["periodos_ocultos"] for r in de_nuevo["rutinas"]] == [[], []]
    # Sin el tramo, el lunes 3 de agosto vuelve a ser un día de Push sin hacer.
    [lunes] = cliente.get(
        "/plan/seguimiento", params={"desde": "2026-08-03", "hasta": "2026-08-03"}
    ).json()
    assert (lunes["estado"], lunes["descanso"]) == ("sin_hacer", False)


def test_con_una_zona_desconocida_el_resto_se_mide_con_el_hoy_de_aqui(
    cliente, datos, a_las_17_30_del_16_en_madrid
):
    """La zona que no se conoce es un error más de la lista, y las fechas se siguen
    comprobando con el "hoy" de Madrid: el 17 no vale.
    """
    antes = exportado(cliente)
    archivo = _con_una_sesion_y_un_periodo_del(copy.deepcopy(antes), "2026-09-17", "Marte/Olympus")

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"]["errores"] == [
        ZONA_DESCONOCIDA.format("Marte/Olympus"),
        *_errores_del_futuro("2026-09-17"),
    ]
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


# --- 6. Comprobar ------------------------------------------------------------


def test_comprobar_dice_que_hay_en_el_archivo_y_que_hay_ahora_sin_cambiar_nada(cliente, datos):
    antes = exportado(cliente)
    archivo = _archivo_pequeno(*datos["comodin"], datos["grupo"])

    respuesta = importar(cliente, archivo, comprobar=True)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {
        "exportado_en": "2026-09-16T10:00:00Z",
        "archivo": {
            "ejercicios": 1,
            "notas": 1,
            "rutinas": 1,
            "programas": 0,
            "sesiones": 1,
            "series": 1,
            "primera_sesion": "2026-09-14",
            "ultima_sesion": "2026-09-14",
        },
        # Las sesiones son las que tienen series: la cancelada del 10 no cuenta,
        # la de hoy en curso sí.
        "actual": {
            "ejercicios": 2,
            "notas": 2,
            "rutinas": 2,
            "programas": 2,
            "sesiones": 4,
            "series": 7,
            "primera_sesion": "2026-09-07",
            "ultima_sesion": HOY.isoformat(),
        },
    }
    assert sin_marca(exportado(cliente)) == sin_marca(antes)


def test_comprobar_sin_datos_da_ceros_y_fechas_nulas(cliente, hoy_es):
    hoy_es(HOY)
    respuesta = importar(cliente, VACIO, comprobar=True).json()

    assert respuesta["archivo"] == respuesta["actual"] == CERO


# --- 7. El resumen antes de exportar -----------------------------------------
#
# `GET /datos/resumen` es lo que dice el diálogo de exportar: tiene que dar las
# mismas cifras que `actual` en la comprobación de importar, y contar lo que de
# verdad se guarda (lo oculto sí; los predefinidos no, que vienen con la app; una
# sesión sin series tampoco, ni sus fechas).


def resumen(cliente) -> dict:
    respuesta = cliente.get("/datos/resumen")
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def test_el_resumen_coincide_con_la_comprobacion_de_importar_su_propio_archivo(cliente, datos):
    comprobacion = importar(cliente, exportado(cliente), comprobar=True).json()

    propio = resumen(cliente)

    assert propio == comprobacion["actual"] == comprobacion["archivo"]
    # Que no coincidan por estar todo a cero.
    assert propio["sesiones"] == 4 and propio["series"] == 7


def test_el_resumen_cuenta_lo_oculto_y_no_los_predefinidos_ni_las_sesiones_sin_series(
    cliente, sesion_bd, hoy_es, ejercicio_predefinido_id, grupo_muscular_id
):
    """Las sesiones sin series (canceladas o vacías) quedan antes y después de las
    que tienen series: si contaran para las fechas, la primera y la última se
    moverían. La de hoy, en curso y vacía, tampoco cuenta.
    """
    hoy_es(HOY)
    oculto = Ejercicio(
        nombre="Remo viejo",
        grupo_muscular_id=grupo_muscular_id,
        oculto_desde=date(2026, 9, 1),
    )
    rutina = Rutina(nombre="Pull", oculto_desde=date(2026, 9, 14))
    sesion_bd.add_all(
        [
            oculto,
            rutina,
            Programa(nombre="Viejo", oculto_desde=date(2026, 9, 1)),
            NotaEjercicio(ejercicio_id=ejercicio_predefinido_id, nota="Asiento en el 4"),
        ]
    )
    sesion_bd.flush()
    # El predefinido es principal de un hueco y tiene series: aun así no se cuenta.
    del_predefinido = RutinaSlot(
        rutina_id=rutina.id,
        ejercicio_principal_id=ejercicio_predefinido_id,
        orden=1,
        series_objetivo=3,
        reps_min=5,
        reps_max=8,
    )
    del_oculto = RutinaSlot(
        rutina_id=rutina.id,
        ejercicio_principal_id=oculto.id,
        orden=2,
        series_objetivo=3,
        reps_min=5,
        reps_max=8,
    )
    sesion_bd.add_all([del_predefinido, del_oculto])
    sesion_bd.flush()
    terminada = instante("2026-09-01T18:00:00+00:00")

    def sesion(dia, series=(), **campos):
        fila = Entrenamiento(rutina_id=rutina.id, fecha=date(2026, 9, dia), **campos)
        sesion_bd.add(fila)
        sesion_bd.flush()
        for numero, (hueco, ejercicio_id) in enumerate(series, start=1):
            sesion_bd.add(
                Serie(
                    entrenamiento_id=fila.id,
                    slot_id=hueco.id,
                    ejercicio_id=ejercicio_id,
                    numero_serie=numero,
                    peso=Decimal("60"),
                    repeticiones=8,
                )
            )
        sesion_bd.flush()

    sesion(1, terminada_en=terminada)  # cancelada, antes
    sesion(2)  # vacía sin terminar, antes
    sesion(
        5,
        [(del_predefinido, ejercicio_predefinido_id), (del_oculto, oculto.id)],
        terminada_en=terminada,
    )
    sesion(8, [(del_oculto, oculto.id)], terminada_en=terminada)
    sesion(12, terminada_en=terminada)  # cancelada, después
    sesion(14)  # vacía sin terminar, después
    sesion(HOY.day)  # la de hoy, en curso y vacía
    sesion_bd.commit()

    assert resumen(cliente) == {
        "ejercicios": 1,
        "notas": 1,
        "rutinas": 1,
        "programas": 1,
        "sesiones": 2,
        "series": 3,
        "primera_sesion": "2026-09-05",
        "ultima_sesion": "2026-09-08",
    }


def test_el_resumen_hace_las_mismas_consultas_sin_datos_con_poco_y_con_mucho(
    cliente, sesion_bd, hoy_es, ejercicio_predefinido_id
):
    hoy_es(HOY)
    sin_datos = consultas_de(lambda: cliente.get("/datos/resumen"))
    montar_datos(sesion_bd, ejercicio_predefinido_id)
    con_poco = consultas_de(lambda: cliente.get("/datos/resumen"))

    assert importar(cliente, VACIO).status_code == 200
    montar_datos(sesion_bd, ejercicio_predefinido_id, sesiones_extra=10)
    con_mucho = consultas_de(lambda: cliente.get("/datos/resumen"))

    assert sin_datos == con_poco == con_mucho
    assert resumen(cliente)["sesiones"] == 14


# --- 8. Predefinidos ---------------------------------------------------------


def _predefinidos_en_bd(sesion_bd) -> list[tuple]:
    sesion_bd.expire_all()
    return sesion_bd.execute(
        select(
            Ejercicio.id,
            Ejercicio.nombre,
            Ejercicio.grupo_muscular_id,
            Ejercicio.descripcion,
            Ejercicio.oculto_desde,
            Ejercicio.updated_at,
        )
        .where(Ejercicio.es_predefinido.is_(True))
        .order_by(Ejercicio.id)
    ).all()


def test_importar_no_toca_los_predefinidos(cliente, sesion_bd, datos):
    """Con los que usa el archivo. Sin ninguno, es `test_borrar_no_toca_los_predefinidos`."""
    antes = _predefinidos_en_bd(sesion_bd)

    assert importar(cliente, exportado(cliente)).status_code == 200

    despues = _predefinidos_en_bd(sesion_bd)
    assert len(despues) == len(lista_de_predefinidos()["ejercicios"])
    assert despues == antes


def test_los_predefinidos_del_archivo_van_por_nombre_y_no_por_id(
    cliente, sesion_bd, hoy_es, ejercicio_predefinido_id
):
    """El archivo puede venir de otra instalación, donde el mismo predefinido tiene
    otro id: se busca por nombre y no se crea ninguno.
    """
    hoy_es(HOY)
    archivo = {
        **VACIO,
        "predefinidos": [{"id": 4242, "nombre": "Sentadilla con barra"}],
        "notas": [{"ejercicio_id": 4242, "nota": "Barra baja", **MARCA}],
        "rutinas": [
            {
                "id": 1,
                "nombre": "Pierna",
                **MARCA,
                "slots": [
                    {
                        "id": 1,
                        "ejercicio_principal_id": 4242,
                        "orden": 1,
                        "series_objetivo": 5,
                        "reps_min": 5,
                        "reps_max": 5,
                        **MARCA,
                    }
                ],
            }
        ],
    }
    antes = _predefinidos_en_bd(sesion_bd)

    assert importar(cliente, archivo).status_code == 200

    rutina = cliente.get("/rutinas").json()[0]
    assert rutina["slots"][0]["ejercicio_principal"]["id"] == ejercicio_predefinido_id
    notas = cliente.get(f"/ejercicios/{ejercicio_predefinido_id}/notas").json()
    assert [n["nota"] for n in notas] == ["Barra baja"]
    assert _predefinidos_en_bd(sesion_bd) == antes


def test_la_lista_de_ejercicios_del_archivo_solo_trae_los_propios(cliente, sesion_bd, datos):
    """Los predefinidos van aparte, en `predefinidos`, y solo los que se usan. Si
    salieran en `ejercicios`, importar el archivo los duplicaría como propios.
    """
    archivo = exportado(cliente)

    assert [e["nombre"] for e in archivo["ejercicios"]] == [
        "Press inclinado con mancuernas",
        "Remo en máquina vieja",
    ]
    predefinidos = {fila.id for fila in _predefinidos_en_bd(sesion_bd)}
    assert predefinidos.isdisjoint(e["id"] for e in archivo["ejercicios"])


def test_un_predefinido_del_archivo_no_se_confunde_con_un_propio_del_mismo_nombre(
    cliente, sesion_bd, hoy_es, grupo_muscular_id
):
    """Un predefinido del archivo se busca por nombre solo entre los predefinidos.
    Si se buscara entre todos, encontraría el propio que importar va a borrar, y la
    carga apuntaría a un ejercicio que ya no existe (un 500 en vez del 422).
    """
    hoy_es(HOY)
    propio = crear_ejercicio(cliente, grupo_muscular_id, "Press del autor")
    archivo = {
        **VACIO,
        "predefinidos": [{"id": 7, "nombre": "Press del autor"}],
        "notas": [{"ejercicio_id": 7, "nota": "Con pausa", **MARCA}],
    }

    respuesta = importar(cliente, archivo)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": NO_SE_CAMBIA_NADA,
        "errores": [
            "El ejercicio predefinido «Press del autor» no existe en esta versión de la app."
        ],
    }
    assert cliente.get(f"/ejercicios/{propio}").status_code == 200
    assert cliente.get(f"/ejercicios/{propio}/notas").json() == []


def test_con_dos_predefinidos_del_mismo_nombre_el_archivo_va_al_mas_antiguo(
    cliente, hoy_es, ejercicio_predefinido_id
):
    """Ninguna siembra repite un nombre, pero importar no se fía: si hubiera dos
    predefinidos con el nombre del archivo, usa el de id más bajo, con su tipo (aquí
    el repetido es de tiempo: si contara él, el objetivo en repeticiones daría 422).

    Los tests no crean predefinidos (la limpieza no los borra), así que el repetido
    vive en una transacción que se deshace siempre al acabar, pase lo que pase: la API
    usa durante el test una sesión dentro de ella (sus `commit()` son puntos de
    guardado).
    """
    from sqlalchemy.orm import Session

    from app.database import engine, get_db
    from app.main import app

    hoy_es(HOY)
    conexion = engine.connect()
    transaccion = conexion.begin()
    db = Session(bind=conexion, join_transaction_mode="create_savepoint")
    app.dependency_overrides[get_db] = lambda: db
    try:
        original = db.get(Ejercicio, ejercicio_predefinido_id)
        repetido = Ejercicio(
            nombre=original.nombre,
            grupo_muscular_id=original.grupo_muscular_id,
            es_predefinido=True,
            tipo_registro="tiempo",
        )
        db.add(repetido)
        db.flush()
        assert repetido.id > ejercicio_predefinido_id
        respuesta = cliente.post(
            "/rutinas",
            json={
                "nombre": "Leg",
                "slots": [{"ejercicio_principal_id": ejercicio_predefinido_id, **objetivo()}],
            },
        )
        assert respuesta.status_code == 201, respuesta.text

        importada = importar(cliente, exportado(cliente))

        assert importada.status_code == 200, importada.text
        [rutina] = cliente.get("/rutinas").json()
        assert rutina["slots"][0]["ejercicio_principal"]["id"] == ejercicio_predefinido_id
    finally:
        app.dependency_overrides.pop(get_db, None)
        db.close()
        transaccion.rollback()
        conexion.close()


# --- 9. Guarda de columnas ---------------------------------------------------
#
# Si se añade una columna a una tabla que se exporta y no se lleva al archivo, la
# copia la perdería en silencio. Cada columna tiene que estar en su modelo del
# formato o en la lista de lo que no se exporta a propósito (y entonces se piensa).

FORMATO_DE = {
    Ejercicio: EjercicioDeArchivo,
    NotaEjercicio: NotaDeArchivo,
    Rutina: RutinaDeArchivo,
    RutinaPeriodoOculto: PeriodoOcultoDeArchivo,
    RutinaSlot: SlotDeArchivo,
    SlotAlternativa: AlternativaDeHueco,
    Programa: ProgramaDeArchivo,
    ProgramaDia: DiaDeArchivo,
    ProgramaPeriodo: PeriodoDeArchivo,
    ExcepcionDelPlan: ExcepcionDeArchivo,
    Entrenamiento: EntrenamientoDeArchivo,
    Serie: SerieDeArchivo,
}

# Columna → por qué no está con ese nombre en el formato.
NO_SE_EXPORTA = {
    Ejercicio: {
        "es_predefinido": "los propios nunca lo son; los predefinidos van aparte",
        "grupo_muscular_id": "va por nombre, en grupo_muscular",
    },
    NotaEjercicio: {"id": "nada la referencia"},
    RutinaSlot: {"rutina_id": "va dentro de su rutina"},
    RutinaPeriodoOculto: {"id": "nada la referencia", "rutina_id": "va dentro de su rutina"},
    Programa: {"id": "nada la referencia"},
    ProgramaDia: {"id": "nada la referencia", "programa_id": "va dentro de su programa"},
    ProgramaPeriodo: {"id": "nada la referencia", "programa_id": "va dentro de su programa"},
    ExcepcionDelPlan: {"id": "nada la referencia"},
    Entrenamiento: {"id": "nada la referencia"},
    Serie: {"id": "nada la referencia", "entrenamiento_id": "va dentro de su sesión"},
    # Cada comodín va en `alternativas` de su hueco, con su ejercicio y su objetivo.
    SlotAlternativa: {"id": "nada la referencia", "slot_id": "va dentro de su hueco"},
}

# Tablas que no se exportan enteras.
TABLAS_FUERA = {"grupos_musculares", "alembic_version"}


@pytest.mark.parametrize("modelo", list(FORMATO_DE), ids=lambda m: m.__name__)
def test_cada_columna_de_una_tabla_exportada_esta_en_el_formato_o_excluida(modelo):
    columnas = set(modelo.__table__.columns.keys())
    en_formato = set(FORMATO_DE[modelo].model_fields)
    excluidas = set(NO_SE_EXPORTA.get(modelo, {}))

    assert columnas - en_formato - excluidas == set()
    # Una exclusión que ya está en el formato (o que ya no es columna) sobra.
    assert excluidas & en_formato == set()
    assert excluidas <= columnas


def test_cada_tabla_esta_en_el_formato_o_fuera_a_proposito():
    exportadas = {modelo.__tablename__ for modelo in FORMATO_DE}

    assert set(Base.metadata.tables) - exportadas - TABLAS_FUERA == set()


# --- 10. Borrar todo (`DELETE /datos`) ----------------------------------------
#
# Usa el mismo `borrar_todo` que importar, con sentencias directas y sin ids
# concretos: un `WHERE` mal puesto en los ejercicios se llevaría los predefinidos, y
# uno de menos dejaría algo colgado. Tras borrar se tiene que poder empezar de cero
# sin chocar con nada que quedara (un periodo abierto, la sesión de hoy, un nombre
# de rutina).


def borrar(cliente):
    respuesta = cliente.delete("/datos")
    assert respuesta.status_code == 204, respuesta.text
    assert respuesta.content == b""


def test_borrar_no_deja_ninguna_fila_ni_hijos_sueltos(cliente, sesion_bd, datos):
    """Se mira cada tabla entera, no a través de su padre: un hijo que se quedara
    sin él (un hueco, un comodín, un día, una serie) también saldría.
    """
    antes = _foto(sesion_bd)
    # Que no pase por estar ya vacío: el escenario llena las 12 tablas.
    assert all(antes.values()), [tabla for tabla, filas in antes.items() if not filas]

    borrar(cliente)

    assert _foto(sesion_bd) == {tabla: [] for tabla in antes}


def test_borrar_no_toca_los_predefinidos(cliente, sesion_bd, datos):
    antes = _predefinidos_en_bd(sesion_bd)

    borrar(cliente)

    despues = _predefinidos_en_bd(sesion_bd)
    assert len(despues) == len(lista_de_predefinidos()["ejercicios"])
    assert despues == antes


def test_tras_borrar_se_puede_empezar_de_cero(cliente, datos, ejercicio_predefinido_id):
    """El escenario tenía una rutina «Push», un periodo abierto y la sesión de hoy en
    curso: si algo de eso quedara, crear la rutina, activar un programa o empezar hoy
    chocaría con sus restricciones.
    """
    borrar(cliente)

    rutina = cliente.post("/rutinas", json={"nombre": "Push"})
    assert rutina.status_code == 201, rutina.text
    rutina_id = rutina.json()["id"]
    programa = cliente.post(
        "/programas",
        json={
            "nombre": "PPL",
            "activar": True,
            "dias": [{"dia_semana": HOY.isoweekday(), "rutina_id": rutina_id}],
        },
    )
    assert programa.status_code == 201, programa.text
    hoy = cliente.get("/plan/hoy").json()
    assert (hoy["situacion"], hoy["sesion"]) == ("entrenamiento", None)

    sesion = entrenar(cliente, HOY, rutina_id)
    assert sesion.status_code == 201, sesion.text
    serie = serie_en(cliente, sesion.json()["id"], ejercicio_predefinido_id)
    assert serie.status_code == 201, serie.text

    assert resumen(cliente) == {
        **CERO,
        "rutinas": 1,
        "programas": 1,
        "sesiones": 1,
        "series": 1,
        "primera_sesion": HOY.isoformat(),
        "ultima_sesion": HOY.isoformat(),
    }


def test_borrar_hace_las_mismas_consultas_sin_datos_con_poco_y_con_mucho(
    cliente, sesion_bd, hoy_es, ejercicio_predefinido_id
):
    """Sentencias directas, una por tabla: si `borrar_todo` pasara a cargar y borrar
    objeto a objeto, crecería con los datos.
    """
    hoy_es(HOY)

    def borrar_y_contar() -> int:
        def peticion():
            borrar(cliente)
            # `consultas_de` espera un 200; el 204 ya lo ha comprobado `borrar`.
            return SimpleNamespace(status_code=200, text="")

        return consultas_de(peticion)

    sin_datos = borrar_y_contar()
    montar_datos(sesion_bd, ejercicio_predefinido_id)
    con_poco = borrar_y_contar()
    sesion_bd.expire_all()
    montar_datos(sesion_bd, ejercicio_predefinido_id, sesiones_extra=10)
    con_mucho = borrar_y_contar()

    assert sin_datos == con_poco == con_mucho
    assert resumen(cliente) == CERO
