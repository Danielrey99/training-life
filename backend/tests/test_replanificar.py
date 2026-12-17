"""Tests de replanificar con días ya hechos por adelantado.

Si el Leg del viernes se hizo el martes y en Planificar se mueve el Leg al sábado,
la sesión del martes pasa a contar el sábado: lo hecho sigue a su rutina. Si el
cambio la dejara sin ningún día de esta semana con su rutina, no se permite (409)
y no se guarda nada; *Restablecer la semana*, en cambio, deja ese día como está y
devuelve el resto. Al editar el programa, el día ya hecho se queda
como estaba y el cambio empieza la semana siguiente.

Todos parten de la semana de `tests/semana.py`: hoy es el miércoles 16 de
septiembre de 2026, con Push los lunes, Pull los miércoles y Leg los viernes.
"""

from datetime import date

import pytest
from sqlalchemy import select

from app.models import Entrenamiento, ExcepcionDelPlan, ProgramaDia, ProgramaPeriodo
from tests.ayudas import cambiar_dias, consultas_de, crear_programa, planificar, rango_invertido
from tests.semana import (
    DOMINGO_20,
    DOMINGO_27,
    HOY,
    JUEVES_17,
    LUNES_14,
    LUNES_21,
    MARTES_15,
    MIERCOLES_23,
    SABADO_19,
    VIERNES_18,
    VIERNES_25,
    cubre,
    hecha,
    seguimiento,
    sesion,
    sin_dia_para_ella,
)


def leg_adelantado(cliente, ppl, grupo_muscular_id) -> int:
    """El Leg del viernes, hecho el martes."""
    return hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=VIERNES_18)


# --- Lo hecho sigue a su rutina ------------------------------------------


def test_al_mover_la_rutina_a_otro_dia_la_sesion_la_sigue(cliente, ppl, grupo_muscular_id):
    adelantada = leg_adelantado(cliente, ppl, grupo_muscular_id)

    assert planificar(cliente, SABADO_19, ppl["Leg"]).status_code == 200
    # El sábado ya toca Leg, pero la sesión sigue contando el viernes.
    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()
    assert planificar(cliente, VIERNES_18, None).status_code == 200

    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    assert seguimiento(cliente, SABADO_19)[SABADO_19]["estado"] == "movido"


def test_si_la_rutina_se_queda_sin_dia_no_se_guarda_nada(cliente, ppl, grupo_muscular_id):
    adelantada = leg_adelantado(cliente, ppl, grupo_muscular_id)

    respuesta = planificar(cliente, VIERNES_18, None)

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == sin_dia_para_ella(MARTES_15, VIERNES_18, "Leg", adelantada)
    # Ni la sesión ni el plan cambiaron.
    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()
    assert cliente.get("/plan/excepciones").json() == []


def test_planificar_hoy_despues_de_entrenar_lleva_la_sesion_a_otro_dia(cliente, ppl):
    """Se empezó el Pull de hoy y después se replanifica hoy como Leg, con otro
    Pull el sábado: la sesión pasa a contar el sábado. Cambiar el programa, en cambio,
    la deja donde está (`test_cambiar_en_el_programa_el_dia_de_hoy…`).
    """
    empezada = sesion(cliente, HOY, ppl["Pull"], cubre_fecha=HOY).json()["id"]
    assert planificar(cliente, SABADO_19, ppl["Pull"]).status_code == 200

    assert planificar(cliente, HOY, ppl["Leg"]).status_code == 200

    assert cubre(cliente, empezada) == SABADO_19.isoformat()


def test_restablecer_un_dia_reubica_lo_que_contaba(cliente, ppl, grupo_muscular_id):
    """El jueves se cambió a Leg y se adelantó; al restablecerlo, el Leg vuelve a
    ser solo el del viernes, y la sesión pasa a contarlo.
    """
    assert planificar(cliente, JUEVES_17, ppl["Leg"]).status_code == 200
    adelantada = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=JUEVES_17)

    assert cliente.delete(f"/plan/excepciones/{JUEVES_17.isoformat()}").status_code == 204

    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()


