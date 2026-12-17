"""Tests de un hueco suelto: dónde cae al crearlo y cómo se sustituye su lista de
comodines de una vez.

El `orden` lo pone siempre el backend (al final, mirando también los huecos
ocultos), y solo cambia al ordenar la rutina con `slot_ids`. La lista de
comodines en el PUT existe para que *Guardar* en P4 sea una sola petición; su
trampa es el `UNIQUE(slot_id, ejercicio_id)`: si se reconstruye la lista entera en
vez de conservar las filas que siguen, SQLAlchemy inserta antes de borrar y la
base lo rechaza.

El resto del CRUD de huecos está en test_crud.py.
"""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.fechas import hoy
from app.models import RutinaSlot, Serie, SlotAlternativa
from tests.ayudas import (
    ELEGIDO_YA_NO_EXISTE,
    alternativa,
    borrar_del_hueco,
    crear_ejercicio,
    crear_rutina,
    cuantas_filas,
    ejercicio_oculto,
    entrenar,
    ids_de_alternativas,
    objetivo,
    objetivo_de,
    ocultar_ejercicio,
    poner_orden,
    serie_en,
)

# --- Ayudantes -----------------------------------------------------------


def cuerpo_de_hueco(principal, series=4, reps=(6, 10), **campos) -> dict:
    """Sin `alternativas` salvo que vengan en `campos`. En `alternativas`
    vale poner solo el id de cada ejercicio: va con un objetivo de repeticiones
    (`alternativa`), que es el de todos los ejercicios de este archivo.
    """
    if campos.get("alternativas") is not None:
        campos["alternativas"] = [
            a if isinstance(a, dict) else alternativa(a) for a in campos["alternativas"]
        ]
    return {"ejercicio_principal_id": principal, **objetivo(series, reps), **campos}


def anadir_hueco(cliente, rutina_id, principal, **campos):
    """POST del hueco; devuelve la respuesta entera, para mirar el código."""
    return cliente.post(f"/rutinas/{rutina_id}/slots", json=cuerpo_de_hueco(principal, **campos))


def hueco_creado(cliente, rutina_id, principal, **campos) -> dict:
    respuesta = anadir_hueco(cliente, rutina_id, principal, **campos)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def editar_hueco(cliente, rutina_id, slot_id, principal, **campos):
    return cliente.put(
        f"/rutinas/{rutina_id}/slots/{slot_id}", json=cuerpo_de_hueco(principal, **campos)
    )


def comodines(cliente, rutina_id, slot_id) -> list[int]:
    """Los comodines del hueco, en el orden en que los devuelve la API."""
    hueco = next(
        h for h in cliente.get(f"/rutinas/{rutina_id}").json()["slots"] if h["id"] == slot_id
    )
    return ids_de_alternativas(hueco)


def filas_de_comodines(sesion_bd, slot_id) -> dict[int, int]:
    """`ejercicio_id → id de la fila` de los comodines del hueco, leídos de la base:
    para saber si una fila se conservó o se borró y se volvió a crear.
    """
    sesion_bd.expire_all()
    return dict(
        sesion_bd.execute(
            select(SlotAlternativa.ejercicio_id, SlotAlternativa.id).where(
                SlotAlternativa.slot_id == slot_id
            )
        ).all()
    )


def huecos_guardados(sesion_bd) -> tuple[int, int]:
    """Cuántos huecos y cuántos comodines hay en toda la base, de cualquier rutina."""
    return cuantas_filas(sesion_bd, RutinaSlot, SlotAlternativa)


@pytest.fixture
def ejercicios(cliente, grupo_muscular_id) -> dict[str, int]:
    """Cinco ejercicios propios, por nombre."""
    return {
        nombre: crear_ejercicio(cliente, grupo_muscular_id, nombre)
        for nombre in ("Press", "Aperturas", "Fondos", "Cruces", "Elevaciones")
    }


# --- POST: el orden automático ----------------------------------------------


def test_sin_orden_el_primer_hueco_de_una_rutina_va_el_1(cliente, ejercicios):
    rutina = crear_rutina(cliente)

    hueco = hueco_creado(cliente, rutina, ejercicios["Press"])

    assert hueco["orden"] == 1


