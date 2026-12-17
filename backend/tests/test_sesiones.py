"""Tests de la sesión en curso: `terminada_en`, `en_curso`, `POST .../terminar`,
los filtros del listado y la regla de una sesión por día.

"En curso" depende de qué día es hoy, así que todo el archivo congela el reloj del
backend (`app.fechas`) en `HOY`. Calcularlo con `hoy()` al importar el módulo
fallaría si la tanda cruzara la medianoche.
"""

from datetime import date, datetime, time, timedelta, timezone

import pytest

from app.seguimiento import borrar_descartables
from tests.ayudas import (
    borrar_sesion,
    consultas_de,
    crear_ejercicio,
    crear_rutina,
    en_la_consulta,
    en_texto,
    entrenar,
    ids_de_series,
    rango_invertido,
    serie_en,
    todavia_no_ha_llegado,
)
from tests.semana import HOY, LUNES_14, MARTES_15, con_una_serie, seguimiento
from tests.semana import sesion as sesion_del_plan

AYER = HOY - timedelta(days=1)


@pytest.fixture(autouse=True)
def reloj_congelado(hoy_es):
    hoy_es(HOY)


def empezar(cliente, fecha=HOY) -> dict:
    respuesta = entrenar(cliente, fecha)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def terminar(cliente, entrenamiento_id) -> dict:
    respuesta = cliente.post(f"/entrenamientos/{entrenamiento_id}/terminar")
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


# --- En curso y terminada ------------------------------------------------


def test_terminar_la_saca_de_en_curso_y_terminar_dos_veces_conserva_la_primera_hora(cliente):
    """`terminada_en` es el instante real en que se termina (con su zona), no la
    fecha congelada de los tests: el reloj de `app.fechas` solo decide el día.
    """
    empezada = empezar(cliente)
    assert (empezada["terminada_en"], empezada["en_curso"]) == (None, True)

    antes = datetime.now(timezone.utc)
    primera = terminar(cliente, empezada["id"])
    despues = datetime.now(timezone.utc)
    segunda = terminar(cliente, empezada["id"])

    terminada_en = datetime.fromisoformat(primera["terminada_en"])
    assert terminada_en.tzinfo is not None
    assert antes <= terminada_en <= despues
    assert primera["en_curso"] is False
    assert segunda["terminada_en"] == primera["terminada_en"]


def test_una_sesion_de_ayer_sin_terminar_no_esta_en_curso(cliente):
    """Una sesión que se quedó abierta de un día para otro cuenta como terminada,
    sin que nadie tenga que cerrarla.
    """
    sesion = empezar(cliente, AYER)

    assert sesion["terminada_en"] is None
    assert sesion["en_curso"] is False


def test_una_sesion_terminada_admite_mas_series(cliente, grupo_muscular_id):
    """Terminada no es cerrada: corregir un día ya pasado añade o cambia series."""
    ejercicio_id = crear_ejercicio(cliente, grupo_muscular_id)
    sesion_id = terminar(cliente, empezar(cliente)["id"])["id"]

    respuesta = serie_en(cliente, sesion_id, ejercicio_id)

    assert respuesta.status_code == 201, respuesta.text
    sesion = cliente.get(f"/entrenamientos/{sesion_id}").json()
    assert [s["id"] for s in sesion["series"]] == [respuesta.json()["id"]]
    assert sesion["terminada_en"] is not None


# --- Una sesión por día --------------------------------------------------


def test_con_una_sesion_en_curso_no_se_puede_empezar_otra_hoy(cliente):
    abierta = empezar(cliente)

    respuesta = entrenar(cliente, HOY)

    assert respuesta.status_code == 409
    # Dice cuál es y que está en curso, para que la pantalla ofrezca continuarla.
    assert respuesta.json()["detail"] == {
        "mensaje": "Ya hay una sesión en curso hoy. Termínala o cancélala antes de empezar otra.",
        "entrenamiento_id": abierta["id"],
        "en_curso": True,
    }
    assert [s["id"] for s in cliente.get("/entrenamientos").json()] == [abierta["id"]]


def test_terminada_la_sesion_de_hoy_no_se_puede_empezar_otra(cliente, grupo_muscular_id):
    """Se entrena una rutina al día: terminar la de hoy no deja el día libre."""
    sesion = empezar(cliente)
    con_una_serie(cliente, grupo_muscular_id, sesion["id"])
    terminar(cliente, sesion["id"])

    respuesta = entrenar(cliente, HOY)

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == {
        "mensaje": "Ese día ya tiene una sesión, y se entrena una rutina al día. Para usarlo,"
        " cambia antes la fecha de la otra desde su día en el historial.",
        "entrenamiento_id": sesion["id"],
        "en_curso": False,
    }
    assert [s["id"] for s in cliente.get("/entrenamientos").json()] == [sesion["id"]]