def adelantos_cruzados(cliente, ppl, grupo_muscular_id) -> tuple[int, int]:
    """Hoy cambiado a Leg y el viernes a Pull; el Leg de hoy hecho el lunes y el Pull
    del viernes el martes. Devuelve las dos sesiones (Leg, Pull).
    """
    assert planificar(cliente, HOY, ppl["Leg"]).status_code == 200
    assert planificar(cliente, VIERNES_18, ppl["Pull"]).status_code == 200
    leg = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Leg"], cubre_fecha=HOY)
    pull = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Pull"], cubre_fecha=VIERNES_18)
    return leg, pull


def test_dos_adelantos_que_se_cruzan_el_dia_al_restablecer_la_semana(
    cliente, ppl, grupo_muscular_id
):
    """Hoy se cambió a Leg y el viernes a Pull; el Leg de hoy se hizo el lunes y el
    Pull del viernes el martes. Al restablecer la semana, hoy vuelve a Pull y el
    viernes a Leg: cada sesión pasa al día de la otra. Asignarlas de una vez chocaría
    a mitad de camino con la unicidad de `cubre_fecha` (por eso se reubican en dos
    fases). El intercambio de la pantalla de hoy, en `test_intercambiar.py`.
    """
    leg, pull = adelantos_cruzados(cliente, ppl, grupo_muscular_id)

    respuesta = cliente.delete(
        "/plan/excepciones", params={"desde": HOY.isoformat(), "hasta": VIERNES_18.isoformat()}
    )

    assert respuesta.status_code == 204, respuesta.text
    assert cubre(cliente, leg) == VIERNES_18.isoformat()
    assert cubre(cliente, pull) == HOY.isoformat()


def test_cambiar_un_dia_que_ya_estaba_cambiado_a_mano(cliente, ppl, grupo_muscular_id):
    """El jueves se cambió a Leg y se adelantó; cambiarlo ahora a Push deja el Leg
    solo en el viernes, y la sesión pasa a contarlo.
    """
    assert planificar(cliente, JUEVES_17, ppl["Leg"]).status_code == 200
    adelantada = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=JUEVES_17)

    assert planificar(cliente, JUEVES_17, ppl["Push"]).status_code == 200

    assert cubre(cliente, adelantada) == VIERNES_18.isoformat()


def test_no_va_a_un_dia_que_ya_cuenta_otra_sesion(cliente, ppl, grupo_muscular_id):
    """Leg el viernes, el sábado y el domingo, y los dos primeros ya adelantados:
    al quitar el del viernes, su sesión pasa al domingo, no al sábado.
    """
    for dia in (SABADO_19, DOMINGO_20):
        assert planificar(cliente, dia, ppl["Leg"]).status_code == 200
    viernes = leg_adelantado(cliente, ppl, grupo_muscular_id)
    sabado = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Leg"], cubre_fecha=SABADO_19)

    assert planificar(cliente, VIERNES_18, None).status_code == 200

    assert cubre(cliente, viernes) == DOMINGO_20.isoformat()
    assert cubre(cliente, sabado) == SABADO_19.isoformat()


# --- Restablecer la semana sin bloquearse -----------------------------------
#
# *Restablecer la semana* devuelve al programa los días que puede y deja como están
# los que, al volver, dejarían sin ningún día de esta semana una sesión ya hecha. El
# `GET .../aviso-de-restablecer` cuenta lo mismo antes, sin escribir.


def aviso_de_restablecer(cliente, desde, hasta):
    return cliente.get(
        "/plan/excepciones/aviso-de-restablecer",
        params={"desde": desde.isoformat(), "hasta": hasta.isoformat()},
    )


def restablecer(cliente, desde, hasta):
    return cliente.delete(
        "/plan/excepciones", params={"desde": desde.isoformat(), "hasta": hasta.isoformat()}
    )


def fechas_cambiadas(cliente) -> list[str]:
    return [excepcion["fecha"] for excepcion in cliente.get("/plan/excepciones").json()]


def se_queda(fecha, rutina_id, nombre, entrenamiento_id, hecha_el, oculto_desde=None) -> dict:
    """Un día de `se_quedan`, como lo da el aviso."""
    return {
        "fecha": fecha.isoformat(),
        "rutina": {
            "id": rutina_id,
            "nombre": nombre,
            "oculto_desde": oculto_desde and oculto_desde.isoformat(),
        },
        "cubierto_por": {"entrenamiento_id": entrenamiento_id, "fecha": hecha_el.isoformat()},
    }


