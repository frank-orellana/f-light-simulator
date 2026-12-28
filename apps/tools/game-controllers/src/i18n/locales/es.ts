import type { en } from './en';
import { checks } from './es/checks';
import { db } from './es/db';
import { ux } from './es/ux';
import { tips } from './es/tips';

export const es: typeof en = {
  controllerDb: {
    ...db,
    ux,
    tips,
    checks,
  },
  controllerTypes: {
    radio: 'Radio RC (transmisor)', gamepad: 'Mando de juego',
    flightstick: 'Joystick de vuelo', yoke: 'Yugo y pedales', wheel: 'Volante y pedales',
  },
  inputNames: {
    axis: (n: number) => `Eje ${n}`,
    button: (n: number) => `Botón ${n}`,
    pair: (a: string, b: string) => `${a} y ${b}`,
    hat: (input: string, way: 'x' | 'y') => `Hat (${input}), ${way === 'x' ? 'izquierda y derecha' : 'arriba y abajo'}`,
  },
  controls: { throttle: 'Potencia (acelerador)', yaw: 'Guiñada (timón)', pitch: 'Cabeceo (elevador)', roll: 'Alabeo (alerón)' },
  auxControls: {
    collective: 'Colectivo', flaps: 'Flaps', gear: 'Tren de aterrizaje', flightMode: 'Modo de vuelo', arm: 'Armar motores',
    reset: 'Reiniciar',
    view: 'Cambiar vista',
    fastForward: 'Avance rápido',
    throttleHold: 'Corte de motor',
    governor: 'Gobernador del rotor',
    brake: 'Frenos de ruedas',
    turtle: 'Modo tortuga',
    menu: 'Menú (pausa)',
    parkingBrake: 'Freno de estacionamiento',
    spoilers: 'Spoilers',
    trim: 'Compensador de profundidad',
    lookSide: 'Mirar a izquierda y derecha',
    lookUp: 'Mirar arriba y abajo',
    resetView: 'Restablecer vista',
    outsideView: 'Cabina o exterior',
    engineStop: 'Parar motor',
    rescue: 'Rescate (volver a nivel)',
    rates: 'Rates (bajos y altos)',
    twistGrip: 'Puño del acelerador (sin gobernador)',
  },
  setupScreen: { groups: {
      all: 'Todas las aeronaves', drones: 'Drones', airplanes: 'Aviones', helicopter: 'Helicóptero', simulator: 'Simulador',
    } },
};