def test_sin_orden_el_hueco_va_detras_tambien_de_los_ocultos(cliente, ejercicios):
    """Si contara solo los visibles, saldría el 3 y chocaría con el oculto (o, al
    mostrarlo, habría dos en el mismo sitio).
    """
    rutina = crear_rutina(cliente)
    hueco_creado(cliente, rutina, ejercicios["Press"])
    hueco_creado(cliente, rutina, ejercicios["Aperturas"])
    oculto = hueco_creado(cliente, rutina, ejercicios["Fondos"])["id"]
    assert cliente.delete(f"/rutinas/{rutina}/slots/{oculto}?modo=ocultar").status_code == 204

    nuevo = hueco_creado(cliente, rutina, ejercicios["Cruces"])

    assert nuevo["orden"] == 4
    assert cliente.post(f"/rutinas/{rutina}/slots/{oculto}/mostrar").status_code == 200
    assert [h["orden"] for h in cliente.get(f"/rutinas/{rutina}").json()["slots"]] == [1, 2, 3, 4]


def test_sin_orden_el_hueco_va_detras_del_mayor_aunque_haya_hueco_libre_antes(
    cliente, sesion_bd, ejercicios
):
    rutina = crear_rutina(cliente)
    poner_orden(sesion_bd, hueco_creado(cliente, rutina, ejercicios["Press"])["id"], 5)

    assert hueco_creado(cliente, rutina, ejercicios["Aperturas"])["orden"] == 6


@pytest.mark.parametrize("orden", [1, 3, 7, 101])
def test_un_orden_en_el_post_se_ignora_y_el_hueco_va_al_final(
    cliente, sesion_bd, ejercicios, orden
):
    """Un cliente viejo que aún mande `orden` no elige la posición: el hueco va detrás
    del mayor, también del oculto (el 3), sin 409 por chocar con uno que ya está (el 1,
    visible, o el 3, oculto) ni 422 por pasar del tope (el 101).
    """
    rutina = crear_rutina(cliente)
    primero = hueco_creado(cliente, rutina, ejercicios["Press"])["id"]
    hueco_creado(cliente, rutina, ejercicios["Aperturas"])
    oculto = hueco_creado(cliente, rutina, ejercicios["Fondos"])["id"]
    assert cliente.delete(f"/rutinas/{rutina}/slots/{oculto}?modo=ocultar").status_code == 204

    respuesta = anadir_hueco(cliente, rutina, ejercicios["Cruces"], orden=orden)

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["orden"] == 4
    sesion_bd.expire_all()
    assert sesion_bd.get(RutinaSlot, primero).orden == 1
    assert sesion_bd.get(RutinaSlot, oculto).orden == 3