def push_del_sabado_adelantado(cliente, ppl, grupo_muscular_id) -> int:
    """El jueves cambiado a Leg, el sábado a Push y el domingo a Pull, y el Push del
    sábado hecho el martes. Si el sábado volviera al programa (descanso), al Push no
    le quedaría ningún día de aquí al domingo: el del lunes ya pasó. Devuelve la sesión.
    """
    for fecha, rutina in ((JUEVES_17, "Leg"), (SABADO_19, "Push"), (DOMINGO_20, "Pull")):
        assert planificar(cliente, fecha, ppl[rutina]).status_code == 200
    return hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Push"], cubre_fecha=SABADO_19)


def test_restablecer_la_semana_deja_el_dia_ya_hecho_que_se_quedaria_sin_sitio(
    cliente, ppl, grupo_muscular_id
):
    """El aviso cuenta que vuelven el jueves y el domingo y que el sábado se queda
    con su Push, sin escribir nada; el DELETE hace justo eso. Antes, el DELETE daba
    un 409 y no restablecía ningún día.
    """
    adelantada = push_del_sabado_adelantado(cliente, ppl, grupo_muscular_id)

    aviso = aviso_de_restablecer(cliente, HOY, DOMINGO_20)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [JUEVES_17.isoformat(), DOMINGO_20.isoformat()],
        "se_quedan": [se_queda(SABADO_19, ppl["Push"], "Push", adelantada, MARTES_15)],
    }
    # El aviso no escribe.
    assert fechas_cambiadas(cliente) == [d.isoformat() for d in (JUEVES_17, SABADO_19, DOMINGO_20)]

    respuesta = restablecer(cliente, HOY, DOMINGO_20)

    assert respuesta.status_code == 204, respuesta.text
    assert fechas_cambiadas(cliente) == [SABADO_19.isoformat()]
    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    sabado = seguimiento(cliente, SABADO_19)[SABADO_19]
    assert (sabado["estado"], sabado["cubierto_por"]["entrenamiento_id"]) == ("movido", adelantada)


def test_restablecer_este_dia_sobre_el_que_se_queda_sigue_dando_409(
    cliente, ppl, grupo_muscular_id
):
    """*Restablecer este día* no cambia: sobre el sábado del test anterior sigue
    pidiendo mover o borrar la sesión, y no toca nada.
    """
    adelantada = push_del_sabado_adelantado(cliente, ppl, grupo_muscular_id)

    respuesta = cliente.delete(f"/plan/excepciones/{SABADO_19.isoformat()}")

    assert respuesta.status_code == 409, respuesta.text
    assert respuesta.json()["detail"] == sin_dia_para_ella(MARTES_15, SABADO_19, "Push", adelantada)
    assert fechas_cambiadas(cliente) == [d.isoformat() for d in (JUEVES_17, SABADO_19, DOMINGO_20)]
    assert cubre(cliente, adelantada) == SABADO_19.isoformat()


def test_restablecer_la_semana_deja_tambien_el_dia_que_se_queda_sin_sitio_por_otro_que_se_queda(
    cliente, ppl, grupo_muscular_id
):
    """Los adelantos cruzados de `test_dos_adelantos_que_se_cruzan…`, con Leg oculta.
    Hoy no puede volver a Pull: el Leg del lunes iría al viernes, que es descanso
    mientras Leg esté oculta. Al dejar hoy con Leg, el Pull del martes, que iría a
    hoy, tampoco tiene sitio, y el viernes también se queda. Salen los dos, por fecha,
    y restablecer no cambia nada.
    """
    leg, pull = adelantos_cruzados(cliente, ppl, grupo_muscular_id)
    assert cliente.delete(f"/rutinas/{ppl['Leg']}", params={"modo": "ocultar"}).status_code == 204

    aviso = aviso_de_restablecer(cliente, HOY, DOMINGO_20)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [],
        "se_quedan": [
            se_queda(HOY, ppl["Leg"], "Leg", leg, LUNES_14, oculto_desde=HOY),
            se_queda(VIERNES_18, ppl["Pull"], "Pull", pull, MARTES_15),
        ],
    }

    respuesta = restablecer(cliente, HOY, DOMINGO_20)

    assert respuesta.status_code == 204, respuesta.text
    assert fechas_cambiadas(cliente) == [HOY.isoformat(), VIERNES_18.isoformat()]
    assert cubre(cliente, leg) == HOY.isoformat()
    assert cubre(cliente, pull) == VIERNES_18.isoformat()