def test_una_sesion_de_hoy_terminada_sin_series_no_ocupa_el_dia(cliente):
    """Sin nada hecho cuenta como cancelada: el día queda libre y se borra al
    empezar otra.
    """
    vacia = terminar(cliente, empezar(cliente)["id"])

    assert entrenar(cliente, HOY).status_code == 201
    assert cliente.get(f"/entrenamientos/{vacia['id']}").status_code == 404


def test_una_sesion_pasada_sin_series_no_ocupa_su_dia(cliente):
    vacia = empezar(cliente, AYER)

    assert entrenar(cliente, AYER).status_code == 201
    assert cliente.get(f"/entrenamientos/{vacia['id']}").status_code == 404


def test_una_sesion_abierta_solo_ocupa_su_dia(cliente):
    """Una de ayer sin terminar no impide empezar la de hoy, y con la de hoy en curso
    se puede apuntar otro día pasado: registrar lo que se hizo no es empezar a entrenar.
    """
    empezar(cliente, AYER)

    assert entrenar(cliente, HOY).status_code == 201
    assert entrenar(cliente, AYER - timedelta(days=1)).status_code == 201


def test_no_se_puede_mover_una_sesion_al_dia_de_una_en_curso(cliente, grupo_muscular_id):
    """La de hoy está vacía, pero en curso: ocupa el día. El 409 dice cuál es. Con una
    que no está en curso, en `test_con_el_dia_nuevo_ocupado_da_409_y_no_guarda_nada`.
    """
    de_hoy = empezar(cliente)
    de_ayer = empezar(cliente, AYER)
    con_una_serie(cliente, grupo_muscular_id, de_ayer["id"])

    respuesta = cliente.put(
        f"/entrenamientos/{de_ayer['id']}",
        json={"fecha": HOY.isoformat()},
    )

    assert respuesta.status_code == 409
    # El aviso habla de la sesión que se mueve y va bajo la fecha.
    assert respuesta.json()["detail"] == {
        "mensaje": f"El {en_texto(HOY)} ya tiene una sesión empezada, y solo se hace una por"
        " día. Termínala o cancélala desde la pestaña Entrenar antes de mover esta.",
        "campo": "fecha",
        "entrenamiento_id": de_hoy["id"],
        "en_curso": True,
    }
    assert cliente.get(f"/entrenamientos/{de_ayer['id']}").json()["fecha"] == AYER.isoformat()


def test_mover_una_sesion_al_dia_de_una_cancelada_borra_la_cancelada(cliente, grupo_muscular_id):
    """Una sesión sin series de un día pasado está cancelada y no ocupa su fecha,
    tampoco al corregir la fecha de otra: se borra para dejar sitio, como al crear
    una nueva (y no sale el 500 de `entrenamientos_fecha_key`).
    """
    cancelada = empezar(cliente, AYER)
    otra = empezar(cliente, AYER - timedelta(days=1))
    con_una_serie(cliente, grupo_muscular_id, otra["id"])

    respuesta = cliente.put(f"/entrenamientos/{otra['id']}", json={"fecha": AYER.isoformat()})

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["fecha"] == AYER.isoformat()
    assert len(respuesta.json()["series"]) == 1
    assert cliente.get(f"/entrenamientos/{cancelada['id']}").status_code == 404


def test_editar_la_propia_sesion_en_curso_no_choca_consigo_misma(cliente):
    sesion = empezar(cliente)

    respuesta = cliente.put(
        f"/entrenamientos/{sesion['id']}",
        json={"fecha": HOY.isoformat(), "notas": "Buen día"},
    )

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["notas"] == "Buen día"


# --- Salir de una sesión sin series (`si_vacia`) y barrer las descartables ---


def test_borrar_con_si_vacia_borra_una_sesion_pasada_sin_series(cliente):
    vacia = empezar(cliente, AYER)

    respuesta = cliente.delete(f"/entrenamientos/{vacia['id']}", params={"si_vacia": True})

    assert respuesta.status_code == 204
    assert cliente.get(f"/entrenamientos/{vacia['id']}").status_code == 404


def test_borrar_con_si_vacia_no_toca_una_sesion_con_series(cliente, grupo_muscular_id):
    """Si al salir aún se estaba guardando una serie, el servidor ya la tiene: el 409
    la protege. Sin el parámetro, el borrado de siempre (con sus series).
    """
    sesion = empezar(cliente, AYER)
    con_una_serie(cliente, grupo_muscular_id, sesion["id"])

    respuesta = cliente.delete(f"/entrenamientos/{sesion['id']}", params={"si_vacia": True})

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == (
        "Esta sesión ya tiene series apuntadas, así que no se ha borrado."
    )
    assert len(cliente.get(f"/entrenamientos/{sesion['id']}").json()["series"]) == 1
    assert borrar_sesion(cliente, sesion["id"]).status_code == 204


