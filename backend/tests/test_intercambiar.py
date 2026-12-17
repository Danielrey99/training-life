"""Tests de intercambiar y empezar en una sola petición: `POST /entrenamientos` con
`intercambiar_con`.

En la pantalla de hoy, *Intercambiar* trae a hoy lo que toca otro día y empieza
la sesión. Es una sola petición, todo o nada, en una transacción: con dos (cambiar el
plan y después crear la sesión), un fallo en la segunda dejaría el plan cambiado sin
sesión. Lo que más importa aquí es que **ningún error deja el plan cambiado**.

Al final, deshacerlo al cancelar esa sesión: el aviso que dice si se puede
(`GET /entrenamientos/{id}/aviso-de-borrado`) y el `DELETE` con `deshacer_intercambio`.
La sesión y los dos días comparten instante, y esa marca no se ve en ningún sitio: si
se pierde, solo lo notan estos tests.

Orden de las comprobaciones: 422 fecha futura → 404 rutina → 422 del intercambio
→ 409 si hoy ya hay sesión (antes de tocar el plan) → intercambio (puede dar el
409 de reubicar lo adelantado) → el día que cuenta → 201.

Todos parten de la semana de `tests/semana.py`: hoy es el miércoles 16 de
septiembre de 2026, con Push los lunes, Pull los miércoles y Leg los viernes.
"""

from datetime import date

import pytest

from app.models import Entrenamiento, ExcepcionDelPlan
from tests.ayudas import (
    borrar_sesion,
    cambiar_dias,
    crear_ejercicio,
    cuantas_filas,
    dejar_planificado,
    dias_cambiados,
    hueco_para,
    intercambio_que_se_ofrece,
    todavia_no_ha_llegado,
)
from tests.semana import (
    HOY,
    JUEVES_17,
    LUNES_14,
    DOMINGO_20,
    LUNES_21,
    MARTES_15,
    SABADO_19,
    VIERNES_18,
    con_una_serie,
    cubre,
    hecha,
    seguimiento,
    sesion,
    sin_dia_para_ella,
)

# --- Ayudantes -----------------------------------------------------------


def empezar_intercambiando(cliente, rutina_id, otro, fecha=HOY, cubre=HOY, **campos):
    """POST /entrenamientos con `intercambiar_con`; devuelve la respuesta entera.
    Con `cubre=None` se manda `cubre_fecha` nula.
    """
    cuerpo = {
        "rutina_id": rutina_id,
        "fecha": fecha.isoformat(),
        "cubre_fecha": None if cubre is None else cubre.isoformat(),
        "intercambiar_con": otro.isoformat(),
        **campos,
    }
    return cliente.post("/entrenamientos", json=cuerpo)


def dia(cliente, fecha) -> dict:
    """El día del seguimiento del plan: qué toca, de dónde sale y quién lo cuenta."""
    respuesta = cliente.get(
        "/plan/seguimiento", params={"desde": fecha.isoformat(), "hasta": fecha.isoformat()}
    )
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()[0]


def lo_que_toca(cliente, fecha) -> tuple:
    """`(origen, rutina o None, descanso)` de ese día."""
    d = dia(cliente, fecha)
    return d["origen"], d["rutina"]["nombre"] if d["rutina"] else None, d["descanso"]


def cancelada_de_hoy(cliente, ppl) -> int:
    """El Pull de hoy, empezado y terminado sin apuntar nada: una sesión cancelada."""
    cancelada = cliente.post(
        "/entrenamientos", json={"rutina_id": ppl["Pull"], "fecha": HOY.isoformat()}
    ).json()["id"]
    assert cliente.post(f"/entrenamientos/{cancelada}/terminar").status_code == 200
    return cancelada


# --- Lo que hace ---------------------------------------------------------


def test_intercambiar_y_empezar_trae_a_hoy_lo_de_ese_dia(cliente, ppl):
    """Hoy Pull y el viernes Leg: se empieza Leg intercambiando con el viernes. Los
    dos días quedan cambiados a mano, cada uno con lo del otro, y la sesión cuenta
    hoy. `intercambiar_con` no se guarda: la sesión no lo devuelve.
    """
    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 201, respuesta.text
    sesion = respuesta.json()
    assert (sesion["rutina_id"], sesion["fecha"], sesion["cubre_fecha"]) == (
        ppl["Leg"],
        HOY.isoformat(),
        HOY.isoformat(),
    )
    assert "intercambiar_con" not in sesion
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Leg", False)
    assert lo_que_toca(cliente, VIERNES_18) == ("excepcion", "Pull", False)
    assert dia(cliente, HOY)["cubierto_por"]["entrenamiento_id"] == sesion["id"]