@pytest.mark.parametrize("terminada", [True, False], ids=["terminada", "en-curso-sin-series"])
def test_restablecer_la_semana_deja_hoy_si_ya_se_ha_entrenado_hoy(
    cliente, ppl, grupo_muscular_id, terminada
):
    """Hoy cambiado a Brazos, que no está en el programa, y entrenado hoy: si hoy
    volviera a Pull, la sesión no tendría ningún día con Brazos. Se queda, con la
    sesión de hoy (también la que acaba de empezar, sin series: está en curso y
    cuenta), y el jueves cambiado vuelve.
    """
    brazos = cliente.post("/rutinas", json={"nombre": "Brazos"}).json()["id"]
    assert planificar(cliente, HOY, brazos).status_code == 200
    assert planificar(cliente, JUEVES_17, ppl["Leg"]).status_code == 200
    if terminada:
        de_hoy = hecha(cliente, grupo_muscular_id, HOY, brazos, cubre_fecha=HOY)
        assert cliente.post(f"/entrenamientos/{de_hoy}/terminar").status_code == 200
    else:
        respuesta = sesion(cliente, HOY, brazos, cubre_fecha=HOY)
        assert respuesta.status_code == 201, respuesta.text
        de_hoy = respuesta.json()["id"]

    aviso = aviso_de_restablecer(cliente, HOY, DOMINGO_20)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [JUEVES_17.isoformat()],
        "se_quedan": [se_queda(HOY, brazos, "Brazos", de_hoy, HOY)],
    }
    assert restablecer(cliente, HOY, DOMINGO_20).status_code == 204
    assert fechas_cambiadas(cliente) == [HOY.isoformat()]
    assert cubre(cliente, de_hoy) == HOY.isoformat()


def test_el_aviso_de_dos_adelantos_que_se_cruzan_no_deja_ningun_dia(
    cliente, ppl, grupo_muscular_id
):
    """Cada sesión pierde su día, pero tiene el de la otra: vuelven los dos, aunque a
    mitad de la simulación ninguna cabría en un día ya contado.
    """
    adelantos_cruzados(cliente, ppl, grupo_muscular_id)

    aviso = aviso_de_restablecer(cliente, HOY, VIERNES_18)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [HOY.isoformat(), VIERNES_18.isoformat()],
        "se_quedan": [],
    }


def test_restablecer_varias_semanas_quita_las_siguientes_aunque_esta_deje_alguno(
    cliente, sesion_bd, ppl, grupo_muscular_id
):
    """Lo hecho por adelantado solo cuenta días de hoy al domingo: el sábado se
    queda, pero los cambios de la semana siguiente vuelven siempre. El lunes 14, ya
    pasado, ni sale en el aviso ni se quita.
    """
    adelantada = push_del_sabado_adelantado(cliente, ppl, grupo_muscular_id)
    # El pasado no se planifica por la API: el día cambiado se mete en la base.
    sesion_bd.add(ExcepcionDelPlan(fecha=LUNES_14, rutina_id=ppl["Pull"]))
    sesion_bd.commit()
    for fecha in (LUNES_21, MIERCOLES_23):
        assert planificar(cliente, fecha, ppl["Leg"]).status_code == 200

    aviso = aviso_de_restablecer(cliente, LUNES_14, DOMINGO_27)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [d.isoformat() for d in (JUEVES_17, DOMINGO_20, LUNES_21, MIERCOLES_23)],
        "se_quedan": [se_queda(SABADO_19, ppl["Push"], "Push", adelantada, MARTES_15)],
    }

    assert restablecer(cliente, LUNES_14, DOMINGO_27).status_code == 204
    assert fechas_cambiadas(cliente) == [LUNES_14.isoformat(), SABADO_19.isoformat()]


def test_el_aviso_solo_de_la_semana_siguiente_las_restablece_todas(cliente, ppl, grupo_muscular_id):
    """Lo adelantado de esta semana no tiene nada que ver con la siguiente: el
    sábado, que se quedaría en esta, ni sale.
    """
    push_del_sabado_adelantado(cliente, ppl, grupo_muscular_id)
    assert planificar(cliente, LUNES_21, ppl["Leg"]).status_code == 200

    aviso = aviso_de_restablecer(cliente, LUNES_21, DOMINGO_27)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {"se_restablecen": [LUNES_21.isoformat()], "se_quedan": []}