def test_borrar_con_si_vacia_una_sesion_que_no_existe_da_404(cliente):
    respuesta = cliente.delete("/entrenamientos/999999", params={"si_vacia": True})

    assert (respuesta.status_code, respuesta.json()["detail"]) == (
        404,
        "Esta sesión ya no existe. Puede que la hayas cancelado o borrado.",
    )


def test_salir_de_un_dia_pasado_registrado_sin_series_lo_deja_sin_hacer(cliente, ppl):
    """El caso de quien abre «registrar una sesión pasada» de un día del plan y sale
    sin apuntar nada: la sesión desaparece y el día sigue sin hacer.
    """
    registrada = sesion_del_plan(cliente, MARTES_15, ppl["Push"], cubre_fecha=LUNES_14)
    assert registrada.status_code == 201, registrada.text

    respuesta = cliente.delete(
        f"/entrenamientos/{registrada.json()['id']}", params={"si_vacia": True}
    )

    assert respuesta.status_code == 204
    assert cliente.get("/entrenamientos").json() == []
    assert seguimiento(cliente, LUNES_14)[LUNES_14]["estado"] == "sin_hacer"


# --- Borrar una sesión: solo con las series que se han visto -----------------------
#
# Con la sesión abierta en dos pestañas, la que borra puede no enseñar una serie
# apuntada en la otra. Antes se borraba con las demás, sin que nadie la hubiera visto.


def con_series(cliente, grupo_muscular_id, cuantas) -> tuple[dict, list[int]]:
    """Una sesión de ayer con esas series de Press banca: cómo se lee y sus ids."""
    sesion_id = empezar(cliente, AYER)["id"]
    press = crear_ejercicio(cliente, grupo_muscular_id)
    for numero in range(1, cuantas + 1):
        assert serie_en(cliente, sesion_id, press, numero=numero).status_code == 201
    return leida(cliente, sesion_id), ids_de_series(cliente, sesion_id)


def leida(cliente, sesion_id) -> dict:
    respuesta = cliente.get(f"/entrenamientos/{sesion_id}")
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


@pytest.mark.parametrize(
    "vistas, sin_ver",
    [(2, "una serie que no salía"), (1, "2 series que no salían"), (0, "3 series que no salían")],
    ids=["falta una", "faltan dos", "no salía ninguna"],
)
def test_borrar_una_sesion_con_una_serie_sin_ver_da_409_y_no_la_borra(
    cliente, grupo_muscular_id, vistas, sin_ver
):
    """Con `conocidas` vacío, la pantalla dice que no enseñaba ninguna: también protege."""
    sesion, ids = con_series(cliente, grupo_muscular_id, 3)

    respuesta = borrar_sesion(cliente, sesion["id"], conocidas=ids[:vistas])

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": f"Esta sesión tiene {sin_ver} en esta pantalla, así que no se ha borrado."
        " Revisa las series y vuelve a intentarlo.",
        "campo": "series",
    }
    assert leida(cliente, sesion["id"]) == sesion


def test_borrar_una_sesion_con_todas_sus_series_conocidas_la_borra(cliente, grupo_muscular_id):
    """Una conocida que ya no existe (borrada en la otra pestaña) no estorba."""
    sesion, ids = con_series(cliente, grupo_muscular_id, 3)
    borrada = cliente.delete(f"/entrenamientos/{sesion['id']}/series/{ids[0]}")
    assert borrada.status_code == 204

    respuesta = borrar_sesion(cliente, sesion["id"], conocidas=ids)

    assert respuesta.status_code == 204, respuesta.text
    assert cliente.get(f"/entrenamientos/{sesion['id']}").status_code == 404


def test_borrar_una_sesion_con_las_mismas_series_en_numero_pero_otras_da_409(
    cliente, grupo_muscular_id
):
    """En la otra pestaña se borra una y se apunta otra: la cuenta cuadra, pero la nueva
    no se ha visto. Por eso se mandan los ids y no cuántas había.
    """
    sesion, ids = con_series(cliente, grupo_muscular_id, 2)
    press = sesion["series"][0]["ejercicio"]["id"]
    assert cliente.delete(f"/entrenamientos/{sesion['id']}/series/{ids[1]}").status_code == 204
    assert serie_en(cliente, sesion["id"], press, numero=2).status_code == 201
    antes = leida(cliente, sesion["id"])
    assert len(antes["series"]) == len(ids)

    respuesta = borrar_sesion(cliente, sesion["id"], conocidas=ids)

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": "Esta sesión tiene una serie que no salía en esta pantalla, así que no se ha"
        " borrado. Revisa las series y vuelve a intentarlo.",
        "campo": "series",
    }
    assert leida(cliente, sesion["id"]) == antes


