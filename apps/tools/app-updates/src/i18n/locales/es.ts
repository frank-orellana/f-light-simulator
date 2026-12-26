import type { Strings } from './en.ts';

export const es: Strings = {
  title: 'Apps de f-light',
  about: 'Las apps de Android hechas en esta computadora. Toca una para descargarla y ábrela para instalarla: tus ajustes y vuelos se conservan.',
  build: (n) => `Versión ${n}`,
  size: (mb) => `${mb} MB`,
  none: 'Todavía no se ha hecho.',
  download: 'Descargar',
  main: (n) => `El código más nuevo es la versión ${n}.`,
  mainUnknown: 'No se pudo comprobar cuál es el código más nuevo: ¿tiene internet esta computadora?',
  make: (app) => `Hacer la más nueva de ${app}`,
  makeNote: 'Tarda unos minutos. Solo para dispositivos enlazados con el panel de desarrollo: a los demás los lleva allí primero.',
  making: (app, minutes) => `Haciendo ${app}, desde hace ${minutes} min. Esta página se actualiza sola.`,
  failed: (app) => `No se pudo hacer ${app}. El panel muestra por qué, en App updates.`,
};