def test_el_aviso_sin_nada_cambiado_da_las_listas_vacias(cliente, ppl, grupo_muscular_id):
    # Con una sesión adelantada que no depende de ningún cambio: no tiene nada que contar.
    leg_adelantado(cliente, ppl, grupo_muscular_id)

    aviso = aviso_de_restablecer(cliente, HOY, DOMINGO_20)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {"se_restablecen": [], "se_quedan": []}


def test_el_aviso_con_el_rango_al_reves_da_422(cliente, ppl):
    aviso = aviso_de_restablecer(cliente, DOMINGO_20, HOY)

    assert aviso.status_code == 422
    assert aviso.json()["detail"] == rango_invertido(DOMINGO_20, HOY)


@pytest.mark.parametrize("falta", ["desde", "hasta"])
def test_el_aviso_sin_alguna_de_las_fechas_da_422(cliente, ppl, falta):
    params = {"desde": HOY.isoformat(), "hasta": DOMINGO_20.isoformat()}
    del params[falta]

    aviso = cliente.get("/plan/excepciones/aviso-de-restablecer", params=params)

    assert aviso.status_code == 422
    assert aviso.json()["detail"][0]["loc"] == ["query", falta]


def test_tras_intercambiar_no_se_restablece_un_dia_suelto_pero_si_la_semana(
    cliente, ppl, grupo_muscular_id
):
    """El Pull de hoy se hizo el lunes, y hoy se empieza el Leg del viernes
    intercambiando: el Pull del lunes pasa al viernes y la sesión de hoy cuenta hoy.
    Restablecer solo hoy dejaría el Leg sin ningún día (el viernes sigue cambiado a
    Pull): 409. Restablecer la semana devuelve los dos días, y las dos sesiones se
    cruzan: hoy lo cuenta la del lunes, y el viernes, la de hoy.
    """
    pull = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Pull"], cubre_fecha=HOY)
    respuesta = cliente.post(
        "/entrenamientos",
        json={
            "rutina_id": ppl["Leg"],
            "fecha": HOY.isoformat(),
            "cubre_fecha": HOY.isoformat(),
            "intercambiar_con": VIERNES_18.isoformat(),
        },
    )
    assert respuesta.status_code == 201, respuesta.text
    leg = respuesta.json()["id"]

    suelto = cliente.delete(f"/plan/excepciones/{HOY.isoformat()}")

    assert suelto.status_code == 409, suelto.text
    assert suelto.json()["detail"] == sin_dia_para_ella(HOY, HOY, "Leg", leg)
    assert (cubre(cliente, pull), cubre(cliente, leg)) == (VIERNES_18.isoformat(), HOY.isoformat())

    assert aviso_de_restablecer(cliente, HOY, DOMINGO_20).json() == {
        "se_restablecen": [HOY.isoformat(), VIERNES_18.isoformat()],
        "se_quedan": [],
    }
    assert restablecer(cliente, HOY, DOMINGO_20).status_code == 204

    assert fechas_cambiadas(cliente) == []
    dias = seguimiento(cliente, HOY, VIERNES_18)
    assert [
        (
            dias[d]["rutina"]["nombre"],
            dias[d]["estado"],
            dias[d]["cubierto_por"]["entrenamiento_id"],
        )
        for d in (HOY, VIERNES_18)
    ] == [("Pull", "movido", pull), ("Leg", "movido", leg)]