@pytest.mark.parametrize("cuantas", [0, 1])
def test_borrar_una_sesion_sin_decir_las_conocidas_da_422_y_no_la_borra(
    cliente, grupo_muscular_id, cuantas
):
    """Obligatorio también sin series: si no, quien se olvidara de mandarlo no se
    enteraría hasta borrar lo que no debe.
    """
    sesion, _ = con_series(cliente, grupo_muscular_id, cuantas)

    respuesta = cliente.delete(f"/entrenamientos/{sesion['id']}")

    assert (respuesta.status_code, respuesta.json()["detail"]) == (
        422,
        "Falta decir qué series tiene la sesión que se va a borrar.",
    )
    assert leida(cliente, sesion["id"]) == sesion


@pytest.mark.parametrize(
    "mal", ["{},", ",{}", "{0},,{0}", "{0}, {0}", "{0};{0}", "-{}", "{}.0", "x"]
)
def test_borrar_una_sesion_con_conocidas_mal_escritas_da_422(cliente, grupo_muscular_id, mal):
    sesion, ids = con_series(cliente, grupo_muscular_id, 1)

    respuesta = cliente.delete(
        f"/entrenamientos/{sesion['id']}", params={"conocidas": mal.format(en_la_consulta(ids))}
    )

    assert respuesta.status_code == 422, respuesta.text
    assert [(e["loc"], e["type"]) for e in respuesta.json()["detail"]] == [
        (["query", "conocidas"], "string_pattern_mismatch")
    ]
    assert leida(cliente, sesion["id"]) == sesion


def test_borrar_descartables_borra_las_vacias_que_ya_no_estan_en_curso(cliente, sesion_bd):
    abierta_pasada = empezar(cliente, AYER)
    terminada_pasada = terminar(cliente, empezar(cliente, AYER - timedelta(days=1))["id"])
    terminada_hoy = terminar(cliente, empezar(cliente)["id"])

    borrar_descartables(sesion_bd)
    sesion_bd.commit()

    for borrada in (abierta_pasada, terminada_pasada, terminada_hoy):
        assert cliente.get(f"/entrenamientos/{borrada['id']}").status_code == 404


def test_borrar_descartables_conserva_la_vacia_en_curso_y_las_que_tienen_series(
    cliente, sesion_bd, grupo_muscular_id
):
    en_curso = empezar(cliente)
    con_series = [
        empezar(cliente, AYER),
        terminar(cliente, empezar(cliente, AYER - timedelta(days=1))["id"]),
    ]
    for sesion_con_series in con_series:
        con_una_serie(cliente, grupo_muscular_id, sesion_con_series["id"])
    # Una cancelada de relleno, para ver que el barrido sí corre.
    cancelada = empezar(cliente, AYER - timedelta(days=2))

    borrar_descartables(sesion_bd)
    sesion_bd.commit()

    for conservada in (en_curso, *con_series):
        assert cliente.get(f"/entrenamientos/{conservada['id']}").status_code == 200
    assert cliente.get(f"/entrenamientos/{cancelada['id']}").status_code == 404


def test_borrar_descartables_conserva_la_de_hoy_con_series_terminada(
    cliente, sesion_bd, grupo_muscular_id
):
    de_hoy = empezar(cliente)
    con_una_serie(cliente, grupo_muscular_id, de_hoy["id"])
    terminar(cliente, de_hoy["id"])

    borrar_descartables(sesion_bd)
    sesion_bd.commit()

    assert cliente.get(f"/entrenamientos/{de_hoy['id']}").status_code == 200


# --- Una sesión sin series pero con nota ---------------------------------
#
# Está cancelada (no cuenta para nada), pero no es descartable: al salir sin apuntar
# nada se pregunta si borrarla, y si se conserva no la tira nadie por su cuenta. Su
# nota pasa a la sesión que ocupe su fecha.

NOTA = "Me dolía el hombro"


def con_nota(cliente, fecha=AYER, nota=NOTA) -> dict:
    respuesta = entrenar(cliente, fecha, notas=nota)
    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["notas"] == nota
    return respuesta.json()


def test_borrar_con_si_vacia_no_toca_una_sesion_sin_series_con_nota(cliente):
    """Al salir, quien tiene una nota pregunta antes; si la nota se guardó mientras se
    salía, el 409 la protege. El *Borrar* del diálogo usa el borrado sin `si_vacia`.
    """
    sesion = con_nota(cliente)

    respuesta = cliente.delete(f"/entrenamientos/{sesion['id']}", params={"si_vacia": True})

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == "Esta sesión tiene una nota, así que no se ha borrado."
    assert cliente.get(f"/entrenamientos/{sesion['id']}").json()["notas"] == NOTA
    assert borrar_sesion(cliente, sesion["id"]).status_code == 204
    assert cliente.get(f"/entrenamientos/{sesion['id']}").status_code == 404


