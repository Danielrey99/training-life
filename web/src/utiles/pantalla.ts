/**
 * Si el navegador sabe mantener la pantalla encendida (la Wake Lock API). Sin ella, Ajustes
 * no ofrece el interruptor: así no hay un ajuste que no hace nada.
 */
export const puedeMantenerLaPantalla = typeof navigator !== 'undefined' && 'wakeLock' in navigator
