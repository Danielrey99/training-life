import { useEffect } from 'react'

import type { GrupoMuscular } from '../../api/tipos'
import { TODOS_LOS_GRUPOS } from '../programas/DesplegableDeGrupo'
import '../historial/historial.css'
import './ejercicios.css'

type Props = {
  // Los que tienen algo que enseñar con el origen elegido, por orden alfabético.
  grupos: GrupoMuscular[]
  elegido: number | null
  alElegir: (grupo: number | null) => void
  alCerrar: () => void
  // Para elegir el grupo de un ejercicio (X3): sin *Todos* y sin el subtítulo del filtro.
  paraElegir?: boolean
}

/**
 * La hoja del filtro por grupo muscular de la biblioteca: *Todos los grupos musculares* y debajo
 * los grupos en dos columnas. Son muchos: en una fila de píldoras no se veían, y envueltas
 * ocupaban media pantalla encima de la lista. Elegir uno filtra y cierra la hoja.
 *
 * Sirve también para elegir el grupo de un ejercicio nuevo o editado (`paraElegir`), igual que
 * en el móvil (decisión del autor, 12-12-2026: antes era la lista del navegador).
 */
export function HojaDeGrupos({ grupos, elegido, alElegir, alCerrar, paraElegir = false }: Props) {
  useEffect(() => {
    function alPulsarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') alCerrar()
    }
    window.addEventListener('keydown', alPulsarTecla)
    return () => window.removeEventListener('keydown', alPulsarTecla)
  }, [alCerrar])

  function boton(id: number | null, nombre: string) {
    return (
      <button
        key={id ?? 'todos'}
        type="button"
        className={elegido === id ? 'grupos-opcion elegida' : 'grupos-opcion'}
        aria-pressed={elegido === id}
        onClick={() => alElegir(id)}
      >
        {nombre}
      </button>
    )
  }

  return (
    <div className="hoja-fondo" onClick={alCerrar}>
      <div
        className="hoja"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hoja-titulo"
        onClick={(evento) => evento.stopPropagation()}
      >
        <span className="hoja-asa" />
        <h2 id="hoja-titulo">Grupo muscular</h2>
        {!paraElegir && (
          <p className="hoja-subtitulo">Solo se verán los ejercicios de ese grupo.</p>
        )}
        <div className={paraElegir ? 'grupos-rejilla grupos-sin-subtitulo' : 'grupos-rejilla'}>
          {!paraElegir && <div className="grupos-todos">{boton(null, TODOS_LOS_GRUPOS)}</div>}
          {grupos.map((uno) => boton(uno.id, uno.nombre))}
        </div>
      </div>
    </div>
  )
}