def test_borrar_con_si_vacia_con_series_y_nota_avisa_de_las_series(cliente, grupo_muscular_id):
    """Primero las series, después la nota: con las dos, el aviso es el de las series."""
    sesion = con_nota(cliente)
    con_una_serie(cliente, grupo_muscular_id, sesion["id"])

    respuesta = cliente.delete(f"/entrenamientos/{sesion['id']}", params={"si_vacia": True})

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == (
        "Esta sesión ya tiene series apuntadas, así que no se ha borrado."
    )


def test_borrar_descartables_conserva_la_cancelada_con_nota(cliente, sesion_bd):
    con_la_nota = con_nota(cliente)
    terminada_con_nota = terminar(cliente, con_nota(cliente, AYER - timedelta(days=1))["id"])
    sin_nota = empezar(cliente, AYER - timedelta(days=2))

    borrar_descartables(sesion_bd)
    sesion_bd.commit()

    for conservada in (con_la_nota, terminada_con_nota):
        respuesta = cliente.get(f"/entrenamientos/{conservada['id']}")
        assert respuesta.status_code == 200
        assert respuesta.json()["notas"] == NOTA
    assert cliente.get(f"/entrenamientos/{sin_nota['id']}").status_code == 404


def test_descartable_dice_lo_mismo_en_sql_que_en_python(
    cliente, sesion_bd, ejercicio_predefinido_id
):
    """`descartable_sql` (exportar, importar) va en pareja con `es_descartable`
    (recuperar, adelantar, planificar): si una cambia y la otra no, la misma sesión se
    tiraría por un camino y se conservaría por otro. Se comparan con y sin series, con
    y sin nota, de hoy (en curso y terminada) y de días pasados.
    """
    from sqlalchemy import select

    from app.models import Entrenamiento
    from app.seguimiento import descartable_sql, es_descartable

    def comparar() -> set:
        sesion_bd.expire_all()
        sesiones = sesion_bd.scalars(select(Entrenamiento)).all()
        descartables = set(sesion_bd.scalars(select(Entrenamiento.id).where(descartable_sql())))
        assert len(sesiones) == 6
        assert descartables == {s.id for s in sesiones if es_descartable(s)}
        return descartables

    ids = {}
    for dias_atras, series, nota in [
        (0, False, NOTA),
        (1, False, None),
        (2, False, NOTA),
        (3, True, NOTA),
        (4, True, None),
        (5, False, None),
    ]:
        sesion = entrenar(cliente, HOY - timedelta(days=dias_atras), notas=nota).json()
        ids[dias_atras] = sesion["id"]
        if series:
            serie_en(cliente, sesion["id"], ejercicio_predefinido_id)
    terminar(cliente, ids[5])

    assert comparar() == {ids[1], ids[5]}

    # La de hoy, vacía y con nota, deja de estar en curso: cancelada, pero no descartable.
    terminar(cliente, ids[0])
    assert comparar() == {ids[1], ids[5]}


@pytest.mark.parametrize(
    "propia, queda",
    [(None, NOTA), ("Hoy sí", "Hoy sí")],
    ids=["sin_nota_propia", "con_nota_propia"],
)
def test_registrar_el_dia_de_una_cancelada_con_nota_se_queda_con_su_nota(cliente, propia, queda):
    """La cancelada con nota se conservó a propósito y no sale en el calendario: al
    volver a registrar ese día se borra (deja el día libre) y su nota pasa a la nueva,
    salvo que la nueva traiga la suya.
    """
    cancelada = con_nota(cliente)

    respuesta = entrenar(cliente, AYER, notas=propia)

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["notas"] == queda
    assert cliente.get(f"/entrenamientos/{cancelada['id']}").status_code == 404


@pytest.mark.parametrize(
    "propia, queda",
    [(None, NOTA), ("Hoy sí", "Hoy sí")],
    ids=["sin_nota_propia", "con_nota_propia"],
)
def test_mover_una_sesion_al_dia_de_una_cancelada_con_nota_se_queda_con_su_nota(
    cliente, grupo_muscular_id, propia, queda
):
    cancelada = con_nota(cliente)
    otra = empezar(cliente, AYER - timedelta(days=1))
    con_una_serie(cliente, grupo_muscular_id, otra["id"])
    cuerpo = {"fecha": AYER.isoformat()}
    if propia is not None:
        cuerpo["notas"] = propia

    respuesta = cliente.put(f"/entrenamientos/{otra['id']}", json=cuerpo)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["notas"] == queda
    assert len(respuesta.json()["series"]) == 1
    assert cliente.get(f"/entrenamientos/{cancelada['id']}").status_code == 404