def test_sin_orden_con_el_100_ocupado_por_un_oculto_da_409_y_no_crea_nada(
    cliente, sesion_bd, ejercicios
):
    """Si diera 101, la copia de esos datos ya no se podría importar: el archivo admite
    `orden` hasta 100. Con un hueco visible, en
    `test_una_rutina_creada_con_100_huecos_no_admite_otro_sin_orden`.
    """
    rutina = crear_rutina(cliente)
    ultimo = hueco_creado(cliente, rutina, ejercicios["Press"])["id"]
    poner_orden(sesion_bd, ultimo, 100)
    assert cliente.delete(f"/rutinas/{rutina}/slots/{ultimo}?modo=ocultar").status_code == 204

    respuesta = anadir_hueco(
        cliente, rutina, ejercicios["Aperturas"], alternativas=[ejercicios["Fondos"]]
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == "Esta rutina no admite más ejercicios."
    assert huecos_guardados(sesion_bd) == (1, 0)


def test_una_rutina_creada_con_100_huecos_no_admite_otro_sin_orden(
    cliente, sesion_bd, ejercicio_predefinido_id
):
    """El tope de `POST /rutinas` y el del orden automático encajan: lleno es lleno."""
    hueco = cuerpo_de_hueco(ejercicio_predefinido_id)
    rutina = cliente.post("/rutinas", json={"nombre": "Larga", "slots": [hueco] * 100}).json()

    respuesta = anadir_hueco(cliente, rutina["id"], ejercicio_predefinido_id)
    assert (respuesta.status_code, respuesta.json()["detail"]) == (
        409,
        "Esta rutina no admite más ejercicios.",
    )
    assert huecos_guardados(sesion_bd) == (100, 0)


def test_el_orden_automatico_no_cuenta_los_huecos_de_otra_rutina(cliente, sesion_bd, ejercicios):
    """Pull tiene un hueco en el 100: si contara, Push estaría «llena» y daría 409."""
    pull = crear_rutina(cliente, "Pull")
    poner_orden(sesion_bd, hueco_creado(cliente, pull, ejercicios["Press"])["id"], 100)
    push = crear_rutina(cliente, "Push")

    assert hueco_creado(cliente, push, ejercicios["Aperturas"])["orden"] == 1


# --- La ruta tiene que cuadrar -------------------------------------------------


def test_un_hueco_no_se_modifica_por_la_ruta_de_otra_rutina(cliente, ejercicios):
    """El hueco es de Push: si la ruta no se comprobara, se podría editar o borrar
    "desde" Pull.
    """
    push = crear_rutina(cliente, "Push")
    pull = crear_rutina(cliente, "Pull")
    hueco = hueco_creado(cliente, push, ejercicios["Press"])

    editado = editar_hueco(cliente, pull, hueco["id"], ejercicios["Aperturas"], series=2)
    borrado = cliente.delete(f"/rutinas/{pull}/slots/{hueco['id']}")

    for respuesta in (editado, borrado):
        assert (respuesta.status_code, respuesta.json()["detail"]) == (
            404,
            "Ese ejercicio no está en esta rutina.",
        )
    [guardado] = cliente.get(f"/rutinas/{push}").json()["slots"]
    assert (guardado["id"], guardado["ejercicio_principal"]["id"], guardado["series_objetivo"]) == (
        hueco["id"],
        ejercicios["Press"],
        4,
    )
    assert cliente.get(f"/rutinas/{pull}").json()["slots"] == []


def test_un_hueco_no_se_muestra_ni_cambia_sus_comodines_por_la_ruta_de_otra_rutina(
    cliente, sesion_bd, ejercicios
):
    """El resto de acciones sobre un hueco también comprueban que es de la rutina
    de la ruta: mostrarlo y cambiar o vaciar su lista de comodines (el PUT con
    `alternativas`). Por la de Pull, 404 y el hueco de Push no cambia.
    """
    push = crear_rutina(cliente, "Push")
    pull = crear_rutina(cliente, "Pull")
    press = ejercicios["Press"]
    hueco = hueco_creado(cliente, push, press, alternativas=[ejercicios["Fondos"]])["id"]
    por_push, por_pull = f"/rutinas/{push}/slots/{hueco}", f"/rutinas/{pull}/slots/{hueco}"

    # Mostrar, con el hueco oculto: si colara, lo dejaría visible.
    assert cliente.delete(f"{por_push}?modo=ocultar").status_code == 204
    mostrar = cliente.post(f"{por_pull}/mostrar")
    assert cliente.get(f"/rutinas/{push}").json()["slots"][0]["oculto_desde"] == hoy().isoformat()
    # Los comodines, con el hueco visible: así el 404 no puede ser el 409 de lo oculto.
    assert cliente.post(f"{por_push}/mostrar").status_code == 200
    anadir = editar_hueco(
        cliente, pull, hueco, press, alternativas=[ejercicios["Fondos"], ejercicios["Cruces"]]
    )
    quitar = editar_hueco(cliente, pull, hueco, press, alternativas=[])

    assert [r.status_code for r in (mostrar, anadir, quitar)] == [404, 404, 404]
    assert all(
        r.json()["detail"] == "Ese ejercicio no está en esta rutina."
        for r in (mostrar, anadir, quitar)
    )
    assert filas_de_comodines(sesion_bd, hueco).keys() == {ejercicios["Fondos"]}


@pytest.mark.parametrize("modo", ["ocultar", "definitivo"])
def test_un_hueco_con_series_no_se_oculta_ni_borra_por_la_ruta_de_otra_rutina(
    cliente, ejercicios, modo
):
    """Con `modo`, el borrado se lleva las series y la sesión que se vacía: si la ruta
    no se comprobara antes, desde Pull se perdería el historial de Push. 404, y el hueco,
    su serie y su sesión siguen como estaban.
    """
    push = crear_rutina(cliente, "Push")
    pull = crear_rutina(cliente, "Pull")
    hueco = hueco_creado(cliente, push, ejercicios["Press"])
    sesion = entrenar(cliente, "2026-09-01", push).json()["id"]
    serie = cliente.post(
        f"/entrenamientos/{sesion}/series",
        json={
            "ejercicio_id": ejercicios["Press"],
            "slot_id": hueco["id"],
            "numero_serie": 1,
            "peso": 60,
            "repeticiones": 8,
        },
    ).json()

    respuesta = cliente.delete(f"/rutinas/{pull}/slots/{hueco['id']}", params={"modo": modo})

    assert (respuesta.status_code, respuesta.json()["detail"]) == (
        404,
        "Ese ejercicio no está en esta rutina.",
    )
    assert cliente.get(f"/rutinas/{push}").json()["slots"] == [hueco]
    assert cliente.get(f"/entrenamientos/{sesion}").json()["series"] == [serie]


# --- POST: con sus comodines --------------------------------------------------


def test_un_hueco_nuevo_se_crea_con_sus_comodines_en_el_orden_enviado(
    cliente, ejercicios, ejercicio_predefinido_id
):
    rutina = crear_rutina(cliente)
    lista = [ejercicios["Fondos"], ejercicio_predefinido_id, ejercicios["Aperturas"]]

    hueco = hueco_creado(cliente, rutina, ejercicios["Press"], alternativas=lista)

    assert ids_de_alternativas(hueco) == lista
    assert comodines(cliente, rutina, hueco["id"]) == lista


def test_un_hueco_nuevo_con_un_comodin_oculto_da_404_y_no_se_crea(cliente, sesion_bd, ejercicios):
    """Con uno que no existe, en
    `test_un_ejercicio_que_no_existe_da_404_antes_que_un_objetivo_equivocado`.
    """
    rutina = crear_rutina(cliente)
    malo = ejercicios["Cruces"]
    ocultar_ejercicio(cliente, malo)

    respuesta = anadir_hueco(
        cliente, rutina, ejercicios["Press"], alternativas=[ejercicios["Fondos"], malo]
    )

    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == ejercicio_oculto("Cruces")
    assert huecos_guardados(sesion_bd) == (0, 0)


@pytest.mark.parametrize(
    "caso, lo_que_dice",
    [
        ("igual al principal", "Una alternativa no puede ser el mismo ejercicio que el principal."),
        ("repetido", "Hay alternativas repetidas."),
    ],
)
def test_un_hueco_nuevo_con_comodines_incoherentes_da_422(
    cliente, sesion_bd, ejercicios, caso, lo_que_dice
):
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    lista = {"igual al principal": [fondos, press], "repetido": [fondos, fondos]}[caso]

    respuesta = anadir_hueco(cliente, rutina, press, alternativas=lista)

    assert respuesta.status_code == 422
    assert [e["msg"] for e in respuesta.json()["detail"]] == [f"Value error, {lo_que_dice}"]
    assert huecos_guardados(sesion_bd) == (0, 0)


# --- PUT: con lista de comodines ----------------------------------------------
#
# Sin lista (o con ella nula) no se tocan, en
# `test_editar_un_hueco_sin_lista_no_toca_las_alternativas_ni_sus_objetivos`. Con la lista,
# un comodín pasa a principal en la misma petición, en
# `test_una_lista_quita_anade_e_intercambia_principal_y_alternativa_a_la_vez`.


def test_con_la_lista_nula_sigue_sin_poder_pasar_un_comodin_a_principal(cliente, ejercicios):
    """Sin lista nueva, el comodín seguiría ahí: acabaría siendo las dos cosas. (Sin
    el campo lo cubre `test_un_comodin_no_puede_pasar_a_principal_de_su_mismo_hueco`.)
    """
    rutina = crear_rutina(cliente)
    fondos = ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, ejercicios["Press"], alternativas=[fondos])["id"]

    respuesta = editar_hueco(cliente, rutina, slot, fondos, alternativas=None)

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == (
        "Ese ejercicio ya es una alternativa de este. Quítalo de las alternativas antes"
        " de hacerlo el principal."
    )
    assert comodines(cliente, rutina, slot) == [fondos]