def test_intercambiar_con_un_dia_ya_cambiado_a_mano(cliente, ppl):
    """El sábado (descanso en el programa) se planificó Push: al intercambiarlo, hoy
    pasa a Push y el sábado a Pull, lo de hoy salga del programa o de una excepción.
    """
    dejar_planificado(cliente, SABADO_19, ppl["Push"])

    respuesta = empezar_intercambiando(cliente, ppl["Push"], SABADO_19)

    assert respuesta.status_code == 201, respuesta.text
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Push", False)
    assert lo_que_toca(cliente, SABADO_19) == ("excepcion", "Pull", False)


def test_se_puede_intercambiar_con_el_domingo_de_esta_semana(cliente, ppl):
    """El domingo es el último día de la semana de hoy: aún vale. El lunes siguiente ya
    no (el caso `con-un-dia-de-otra-semana` de los 422).
    """
    dejar_planificado(cliente, DOMINGO_20, ppl["Push"])

    respuesta = empezar_intercambiando(cliente, ppl["Push"], DOMINGO_20)

    assert respuesta.status_code == 201, respuesta.text
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Push", False)
    assert lo_que_toca(cliente, DOMINGO_20) == ("excepcion", "Pull", False)


def test_un_descanso_de_hoy_se_lleva_al_otro_dia(cliente, ppl):
    """Hoy se cambió a descanso: al traer el Leg del viernes, el viernes se queda en
    descanso.
    """
    dejar_planificado(cliente, HOY, None)

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 201, respuesta.text
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Leg", False)
    assert lo_que_toca(cliente, VIERNES_18) == ("excepcion", None, True)


def test_una_rutina_oculta_de_hoy_se_lleva_como_descanso(cliente, ppl):
    """Hoy toca Pull, pero está oculta: cuenta como descanso, y así se lleva al
    viernes. Lo oculto no se vuelve a planificar.
    """
    assert cliente.delete(f"/rutinas/{ppl['Pull']}?modo=ocultar").status_code == 204

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 201, respuesta.text
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Leg", False)
    assert lo_que_toca(cliente, VIERNES_18) == ("excepcion", None, True)


def test_lo_de_hoy_hecho_por_adelantado_se_va_con_su_rutina(cliente, ppl, grupo_muscular_id):
    """El Pull de hoy se hizo el lunes. Al traer el Leg del viernes, el Pull pasa al
    viernes y la sesión del lunes con él; la nueva cuenta hoy.
    """
    adelantada = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Pull"], cubre_fecha=HOY)

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 201, respuesta.text
    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()
    assert respuesta.json()["cubre_fecha"] == HOY.isoformat()


def test_intercambiar_en_la_semana_que_cruza_de_año(cliente, ppl, grupo_muscular_id, hoy_es):
    """Hoy es el miércoles 30 de diciembre y el viernes es 1 de enero: es la misma
    semana, así que se intercambian. El Pull de hoy, hecho el lunes 28, pasa al 1 de
    enero, y en la constancia cada uno cuenta en el año de su día. El lunes 4 ya es de
    otra semana, y el aviso dice el año de las dos fechas.
    """
    lunes, hoy, viernes = date(2026, 12, 28), date(2026, 12, 30), date(2027, 1, 1)
    hoy_es(hoy)
    adelantada = hecha(cliente, grupo_muscular_id, lunes, ppl["Pull"], cubre_fecha=hoy)

    otra_semana = empezar_intercambiando(
        cliente, ppl["Push"], date(2027, 1, 4), fecha=hoy, cubre=hoy
    )
    respuesta = empezar_intercambiando(cliente, ppl["Leg"], viernes, fecha=hoy, cubre=hoy)

    assert (otra_semana.status_code, otra_semana.json()["detail"]) == (
        422,
        (
            "El lunes 4 de enero de 2027 ya es de otra semana. Solo se puede intercambiar con"
            " un día de esta semana, hasta el domingo 3 de enero de 2027."
        ),
    )
    assert respuesta.status_code == 201, respuesta.text
    assert cubre(cliente, adelantada) == viernes.isoformat()
    assert lo_que_toca(cliente, viernes) == ("excepcion", "Pull", False)
    hoy_es(date(2027, 1, 2))
    diciembre, enero = (
        cliente.get("/resumen", params={"mes": mes}).json()["constancia"]["meses"][indice]
        for mes, indice in (("2026-12", 11), ("2027-01", 0))
    )
    # La de hoy está sin series: pasada la medianoche es una sesión cancelada, no cuenta.
    assert (diciembre["entrenados"], enero["entrenados"], enero["planificados"]) == (0, 1, 1)