# --- Filtros del listado -------------------------------------------------


def test_el_listado_sin_terminar_da_las_de_dias_pasados_abiertas_con_series_o_vacias(
    cliente, ejercicio_predefinido_id
):
    """Las de un día pasado que se quedaron sin terminar: las que tienen algo
    apuntado (quizá se dejaron a medias) y también las vacías (quizá se abrieron
    para apuntar un día pasado y se olvidaron; E1 las marca como *vacía*). Antes
    las vacías no salían. Ni la de hoy (sigue en curso) ni las terminadas. De la
    más reciente a la más antigua.
    """

    def con_serie(sesion):
        serie_en(cliente, sesion["id"], ejercicio_predefinido_id, peso=40, repeticiones=10)
        return sesion

    a_medias = con_serie(empezar(cliente, AYER))
    terminar(cliente, con_serie(empezar(cliente, HOY - timedelta(days=2)))["id"])
    vacia = empezar(cliente, HOY - timedelta(days=3))
    con_serie(empezar(cliente))

    respuesta = cliente.get("/entrenamientos", params={"sin_terminar": True})

    assert [sesion["id"] for sesion in respuesta.json()] == [a_medias["id"], vacia["id"]]
    assert respuesta.json()[1]["series"] == []


def test_el_listado_sin_terminar_no_da_la_vacia_terminada_ni_la_vacia_de_hoy(cliente):
    terminar(cliente, empezar(cliente, AYER)["id"])
    empezar(cliente)

    assert cliente.get("/entrenamientos", params={"sin_terminar": True}).json() == []


def test_cancelada_y_en_curso_dicen_lo_mismo_en_sql_que_en_python(
    cliente, sesion_bd, ejercicio_predefinido_id
):
    """`cancelada_sql` y `en_curso_sql` (para un WHERE) van en pareja con
    `esta_cancelada` y `Entrenamiento.en_curso`. Si una regla cambia y la otra no,
    borrar una rutina, el aviso y el seguimiento dirían cosas distintas de la misma
    sesión. Se comparan con todos los casos: con y sin series, de hoy y de días
    pasados, terminadas y sin terminar.

    Son seis, pero la de hoy abierta y vacía y la de hoy terminada y vacía no caben a
    la vez (una sesión al día): se compara con la de hoy abierta, se termina y se
    vuelve a comparar.
    """
    from sqlalchemy import select

    from app.models import Entrenamiento
    from app.seguimiento import cancelada_sql, en_curso_sql, esta_cancelada

    def comparar() -> tuple[set, set]:
        sesion_bd.expire_all()
        sesiones = sesion_bd.scalars(select(Entrenamiento)).all()
        canceladas = set(sesion_bd.scalars(select(Entrenamiento.id).where(cancelada_sql())))
        en_curso = set(sesion_bd.scalars(select(Entrenamiento.id).where(en_curso_sql())))
        assert len(sesiones) == 5
        assert canceladas == {s.id for s in sesiones if esta_cancelada(s)}
        assert en_curso == {s.id for s in sesiones if s.en_curso}
        # Que la comparación no sea trivial: hay sesiones de las dos clases.
        assert 0 < len(canceladas) < len(sesiones)
        return canceladas, en_curso

    ids = {}
    for dias_atras, series, terminada in [
        (0, False, False),
        (1, False, False),
        (2, False, True),
        (3, True, False),
        (4, True, True),
    ]:
        sesion = empezar(cliente, HOY - timedelta(days=dias_atras))
        ids[dias_atras] = sesion["id"]
        if series:
            serie_en(cliente, sesion["id"], ejercicio_predefinido_id)
        if terminada:
            terminar(cliente, sesion["id"])

    # Con la de hoy abierta y vacía: en curso, no cancelada.
    canceladas, en_curso = comparar()
    assert en_curso == {ids[0]}
    assert ids[0] not in canceladas

    # Con la de hoy terminada y vacía: ya no está en curso, así que es cancelada.
    terminar(cliente, ids[0])
    canceladas, en_curso = comparar()
    assert en_curso == set()
    assert ids[0] in canceladas


