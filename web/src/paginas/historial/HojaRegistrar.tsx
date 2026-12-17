import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { api } from '../../api/cliente'
import type { Hoy, RutinaMinima } from '../../api/tipos'
import { Dialogo } from '../../componentes/Dialogo'
import { FalloAlCargar } from '../../componentes/Proteccion'
import { colorDelDia } from '../../utiles/colores'
import { conArticulo, diaDeLaSemana, fechaEnFrase, fechaLarga } from '../../utiles/fechas'
import { cuantosEjercicios } from '../programas/textos'

type Props = {
  fecha: string
  alCerrar: () => void
}

/**
 * Una opción de la hoja: qué rutina, qué día cuenta y cómo se dice. Las que cuentan para
 * un día del programa llevan el color de ese día; las que no, sin punto, porque no tienen
 * que ver con el programa (decisión del autor).
 */
type Opcion = {
  clave: string
  rutina: RutinaMinima
  titulo: string
  detalle: string | null
  cubre: string | null
}

type Eleccion = { opcion: Opcion; cuerpo: string | undefined }

/**
 * H1b · Registrar un día pasado: para pasar la libreta de meses anteriores o
 * apuntar un día que se olvidó.
 *
 * Ofrece lo que tocaba y lo que seguía por recuperar ese día (`GET /plan/hoy` con
 * esa fecha), pero no adelantar: la hoja apunta de hoy hacia atrás, y adelantar se
 * hace solo desde Entrenar (decisión del autor). Debajo, todas las rutinas, también
 * esas, para apuntarlas sin contar para ningún día del programa. No cambia lo
 * planificado: registra lo que pasó.
 */