def test_la_lista_quita_conserva_y_anade_comodines(cliente, sesion_bd, ejercicios):
    """Salen en orden de alta: primero el conservado y después el nuevo, aunque la
    lista los mande al revés.
    """
    rutina = crear_rutina(cliente)
    aperturas, fondos, cruces = ejercicios["Aperturas"], ejercicios["Fondos"], ejercicios["Cruces"]
    slot = hueco_creado(cliente, rutina, ejercicios["Press"], alternativas=[aperturas, fondos])[
        "id"
    ]
    fila_de_fondos = filas_de_comodines(sesion_bd, slot)[fondos]

    respuesta = editar_hueco(
        cliente, rutina, slot, ejercicios["Press"], alternativas=[cruces, fondos]
    )

    assert respuesta.status_code == 200, respuesta.text
    assert ids_de_alternativas(respuesta.json()) == [fondos, cruces]
    assert comodines(cliente, rutina, slot) == [fondos, cruces]
    filas = filas_de_comodines(sesion_bd, slot)
    assert set(filas) == {fondos, cruces}
    assert filas[fondos] == fila_de_fondos


def test_la_lista_vacia_quita_todos_los_comodines(cliente, sesion_bd, ejercicios):
    rutina = crear_rutina(cliente)
    lista = [ejercicios["Aperturas"], ejercicios["Fondos"]]
    slot = hueco_creado(cliente, rutina, ejercicios["Press"], alternativas=lista)["id"]

    respuesta = editar_hueco(cliente, rutina, slot, ejercicios["Press"], alternativas=[])

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["alternativas"] == []
    assert filas_de_comodines(sesion_bd, slot) == {}