def test_el_listado_por_rutina_con_limite_da_sus_ultimas_sesiones(cliente):
    """Lo que usa el día del historial para comparar su volumen con la sesión
    anterior de la misma rutina, sin pedir todo el historial.
    """
    push, pull = crear_rutina(cliente, "Push"), crear_rutina(cliente, "Pull")

    def sesion(rutina_id, dias_atras):
        fecha = (HOY - timedelta(days=dias_atras)).isoformat()
        respuesta = cliente.post("/entrenamientos", json={"fecha": fecha, "rutina_id": rutina_id})
        assert respuesta.status_code == 201, respuesta.text
        return respuesta.json()["id"]

    antigua = sesion(push, 9)
    sesion(pull, 5)
    reciente = sesion(push, 2)

    todas = cliente.get("/entrenamientos", params={"rutina_id": push}).json()
    una = cliente.get("/entrenamientos", params={"rutina_id": push, "limite": 1}).json()

    assert [s["id"] for s in todas] == [reciente, antigua]
    assert [s["id"] for s in una] == [reciente]
    # El límite va de 1 a 500, como el del historial.
    for limite in (0, 501):
        fuera = cliente.get("/entrenamientos", params={"rutina_id": push, "limite": limite})
        assert fuera.status_code == 422, (limite, fuera.text)
        assert [e["loc"] for e in fuera.json()["detail"]] == [["query", "limite"]]


def test_el_listado_filtra_por_rango_de_fechas_incluidos_los_extremos(cliente):
    for dias in (0, 1, 2, 3):
        empezar(cliente, HOY - timedelta(days=dias + 10))

    respuesta = cliente.get(
        "/entrenamientos",
        params={
            "desde": (HOY - timedelta(days=12)).isoformat(),
            "hasta": (HOY - timedelta(days=11)).isoformat(),
        },
    )

    fechas = [sesion["fecha"] for sesion in respuesta.json()]
    assert fechas == [
        (HOY - timedelta(days=11)).isoformat(),
        (HOY - timedelta(days=12)).isoformat(),
    ]