export function HojaRegistrar({ fecha, alCerrar }: Props) {
  const navegar = useNavigate()
  const [resumen, setResumen] = useState<Hoy | null>(null)
  // Sin ninguna rutina a la vista, si es porque están ocultas: se dice otra cosa.
  const [hayOcultas, setHayOcultas] = useState(false)
  // Cada vez que cambia, se vuelve a leer el día (Reintentar), sin cerrar la hoja.
  const [intento, setIntento] = useState(0)
  const [fallido, setFallido] = useState<{ intento: number; fallo: unknown } | null>(null)
  const error = fallido?.intento === intento ? fallido.fallo : null
  const [eleccion, setEleccion] = useState<Eleccion | null>(null)

  useEffect(() => {
    let vigente = true
    async function cargar() {
      try {
        const leido = await api.hoy(fecha)
        const ocultas = leido.rutinas.length === 0 ? await api.rutinas({ ocultas: true }) : []
        if (!vigente) return
        setHayOcultas(ocultas.length > 0)
        setResumen(leido)
      } catch (fallo) {
        if (vigente) setFallido({ intento, fallo })
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [fecha, intento])

  useEffect(() => {
    function alPulsarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape' && !eleccion) alCerrar()
    }
    window.addEventListener('keydown', alPulsarTecla)
    return () => window.removeEventListener('keydown', alPulsarTecla)
  }, [eleccion, alCerrar])

  // «del miércoles 9 de noviembre»: la fecha entera, como cualquier fecha en una frase (decisión
  // del autor, 16-11-2026), y así toda la lista se lee igual.
  function delDia(iso: string) {
    return fechaEnFrase(iso, false)
  }

  function ejercicios(rutina: RutinaMinima) {
    const datos = resumen?.rutinas.find((una) => una.id === rutina.id)
    return datos ? cuantosEjercicios(datos.ejercicios) : ''
  }

  /** Sin ejercicios no hay nada que apuntar: no se puede elegir. Una oculta no está aquí. */
  function sinEjercicios(rutina: RutinaMinima) {
    return resumen?.rutinas.find((una) => una.id === rutina.id)?.ejercicios === 0
  }

  const cuentan: Opcion[] = []
  const otras: Opcion[] = []
  if (resumen) {
    const dia = resumen.semana.find((uno) => uno.fecha === fecha)
    if (resumen.situacion === 'entrenamiento' && dia?.rutina) {
      cuentan.push({
        clave: 'propia',
        rutina: dia.rutina,
        titulo: `${dia.rutina.nombre}, lo que tocaba`,
        detalle: null,
        cubre: fecha,
      })
    }
    for (const recuperable of resumen.por_recuperar.filter((r) => r.se_puede_hoy)) {
      cuentan.push({
        clave: `recuperar-${recuperable.fecha}`,
        rutina: recuperable.rutina,
        titulo: `Recuperar el ${recuperable.rutina.nombre} del ${delDia(recuperable.fecha)}`,
        detalle: null,
        cubre: recuperable.fecha,
      })
    }
    // Con un día pasado, la API solo ofrece `sin_contar`: ni intercambiar ni adelantar.
    for (const ofrecida of resumen.ofrecidas) {
      if (ofrecida.accion === 'sin_contar') {
        otras.push({
          clave: `otra-${ofrecida.rutina.id}`,
          rutina: ofrecida.rutina,
          titulo: ofrecida.rutina.nombre,
          detalle: null,
          cubre: null,
        })
      }
    }
  }

  function elegir(opcion: Opcion) {
    // Las que cuentan para un día no llevan texto (decisión del autor): «Contará como el del
    // lunes» confundía, y el título ya dice qué día recupera.
    const cuerpo = opcion.cubre ? undefined : 'No contará para ningún día del programa.'
    setEleccion({ opcion, cuerpo })
  }

  async function registrar(opcion: Opcion) {
    const creada = await api.crearEntrenamiento({
      rutina_id: opcion.rutina.id,
      fecha,
      notas: null,
      cubre_fecha: opcion.cubre,
    })
    navegar(`/sesion/${creada.id}`)
  }

  function Fila({ opcion }: { opcion: Opcion }) {
    return (
      <button
        type="button"
        className={
          sinEjercicios(opcion.rutina) ? 'hoja-fila hoja-fila-sin-ejercicios' : 'hoja-fila'
        }
        disabled={sinEjercicios(opcion.rutina)}
        onClick={() => elegir(opcion)}
      >
        {opcion.cubre && (
          <span
            className="marca-punto"
            style={{ background: colorDelDia(diaDeLaSemana(opcion.cubre)) }}
          />
        )}
        <span className="hoja-fila-texto">
          <strong>{opcion.titulo}</strong>
          {opcion.detalle && <span>{opcion.detalle}</span>}
        </span>
        <span className="hoja-fila-extra">{ejercicios(opcion.rutina)}</span>
      </button>
    )
  }

  return (
    <div className="hoja-fondo" onClick={() => !eleccion && alCerrar()}>
      <div
        className="hoja"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hoja-titulo"
        onClick={(evento) => evento.stopPropagation()}
      >
        <span className="hoja-asa" />
        <h2 id="hoja-titulo">{fechaLarga(fecha)}</h2>
        <p className="hoja-subtitulo">
          No hay ninguna sesión registrada este día.
          <br />
          Elige qué rutina hiciste para apuntarlo ahora.
        </p>

        {error ? (
          <FalloAlCargar fallo={error} alReintentar={() => setIntento((n) => n + 1)} />
        ) : null}
        {!resumen && !error && <p className="hoja-subtitulo">Cargando…</p>}

        {/* Sin nada que elegir (no hay rutinas, o están todas ocultas) se dice por qué: si no, la
          hoja se quedaría vacía bajo «Elige qué rutina hiciste» (decisión del autor, 13-12-2026). */}
        {resumen && cuentan.length === 0 && otras.length === 0 && (
          <div className="hoja-vacia">
            <p>
              {!hayOcultas
                ? 'Todavía no tienes rutinas. Crea una en la pestaña Programas para poder apuntar lo que hiciste.'
                : 'No tienes ninguna rutina a la vista. Crea una o muestra una oculta en la pestaña Programas para poder apuntar lo que hiciste.'}
            </p>
            <Link to="/programas" className="boton">
              Ir a Programas
            </Link>
          </div>
        )}

        {cuentan.map((opcion) => (
          <Fila key={opcion.clave} opcion={opcion} />
        ))}
        {otras.length > 0 && (
          <>
            <p className="hoja-rotulo">Estas no contarán para ningún día del programa</p>
            {otras.map((opcion) => (
              <Fila key={opcion.clave} opcion={opcion} />
            ))}
          </>
        )}
      </div>

      {eleccion && (
        <Dialogo
          titulo={`¿Registrar ${eleccion.opcion.rutina.nombre} ${conArticulo(fecha)}?`}
          cuerpo={eleccion.cuerpo}
          confirmar="Registrar"
          alConfirmar={() => registrar(eleccion.opcion)}
          alCancelar={() => setEleccion(null)}
        />
      )}
    </div>
  )
}