def test_mandar_los_mismos_comodines_conserva_sus_filas(cliente, sesion_bd, ejercicios):
    """La trampa del `UNIQUE(slot_id, ejercicio_id)`: si el endpoint reconstruyera
    la lista (`slot.slot_alternativas = [SlotAlternativa(...) ...]`), SQLAlchemy
    insertaría las filas nuevas antes de borrar las viejas y la base daría un 500.
    Y si alguien lo arreglara reconstruyéndola con un `flush()` en medio, ya no
    habría 500, pero las filas cambiarían de id: lo caza la última comprobación.
    """
    rutina = crear_rutina(cliente)
    lista = [ejercicios["Aperturas"], ejercicios["Fondos"], ejercicios["Cruces"]]
    slot = hueco_creado(cliente, rutina, ejercicios["Press"], alternativas=lista)["id"]
    filas = filas_de_comodines(sesion_bd, slot)

    respuesta = editar_hueco(
        cliente,
        rutina,
        slot,
        ejercicios["Press"],
        series=5,
        alternativas=lista[::-1],
    )

    assert respuesta.status_code == 200, respuesta.text
    # El orden de la lista no reordena los que ya estaban.
    assert ids_de_alternativas(respuesta.json()) == lista
    assert respuesta.json()["series_objetivo"] == 5
    assert filas_de_comodines(sesion_bd, slot) == filas