def test_el_listado_con_el_rango_invertido_da_422(cliente):
    respuesta = cliente.get(
        "/entrenamientos", params={"desde": HOY.isoformat(), "hasta": AYER.isoformat()}
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == rango_invertido(HOY, AYER)


# --- La rutina y las series de cada sesión --------------------------------


def test_el_listado_sin_terminar_nombra_la_rutina_aunque_este_oculta(cliente):
    """«Sin terminar» nombra la rutina de cada sesión, y una oculta no está en la lista
    de rutinas de la pantalla de hoy: la sesión la trae con su nombre y desde cuándo
    está oculta. Antes solo traía `rutina_id`, y la fila se quedaba sin nombre.
    """
    push = crear_rutina(cliente, "Push")
    sesion = entrenar(cliente, AYER, push).json()
    oculta = cliente.delete(f"/rutinas/{push}?modo=ocultar")
    assert oculta.status_code == 204, oculta.text

    respuesta = cliente.get("/entrenamientos", params={"sin_terminar": True})

    assert respuesta.status_code == 200, respuesta.text
    [listada] = respuesta.json()
    assert listada["id"] == sesion["id"]
    assert listada["rutina_id"] == push
    assert listada["rutina"] == {"id": push, "nombre": "Push", "oculto_desde": HOY.isoformat()}


def test_cada_respuesta_de_una_sesion_trae_su_rutina(cliente):
    """POST, GET, PUT y `/terminar` devuelven la sesión con su rutina, visible aquí
    (`oculto_desde` nulo), y con el mismo `rutina_id` de siempre.
    """
    pull = crear_rutina(cliente, "Pull")
    rutina = {"id": pull, "nombre": "Pull", "oculto_desde": None}
    creada = entrenar(cliente, HOY, pull)
    assert creada.status_code == 201, creada.text
    sesion_id = creada.json()["id"]

    respuestas = {
        "POST": creada,
        "GET": cliente.get(f"/entrenamientos/{sesion_id}"),
        "PUT": cliente.put(
            f"/entrenamientos/{sesion_id}", json={"fecha": HOY.isoformat(), "notas": "Bien"}
        ),
        "terminar": cliente.post(f"/entrenamientos/{sesion_id}/terminar"),
    }

    for verbo, respuesta in respuestas.items():
        assert respuesta.status_code == (201 if verbo == "POST" else 200), (verbo, respuesta.text)
        assert respuesta.json()["rutina_id"] == pull, verbo
        assert respuesta.json()["rutina"] == rutina, verbo


def test_el_listado_no_hace_mas_consultas_con_sesiones_de_mas_rutinas(cliente):
    """Las rutinas de las sesiones se cargan de una vez: cinco sesiones de cinco
    rutinas distintas hacen las mismas consultas que cinco de una sola. Se compara con
    el mismo número de sesiones para medir solo la rutina, no lo demás de cada sesión.
    """

    def cinco_sesiones(rutinas):
        for dias_atras, rutina_id in enumerate(rutinas, start=1):
            respuesta = entrenar(cliente, HOY - timedelta(days=dias_atras), rutina_id)
            assert respuesta.status_code == 201, respuesta.text

    una = crear_rutina(cliente, "Una")
    cinco_sesiones([una] * 5)
    con_una_rutina = consultas_de(lambda: cliente.get("/entrenamientos"))
    for sesion in cliente.get("/entrenamientos").json():
        assert borrar_sesion(cliente, sesion["id"]).status_code == 204
    cinco_sesiones([crear_rutina(cliente, f"Rutina {n}") for n in range(5)])
    con_cinco_rutinas = consultas_de(lambda: cliente.get("/entrenamientos"))

    listado = cliente.get("/entrenamientos").json()
    assert len({s["rutina"]["nombre"] for s in listado}) == 5
    assert con_cinco_rutinas == con_una_rutina


def test_el_listado_no_hace_mas_consultas_con_mas_sesiones_series_y_ejercicios(
    cliente, grupo_muscular_id
):
    """Las series de las sesiones y su ejercicio se cargan de una vez para toda la
    lista: una sesión con una serie hace las mismas consultas que cinco, cuatro de ellas
    con tres series, de trece ejercicios distintos.

    Regresión: antes se pedían las series de cada sesión y el ejercicio de cada serie
    por separado, y con un historial largo eran cientos de consultas.
    """
    rutina = crear_rutina(cliente)

    def sesion_con(dias_atras, ejercicios):
        sesion = entrenar(cliente, HOY - timedelta(days=dias_atras), rutina).json()["id"]
        for numero, ejercicio in enumerate(ejercicios, start=1):
            respuesta = serie_en(cliente, sesion, ejercicio, numero=numero)
            assert respuesta.status_code == 201, respuesta.text

    sesion_con(1, [crear_ejercicio(cliente, grupo_muscular_id, "Ejercicio 0")])
    con_una = consultas_de(lambda: cliente.get("/entrenamientos"))
    for dias_atras in range(2, 6):
        sesion_con(
            dias_atras,
            [
                crear_ejercicio(cliente, grupo_muscular_id, f"Ejercicio {dias_atras}-{n}")
                for n in range(3)
            ],
        )
    con_cinco = consultas_de(lambda: cliente.get("/entrenamientos"))

    listado = cliente.get("/entrenamientos").json()
    assert [len(sesion["series"]) for sesion in listado] == [1, 3, 3, 3, 3]
    assert len({s["ejercicio"]["nombre"] for sesion in listado for s in sesion["series"]}) == 13
    assert con_cinco == con_una


# --- El futuro no se registra --------------------------------------------


def test_no_se_puede_apuntar_un_entrenamiento_en_el_futuro(cliente):
    """El futuro se planifica, no se apunta. Y una sesión de mañana sin terminar
    pasaría sola a estar en curso al llegar el día, sin que nadie la empezara.
    """
    manana = HOY + timedelta(days=1)

    respuesta = entrenar(cliente, manana)

    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == todavia_no_ha_llegado(manana)
    assert cliente.get("/entrenamientos").json() == []


# --- Sin cabecera, "hoy" es el de Madrid, no el del servidor --------------
#
# Con la cabecera `X-Zona-Horaria`, el de esa zona (`test_zona_de_la_peticion.py`).
# El contenedor corre en UTC. Entre medianoche y la 1 o las 2 de la madrugada
# (según el horario de verano), en España ya es el día siguiente y en UTC todavía
# no: si el backend usara la fecha del servidor, la sesión de las 00:30 quedaría
# en el día anterior o se rechazaría por "futura". Se congela el reloj de
# `app.fechas` en uno de esos instantes; todo lo que pasa por `hoy()` lo ve.

# 1 de julio de 2025, 00:30 en Madrid (CEST, UTC+2) = 30 de junio, 22:30 en UTC. Lejos
# de la fecha real a propósito: si `hoy()` dejara de pasar por el reloj de Madrid,
# estos tests no podrían acertar por casualidad.


@pytest.fixture
def madrugada_en_madrid(hoy_es):
    hoy_es(date(2025, 7, 1), time(0, 30))


def test_a_las_00_30_en_espana_se_empieza_la_sesion_del_dia_nuevo(cliente, madrugada_en_madrid):
    """Ni "futura" (422) ni en el día anterior: es la sesión en curso de hoy."""
    respuesta = entrenar(cliente, "2025-07-01")

    assert respuesta.status_code == 201
    assert respuesta.json()["en_curso"] is True
    manana = entrenar(cliente, "2025-07-02")
    assert manana.status_code == 422
    # Sin año: «hoy» es de 2025, el año que manda es el de `hoy()` y no el del reloj real.
    assert manana.json()["detail"] == (
        "El miércoles 2 de julio todavía no ha llegado. Solo se apuntan días de hoy hacia atrás."
    )
