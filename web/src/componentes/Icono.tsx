/**
 * Los iconos de la app, dibujados a trazo como en los bocetos.
 *
 * Van en línea y no como archivos sueltos para que hereden el color del texto
 * (`currentColor`): el icono de la pestaña activa se pone verde sin tocarlo.
 */

const TRAZOS = {
  entrenar: <path d="M4 9v6M8 7v10M16 7v10M20 9v6M8 12h8" />,
  historial: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  programas: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M9 9v11M15 9v11" />
    </>
  ),
  ejercicios: (
    <>
      <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
      <path d="M5 17a3 3 0 0 1 3-3h11" />
    </>
  ),
  volver: <path d="M15 6l-6 6 6 6" />,
  abrir: <path d="M9 6l6 6-6 6" />,
  abajo: <path d="M6 9l6 6 6-6" />,
  arriba: <path d="M6 15l6-6 6 6" />,
  hecho: <path d="M5 12l4 4L19 6" />,
  elegido: <path d="M5 12l5 5 9-10" />,
  editar: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>
  ),
  quitar: <path d="M6 6l12 12M18 6L6 18" />,
  intercambiar: <path d="M8 4v15M4 8l4-4 4 4M16 20V5M12 16l4 4 4-4" />,
  mas: <path d="M12 5v14M5 12h14" />,
  menos: <path d="M5 12h14" />,
  // Los del temporizador de descanso.
  pausa: <path d="M9 5v14M15 5v14" />,
  reanudar: <path d="M8 5l11 7-11 7z" />,
  reiniciar: (
    <>
      <path d="M4 12a8 8 0 1 0 3-6.2" />
      <path d="M4 4v5h5" />
    </>
  ),
  // El asa para arrastrar y cambiar el orden.
  asa: <path d="M5 9h14M5 15h14" />,
  // La del aviso de una serie borrada, que se puede deshacer.
  papelera: (
    <>
      <path d="M4 7h16" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M9 7V4h6v3" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  // El engranaje de Lucide (licencia ISC), al trazo de los demás.
  ajustes: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  buscar: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  candado: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
}

export type NombreIcono = keyof typeof TRAZOS

type Props = {
  nombre: NombreIcono
  // 18 px en vez de 24: el tamaño de los iconos dentro de una fila o un botón pequeño.
  pequeno?: boolean
}

export function Icono({ nombre, pequeno = false }: Props) {
  return (
    <svg
      className={pequeno ? 'icono icono-pequeno' : 'icono'}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {TRAZOS[nombre]}
    </svg>
  )
}