@pytest.mark.parametrize(
    "dias_del_nuevo, se_mueve",
    [([(7, "Leg")], True), ([(7, "Push")], False), (None, False)],
    ids=["el-nuevo-tiene-leg-el-domingo", "el-nuevo-no-tiene-leg", "sin-programa"],
)
def test_tras_cambiar_de_programa_restablecer_mira_el_programa_de_ahora(
    cliente, ppl, grupo_muscular_id, dias_del_nuevo, se_mueve
):
    """El sábado se puso Leg a mano y se adelantó el martes; hoy se deja el programa
    (por otro, o sin ninguno) conservando el cambio. La sesión sigue contando el
    sábado. Al restablecer, el Leg del viernes del programa de antes ya no vale: solo
    se mueve si el programa de ahora tiene otro Leg esta semana.
    """
    assert planificar(cliente, SABADO_19, ppl["Leg"]).status_code == 200
    adelantada = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Leg"], cubre_fecha=SABADO_19)
    if dias_del_nuevo is None:
        assert cliente.post(f"/programas/{programa_id(cliente)}/desactivar").status_code == 200
    else:
        dias = [(dia, ppl[rutina]) for dia, rutina in dias_del_nuevo]
        crear_programa(cliente, "Nuevo", dias, activar=True)
    sabado = seguimiento(cliente, SABADO_19)[SABADO_19]
    assert (sabado["estado"], sabado["cubierto_por"]["entrenamiento_id"]) == ("movido", adelantada)

    aviso = aviso_de_restablecer(cliente, HOY, DOMINGO_20)

    assert aviso.status_code == 200, aviso.text
    assert aviso.json() == {
        "se_restablecen": [SABADO_19.isoformat()] if se_mueve else [],
        "se_quedan": []
        if se_mueve
        else [se_queda(SABADO_19, ppl["Leg"], "Leg", adelantada, MARTES_15)],
    }
    assert restablecer(cliente, HOY, DOMINGO_20).status_code == 204
    contado = DOMINGO_20 if se_mueve else SABADO_19
    assert fechas_cambiadas(cliente) == ([] if se_mueve else [SABADO_19.isoformat()])
    assert cubre(cliente, adelantada) == contado.isoformat()
    assert seguimiento(cliente, contado)[contado]["estado"] == "movido"


def test_el_aviso_hace_siempre_las_mismas_consultas(cliente, ppl, grupo_muscular_id):
    """Ni una consulta por día cambiado, por sesión o por vuelta de la simulación."""

    def consultas() -> int:
        return consultas_de(lambda: aviso_de_restablecer(cliente, HOY, DOMINGO_27))

    assert planificar(cliente, JUEVES_17, ppl["Push"]).status_code == 200
    con_poco = consultas()

    # Dos vueltas (los adelantos cruzados con Leg oculta), más días cambiados, de esta
    # semana y de la siguiente, y más sesiones que cuentan días.
    leg, pull = adelantos_cruzados(cliente, ppl, grupo_muscular_id)
    for fecha, rutina in ((SABADO_19, "Push"), (DOMINGO_20, "Pull"), (LUNES_21, "Pull")):
        assert planificar(cliente, fecha, ppl[rutina]).status_code == 200
    hecha(
        cliente,
        grupo_muscular_id,
        HOY,
        ppl["Push"],
        cubre_fecha=SABADO_19,
    )
    assert cliente.delete(f"/rutinas/{ppl['Leg']}", params={"modo": "ocultar"}).status_code == 204
    assert len(aviso_de_restablecer(cliente, HOY, DOMINGO_27).json()["se_quedan"]) == 3

    assert consultas() == con_poco


# --- Editar el programa ---------------------------------------------------
#
# Cambiar la rutina de un día de la semana en el programa no mueve lo hecho por
# adelantado: ese día se queda como estaba, y el cambio empieza al día siguiente.


def programa_id(cliente) -> int:
    return cliente.get("/programas").json()[0]["id"]


def fila_vigente(sesion_bd, programa, dia_semana) -> ProgramaDia:
    """La fila de ese día de la semana que vale ahora en el programa."""
    return sesion_bd.scalar(
        select(ProgramaDia).where(
            ProgramaDia.programa_id == programa,
            ProgramaDia.dia_semana == dia_semana,
            ProgramaDia.hasta.is_(None),
        )
    )


def rutinas_del_plan(cliente, desde, hasta) -> dict:
    dias = cliente.get(
        "/plan/seguimiento", params={"desde": desde.isoformat(), "hasta": hasta.isoformat()}
    ).json()
    return {
        dia["fecha"]: (dia["rutina"]["nombre"] if dia["rutina"] else None, dia["estado"])
        for dia in dias
    }


def test_cambiar_un_dia_del_programa_ya_adelantado_empieza_la_semana_siguiente(
    cliente, ppl, grupo_muscular_id
):
    leg_adelantado(cliente, ppl, grupo_muscular_id)

    respuesta = cambiar_dias(cliente, programa_id(cliente), {5: ppl["Push"]})

    assert respuesta.status_code == 200, respuesta.text
    plan = rutinas_del_plan(cliente, VIERNES_18, VIERNES_25)
    assert plan["2026-09-18"] == ("Leg", "movido")
    assert plan["2026-09-25"] == ("Push", "proximo")