def test_un_comodin_ya_oculto_se_conserva_pero_no_se_puede_volver_a_poner(
    cliente, sesion_bd, ejercicios
):
    """ "Corregir sí, elegir algo oculto no": conservarlo no es elegirlo, pero
    volver a ponerlo después de quitarlo sí.
    """
    rutina = crear_rutina(cliente)
    press, fondos, cruces = ejercicios["Press"], ejercicios["Fondos"], ejercicios["Cruces"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    ocultar_ejercicio(cliente, fondos)

    conservado = editar_hueco(cliente, rutina, slot, press, alternativas=[fondos, cruces])
    assert conservado.status_code == 200, conservado.text
    assert ids_de_alternativas(conservado.json()) == [fondos, cruces]

    quitado = editar_hueco(cliente, rutina, slot, press, alternativas=[cruces])
    assert quitado.status_code == 200, quitado.text

    repuesto = editar_hueco(cliente, rutina, slot, press, alternativas=[cruces, fondos])
    assert repuesto.status_code == 404
    assert repuesto.json()["detail"] == ejercicio_oculto("Fondos")
    assert comodines(cliente, rutina, slot) == [cruces]


def test_con_el_principal_oculto_se_le_puede_anadir_un_comodin(cliente, ejercicios):
    rutina = crear_rutina(cliente)
    press = ejercicios["Press"]
    slot = hueco_creado(cliente, rutina, press)["id"]
    ocultar_ejercicio(cliente, press)

    respuesta = editar_hueco(cliente, rutina, slot, press, alternativas=[ejercicios["Fondos"]])

    assert respuesta.status_code == 200, respuesta.text
    assert ids_de_alternativas(respuesta.json()) == [ejercicios["Fondos"]]


def test_quitar_un_comodin_con_series_no_borra_las_series(cliente, sesion_bd, ejercicios):
    """Las series apuntan al ejercicio y al hueco, no a la fila del comodín."""
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    sesion = entrenar(cliente, hoy(), rutina).json()["id"]
    serie = {"ejercicio_id": fondos, "slot_id": slot, "numero_serie": 1, "peso": 40}
    respuesta = cliente.post(f"/entrenamientos/{sesion}/series", json={**serie, "repeticiones": 10})
    assert respuesta.status_code == 201, respuesta.text
    serie_id = respuesta.json()["id"]

    respuesta = editar_hueco(cliente, rutina, slot, press, alternativas=[])

    assert respuesta.status_code == 200, respuesta.text
    sesion_bd.expire_all()
    guardada = sesion_bd.get(Serie, serie_id)
    assert (guardada.slot_id, guardada.ejercicio_id) == (slot, fondos)
    assert len(cliente.get(f"/entrenamientos/{sesion}").json()["series"]) == 1


def test_editar_con_comodines_incoherentes_da_422(cliente, sesion_bd, ejercicios):
    """Los dos esquemas llaman a la misma comprobación: cada motivo, al crear."""
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    filas = filas_de_comodines(sesion_bd, slot)

    respuesta = editar_hueco(cliente, rutina, slot, press, alternativas=[fondos, fondos])

    assert respuesta.status_code == 422
    assert [e["msg"] for e in respuesta.json()["detail"]] == [
        "Value error, Hay alternativas repetidas."
    ]
    assert filas_de_comodines(sesion_bd, slot) == filas


def test_un_comodin_que_no_vale_en_la_lista_no_cambia_nada_del_hueco(
    cliente, sesion_bd, ejercicios
):
    """Ni los comodines buenos de la misma lista ni el resto de campos: el 404
    tiene que llegar antes de tocar nada.
    """
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    filas = filas_de_comodines(sesion_bd, slot)

    respuesta = editar_hueco(
        cliente, rutina, slot, press, series=9, alternativas=[ejercicios["Cruces"], 999_999]
    )

    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == ELEGIDO_YA_NO_EXISTE
    assert filas_de_comodines(sesion_bd, slot) == filas
    assert cliente.get(f"/rutinas/{rutina}").json()["slots"][0]["series_objetivo"] == 4


# --- Intercambiar el principal con una alternativa ---------------------------


def hueco_de(cliente, rutina_id, slot_id) -> dict:
    return next(
        h for h in cliente.get(f"/rutinas/{rutina_id}").json()["slots"] if h["id"] == slot_id
    )


@pytest.mark.parametrize(
    "ocultos",
    [("principal",), ("alternativa",), ("principal", "alternativa")],
    ids=["principal_oculto", "alternativa_oculta", "los_dos_ocultos"],
)
def test_principal_y_alternativa_se_intercambian_aunque_esten_ocultos(
    cliente, sesion_bd, ejercicios, ocultos
):
    """Lo que ya está en el hueco puede cambiar de papel aunque se haya ocultado
    después: es corregir, no elegir. Antes daba 404 («está oculto, así que no se
    puede elegir») por validar como nuevo al que subía o al que bajaba.
    """
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(
        cliente, rutina, press, series=4, alternativas=[alternativa(fondos, 2, (10, 12))]
    )["id"]
    if "principal" in ocultos:
        ocultar_ejercicio(cliente, press)
    if "alternativa" in ocultos:
        ocultar_ejercicio(cliente, fondos)

    respuesta = editar_hueco(
        cliente,
        rutina,
        slot,
        fondos,
        series=2,
        reps=(10, 12),
        alternativas=[alternativa(press, 4, (6, 10))],
    )

    assert respuesta.status_code == 200, respuesta.text
    hueco = respuesta.json()
    assert hueco["ejercicio_principal"]["id"] == fondos
    assert objetivo_de(hueco) == objetivo(2, (10, 12))
    assert ids_de_alternativas(hueco) == [press]
    assert objetivo_de(hueco["alternativas"][0]) == objetivo(4, (6, 10))
    assert hueco_de(cliente, rutina, slot) == hueco
    assert set(filas_de_comodines(sesion_bd, slot)) == {press}


@pytest.mark.parametrize("como", ["alternativa_nueva", "principal_nuevo"])
def test_un_oculto_que_no_estaba_en_el_hueco_da_404_aunque_se_intercambie_a_la_vez(
    cliente, sesion_bd, ejercicios, como
):
    """Que el principal y la alternativa se intercambien (y estén ocultos) no
    abre la mano con un tercer ejercicio oculto que no estaba en el hueco.
    """
    rutina = crear_rutina(cliente)
    press, fondos, cruces = ejercicios["Press"], ejercicios["Fondos"], ejercicios["Cruces"]
    slot = hueco_creado(cliente, rutina, press, series=4, alternativas=[fondos])["id"]
    ocultar_ejercicio(cliente, press)
    ocultar_ejercicio(cliente, fondos)
    ocultar_ejercicio(cliente, cruces)
    filas = filas_de_comodines(sesion_bd, slot)

    if como == "alternativa_nueva":
        respuesta = editar_hueco(
            cliente, rutina, slot, fondos, series=2, alternativas=[press, cruces]
        )
    else:
        respuesta = editar_hueco(cliente, rutina, slot, cruces, series=2, alternativas=[press])

    assert respuesta.status_code == 404
    assert respuesta.json()["detail"] == ejercicio_oculto("Cruces")
    hueco = hueco_de(cliente, rutina, slot)
    assert hueco["ejercicio_principal"]["id"] == press
    assert hueco["series_objetivo"] == 4
    assert ids_de_alternativas(hueco) == [fondos]
    assert filas_de_comodines(sesion_bd, slot) == filas


def test_sin_lista_una_alternativa_oculta_como_principal_da_409(cliente, sesion_bd, ejercicios):
    """Sin `alternativas` no hay intercambio: la alternativa seguiría ahí y sería las
    dos cosas. Aunque esté oculta, es el 409 de siempre y no un 404 de «oculto».
    """
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    ocultar_ejercicio(cliente, fondos)
    filas = filas_de_comodines(sesion_bd, slot)

    respuesta = editar_hueco(cliente, rutina, slot, fondos, alternativas=None)

    assert respuesta.status_code == 409
    assert respuesta.json()["detail"] == (
        "Ese ejercicio ya es una alternativa de este. Quítalo de las alternativas antes"
        " de hacerlo el principal."
    )
    assert hueco_de(cliente, rutina, slot)["ejercicio_principal"]["id"] == press
    assert filas_de_comodines(sesion_bd, slot) == filas


def test_intercambiar_no_toca_las_series(cliente, sesion_bd, ejercicios):
    """Las series apuntan al ejercicio y al hueco, no al papel que tenga: tras
    intercambiar siguen siendo las mismas, con el mismo ejercicio y hueco. (Una sesión
    por ejercicio: en cada hueco y sesión solo se hace uno.)
    """
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    series = []
    sesiones = []
    for dias, ejercicio in enumerate((press, fondos)):
        sesion = entrenar(cliente, hoy() - timedelta(days=dias), rutina).json()["id"]
        cuerpo = {
            "ejercicio_id": ejercicio,
            "slot_id": slot,
            "numero_serie": 1,
            "peso": 40,
            "repeticiones": 10,
        }
        respuesta = cliente.post(f"/entrenamientos/{sesion}/series", json=cuerpo)
        assert respuesta.status_code == 201, respuesta.text
        sesiones.append(sesion)
        series.append(respuesta.json()["id"])
    antes = [cliente.get(f"/entrenamientos/{s}").json()["series"] for s in sesiones]

    respuesta = editar_hueco(cliente, rutina, slot, fondos, alternativas=[press])

    assert respuesta.status_code == 200, respuesta.text
    assert [cliente.get(f"/entrenamientos/{s}").json()["series"] for s in sesiones] == antes
    sesion_bd.expire_all()
    guardadas = [sesion_bd.get(Serie, i) for i in series]
    assert [(s.slot_id, s.ejercicio_id) for s in guardadas] == [(slot, press), (slot, fondos)]


def test_intercambiar_con_la_sesion_en_curso_deja_seguir_con_el_que_se_estaba_haciendo(
    cliente, ejercicios
):
    """A mitad de la sesión, con una serie de Press, la rutina pasa a tener Fondos de
    principal y Press de alternativa. Se puede seguir con Press; pasar a Fondos sigue
    pidiendo borrar antes lo apuntado, aunque ahora sea el principal, y después vale.
    """
    rutina = crear_rutina(cliente)
    press, fondos = ejercicios["Press"], ejercicios["Fondos"]
    slot = hueco_creado(cliente, rutina, press, alternativas=[fondos])["id"]
    sesion = entrenar(cliente, hoy(), rutina).json()["id"]

    def apuntar(ejercicio, numero):
        return serie_en(cliente, sesion, ejercicio, numero=numero, slot_id=slot)

    assert apuntar(press, 1).status_code == 201
    assert editar_hueco(cliente, rutina, slot, fondos, alternativas=[press]).status_code == 200

    segunda = apuntar(press, 2)
    de_fondos = apuntar(fondos, 3)

    assert segunda.status_code == 201, segunda.text
    assert de_fondos.status_code == 409
    assert de_fondos.json()["detail"] == (
        "Esta sesión ya tiene las 2 series de «Press» en ese ejercicio de la rutina, y en cada"
        " uno se hace un solo ejercicio por sesión. Borra antes esas series para apuntar"
        " «Fondos»."
    )
    borrar = borrar_del_hueco(cliente, sesion, slot)
    assert borrar.status_code == 204, borrar.text
    assert apuntar(fondos, 1).status_code == 201
    series = cliente.get(f"/entrenamientos/{sesion}").json()["series"]
    assert [s["ejercicio"]["id"] for s in series] == [fondos]


def test_al_intercambiar_el_principal_viejo_ocupa_el_sitio_de_la_alternativa_que_sube(
    cliente, sesion_bd, ejercicios
):
    """Las alternativas salen por el orden de su fila: si el principal viejo entrara
    con una fila nueva, [A, B, C] con B subiendo acabaría en [A, C, P] en vez de
    [A, P, C]. Reutiliza la fila de B (mismo id), con el UNIQUE(hueco, ejercicio)
    sin chocar.
    """
    rutina = crear_rutina(cliente)
    p, a, b, c = (ejercicios[n] for n in ("Press", "Aperturas", "Fondos", "Cruces"))
    slot = hueco_creado(cliente, rutina, p, alternativas=[a, b, c])["id"]
    filas = filas_de_comodines(sesion_bd, slot)

    respuesta = editar_hueco(cliente, rutina, slot, b, alternativas=[a, p, c])

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["ejercicio_principal"]["id"] == b
    assert ids_de_alternativas(respuesta.json()) == [a, p, c]
    assert comodines(cliente, rutina, slot) == [a, p, c]
    despues = filas_de_comodines(sesion_bd, slot)
    assert despues == {a: filas[a], p: filas[b], c: filas[c]}
