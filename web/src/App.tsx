import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'

import { Pestanas } from './componentes/Pestanas'
import { Proteccion } from './componentes/Proteccion'
import { VigilanteDeDescanso } from './componentes/VigilanteDeDescanso'
import { Ajustes } from './paginas/ajustes/Ajustes'
import { Apariencia } from './paginas/ajustes/Apariencia'
import { DuranteLaSesion } from './paginas/ajustes/DuranteLaSesion'
import { EjercicioNuevo } from './paginas/ajustes/EjercicioNuevo'
import { TusDatos } from './paginas/ajustes/TusDatos'
import { Unidades } from './paginas/ajustes/Unidades'
import { UnoRM } from './paginas/ajustes/UnoRM'
import { Biblioteca } from './paginas/ejercicios/Biblioteca'
import { Ficha } from './paginas/ejercicios/Ficha'
import { Formulario } from './paginas/ejercicios/Formulario'
import { Calendario } from './paginas/historial/Calendario'
import { Dia } from './paginas/historial/Dia'
import { Planificar } from './paginas/historial/Planificar'
import { Resumen } from './paginas/historial/Resumen'
import { Hoy } from './paginas/hoy/Hoy'
import { Ejercicio } from './paginas/programas/Ejercicio'
import { ProgramaNuevo } from './paginas/programas/ProgramaNuevo'
import { Programas } from './paginas/programas/Programas'
import { Rutina } from './paginas/programas/Rutina'
import { RutinaNueva } from './paginas/programas/RutinaNueva'
import { Semana } from './paginas/programas/Semana'
import { Progresion } from './paginas/progresion/Progresion'
import { Sesion } from './paginas/sesion/Sesion'
import { vigilarTextosCentrados } from './utiles/centrado'
import './App.css'

/** El armazón: las pestañas de las cuatro secciones y el hueco donde se pinta cada pantalla. */
export default function App() {
  const { pathname } = useLocation()
  // Los textos explicativos centrados pasan a párrafo si alguna frase no cabe en una línea.
  useEffect(() => vigilarTextosCentrados(document.body), [])

  return (
    <div className="armazon">
      <Pestanas />
      {/* Avisa del fin del descanso en cualquier pantalla. */}
      <VigilanteDeDescanso />

      <main className="contenido">
        <Proteccion ruta={pathname}>
          <Routes>
            <Route path="/" element={<Hoy />} />
            {/* La sesión abierta va en la URL: recargar no echa atrás. */}
            <Route path="/sesion/:entrenamientoId" element={<Sesion />} />
            <Route path="/historial" element={<Calendario />} />
            <Route path="/historial/planificar" element={<Planificar />} />
            <Route path="/historial/resumen" element={<Resumen />} />
            <Route path="/historial/:fecha" element={<Dia />} />
            <Route path="/progresion/:ejercicioId" element={<Progresion />} />
            <Route path="/programas" element={<Programas />} />
            <Route path="/programas/nuevo" element={<ProgramaNuevo />} />
            {/* La rutina nueva y sus ejercicios trabajan sobre un borrador: nada se guarda
              hasta el Guardar de la rutina. */}
            <Route path="/programas/rutinas/nueva" element={<RutinaNueva />} />
            <Route path="/programas/rutinas/nueva/ejercicios/:indice" element={<Ejercicio />} />
            {/* Con `key`, otra rutina u otro programa (tras duplicar) empieza de cero y no
              enseña un momento el anterior. */}
            <Route path="/programas/rutinas/:rutinaId" element={<Rutina key={pathname} />} />
            <Route
              path="/programas/rutinas/:rutinaId/ejercicios/:huecoId"
              element={<Ejercicio />}
            />
            <Route path="/programas/:programaId" element={<Semana key={pathname} />} />
            <Route path="/ajustes" element={<Ajustes />} />
            <Route path="/ajustes/unidades" element={<Unidades />} />
            <Route path="/ajustes/ejercicio-nuevo" element={<EjercicioNuevo />} />
            <Route path="/ajustes/durante-la-sesion" element={<DuranteLaSesion />} />
            <Route path="/ajustes/1rm" element={<UnoRM />} />
            <Route path="/ajustes/apariencia" element={<Apariencia />} />
            <Route path="/ajustes/datos" element={<TusDatos />} />
            <Route path="/ejercicios" element={<Biblioteca />} />
            {/* "nuevo" antes que el id, o se leería como uno. */}
            <Route path="/ejercicios/nuevo" element={<Formulario />} />
            <Route path="/ejercicios/:ejercicioId" element={<Ficha />} />
            <Route path="/ejercicios/:ejercicioId/editar" element={<Formulario />} />
            <Route path="*" element={<p className="aviso">Esa página no existe.</p>} />
          </Routes>
        </Proteccion>
      </main>
    </div>
  )
}