def test_una_sesion_cancelada_de_hoy_se_borra_y_se_crea_la_nueva(cliente, ppl):
    """Se empezó el Pull de hoy y se terminó sin apuntar nada: está cancelada, no
    ocupa el día.
    """
    cancelada = cancelada_de_hoy(cliente, ppl)

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 201, respuesta.text
    assert cliente.get(f"/entrenamientos/{cancelada}").status_code == 404
    assert lo_que_toca(cliente, HOY) == ("excepcion", "Leg", False)


# --- Errores de la petición: 422 y 404, sin tocar nada ---------------------


@pytest.mark.parametrize(
    "rutina, otro, fecha, cubre_, mensaje",
    [
        pytest.param(
            "Leg",
            VIERNES_18,
            MARTES_15,
            MARTES_15,
            "Solo se intercambia al empezar la sesión de hoy.",
            id="un-dia-pasado",
        ),
        pytest.param(
            "Pull",
            HOY,
            HOY,
            HOY,
            "Para intercambiar hacen falta dos días distintos.",
            id="el-mismo-dia",
        ),
        pytest.param(
            "Push",
            LUNES_14,
            HOY,
            HOY,
            (
                "El lunes 14 de septiembre ya ha pasado. Solo se puede intercambiar con un"
                " día de hoy en adelante."
            ),
            id="con-un-dia-pasado",
        ),
        pytest.param(
            "Push",
            LUNES_21,
            HOY,
            HOY,
            (
                "El lunes 21 de septiembre ya es de otra semana. Solo se puede intercambiar con"
                " un día de esta semana, hasta el domingo 20 de septiembre."
            ),
            id="con-un-dia-de-otra-semana",
        ),
        pytest.param(
            "Leg",
            VIERNES_18,
            HOY,
            VIERNES_18,
            "Al intercambiar, la sesión cuenta como lo que toca hoy.",
            id="cuenta-otro-dia",
        ),
        pytest.param(
            "Leg",
            VIERNES_18,
            HOY,
            None,
            "Al intercambiar, la sesión cuenta como lo que toca hoy.",
            id="sin-cubre-fecha",
        ),
        pytest.param(
            "Push",
            VIERNES_18,
            HOY,
            HOY,
            (
                "El viernes 18 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que"
                " toca ese día."
            ),
            id="otra-rutina",
        ),
        pytest.param(
            "Leg",
            JUEVES_17,
            HOY,
            HOY,
            (
                "El jueves 17 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que"
                " toca ese día."
            ),
            id="un-descanso",
        ),
    ],
)
def test_un_intercambio_mal_pedido_da_422_y_no_cambia_nada(
    cliente, sesion_bd, ppl, rutina, otro, fecha, cubre_, mensaje
):
    respuesta = empezar_intercambiando(cliente, ppl[rutina], otro, fecha=fecha, cubre=cubre_)

    assert respuesta.status_code == 422, respuesta.text
    assert respuesta.json()["detail"] == mensaje
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan, Entrenamiento) == (0, 0)


def test_una_fecha_futura_da_su_422_antes_que_el_del_intercambio(cliente, sesion_bd, ppl):
    respuesta = empezar_intercambiando(
        cliente, ppl["Leg"], VIERNES_18, fecha=JUEVES_17, cubre=JUEVES_17
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == todavia_no_ha_llegado(JUEVES_17)
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan) == (0,)


