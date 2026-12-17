"""Qué día del plan cuenta cada sesión, y cuándo lo cuenta de verdad.

Cada sesión guarda el día que cuenta (`Entrenamiento.cubre_fecha`), según el
botón con el que se empezó: *Empezar* cuenta hoy, *Recuperar* un día pasado y
*Adelantar* uno de esta semana que aún no ha llegado. Así no hay que adivinar
después qué día cubría cada sesión.

Lo usan la creación de sesiones y, más adelante, el estado de cada día (hecho,
movido, sin hacer) y la pantalla de hoy, así que vive aparte y no en un router.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import and_, distinct, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.fechas import fecha_en_texto, hoy
from app.models import Entrenamiento, ExcepcionDelPlan, Rutina, RutinaSlot, Serie
from app.plan import (
    DiaPlan,
    dias_del_plan,
    poner_excepcion,
    resolver_dias,
    validar_rango,
    validar_rango_del_plan,
)

# Lo más lejos que puede quedar una sesión del día que cuenta (ver `plazo`).
MARGEN = timedelta(days=6)


def sumar(dia: date, dias: timedelta) -> date:
    """`dia + dias` sin salirse del calendario: lo que caería antes del 1-1-0001 o
    después del 31-12-9999 se queda en ese día, en vez de dar un OverflowError (un 500).
    """
    try:
        return dia + dias
    except OverflowError:
        return date.max if dias > timedelta(0) else date.min


def plazo(dia: date) -> tuple[date, date]:
    """Las fechas en que se puede entrenar lo que tocaba `dia`, las dos incluidas.

    Hacia atrás, desde el lunes de su semana (adelantar). Hacia delante, hasta el
    día antes del mismo día de la semana siguiente (recuperar): lo del lunes se
    recupera hasta el domingo.
    """
    return dia - timedelta(days=dia.weekday()), sumar(dia, MARGEN)


def esta_cancelada(sesion: Entrenamiento, vacia: bool | None = None) -> bool:
    """Una sesión sin ninguna serie que ya no está en curso: no se hizo nada.

    No cuenta para ningún día ni ocupa su fecha, y se borra en cuanto otra sesión
    necesita su fecha o su día, o al borrar su rutina, o el hueco que la dejó
    vacía. Si además no tiene nota es descartable (`es_descartable`): no queda nada de
    ella, así que no se guarda. La que tiene nota no cuenta para nada, pero se conserva
    hasta que se borre a mano, y su nota pasa a la sesión que ocupe su fecha. La que
    está en curso sí cuenta aunque esté vacía: se acaba de empezar.

    `vacia` es para quien ya sabe si tiene series sin cargarlas (el seguimiento,
    que lo pregunta para todas las sesiones en la misma consulta).

    Va en pareja con `cancelada_sql`, `es_descartable` y `descartable_sql`: si cambia
    una regla, cambian todas.
    """
    if vacia is None:
        vacia = not sesion.series
    return not sesion.en_curso and vacia


def en_curso_sql():
    """`Entrenamiento.en_curso` para un WHERE: sin terminar y de hoy. Va en pareja
    con la propiedad: si cambia una regla, cambian las dos.
    """
    # hoy() y no la fecha de Postgres, que usaría la zona de la conexión y no la
    # de la app (y los tests, que mueven el reloj con hoy_es, no la verían).
    return and_(Entrenamiento.terminada_en.is_(None), Entrenamiento.fecha == hoy())


def cancelada_sql():
    """`esta_cancelada` para un WHERE: sin ninguna serie y no en curso. Va en pareja
    con ella: si cambia una regla, cambian las dos.
    """
    con_series = exists().where(Serie.entrenamiento_id == Entrenamiento.id)
    return and_(~con_series, ~en_curso_sql())


def es_descartable(sesion: Entrenamiento, vacia: bool | None = None) -> bool:
    """Una sesión cancelada y sin nota: no queda nada de ella. La de un día pasado se
    borra al salir de ella sin apuntar nada (`DELETE /entrenamientos/{id}?si_vacia=true`),
    no se exporta y se descarta al importar (`borrar_descartables`). Va en pareja con
    `descartable_sql`.
    """
    return esta_cancelada(sesion, vacia) and sesion.notas is None


def descartable_sql():
    """`es_descartable` para un WHERE: cancelada y sin nota. Va en pareja con ella."""
    return and_(cancelada_sql(), Entrenamiento.notas.is_(None))


def borrar_descartables(db: Session) -> None:
    """Borra las sesiones descartables: sin series, sin nota y no en curso. No queda
    nada de ellas, así que no se guardan.

    Sin `commit()`: lo hace quien la llama. Antes, un `flush()` si acaba de añadir
    series, o el `EXISTS` de `cancelada_sql` no las vería (la sesión no hace
    autoflush) y daría por vacías sesiones que no lo están.
    """
    for sesion in db.scalars(select(Entrenamiento).where(descartable_sql())):
        db.delete(sesion)


def sesiones_que_se_vacian(db: Session, se_borran) -> list[Entrenamiento]:
    """Las sesiones cuyas series son todas de las que cumplen `se_borran` (la
    condición de lo que se va a borrar: las de un hueco, las de un ejercicio). Al
    borrarlas se quedarían sin ninguna, que es estar cancelada, así que se borran
    con ellas (y su día del plan, si lo contaban, vuelve a quedar sin hacer).

    Menos la de hoy en curso: no está cancelada aunque se quede vacía, y puede estar
    abierta en E2; borrarla daría un error a mitad de entrenamiento. Si se termina
    sin series, E2 ya la cancela.

    Se calcula **antes** de borrar las series: después ya no se sabría cuáles eran.
    """
    en_lo_borrado = exists().where(Serie.entrenamiento_id == Entrenamiento.id, se_borran)
    en_otra_cosa = exists().where(Serie.entrenamiento_id == Entrenamiento.id, ~se_borran)
    return db.scalars(
        select(Entrenamiento)
        .where(
            en_lo_borrado,
            ~en_otra_cosa,
            ~en_curso_sql(),
        )
        .order_by(Entrenamiento.fecha)
    ).all()


def cuenta(sesion: Entrenamiento, dia: DiaPlan, vacia: bool | None = None) -> bool:
    """Si la sesión cuenta de verdad para `dia`.

    No basta con que lo diga `cubre_fecha`: el plan de ese día tiene que seguir
    siendo su rutina (se puede haber cambiado el programa después), y la sesión no
    puede estar cancelada. Si falla algo de eso, la sesión no cuenta, pero sigue
    reteniendo el día: si el plan vuelve a ser el de antes, vuelve a contar.

    Que la rutina estuviera oculta ese día no importa: ocultarla dice que deja de
    tocar, pero no deshace lo que ya contaba (lo entrenado ese día o adelantado antes).
    Con la rutina oculta no se puede crear ni recuperar ninguna sesión suya, así que
    toda sesión que cuenta un día oculto se hizo antes de ocultarla.
    """
    return (
        sesion.cubre_fecha == dia.fecha
        and dia.rutina is not None
        and dia.rutina.id == sesion.rutina_id
        and not esta_cancelada(sesion, vacia)
    )


# --- El estado de cada día -----------------------------------------------

Estado = Literal["descanso", "hecho", "movido", "sin_hacer", "pendiente", "proximo"]


@dataclass
class SesionDelDia:
    """Lo que se hizo un día, cuente o no para alguno."""

    entrenamiento_id: int
    rutina: Rutina
    en_curso: bool
    cubre_fecha: date | None
    # Si cuenta de verdad para `cubre_fecha` (ver `cuenta`).
    cuenta: bool


@dataclass
class Cobertura:
    """La sesión que cuenta un día: de ese mismo día si se hizo cuando tocaba, de
    otro si se recuperó o se adelantó.
    """

    entrenamiento_id: int
    fecha: date


@dataclass
class DiaSeguimiento(DiaPlan):
    """Un día del plan con lo que pasó: qué tocaba (lo de `DiaPlan`), si alguna
    sesión lo cuenta, y qué se hizo ese día. Con las tres cosas se componen todas
    las marcas del calendario, también las combinadas (se hizo otra rutina y la
    suya otro día, o sigue sin hacer).
    """

    estado: Estado
    cubierto_por: Cobertura | None
    sesion: SesionDelDia | None


def seguimiento(db: Session, desde: date, hasta: date) -> list[DiaSeguimiento]:
    """El estado de cada día de `desde` a `hasta`, los dos incluidos.

    - `descanso`: no tocaba nada, o tocaba una rutina que ese día estaba oculta y
      ninguna sesión lo cuenta.
    - `hecho`: lo cuenta una sesión de ese mismo día.
    - `movido`: lo cuenta una sesión de otro día (recuperado o adelantado).
    - `sin_hacer`, `pendiente` o `proximo`: nadie lo cuenta, y es pasado, hoy o
      futuro.

    Las sesiones canceladas (vacías y ya fuera de curso) no salen: no se hizo nada.

    El plan se resuelve con `MARGEN` días de más a cada lado, porque la sesión de
    un día puede contar otro que cae fuera del rango pedido, y saber si lo cuenta
    de verdad pide el plan de ese otro día. Así el resultado de un día no depende
    del rango en que se pida. Siempre son las mismas consultas, sea cual sea el
    rango: como mucho siete para el plan y dos para las sesiones.
    """
    validar_rango_del_plan(desde, hasta)
    antes, despues = sumar(desde, -MARGEN), sumar(hasta, MARGEN)
    plan = {dia.fecha: dia for dia in resolver_dias(db, antes, despues)}

    tiene_series = select(Serie.id).where(Serie.entrenamiento_id == Entrenamiento.id).exists()
    filas = db.execute(
        select(Entrenamiento, tiene_series)
        .where(
            or_(
                # Las de los días pedidos y las que pueden contarlos...
                and_(Entrenamiento.fecha >= antes, Entrenamiento.fecha <= despues),
                # ...y cualquiera que diga contarlos, aunque quede más lejos.
                and_(Entrenamiento.cubre_fecha >= desde, Entrenamiento.cubre_fecha <= hasta),
            ),
        )
        .options(selectinload(Entrenamiento.rutina))
    ).all()

    del_dia: dict[date, SesionDelDia] = {}
    cuentan: dict[date, Cobertura] = {}
    for sesion, con_series in filas:
        vacia = not con_series
        if esta_cancelada(sesion, vacia):
            continue
        dia_que_cubre = plan.get(sesion.cubre_fecha) if sesion.cubre_fecha else None
        cuenta_de_verdad = dia_que_cubre is not None and cuenta(sesion, dia_que_cubre, vacia)
        del_dia[sesion.fecha] = SesionDelDia(
            sesion.id, sesion.rutina, sesion.en_curso, sesion.cubre_fecha, cuenta_de_verdad
        )
        if cuenta_de_verdad:
            cuentan[sesion.cubre_fecha] = Cobertura(sesion.id, sesion.fecha)

    resultado = []
    hoy_ = hoy()
    # Contando días y no sumando hasta pasarse: después del 31-12-9999 no hay fecha.
    for n in range((hasta - desde).days + 1):
        fecha = desde + timedelta(days=n)
        dia = plan[fecha]
        cubierto_por = cuentan.get(fecha)
        # Primero lo que se hizo: un día ya contado sigue contado aunque luego se
        # ocultara su rutina.
        if cubierto_por is not None:
            estado = "hecho" if cubierto_por.fecha == fecha else "movido"
        elif dia.descanso:
            estado = "descanso"
        elif fecha < hoy_:
            estado = "sin_hacer"
        else:
            estado = "pendiente" if fecha == hoy_ else "proximo"
        resultado.append(
            DiaSeguimiento(
                dia.fecha,
                dia.origen,
                dia.programa_id,
                dia.rutina,
                dia.descanso and cubierto_por is None,
                estado=estado,
                cubierto_por=cubierto_por,
                sesion=del_dia.get(fecha),
            )
        )
    return resultado


# --- La pantalla de hoy --------------------------------------------------

Situacion = Literal[
    "en_curso", "hecho", "primera_vez", "sin_programa", "movido", "descanso", "entrenamiento"
]
Accion = Literal["intercambiar", "adelantar", "sin_contar"]

# Hasta dónde se busca el próximo entrenamiento.
HORIZONTE = timedelta(days=14)


@dataclass
class Recuperable:
    """Un día que se quedó sin hacer y aún está en plazo."""

    fecha: date
    rutina: Rutina
    # El último día en que se puede recuperar.
    plazo: date
    # Falso si ese día ya hay sesión: la lista se enseña, pero sin botón.
    se_puede_hoy: bool


@dataclass
class Ofrecida:
    """Una rutina de la lista de abajo de la pantalla de hoy, con lo que haría:
    intercambiarla con el día `fecha`, adelantar lo de ese día, o entrenarla sin
    que cuente para ninguno (`fecha` nula).
    """

    accion: Accion
    rutina: Rutina
    fecha: date | None
    # Falso si ese día ya hay sesión: la lista se enseña como recordatorio de lo que
    # queda de la semana, pero sin botón.
    se_puede_hoy: bool


@dataclass
class UltimaSesion:
    entrenamiento_id: int
    fecha: date
    rutina: Rutina
    # Si recuperaba o adelantaba otro día ("Recuperado del lunes").
    cubre_fecha: date | None
    series: int
    ejercicios: int


@dataclass
class RutinaDeHoy:
    """Lo que la pantalla de hoy dice de cada rutina en su tarjeta y en sus
    listas: "5 ejercicios · última vez el miércoles 2".
    """

    id: int
    nombre: str
    # Los huecos visibles.
    ejercicios: int
    # La última sesión con algo apuntado antes del día que se mira; nula si no hay.
    ultima_vez: date | None


@dataclass
class ResumenDeHoy:
    fecha: date
    situacion: Situacion
    semana: list[DiaSeguimiento]
    sesion: SesionDelDia | None
    proximo: DiaSeguimiento | None
    por_recuperar: list[Recuperable]
    ofrecidas: list[Ofrecida]
    ultima_sesion: UltimaSesion | None
    rutinas: list[RutinaDeHoy]


def _sin_programa(dia: DiaSeguimiento) -> bool:
    # Sin programa activo, un descanso que venga de una excepción (se planificó con
    # el programa anterior y se desactivó sin quitarla) sigue siendo "sin programa":
    # no hay semana que seguir. Una excepción con rutina sí es un día que entrenar.
    return dia.origen == "sin_programa" or (dia.programa_id is None and dia.descanso)


def _situacion(dia: DiaSeguimiento, hay_rutinas: bool) -> Situacion:
    """La primera que encaje, en este orden."""
    if dia.sesion is not None:
        return "en_curso" if dia.sesion.en_curso else "hecho"
    if _sin_programa(dia):
        return "sin_programa" if hay_rutinas else "primera_vez"
    if dia.estado == "movido":
        # Lo de hoy ya se hizo otro día: se comporta como un descanso.
        return "movido"
    return "descanso" if dia.descanso else "entrenamiento"


def _una_por_rutina(dias: list[DiaSeguimiento]) -> list[DiaSeguimiento]:
    """El primer día de cada rutina: ofrecer dos veces la misma no aporta nada."""
    vistas, primeros = set(), []
    for dia in dias:
        if dia.rutina.id not in vistas:
            vistas.add(dia.rutina.id)
            primeros.append(dia)
    return primeros


def resumen_de_hoy(db: Session, fecha: date) -> ResumenDeHoy:
    """Todo lo que necesita la pantalla de hoy para el día `fecha`, que es hoy en
    la pantalla de Entrenar y un día pasado en la hoja de registrar un día del
    calendario. Esa hoja ofrece lo que tocaba, lo que seguía por recuperar y todas
    las rutinas visibles sin contar (también esas dos), pero ni intercambiar ni
    adelantar: apunta de hoy hacia atrás, y adelantar se hace solo desde Entrenar
    (decisión del autor).

    Qué manda el cliente al pulsar cada botón (`POST /entrenamientos`):
    - *Empezar*: la rutina del día, con `cubre_fecha` = `fecha`.
    - *Recuperar*: la rutina, con `cubre_fecha` = el día que se recupera.
    - *Adelantar* (solo hoy): la rutina, con `cubre_fecha` = el día ofrecido.
    - *Intercambiar*: *Empezar* con `intercambiar_con` (un `POST /entrenamientos` que
      intercambia y crea la sesión en una sola transacción).
    - Una rutina `sin_contar`: sin `cubre_fecha`.
    - Una ofrecida o un recuperable con `se_puede_hoy` falso: nada (es un recordatorio).
    """
    lunes = fecha - timedelta(days=fecha.weekday())
    domingo = sumar(lunes, timedelta(days=6))
    # Una sola vez, de lo más antiguo que aún se puede recuperar al próximo
    # entrenamiento más lejano que se busca.
    # Junto al principio o al final del calendario, los días que no existen no salen.
    dias = {
        dia.fecha: dia for dia in seguimiento(db, sumar(fecha, -MARGEN), sumar(fecha, HORIZONTE))
    }
    dia = dias[fecha]
    rutinas = db.scalars(
        select(Rutina).where(Rutina.oculto_desde.is_(None)).order_by(Rutina.nombre, Rutina.id)
    ).all()
    visibles = {rutina.id for rutina in rutinas}
    situacion = _situacion(dia, bool(rutinas))

    def sin_contar(dia_: DiaSeguimiento) -> bool:
        # Un día con rutina que ninguna sesión cuenta, de una rutina que aún se
        # puede elegir.
        return not dia_.descanso and dia_.cubierto_por is None and dia_.rutina.id in visibles

    siguientes = [d for f, d in sorted(dias.items()) if f > fecha]
    proximo = next((d for d in siguientes if sin_contar(d)), None)

    # Lo faltado de los seis días anteriores, con el mismo programa que este día:
    # lo que tocaba con un programa que ya no está activo no se recupera.
    anteriores = [d for f, d in sorted(dias.items()) if f < fecha]
    candidatos = [d for d in anteriores if sin_contar(d) and d.programa_id == dia.programa_id]
    # Hoy mismo, si ya se entrenó otra cosa y lo suyo sigue sin hacer.
    if dia.sesion is not None and sin_contar(dia):
        candidatos.append(dia)
    por_recuperar = [
        Recuperable(d.fecha, d.rutina, plazo(d.fecha)[1], se_puede_hoy=dia.sesion is None)
        for d in candidatos
    ]

    ofrecidas: list[Ofrecida] = []
    esta_semana = [d for d in siguientes if d.fecha <= domingo and sin_contar(d)]
    es_hoy = fecha == hoy()
    if dia.sesion is None:
        # Un día pasado no intercambia ni adelanta (eso es planificar, y adelantar se
        # hace solo desde Entrenar): lo que queda de su semana sale abajo, sin contar.
        if es_hoy and situacion == "entrenamiento":
            ofrecidas = [
                Ofrecida("intercambiar", d.rutina, d.fecha, se_puede_hoy=True)
                for d in _una_por_rutina(esta_semana)
                if d.rutina.id != dia.rutina.id
            ]
        elif es_hoy and situacion in ("descanso", "movido"):
            ofrecidas = [
                Ofrecida("adelantar", d.rutina, d.fecha, se_puede_hoy=True)
                for d in _una_por_rutina(esta_semana)
            ]
        # Sin programa se puede entrenar cualquier rutina, y un día pasado admite
        # apuntar cualquiera aunque no cuente para ninguno, también la que tocaba o
        # una que se recupera (decisión del autor). Hoy, las que se recuperan no se
        # repiten: saldrían dos veces en Entrenar.
        if situacion in ("sin_programa", "primera_vez") or not es_hoy:
            excluidas = {r.rutina.id for r in por_recuperar} if es_hoy else set()
            ofrecidas += [
                Ofrecida("sin_contar", rutina, None, se_puede_hoy=True)
                for rutina in rutinas
                if rutina.id not in excluidas
            ]
    elif es_hoy and not _sin_programa(dia):
        # Hoy ya se entrenó: lo que queda de la semana sale como recordatorio, sin botón.
        # Siempre como adelantar (intercambiar cambiaría el plan de hoy, que ya está
        # ocupado) y sin quitar la rutina de hoy: si vuelve a tocar, sigue pendiente.
        ofrecidas = [
            Ofrecida("adelantar", d.rutina, d.fecha, se_puede_hoy=False)
            for d in _una_por_rutina(esta_semana)
        ]

    tiene_series = select(Serie.id).where(Serie.entrenamiento_id == Entrenamiento.id).exists()
    # La de ese mismo día cuenta si ya está terminada (la pantalla de "ya entrenado"
    # enseña la de hoy); la que está a medias no, y entonces sale la anterior.
    ultima = db.scalar(
        select(Entrenamiento)
        .where(
            Entrenamiento.fecha <= fecha,
            or_(Entrenamiento.fecha < hoy(), Entrenamiento.terminada_en.is_not(None)),
            tiene_series,
        )
        .order_by(Entrenamiento.fecha.desc())
        .limit(1)
    )
    ultima_sesion = None
    if ultima is not None:
        series, ejercicios = db.execute(
            select(func.count(), func.count(distinct(Serie.ejercicio_id))).where(
                Serie.entrenamiento_id == ultima.id
            )
        ).one()
        ultima_sesion = UltimaSesion(
            ultima.id, ultima.fecha, ultima.rutina, ultima.cubre_fecha, series, ejercicios
        )

    # Dos consultas agrupadas para todas las rutinas, en vez de dos por rutina.
    huecos = dict(
        db.execute(
            select(RutinaSlot.rutina_id, func.count())
            .where(RutinaSlot.rutina_id.in_(visibles), RutinaSlot.oculto_desde.is_(None))
            .group_by(RutinaSlot.rutina_id)
        ).all()
    )
    ultimas_veces = dict(
        db.execute(
            select(Entrenamiento.rutina_id, func.max(Entrenamiento.fecha))
            .where(
                Entrenamiento.rutina_id.in_(visibles),
                Entrenamiento.fecha < fecha,
                tiene_series,
            )
            .group_by(Entrenamiento.rutina_id)
        ).all()
    )

    return ResumenDeHoy(
        fecha=fecha,
        situacion=situacion,
        semana=[d for f, d in sorted(dias.items()) if lunes <= f <= domingo],
        sesion=dia.sesion,
        proximo=proximo,
        por_recuperar=por_recuperar,
        ofrecidas=ofrecidas,
        ultima_sesion=ultima_sesion,
        rutinas=[
            RutinaDeHoy(
                rutina.id, rutina.nombre, huecos.get(rutina.id, 0), ultimas_veces.get(rutina.id)
            )
            for rutina in rutinas
        ],
    )


# --- Replanificar con días ya contados -----------------------------------


def _hoy_al_domingo() -> tuple[date, date]:
    hoy_ = hoy()
    return hoy_, hoy_ + timedelta(days=6 - hoy_.weekday())


def coberturas_en_juego(db: Session) -> list[int]:
    """Las sesiones que cuentan algún día de hoy al domingo.

    Son las únicas que un cambio del plan puede dejar sin su día: el pasado no se
    planifica, y un día futuro solo lo puede contar un adelanto de esta semana.
    Hay que pedirlas **antes** de cambiar nada, para pasárselas después a
    `reubicar_coberturas`.
    """
    return [
        dia.cubierto_por.entrenamiento_id
        for dia in seguimiento(db, *_hoy_al_domingo())
        if dia.cubierto_por
    ]


def _destinos(
    perdidas: list[Entrenamiento], dias: dict[date, DiaPlan], ocupados: set[date]
) -> tuple[dict[int, date], Entrenamiento | None]:
    """A cada sesión que se ha quedado sin su día, por orden, el primer día de `dias`
    que toque su rutina y que no esté en `ocupados` (que va creciendo con cada una).

    Devuelve los destinos y la primera sesión que no tiene ninguno. Es la regla de
    `reubicar_coberturas`, y `al_restablecer` la repite sin escribir: si cambia aquí,
    cambia en los dos.
    """
    destinos: dict[int, date] = {}
    for sesion in perdidas:
        destino = next(
            (
                fecha
                for fecha, dia in sorted(dias.items())
                if fecha not in ocupados and not dia.descanso and dia.rutina.id == sesion.rutina_id
            ),
            None,
        )
        if destino is None:
            return destinos, sesion
        destinos[sesion.id] = destino
        ocupados.add(destino)
    return destinos, None


def reubicar_coberturas(db: Session, contaban: list[int]) -> None:
    """Tras cambiar el plan, lleva lo hecho por adelantado a donde haya ido su día.

    Si el Pull del miércoles se hizo el martes y en Planificar se pasa el Pull al
    sábado, la sesión del martes pasa a contar el sábado. Solo se mueven las que
    contaban un día y con el cambio han dejado de contarlo; cada una va al primer
    día de hoy al domingo que toque su rutina y que nadie cuente. Si no queda
    ninguno, 409 y no se guarda nada (el cambio del plan tampoco): es quien
    replanifica el que decide qué hacer con esa sesión. Si su rutina está oculta, el
    mensaje lo dice: no se puede poner en otro día hasta mostrarla.

    `contaban` es lo que devolvió `coberturas_en_juego` antes del cambio.
    """
    # autoflush está desactivado: sin el flush, el plan de después no vería el
    # cambio. Y una excepción que siguiera cargada conservaría la rutina de antes
    # aunque su rutina_id haya cambiado: hoy no pasa porque nadie las retiene y
    # SQLAlchemy las suelta (guarda los objetos con referencias débiles), pero
    # bastaría con retener una para reubicar con el plan viejo sin que nada falle.
    db.flush()
    db.expire_all()
    dias = {dia.fecha: dia for dia in seguimiento(db, *_hoy_al_domingo())}
    siguen = {dia.cubierto_por.entrenamiento_id for dia in dias.values() if dia.cubierto_por}
    perdidas = sorted(
        (db.get(Entrenamiento, id_) for id_ in contaban if id_ not in siguen),
        key=lambda sesion: (sesion.fecha, sesion.id),
    )
    if not perdidas:
        return

    ocupados = {fecha for fecha, dia in dias.items() if dia.cubierto_por is not None}
    destinos, sesion = _destinos(perdidas, dias, ocupados)
    if sesion is not None:
        rutina = sesion.rutina.nombre
        sin_dia = (
            f"La sesión del {fecha_en_texto(sesion.fecha)} cuenta como lo del"
            f" {fecha_en_texto(sesion.cubre_fecha)}, y con este cambio ya no queda ningún"
            f" día de esta semana con «{rutina}» para ella"
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "mensaje": (
                    f"{sin_dia}, porque «{rutina}» está oculta. Muestra «{rutina}» desde la"
                    " pestaña Programas o borra antes esa sesión."
                    if sesion.rutina.oculto
                    else f"{sin_dia}. Deja algún día con esa rutina o borra antes esa sesión."
                ),
                "entrenamiento_id": sesion.id,
                "fecha": sesion.fecha.isoformat(),
            },
        )

    # Un día de destino puede estar retenido por una sesión que no lo cuenta: se
    # suelta como al crear una sesión (la descartable se borra; la que tiene nota se
    # queda en el historial sin contar para ningún día).
    ids = [sesion.id for sesion in perdidas]
    for retenida in db.scalars(
        select(Entrenamiento).where(
            Entrenamiento.cubre_fecha.in_(destinos.values()),
            Entrenamiento.id.not_in(ids),
        )
    ):
        if es_descartable(retenida):
            db.delete(retenida)
        else:
            retenida.cubre_fecha = None
    # En dos fases: si dos sesiones intercambian sus días, asignarlos de una vez
    # chocaría con la unicidad de cubre_fecha a mitad de camino.
    for sesion in perdidas:
        sesion.cubre_fecha = None
    db.flush()
    for sesion in perdidas:
        sesion.cubre_fecha = destinos[sesion.id]
    db.flush()


@dataclass
class DiaQueSeQueda:
    """Un día cambiado que *Restablecer la semana* deja como está (ver `al_restablecer`)."""

    fecha: date
    rutina: Rutina
    cubierto_por: Cobertura


@dataclass
class AvisoDeRestablecer:
    se_restablecen: list[date]
    se_quedan: list[DiaQueSeQueda]


def al_restablecer(db: Session, desde: date, hasta: date) -> AvisoDeRestablecer:
    """Qué días cambiados de `desde` a `hasta` puede devolver al programa *Restablecer
    la semana*, y cuáles se quedan como están. No escribe nada.

    Se queda un día que cuenta una sesión ya hecha (de ese día o adelantada) que, si
    el día volviera al programa, no tendría ningún otro día de esta semana con su
    rutina (como el 409 de `reubicar_coberturas`). Los demás vuelven. Así restablecer
    nunca se bloquea: deja lo que ya se entrenó y devuelve el resto.

    Se simula `reubicar_coberturas` con la misma regla (`cuenta` y `_destinos`). Es
    iterativo: dejar un día con su rutina se lo quita a la del programa, y otra
    sesión puede quedarse sin sitio por eso; en cada vuelta se deja el día de la
    primera que no cabe, hasta que caben todas (como mucho, siete vueltas).

    Lo hecho por adelantado solo cuenta días de hoy al domingo: los cambios de
    semanas siguientes vuelven siempre, y los anteriores a hoy no se tocan.
    """
    validar_rango(desde, hasta)
    hoy_, domingo = _hoy_al_domingo()
    fechas = list(
        db.scalars(
            select(ExcepcionDelPlan.fecha)
            .where(ExcepcionDelPlan.fecha >= max(desde, hoy_), ExcepcionDelPlan.fecha <= hasta)
            .order_by(ExcepcionDelPlan.fecha)
        )
    )
    quitar = {fecha for fecha in fechas if fecha <= domingo}
    if not quitar:
        return AvisoDeRestablecer(fechas, [])

    con = {dia.fecha: dia for dia in resolver_dias(db, hoy_, domingo)}
    sin = {dia.fecha: dia for dia in resolver_dias(db, hoy_, domingo, con_excepciones=False)}
    # Las canceladas, fuera ya en la consulta: así `cuenta` no tiene que mirar sus series.
    sesiones = sorted(
        db.scalars(
            select(Entrenamiento).where(
                Entrenamiento.cubre_fecha >= hoy_,
                Entrenamiento.cubre_fecha <= domingo,
                ~cancelada_sql(),
            )
        ),
        key=lambda sesion: (sesion.fecha, sesion.id),
    )
    contaban = [s for s in sesiones if cuenta(s, con[s.cubre_fecha], vacia=False)]

    quedan: list[DiaQueSeQueda] = []
    while True:
        plan = {fecha: sin[fecha] if fecha in quitar else dia for fecha, dia in con.items()}
        siguen = [s for s in sesiones if cuenta(s, plan[s.cubre_fecha], vacia=False)]
        perdidas = [s for s in contaban if s not in siguen]
        _, sin_destino = _destinos(perdidas, plan, {s.cubre_fecha for s in siguen})
        if sin_destino is None:
            break
        # Contaba su día y ha dejado de contarlo: ese día es de los que se quitaban.
        fecha = sin_destino.cubre_fecha
        quitar.discard(fecha)
        quedan.append(
            DiaQueSeQueda(fecha, con[fecha].rutina, Cobertura(sin_destino.id, sin_destino.fecha))
        )

    se_quedan = {dia.fecha for dia in quedan}
    return AvisoDeRestablecer(
        [fecha for fecha in fechas if fecha not in se_quedan],
        sorted(quedan, key=lambda dia: dia.fecha),
    )


def intercambiar(db: Session, fecha_a: date, fecha_b: date, cuando: datetime) -> None:
    """Lo que toca un día pasa al otro y al revés, sin confirmar la transacción: la
    confirma quien llama, junto con lo que venga detrás (crear la sesión de hoy), para
    que un fallo entre medias no deje un día cambiado y el otro no.

    Una rutina que ese día contaba como descanso (porque está oculta) se intercambia
    como descanso: lo oculto no se vuelve a planificar. Lo hecho por adelantado se
    reubica como al planificar.

    `cuando` es el `created_at` de la sesión que se empieza: los dos días quedan marcados
    con él para poder deshacerlo al cancelarla (ver `dias_intercambiados`).
    """
    [dia_a] = dias_del_plan(db, fecha_a, fecha_a)
    [dia_b] = dias_del_plan(db, fecha_b, fecha_b)
    rutina_a = None if dia_a.descanso else dia_a.rutina.id
    rutina_b = None if dia_b.descanso else dia_b.rutina.id
    contaban = coberturas_en_juego(db)
    poner_excepcion(db, fecha_a, rutina_b, cuando)
    poner_excepcion(db, fecha_b, rutina_a, cuando)
    reubicar_coberturas(db, contaban)


def dias_intercambiados(
    db: Session, sesion: Entrenamiento
) -> tuple[ExcepcionDelPlan, ExcepcionDelPlan] | None:
    """Los dos días que cambió el *Intercambiar* con que se empezó la sesión (el de hoy y
    el otro), si todavía se puede deshacer; si no hubo o ya no se puede, `None`.

    La marca es el instante: `intercambiar` deja en los dos días el `created_at` de la
    sesión como `updated_at`. Cualquier cambio posterior de uno lo quita, y dos días
    cambiados a mano en Planificar no lo llevan. No se deduce comparando con el programa
    porque se desharía algo planificado a propósito.

    No se puede si la sesión ya no está en curso, si alguno de los dos quedaría en
    descanso o con una rutina oculta, si el programa ya no dice lo que decía, o si otra
    sesión cuenta el otro día.
    """
    if not sesion.en_curso or sesion.cubre_fecha != sesion.fecha:
        return None
    desde, hasta = _hoy_al_domingo()
    marcadas = db.scalars(
        select(ExcepcionDelPlan).where(
            ExcepcionDelPlan.fecha >= desde,
            ExcepcionDelPlan.fecha <= hasta,
            ExcepcionDelPlan.updated_at == sesion.created_at,
        )
    ).all()
    de_hoy = next((e for e in marcadas if e.fecha == sesion.fecha), None)
    if len(marcadas) != 2 or de_hoy is None:
        return None
    de_otro = next(e for e in marcadas if e is not de_hoy)
    if any(e.rutina is None or e.rutina.oculto_desde is not None for e in marcadas):
        return None
    programa = {dia.fecha: dia for dia in resolver_dias(db, desde, hasta, con_excepciones=False)}
    for dia, otro in ((de_hoy, de_otro), (de_otro, de_hoy)):
        del_programa = programa[dia.fecha]
        if dia.created_at == sesion.created_at and (
            del_programa.descanso or del_programa.rutina.id != otro.rutina_id
        ):
            return None
    cuenta_el_otro = select(Entrenamiento.id).where(
        Entrenamiento.cubre_fecha == de_otro.fecha, ~cancelada_sql()
    )
    if db.scalar(cuenta_el_otro.limit(1)) is not None:
        return None
    return de_hoy, de_otro


def deshacer_intercambio(
    db: Session, empezada: datetime, de_hoy: ExcepcionDelPlan, de_otro: ExcepcionDelPlan
) -> None:
    """Deja los dos días de `dias_intercambiados` como estaban, sin confirmar la
    transacción. `empezada` es el `created_at` de la sesión, que ya tiene que estar
    borrada: si no, saldría como una que se queda sin su día.

    Un día que no estaba cambiado antes del intercambio vuelve al programa; uno que ya lo
    estaba recupera su rutina, que ahora tiene el otro día.
    """
    contaban = coberturas_en_juego(db)
    antes = ((de_hoy, de_otro.rutina_id), (de_otro, de_hoy.rutina_id))
    for dia, rutina_id in antes:
        if dia.created_at == empezada:
            db.delete(dia)
        else:
            dia.rutina_id = rutina_id
    reubicar_coberturas(db, contaban)