def test_guardar_dos_dias_a_la_vez_respeta_el_adelantado_solo_en_el_suyo(
    cliente, ppl, grupo_muscular_id, sesion_bd
):
    """El *Guardar* de la semana cambia el miércoles y el viernes en una sola petición.
    El viernes ya está hecho (adelantado el martes): cambia desde el sábado 19, el día
    siguiente al contado. El miércoles no tiene nada hecho: cambia desde hoy.
    """
    leg_adelantado(cliente, ppl, grupo_muscular_id)
    id_ = programa_id(cliente)

    respuesta = cambiar_dias(cliente, id_, {3: ppl["Leg"], 5: ppl["Push"]})

    assert respuesta.status_code == 200, respuesta.text
    vigentes = {
        fila.dia_semana: (fila.rutina_id, fila.desde)
        for fila in sesion_bd.scalars(
            select(ProgramaDia).where(ProgramaDia.programa_id == id_, ProgramaDia.hasta.is_(None))
        )
    }
    assert vigentes == {
        1: (ppl["Push"], None),
        3: (ppl["Leg"], HOY),
        5: (ppl["Push"], SABADO_19),
    }
    plan = rutinas_del_plan(cliente, VIERNES_18, VIERNES_25)
    assert (plan["2026-09-18"], plan["2026-09-25"]) == (("Leg", "movido"), ("Push", "proximo"))


def test_sin_nada_adelantado_el_cambio_empieza_hoy_mismo(cliente, ppl):
    assert cambiar_dias(cliente, programa_id(cliente), {5: ppl["Push"]}).status_code == 200

    assert rutinas_del_plan(cliente, VIERNES_18, VIERNES_18)["2026-09-18"] == (
        "Push",
        "proximo",
    )


def test_dejar_en_descanso_un_dia_ya_adelantado_tambien_lo_respeta(cliente, ppl, grupo_muscular_id):
    leg_adelantado(cliente, ppl, grupo_muscular_id)

    respuesta = cambiar_dias(cliente, programa_id(cliente), {5: None})

    assert respuesta.status_code == 200
    plan = rutinas_del_plan(cliente, VIERNES_18, VIERNES_25)
    assert plan["2026-09-18"] == ("Leg", "movido")
    assert plan["2026-09-25"] == (None, "descanso")


def test_cambiar_en_el_programa_el_dia_de_hoy_despues_de_entrenar_lo_deja_como_estaba(cliente, ppl):
    """Hoy se empezó el Pull; pasar los miércoles a Leg empieza el miércoles 23."""
    sesion(cliente, HOY, ppl["Pull"], cubre_fecha=HOY)

    assert cambiar_dias(cliente, programa_id(cliente), {3: ppl["Leg"]}).status_code == 200

    plan = rutinas_del_plan(cliente, HOY, date(2026, 9, 23))
    assert plan["2026-09-16"] == ("Pull", "hecho")
    assert plan["2026-09-23"] == ("Leg", "proximo")


def test_con_el_dia_cambiado_a_mano_el_programa_cambia_desde_hoy(
    cliente, ppl, grupo_muscular_id, sesion_bd
):
    """El viernes lo decide una excepción de Planificar, no el programa: cambiar el
    programa no le afecta, así que no hay por qué esperar al viernes siguiente. El
    plan que se ve es el mismo; lo que cambia es desde cuándo vale la fila nueva.
    """
    assert planificar(cliente, VIERNES_18, ppl["Leg"]).status_code == 200
    leg_adelantado(cliente, ppl, grupo_muscular_id)
    id_ = programa_id(cliente)

    assert cambiar_dias(cliente, id_, {5: ppl["Push"]}).status_code == 200

    assert rutinas_del_plan(cliente, VIERNES_18, VIERNES_18)["2026-09-18"] == ("Leg", "movido")
    vigente = fila_vigente(sesion_bd, id_, 5)
    assert (vigente.rutina_id, vigente.desde) == (ppl["Push"], HOY)