def test_una_rutina_oculta_da_404_antes_que_nada_y_no_cambia_el_plan(cliente, sesion_bd, ppl):
    """El 404 de la rutina va antes que los 422 del intercambio: el mismo día dos
    veces sería un 422, y sale el 404.
    """
    assert cliente.delete(f"/rutinas/{ppl['Leg']}?modo=ocultar").status_code == 204

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], HOY)

    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == (
        "«Leg» está oculta, así que no se puede elegir. "
        "Muéstrala desde la pestaña Programas o elige otra."
    )
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan) == (0,)


def test_un_422_del_intercambio_no_borra_la_cancelada_de_hoy(cliente, sesion_bd, ppl):
    """Los errores de la petición van antes que liberar el día."""
    cancelada = cancelada_de_hoy(cliente, ppl)

    respuesta = empezar_intercambiando(cliente, ppl["Push"], VIERNES_18)

    assert (respuesta.status_code, respuesta.json()["detail"]) == (
        422,
        (
            "El viernes 18 de septiembre no toca esa rutina. Intercambiar trae a hoy lo que"
            " toca ese día."
        ),
    )
    assert cliente.get(f"/entrenamientos/{cancelada}").status_code == 200


# --- Choques con lo que ya hay: 409, y el plan como estaba ---------------------


@pytest.mark.parametrize("terminada", [False, True], ids=["en-curso", "terminada-con-series"])
def test_si_hoy_ya_hay_sesion_da_409_y_el_plan_no_cambia(
    cliente, sesion_bd, ppl, grupo_muscular_id, terminada
):
    """Se entrena una rutina al día: con una sesión de hoy (en curso, o terminada con
    algo apuntado), 409 con su id, y el intercambio no se hace.
    """
    hoy_id = hecha(cliente, grupo_muscular_id, HOY, ppl["Pull"], cubre_fecha=HOY)
    if terminada:
        assert cliente.post(f"/entrenamientos/{hoy_id}/terminar").status_code == 200

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 409
    mensaje = (
        "Ese día ya tiene una sesión, y se entrena una rutina al día. Para usarlo, cambia"
        " antes la fecha de la otra desde su día en el historial."
        if terminada
        else "Ya hay una sesión en curso hoy. Termínala o cancélala antes de empezar otra."
    )
    assert respuesta.json()["detail"] == {
        "mensaje": mensaje,
        "entrenamiento_id": hoy_id,
        "en_curso": not terminada,
    }
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan, Entrenamiento) == (0, 1)
    assert lo_que_toca(cliente, HOY) == ("programa", "Pull", False)


def test_si_lo_adelantado_se_queda_sin_dia_da_409_y_no_se_crea_nada(
    cliente, sesion_bd, ppl, grupo_muscular_id
):
    """El Pull de hoy se hizo el lunes, y después se ocultó Pull. Al traer a hoy el Leg
    del viernes, el Pull pasaría al viernes, pero una rutina oculta no puede tener ningún
    día: la sesión del lunes se queda sin día en esta semana. Es el 409 de reubicar lo
    adelantado: ni la sesión nueva ni los días cambiados.

    Antes se probaba trayendo el Push del lunes siguiente, que desde que solo se
    intercambia dentro de la semana es un 422.
    """
    adelantada = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Pull"], cubre_fecha=HOY)
    assert cliente.delete(f"/rutinas/{ppl['Pull']}?modo=ocultar").status_code == 204

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == sin_dia_para_ella(
        LUNES_14, HOY, "Pull", adelantada, oculta=True
    )
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan, Entrenamiento) == (0, 1)
    assert cubre(cliente, adelantada) == HOY.isoformat()


