/** Unas pocas opciones, una al lado de otra; la elegida resaltada. */
export function SelectorDeAjuste<T extends string>({
  etiqueta,
  opciones,
  valor,
  alCambiar,
}: {
  etiqueta: string
  opciones: { clave: T; texto: string }[]
  valor: T
  alCambiar: (clave: T) => void
}) {
  return (
    <div
      className="ajustes-selector"
      role="group"
      aria-label={etiqueta}
      style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}
    >
      {opciones.map((opcion) => (
        <button
          key={opcion.clave}
          type="button"
          className={opcion.clave === valor ? 'activa' : undefined}
          aria-pressed={opcion.clave === valor}
          onClick={() => alCambiar(opcion.clave)}
        >
          {opcion.texto}
        </button>
      ))}
    </div>
  )
}
