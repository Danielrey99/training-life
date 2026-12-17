import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { api, esDelCampo, textoDelFallo } from '../../api/cliente'
import type { GrupoMuscular, TipoRegistro } from '../../api/tipos'
import { Icono } from '../../componentes/Icono'
import { FalloAlCargar } from '../../componentes/Proteccion'
import { claveDeNombre, nombreDeCopia } from '../../utiles/nombres'
import { useVolver } from '../../utiles/volver'
import { HojaDeGrupos } from './HojaDeGrupos'
import { TIPOS } from './tiposDeRegistro'
import '../historial/historial.css'
import '../sesion/sesion.css'
import './ejercicios.css'

type Falta = { nombre?: string; grupo?: string }

/**
 * X3 · Ejercicio nuevo o editar uno tuyo: nombre, grupo muscular, cómo se apunta y una
 * descripción opcional. Cómo se apunta se elige al crearlo y no se puede cambiar: decide
 * qué lleva cada serie, y cambiarlo dejaría series que no cuadran. Lo que es de cada uno (un ajuste, cómo le sale mejor) va en las notas de
 * la ficha, no aquí: la descripción es del ejercicio.
 *
 * Nada se guarda hasta pulsar *Guardar*. Un predefinido o uno oculto no se editan:
 * si se llega a su dirección, se vuelve a la ficha, que explica por qué.
 *
 * *Duplicar ejercicio* (en la ficha) abre el de crear con `?de=<id>`: viene relleno con el
 * grupo, el tipo y la descripción de ese ejercicio, y como nombre «… - copia» (o
 * «- copia (2)»… si ya existe), como al duplicar una rutina. Se puede duplicar cualquiera,
 * también un predefinido o uno oculto, porque la copia es un ejercicio nuevo y tuyo que
 * solo copia sus textos: ni notas, ni series, ni rutinas.
 */