def test_si_lo_del_otro_dia_ya_se_hizo_da_409_y_lo_deshace_todo(
    cliente, sesion_bd, ppl, grupo_muscular_id
):
    """El Leg del viernes se hizo el martes, y se intenta traerlo a hoy. El
    intercambio lleva esa sesión a hoy (sigue a su rutina), y entonces hoy ya está
    hecho: 409 cuando el plan ya se ha cambiado y la cancelada de hoy ya se ha
    borrado. La transacción tiene que deshacerlo todo: ni días cambiados, ni la
    sesión del martes movida, ni la cancelada borrada, ni sesión nueva.
    """
    adelantada = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=VIERNES_18)
    cancelada = cancelada_de_hoy(cliente, ppl)

    respuesta = empezar_intercambiando(cliente, ppl["Leg"], VIERNES_18)

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": (
            "Lo del miércoles 16 de septiembre ya está hecho. Lo cuenta la sesión del martes"
            " 15 de septiembre."
        ),
        "entrenamiento_id": adelantada,
    }
    assert cuantas_filas(sesion_bd, ExcepcionDelPlan, Entrenamiento) == (0, 2)
    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()
    assert cliente.get(f"/entrenamientos/{cancelada}").status_code == 200
    assert lo_que_toca(cliente, HOY) == ("programa", "Pull", False)
    assert lo_que_toca(cliente, VIERNES_18) == ("programa", "Leg", False)


# --- El aviso: si al cancelar se puede volver a lo que tocaba ---------------------


def intercambiada(cliente, rutina_id, otro) -> int:
    """La sesión de hoy empezada con *Intercambiar*; devuelve su id."""
    respuesta = empezar_intercambiando(cliente, rutina_id, otro)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()["id"]


def ofrece(fecha, rutina_id, nombre) -> dict:
    """El intercambio del aviso: el otro día y lo que tocaba hoy."""
    return {
        "fecha": fecha.isoformat(),
        "tocaba": {"id": rutina_id, "nombre": nombre, "oculto_desde": None},
    }


def lo_guardado(cliente, sesion_id) -> tuple:
    """La sesión con sus series, los días cambiados y lo que ofrece el aviso: para ver
    que un 409 lo deja todo igual.
    """
    respuesta = cliente.get(f"/entrenamientos/{sesion_id}")
    assert respuesta.status_code == 200, respuesta.text
    return (
        respuesta.json(),
        dias_cambiados(cliente),
        intercambio_que_se_ofrece(cliente, sesion_id),
    )


def test_el_aviso_dice_con_que_dia_se_intercambio_y_que_tocaba_hoy(cliente, ppl):
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    assert intercambio_que_se_ofrece(cliente, sesion_id) == ofrece(VIERNES_18, ppl["Pull"], "Pull")


def test_una_sesion_sin_intercambio_no_ofrece_deshacer(cliente, ppl):
    respuesta = sesion(cliente, HOY, ppl["Pull"], cubre_fecha=HOY)
    assert respuesta.status_code == 201, respuesta.text

    assert intercambio_que_se_ofrece(cliente, respuesta.json()["id"]) is None


def test_los_mismos_dias_cambiados_a_mano_no_son_un_intercambio(cliente, ppl):
    """Poner en Planificar el Leg hoy y el Pull el viernes deja los mismos días que
    intercambiarlos, pero es algo planificado a propósito: cancelar la sesión no puede
    ofrecer quitarlo.
    """
    dejar_planificado(cliente, HOY, ppl["Leg"])
    dejar_planificado(cliente, VIERNES_18, ppl["Pull"])

    respuesta = sesion(cliente, HOY, ppl["Leg"], cubre_fecha=HOY)

    assert respuesta.status_code == 201, respuesta.text
    assert intercambio_que_se_ofrece(cliente, respuesta.json()["id"]) is None


def _restablecer(cliente, fecha) -> None:
    assert cliente.delete(f"/plan/excepciones/{fecha.isoformat()}").status_code == 204


def _cambiar_hoy(cliente, ppl, sesion_id, hoy_es):
    # La sesión sigue a su rutina: sin otro Leg esta semana, cambiar hoy sería un 409.
    dejar_planificado(cliente, JUEVES_17, ppl["Leg"])
    dejar_planificado(cliente, HOY, ppl["Push"])


def _cambiar_el_otro(cliente, ppl, sesion_id, hoy_es):
    dejar_planificado(cliente, VIERNES_18, ppl["Push"])


def _restablecer_el_otro(cliente, ppl, sesion_id, hoy_es):
    _restablecer(cliente, VIERNES_18)


def _restablecer_el_otro_y_ponerlo_igual(cliente, ppl, sesion_id, hoy_es):
    _restablecer(cliente, VIERNES_18)
    dejar_planificado(cliente, VIERNES_18, ppl["Pull"])