def test_editar_otro_programa_no_mira_lo_adelantado_del_activo(
    cliente, ppl, grupo_muscular_id, sesion_bd
):
    """El viernes adelantado es del programa activo: editar otro, que estuvo activo
    en agosto, cambia desde hoy.
    """
    leg_adelantado(cliente, ppl, grupo_muscular_id)
    otro = cliente.post(
        "/programas",
        json={"nombre": "Viejo", "dias": [{"dia_semana": 5, "rutina_id": ppl["Leg"]}]},
    ).json()["id"]
    sesion_bd.add(
        ProgramaPeriodo(
            programa_id=otro,
            desde=date(2026, 8, 1),
            hasta=date(2026, 8, 31),
        )
    )
    sesion_bd.commit()

    assert cambiar_dias(cliente, otro, {5: ppl["Push"]}).status_code == 200

    vigente = fila_vigente(sesion_bd, otro, 5)
    assert (vigente.rutina_id, vigente.desde) == (ppl["Push"], HOY)


# --- Lo que no se reubica ------------------------------------------------


def test_una_sesion_que_ya_no_contaba_no_se_mueve(cliente, ppl, grupo_muscular_id, sesion_bd):
    """Un Push que dice contar el viernes (Leg) no lo contaba: dejar el viernes en
    descanso no le afecta, ni da 409.
    """
    push = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Push"])
    sesion_bd.get(Entrenamiento, push).cubre_fecha = VIERNES_18
    sesion_bd.commit()

    assert planificar(cliente, VIERNES_18, None).status_code == 200
    assert cubre(cliente, push) == VIERNES_18.isoformat()


def test_una_sesion_cancelada_ni_se_mueve_ni_estorba(cliente, ppl, grupo_muscular_id, sesion_bd):
    """La cancelada del lunes retenía el sábado: se borra cuando el sábado le hace
    falta a la que sí contaba. Y la que no cuenta nada no da 409.
    """
    adelantada = leg_adelantado(cliente, ppl, grupo_muscular_id)
    cancelada = sesion(cliente, LUNES_14, ppl["Leg"]).json()["id"]
    sesion_bd.get(Entrenamiento, cancelada).cubre_fecha = SABADO_19
    sesion_bd.commit()
    assert planificar(cliente, SABADO_19, ppl["Leg"]).status_code == 200

    assert planificar(cliente, VIERNES_18, None).status_code == 200

    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    assert cliente.get(f"/entrenamientos/{cancelada}").status_code == 404


def test_una_sesion_cancelada_con_nota_que_retenia_el_destino_lo_suelta_y_se_queda(
    cliente, ppl, grupo_muscular_id, sesion_bd
):
    """Como la anterior, pero con nota: no se borra, solo suelta el sábado."""
    adelantada = leg_adelantado(cliente, ppl, grupo_muscular_id)
    cancelada = sesion(cliente, LUNES_14, ppl["Leg"]).json()["id"]
    fila = sesion_bd.get(Entrenamiento, cancelada)
    fila.cubre_fecha = SABADO_19
    fila.notas = "Me dolía el hombro"
    sesion_bd.commit()
    assert planificar(cliente, SABADO_19, ppl["Leg"]).status_code == 200

    respuesta = planificar(cliente, VIERNES_18, None)

    assert respuesta.status_code == 200, respuesta.text
    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    conservada = cliente.get(f"/entrenamientos/{cancelada}").json()
    assert (conservada["cubre_fecha"], conservada["notas"]) == (None, "Me dolía el hombro")


def test_una_sesion_de_otra_rutina_que_retenia_el_destino_lo_suelta_y_se_queda(
    cliente, ppl, grupo_muscular_id, sesion_bd
):
    """El Push hecho el lunes dice contar el sábado, pero el sábado es de Leg: no lo
    cuenta, solo lo retiene. Cuando el Leg adelantado tiene que irse al sábado, el
    Push lo suelta (se queda sin día) y sigue con sus series, como al crear una
    sesión. Sin soltarlo, la unicidad de `cubre_fecha` daría un 500.
    """
    adelantada = leg_adelantado(cliente, ppl, grupo_muscular_id)
    push = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Push"])
    sesion_bd.get(Entrenamiento, push).cubre_fecha = SABADO_19
    sesion_bd.commit()
    assert planificar(cliente, SABADO_19, ppl["Leg"]).status_code == 200

    respuesta = planificar(cliente, VIERNES_18, None)

    assert respuesta.status_code == 200, respuesta.text
    assert cubre(cliente, adelantada) == SABADO_19.isoformat()
    retenida = cliente.get(f"/entrenamientos/{push}").json()
    assert retenida["cubre_fecha"] is None
    assert len(retenida["series"]) == 1
