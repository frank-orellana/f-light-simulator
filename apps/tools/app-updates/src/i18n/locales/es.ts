import type { Strings } from './en.ts';

export const es: Strings = {
  title: 'Apps de Cadet Flight',
  about: 'Las apps hechas en esta computadora. dev es el código de ahora y necesita esta computadora; test tiene los mapas de la tienda de pruebas.',
  systems: { android: 'Android', windows: 'Windows' },
  how: {
    android: 'Toca una para descargarla y ábrela para instalarla: tus ajustes y vuelos se conservan.',
    windows: 'El instalador la agrega al menú Inicio; la portátil se abre tal cual. Las dos conservan tus ajustes y vuelos. Si Windows dice que protegió tu PC: Más información, Ejecutar de todas formas.',
  },
  app: (name, system) => `${name} para ${system}`,
  build: (n) => `Versión ${n}`,
  size: (mb) => `${mb} MB`,
  none: 'Todavía no se ha hecho.',
  download: 'Descargar', setup: 'Instalador', portable: 'Portátil',
  main: (n) => `El código más nuevo es la versión ${n}.`,
  mainUnknown: 'No se pudo comprobar cuál es el código más nuevo: ¿tiene internet esta computadora?',
  make: (app) => `Hacer la más nueva de ${app}`,
  makeNote: 'Tarda unos minutos. Solo para dispositivos enlazados con el panel de desarrollo: a los demás los lleva allí primero.',
  making: (app, minutes) => `Haciendo ${app}, desde hace ${minutes} min. Esta página se actualiza sola.`,
  failed: (app) => `No se pudo hacer ${app}. El panel muestra por qué, en App updates.`,
};