def _editar_el_programa(dia_semana):
    def editar(cliente, ppl, sesion_id, hoy_es):
        [programa] = cliente.get("/programas").json()
        respuesta = cambiar_dias(cliente, programa["id"], {dia_semana: ppl["Push"]})
        assert respuesta.status_code == 200, respuesta.text

    return editar


def _borrar_rutina(nombre, modo):
    def borrar(cliente, ppl, sesion_id, hoy_es):
        assert cliente.delete(f"/rutinas/{ppl[nombre]}?modo={modo}").status_code == 204

    return borrar


def _terminar(cliente, ppl, sesion_id, hoy_es):
    assert cliente.post(f"/entrenamientos/{sesion_id}/terminar").status_code == 200


def _pasar_al_dia_siguiente(cliente, ppl, sesion_id, hoy_es):
    hoy_es(JUEVES_17)


@pytest.mark.parametrize(
    "hoy_a_mano, cambiar",
    [
        pytest.param(None, _cambiar_hoy, id="hoy-cambiado-a-mano"),
        pytest.param(None, _cambiar_el_otro, id="el-otro-dia-cambiado-a-mano"),
        pytest.param(None, _restablecer_el_otro, id="el-otro-dia-restablecido"),
        pytest.param(
            None, _restablecer_el_otro_y_ponerlo_igual, id="el-otro-dia-restablecido-y-puesto-igual"
        ),
        pytest.param(None, _editar_el_programa(3), id="programa-editado-hoy"),
        pytest.param(None, _editar_el_programa(5), id="programa-editado-el-otro-dia"),
        pytest.param(None, _borrar_rutina("Pull", "ocultar"), id="rutina-de-antes-oculta"),
        # Puesta a mano no la quita el programa: sin mirarlo, hoy volvería a una oculta.
        pytest.param(
            "Push", _borrar_rutina("Push", "ocultar"), id="rutina-de-antes-a-mano-y-oculta"
        ),
        pytest.param(None, _borrar_rutina("Pull", "definitivo"), id="rutina-de-antes-borrada"),
        pytest.param(None, _terminar, id="sesion-terminada"),
        pytest.param(None, _pasar_al_dia_siguiente, id="al-dia-siguiente"),
    ],
)
def test_si_algo_cambia_despues_ya_no_se_ofrece_deshacer(
    cliente, ppl, grupo_muscular_id, hoy_es, hoy_a_mano, cambiar
):
    if hoy_a_mano is not None:
        dejar_planificado(cliente, HOY, ppl[hoy_a_mano])
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)
    con_una_serie(cliente, grupo_muscular_id, sesion_id)
    assert intercambio_que_se_ofrece(cliente, sesion_id) is not None

    cambiar(cliente, ppl, sesion_id, hoy_es)

    assert intercambio_que_se_ofrece(cliente, sesion_id) is None


@pytest.mark.parametrize("oculta", [False, True], ids=["cambiado-a-mano", "rutina-oculta"])
def test_si_hoy_era_descanso_no_se_ofrece_deshacer(cliente, ppl, oculta):
    """Hoy no tocaba nada, porque se cambió a descanso o porque su rutina está oculta: no
    hay ninguna rutina a la que volver.
    """
    if oculta:
        assert cliente.delete(f"/rutinas/{ppl['Pull']}?modo=ocultar").status_code == 204
    else:
        dejar_planificado(cliente, HOY, None)

    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    assert intercambio_que_se_ofrece(cliente, sesion_id) is None


def test_si_otra_sesion_cuenta_el_otro_dia_no_se_ofrece_deshacer(cliente, ppl, grupo_muscular_id):
    """El Pull de hoy se hizo el lunes y el intercambio lo llevó al viernes: ese día ya
    está hecho.
    """
    adelantada = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Pull"], cubre_fecha=HOY)

    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()
    assert intercambio_que_se_ofrece(cliente, sesion_id) is None


