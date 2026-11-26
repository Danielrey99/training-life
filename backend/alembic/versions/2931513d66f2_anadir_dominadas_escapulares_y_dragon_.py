"""anadir dominadas escapulares y dragon flag

Revision ID: 2931513d66f2
Revises: e3f7a1c92b04
Create Date: 2026-11-24 16:38:53.325752

Añade dos predefinidos, «Dominadas escapulares» y «Dragon flag» (de 151 a 153). La lista viva
está en shared/predefinidos.json.

Los predefinidos viajan por su nombre en el archivo de exportación, así que un archivo que use
uno de estos dos no se puede importar en una versión anterior de la app.

"""

from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "2931513d66f2"
down_revision: Union[str, None] = "e3f7a1c92b04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Tablas ligeras declaradas aquí y no importadas de app.models: los modelos cambian con el
# tiempo y romperían esta migración antigua.
grupos_musculares = sa.table("grupos_musculares", sa.column("id"), sa.column("nombre"))
ejercicios = sa.table(
    "ejercicios",
    sa.column("id"),
    sa.column("nombre"),
    sa.column("grupo_muscular_id"),
    sa.column("descripcion"),
    sa.column("es_predefinido"),
    sa.column("tipo_registro"),
    sa.column("created_at"),
    sa.column("updated_at"),
)

# Congelado aquí y no leído de shared/predefinidos.json: la lista puede cambiar después y esta
# migración tiene que hacer siempre lo mismo. (nombre, grupo, tipo, descripción).
NUEVOS = [
    (
        "Dominadas escapulares",
        "Espalda",
        "corporal",
        "Cuélgate de la barra con las palmas hacia delante, a la anchura de los hombros, y los "
        "brazos estirados. Sin doblar los codos, baja los hombros y junta los omóplatos para "
        "que el cuerpo suba un poco, y vuelve a soltarlos despacio hasta quedar colgado del "
        "todo.",
    ),
    (
        "Dragon flag",
        "Abdomen",
        "corporal",
        "Túmbate boca arriba en un banco y agárralo con las dos manos por detrás de la cabeza. "
        "Sube todo el cuerpo recto, de los hombros a los pies, hasta apoyar solo la parte alta "
        "de la espalda, y bájalo despacio sin doblar la cadera.",
    ),
]
NOMBRES_NUEVOS = [nombre for nombre, _, _, _ in NUEVOS]
GRUPOS = sorted({grupo for _, grupo, _, _ in NUEVOS})

# Copia de app/nombres.py (una migración no importa de app): se compara como la API.
_SIN_TILDES = str.maketrans("áàâäéèêëíìîïóòôöúùûü", "aaaaeeeeiiiioooouuuu")


def _clave_de_nombre(nombre: str) -> str:
    return " ".join(nombre.split()).lower().translate(_SIN_TILDES)


def _cuantos_usos(conexion, nombres: list[str]) -> int:
    """Cuántas series, huecos, alternativas y notas tienen los predefinidos con esos nombres."""
    return conexion.execute(
        sa.text(
            """
            SELECT
              (SELECT count(*) FROM series s JOIN ejercicios e ON e.id = s.ejercicio_id
                 WHERE e.es_predefinido AND e.nombre = ANY(:nombres))
            + (SELECT count(*) FROM rutina_slots r JOIN ejercicios e ON e.id = r.ejercicio_principal_id
                 WHERE e.es_predefinido AND e.nombre = ANY(:nombres))
            + (SELECT count(*) FROM slot_alternativas a JOIN ejercicios e ON e.id = a.ejercicio_id
                 WHERE e.es_predefinido AND e.nombre = ANY(:nombres))
            + (SELECT count(*) FROM notas_ejercicio n JOIN ejercicios e ON e.id = n.ejercicio_id
                 WHERE e.es_predefinido AND e.nombre = ANY(:nombres))
            """
        ),
        {"nombres": nombres},
    ).scalar()


def _predefinidos_no_unicos(conexion, nombres: list[str]) -> list[str]:
    """De esos nombres, los que no están exactamente una vez como predefinido."""
    cuantos = dict(
        conexion.execute(
            sa.text(
                "SELECT nombre, count(*) FROM ejercicios"
                " WHERE es_predefinido AND nombre = ANY(:nombres) GROUP BY nombre"
            ),
            {"nombres": nombres},
        ).all()
    )
    return [nombre for nombre in nombres if cuantos.get(nombre) != 1]


def _predefinidos_que_chocan(conexion, nombres: list[str]) -> list[str]:
    """Los predefinidos que ya se llaman como uno de esos, comparando como la API. Solo los
    predefinidos: un propio que se llame igual convive con el nuevo.
    """
    claves = {_clave_de_nombre(nombre) for nombre in nombres}
    return [
        nombre
        for nombre in conexion.execute(
            sa.select(ejercicios.c.nombre).where(ejercicios.c.es_predefinido.is_(True))
        ).scalars()
        if _clave_de_nombre(nombre) in claves
    ]


def _ids_de_grupos(conexion) -> dict[str, int]:
    """Los ids de los grupos que se usan. Error si falta alguno."""
    ids = dict(
        conexion.execute(
            sa.select(grupos_musculares.c.nombre, grupos_musculares.c.id).where(
                grupos_musculares.c.nombre.in_(GRUPOS)
            )
        ).all()
    )
    faltan = [grupo for grupo in GRUPOS if grupo not in ids]
    if faltan:
        raise RuntimeError(f"Faltan grupos musculares: {', '.join(faltan)}.")
    return ids


def upgrade() -> None:
    conexion = op.get_bind()

    # Primero se comprueba todo y solo después se escribe.
    grupo_ids = _ids_de_grupos(conexion)
    chocan = _predefinidos_que_chocan(conexion, NOMBRES_NUEVOS)
    if chocan:
        raise RuntimeError(f"Ya hay predefinidos llamados {', '.join(chocan)}.")

    ahora = datetime.now(timezone.utc)
    op.bulk_insert(
        ejercicios,
        [
            {
                "nombre": nombre,
                "grupo_muscular_id": grupo_ids[grupo],
                "descripcion": descripcion,
                "es_predefinido": True,
                "tipo_registro": tipo,
                "created_at": ahora,
                "updated_at": ahora,
            }
            for nombre, grupo, tipo, descripcion in NUEVOS
        ],
    )


def downgrade() -> None:
    conexion = op.get_bind()

    # Usados, no se pueden quitar: sus series, huecos y alternativas no lo dejarían, y sus
    # notas (CASCADE) se perderían en silencio.
    usos = _cuantos_usos(conexion, NOMBRES_NUEVOS)
    if usos:
        raise RuntimeError(
            f"No se puede deshacer: los ejercicios nuevos ya se usan ({usos} series, huecos, "
            "alternativas o notas)."
        )
    no_unicos = _predefinidos_no_unicos(conexion, NOMBRES_NUEVOS)
    if no_unicos:
        raise RuntimeError(f"No se puede deshacer: falta o está repetido {', '.join(no_unicos)}.")

    op.execute(
        ejercicios.delete().where(
            ejercicios.c.es_predefinido.is_(True), ejercicios.c.nombre.in_(NOMBRES_NUEVOS)
        )
    )