export function Formulario() {
  const { ejercicioId } = useParams()
  const id = ejercicioId === undefined ? null : Number(ejercicioId)
  const [busqueda] = useSearchParams()
  // El ejercicio que se duplica: solo al crear, y solo si es un id de verdad.
  const de = id === null ? idDeOrigen(busqueda.get('de')) : null
  const navegar = useNavigate()
  const volver = useVolver()
  const [grupos, setGrupos] = useState<GrupoMuscular[] | null>(null)
  const [nombre, setNombre] = useState('')
  const [grupo, setGrupo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [tipo, setTipo] = useState<TipoRegistro>('peso_reps')
  const [error, setError] = useState<unknown>(null)
  const [falta, setFalta] = useState<Falta>({})
  const [guardando, setGuardando] = useState(false)
  const [eligiendoGrupo, setEligiendoGrupo] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  const padre =
    id !== null ? `/ejercicios/${id}` : de !== null ? `/ejercicios/${de}` : '/ejercicios'

  useEffect(() => {
    let vigente = true
    Promise.all([
      api.gruposMusculares(),
      id === null ? null : api.ejercicio(id),
      de === null ? null : copiaDe(de),
    ])
      .then(([todos, ejercicio, copia]) => {
        if (!vigente) return
        if (ejercicio && (ejercicio.es_predefinido || ejercicio.oculto_desde !== null)) {
          navegar(`/ejercicios/${ejercicio.id}`, { replace: true })
          return
        }
        if (ejercicio) {
          setNombre(ejercicio.nombre)
          setGrupo(String(ejercicio.grupo_muscular_id))
          setDescripcion(ejercicio.descripcion ?? '')
          setTipo(ejercicio.tipo_registro)
        }
        // La redirección de arriba es solo para editar: el origen de una copia puede ser
        // un predefinido o uno oculto. Sin `de`, los campos vuelven a quedar vacíos.
        if (id === null) {
          setNombre(copia?.nombre ?? '')
          setGrupo(copia ? String(copia.grupo_muscular_id) : '')
          setDescripcion(copia?.descripcion ?? '')
          setTipo(copia?.tipo_registro ?? 'peso_reps')
        }
        setGrupos(todos.sort((uno, otro) => uno.nombre.localeCompare(otro.nombre, 'es')))
      })
      .catch((problema: Error) => {
        if (vigente) setError(problema)
      })
    return () => {
      vigente = false
    }
  }, [id, de, navegar])

  /** Lo que falta, con un mensaje legible: mejor que el 422 de la API. */
  function queFalta(): Falta {
    const pendiente: Falta = {}
    if (nombre.trim() === '') pendiente.nombre = 'Escribe cómo se llama.'
    if (grupo === '') pendiente.grupo = 'Elige el grupo muscular que trabaja.'
    return pendiente
  }

  async function guardar(evento: FormEvent) {
    evento.preventDefault()
    const pendiente = queFalta()
    setFalta(pendiente)
    if (pendiente.nombre || pendiente.grupo) return

    setGuardando(true)
    setFallo(null)
    const datos = {
      nombre: nombre.trim(),
      grupo_muscular_id: Number(grupo),
      descripcion: descripcion.trim() === '' ? null : descripcion.trim(),
    }
    try {
      if (id === null) {
        const creado = await api.crearEjercicio({ ...datos, tipo_registro: tipo })
        // Con replace: volver desde la ficha lleva a la biblioteca, no al formulario.
        navegar(`/ejercicios/${creado.id}`, { replace: true })
      } else {
        await api.actualizarEjercicio(id, datos)
        volver(padre)
      }
    } catch (problema) {
      // El nombre de otro ejercicio: bajo su campo, que es lo que hay que cambiar.
      if (esDelCampo(problema, 'nombre')) {
        setFalta({ nombre: problema.message })
      } else {
        setFallo(textoDelFallo(problema))
      }
      setGuardando(false)
    }
  }

  if (error) return <FalloAlCargar fallo={error} />
  if (!grupos) return <p className="aviso">Cargando…</p>

  const nombreDelGrupo = grupos.find((uno) => String(uno.id) === grupo)?.nombre

  return (
    <form className="formulario-ejercicio" onSubmit={guardar} noValidate>
      <header className="sesion-cabecera">
        <button
          type="button"
          className="boton-icono"
          aria-label="Volver"
          onClick={() => volver(padre)}
          disabled={guardando}
        >
          <Icono nombre="volver" />
        </button>
        <div className="sesion-titulo">
          <h1>{id === null ? 'Nuevo ejercicio' : 'Editar ejercicio'}</h1>
        </div>
        <button type="submit" className="dia-cabecera-boton" disabled={guardando}>
          Guardar
        </button>
      </header>

      {fallo && <p className="aviso error">{fallo}</p>}

      <label className="campo">
        <span className="campo-etiqueta">Nombre</span>
        <input
          className="campo-texto"
          value={nombre}
          maxLength={100}
          placeholder="Ej. Jalón en polea"
          aria-invalid={Boolean(falta.nombre)}
          onChange={(evento) => {
            setNombre(evento.target.value)
            setFalta((antes) => ({ ...antes, nombre: undefined }))
          }}
        />
        {falta.nombre && <span className="fallo">{falta.nombre}</span>}
      </label>

      {/* En una hoja, como en el móvil, y no con la lista del navegador, que cambia en cada uno
          (decisión del autor, 12-12-2026). */}
      <div className="campo">
        <span className="campo-etiqueta" id="grupo-etiqueta">
          Grupo muscular
        </span>
        <button
          type="button"
          className="campo-texto campo-desplegable"
          // Con el valor: un lector de pantalla lee el rótulo y lo elegido.
          aria-labelledby="grupo-etiqueta grupo-valor"
          aria-invalid={Boolean(falta.grupo)}
          disabled={guardando}
          onClick={() => setEligiendoGrupo(true)}
        >
          <span id="grupo-valor" className={nombreDelGrupo ? undefined : 'campo-desplegable-vacio'}>
            {nombreDelGrupo ?? 'Elige uno'}
          </span>
          <Icono nombre="abajo" pequeno />
        </button>
        {falta.grupo && <span className="fallo">{falta.grupo}</span>}
      </div>

      <fieldset className="campo tipo-campo">
        <legend className="campo-etiqueta">Cómo se apunta</legend>
        {id === null ? (
          <>
            {TIPOS.map((opcion) => (
              <label
                key={opcion.clave}
                className={opcion.clave === tipo ? 'tipo-opcion elegida' : 'tipo-opcion'}
              >
                <input
                  type="radio"
                  name="tipo"
                  value={opcion.clave}
                  checked={opcion.clave === tipo}
                  onChange={() => setTipo(opcion.clave)}
                />
                <span className="tipo-marca" aria-hidden />
                <span className="tipo-texto">
                  <strong>{opcion.nombre}</strong>
                  <span>{opcion.ayuda}</span>
                </span>
              </label>
            ))}
            <p className="tipo-aviso">Se elige al crearlo y no se puede cambiar después.</p>
          </>
        ) : (
          <>
            <div className="campo-texto tipo-fijo">
              {TIPOS.find((opcion) => opcion.clave === tipo)?.nombre}
              <Icono nombre="candado" pequeno />
            </div>
            <p className="tipo-aviso">
              No se puede cambiar. Si no es el que querías, crea otro ejercicio y borra este.
            </p>
          </>
        )}
      </fieldset>

      <label className="campo">
        <span className="campo-etiqueta">Descripción (opcional)</span>
        <textarea
          className="campo-texto detalle-campo detalle-campo-descripcion"
          rows={3}
          maxLength={500}
          value={descripcion}
          placeholder="Cómo se ejecuta, qué máquina hace falta…"
          onChange={(evento) => setDescripcion(evento.target.value)}
        />
      </label>

      {eligiendoGrupo && (
        <HojaDeGrupos
          grupos={grupos}
          elegido={grupo === '' ? null : Number(grupo)}
          paraElegir
          alElegir={(elegido) => {
            setEligiendoGrupo(false)
            if (elegido === null) return
            setGrupo(String(elegido))
            setFalta((antes) => ({ ...antes, grupo: undefined }))
            // Elegir el grupo Cardio marca solo el tipo Cardio, y se puede cambiar antes de crear.
            const suNombre = grupos.find((uno) => uno.id === elegido)?.nombre
            if (id === null && suNombre === 'Cardio') setTipo('cardio')
          }}
          alCerrar={() => setEligiendoGrupo(false)}
        />
      )}
    </form>
  )
}

/** El id de `?de=`, o null si no es un entero positivo (entonces el formulario sale vacío). */
function idDeOrigen(valor: string | null): number | null {
  if (valor === null || !/^[1-9][0-9]*$/.test(valor)) return null
  return Number(valor)
}

/**
 * El ejercicio que se duplica, con el nombre de su copia ya puesto: el primero libre
 * entre todos los ejercicios, también los ocultos, que el servidor también compara.
 */
async function copiaDe(origenId: number) {
  const [origen, visibles, ocultos] = await Promise.all([
    api.ejercicio(origenId),
    api.ejercicios(),
    api.ejercicios({ ocultos: true }),
  ])
  const ocupados = new Set([...visibles, ...ocultos].map((uno) => claveDeNombre(uno.nombre)))
  return { ...origen, nombre: nombreDeCopia(origen.nombre, ocupados) }
}