def test_una_cancelada_que_retiene_el_otro_dia_no_impide_deshacer(cliente, ppl):
    """Una sesión del martes sin series, pero con nota, sigue apuntando al viernes sin
    contarlo. No estorba, y al deshacer se queda como estaba.
    """
    respuesta = cliente.post(
        "/entrenamientos",
        json={
            "rutina_id": ppl["Leg"],
            "fecha": MARTES_15.isoformat(),
            "cubre_fecha": VIERNES_18.isoformat(),
            "notas": "Me dolía la rodilla",
        },
    )
    assert respuesta.status_code == 201, respuesta.text
    cancelada = respuesta.json()

    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    assert cubre(cliente, cancelada["id"]) == VIERNES_18.isoformat()
    assert intercambio_que_se_ofrece(cliente, sesion_id) == ofrece(VIERNES_18, ppl["Pull"], "Pull")
    assert borrar_sesion(cliente, sesion_id, deshacer=True).status_code == 204
    assert dias_cambiados(cliente) == []
    assert cliente.get(f"/entrenamientos/{cancelada['id']}").json() == cancelada


def test_el_aviso_de_una_sesion_que_no_existe_da_404(cliente):
    respuesta = cliente.get("/entrenamientos/999/aviso-de-borrado")

    assert respuesta.status_code == 404
    assert (
        respuesta.json()["detail"]
        == "Esta sesión ya no existe. Puede que la hayas cancelado o borrado."
    )


# --- Cancelar deshaciendo el intercambio -------------------------------------------


def test_cancelar_deshaciendo_devuelve_los_dos_dias_al_programa(cliente, ppl, grupo_muscular_id):
    """La pantalla de hoy queda exactamente como antes de intercambiar, también con el
    viernes otra vez entre lo que ofrece.
    """
    hueco_para(cliente, ppl["Leg"], crear_ejercicio(cliente, grupo_muscular_id))
    antes = cliente.get("/plan/hoy").json()
    assert [(o["accion"], o["rutina"]["nombre"], o["fecha"]) for o in antes["ofrecidas"]] == [
        ("intercambiar", "Leg", VIERNES_18.isoformat())
    ]
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)
    con_una_serie(cliente, grupo_muscular_id, sesion_id)

    respuesta = borrar_sesion(cliente, sesion_id, deshacer=True)

    assert respuesta.status_code == 204, respuesta.text
    assert cliente.get(f"/entrenamientos/{sesion_id}").status_code == 404
    assert dias_cambiados(cliente) == []
    assert cliente.get("/plan/hoy").json() == antes


def test_cancelar_sin_deshacer_deja_los_dias_cambiados(cliente, ppl):
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    assert borrar_sesion(cliente, sesion_id).status_code == 204

    assert cliente.get(f"/entrenamientos/{sesion_id}").status_code == 404
    assert dias_cambiados(cliente) == [
        (HOY.isoformat(), "Leg"),
        (VIERNES_18.isoformat(), "Pull"),
    ]


@pytest.mark.parametrize(
    "a_mano, rutina, otro, tocaba",
    [
        pytest.param({HOY: "Push"}, "Leg", VIERNES_18, "Push", id="hoy"),
        pytest.param({SABADO_19: "Push"}, "Push", SABADO_19, "Pull", id="el-otro"),
        pytest.param({HOY: "Push", SABADO_19: "Leg"}, "Leg", SABADO_19, "Push", id="los-dos"),
    ],
)
def test_deshacer_devuelve_los_dias_que_ya_estaban_cambiados_a_mano(
    cliente, ppl, a_mano, rutina, otro, tocaba
):
    """El día que ya estaba cambiado recupera lo que se le puso a mano, no lo del
    programa; el que no lo estaba vuelve al programa.
    """
    for fecha, nombre in a_mano.items():
        dejar_planificado(cliente, fecha, ppl[nombre])
    antes = dias_cambiados(cliente), lo_que_toca(cliente, HOY), lo_que_toca(cliente, otro)
    sesion_id = intercambiada(cliente, ppl[rutina], otro)
    assert intercambio_que_se_ofrece(cliente, sesion_id) == ofrece(otro, ppl[tocaba], tocaba)

    respuesta = borrar_sesion(cliente, sesion_id, deshacer=True)

    assert respuesta.status_code == 204, respuesta.text
    assert (
        dias_cambiados(cliente),
        lo_que_toca(cliente, HOY),
        lo_que_toca(cliente, otro),
    ) == antes


