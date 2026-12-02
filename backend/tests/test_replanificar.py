"""Tests de replanificar con días ya hechos por adelantado.

Si el Leg del viernes se hizo el martes y en Planificar se mueve el Leg al sábado,
la sesión del martes pasa a contar el sábado: lo hecho sigue a su rutina. Si el
cambio la dejara sin ningún día de esta semana con su rutina, no se permite (409)
y no se guarda nada. Al editar el programa, en cambio, el día ya hecho se queda
como estaba y el cambio empieza la semana siguiente.

Todos parten de la semana de `tests/semana.py`: hoy es el miércoles 16 de
septiembre de 2026, con Push los lunes, Pull los miércoles y Leg los viernes.
"""

from datetime import date

from sqlalchemy import select

from app.models import Entrenamiento, ProgramaDia, ProgramaPeriodo
from tests.ayudas import cambiar_dias, planificar
from tests.semana import (
    DOMINGO_20,
    HOY,
    JUEVES_17,
    LUNES_14,
    MARTES_15,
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


def test_dos_adelantos_que_se_cruzan_el_dia_al_restablecer_la_semana(
    cliente, ppl, grupo_muscular_id
):
    """Hoy se cambió a Leg y el viernes a Pull; el Leg de hoy se hizo el lunes y el
    Pull del viernes el martes. Al restablecer la semana, hoy vuelve a Pull y el
    viernes a Leg: cada sesión pasa al día de la otra. Asignarlas de una vez chocaría
    a mitad de camino con la unicidad de `cubre_fecha` (por eso se reubican en dos
    fases). El intercambio de la pantalla de hoy, en `test_intercambiar.py`.
    """
    assert planificar(cliente, HOY, ppl["Leg"]).status_code == 200
    assert planificar(cliente, VIERNES_18, ppl["Pull"]).status_code == 200
    leg = hecha(cliente, grupo_muscular_id, LUNES_14, ppl["Leg"], cubre_fecha=HOY)
    pull = hecha(cliente, grupo_muscular_id, MARTES_15, ppl["Pull"], cubre_fecha=VIERNES_18)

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