@pytest.mark.parametrize(
    "rutina, otro", [("Push", SABADO_19), ("Pull", VIERNES_18)], ids=["otro-dia", "el-mismo-dia"]
)
def test_deshacer_un_segundo_intercambio_vuelve_al_primero(cliente, ppl, rutina, otro):
    """Se trae el Leg del viernes y se cancela dejándolo; después se intercambia hoy otra
    vez, con otro día o con el mismo. Deshacer vuelve al Leg, no al Pull del programa.
    """
    dejar_planificado(cliente, SABADO_19, ppl["Push"])
    primera = intercambiada(cliente, ppl["Leg"], VIERNES_18)
    assert borrar_sesion(cliente, primera).status_code == 204
    tras_la_primera = dias_cambiados(cliente)
    segunda = intercambiada(cliente, ppl[rutina], otro)
    assert dias_cambiados(cliente) != tras_la_primera
    assert intercambio_que_se_ofrece(cliente, segunda) == ofrece(otro, ppl["Leg"], "Leg")

    respuesta = borrar_sesion(cliente, segunda, deshacer=True)

    assert respuesta.status_code == 204, respuesta.text
    assert dias_cambiados(cliente) == tras_la_primera


def test_deshacer_con_una_serie_sin_ver_da_409_y_no_cambia_nada(cliente, ppl, grupo_muscular_id):
    """La pantalla no enseñaba la serie: ni se borra la sesión ni se tocan los días, y al
    volver a pulsar se sigue pudiendo deshacer.
    """
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)
    con_una_serie(cliente, grupo_muscular_id, sesion_id)
    antes = lo_guardado(cliente, sesion_id)
    assert len(antes[0]["series"]) == 1
    assert antes[2] is not None

    respuesta = borrar_sesion(cliente, sesion_id, conocidas=[], deshacer=True)

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": (
            "Esta sesión tiene una serie que no salía en esta pantalla, así que no se ha"
            " borrado. Revisa las series y vuelve a intentarlo."
        ),
        "campo": "series",
    }
    assert lo_guardado(cliente, sesion_id) == antes


@pytest.mark.parametrize("caso", ["sin-intercambio", "el-otro-dia-cambiado", "el-otro-dia-hecho"])
def test_deshacer_lo_que_ya_no_se_puede_da_409_y_no_borra_la_sesion(
    cliente, ppl, grupo_muscular_id, caso
):
    if caso == "sin-intercambio":
        sesion_id = sesion(cliente, HOY, ppl["Pull"], cubre_fecha=HOY).json()["id"]
    else:
        if caso == "el-otro-dia-hecho":
            hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Pull"], cubre_fecha=HOY)
        sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)
        if caso == "el-otro-dia-cambiado":
            dejar_planificado(cliente, VIERNES_18, ppl["Push"])
    con_una_serie(cliente, grupo_muscular_id, sesion_id)
    antes = lo_guardado(cliente, sesion_id), seguimiento(cliente, LUNES_14, DOMINGO_20)

    respuesta = borrar_sesion(cliente, sesion_id, deshacer=True)

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == {
        "mensaje": (
            "No se ha borrado nada, porque esos días han cambiado. Vuelve a pulsar Cancelar sesión."
        ),
        "campo": "intercambio",
    }
    assert (
        lo_guardado(cliente, sesion_id),
        seguimiento(cliente, LUNES_14, DOMINGO_20),
    ) == antes


def test_deshacer_no_mueve_lo_adelantado_de_otros_dias(cliente, ppl, grupo_muscular_id):
    """El sábado se puso otro Leg y se adelantó el martes. Intercambiar el Leg del viernes
    y deshacerlo no toca esa sesión: sigue contando el sábado, aunque el viernes vuelva a
    quedar libre con su misma rutina y vaya antes.
    """
    dejar_planificado(cliente, SABADO_19, ppl["Leg"])
    adelantada = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=SABADO_19)
    antes = seguimiento(cliente, LUNES_14, DOMINGO_20)
    sesion_id = intercambiada(cliente, ppl["Leg"], VIERNES_18)

    respuesta = borrar_sesion(cliente, sesion_id, deshacer=True)

    assert respuesta.status_code == 204, respuesta.text
    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    assert seguimiento(cliente, LUNES_14, DOMINGO_20) == antes
