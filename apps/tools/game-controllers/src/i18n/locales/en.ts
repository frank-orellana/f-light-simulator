import { checks } from './en/checks';
import { db } from './en/db';
import { ux } from './en/ux';
import { tips } from './en/tips';

export const en = {
  controllerDb: {
    ...db,
    ux,
    tips,
    checks,
  },
  controllerTypes: {
    radio: 'RC radio (transmitter)', gamepad: 'Game controller',
    flightstick: 'Flight stick', yoke: 'Yoke and pedals', wheel: 'Wheel and pedals',
  },
  inputNames: {
    axis: (n: number) => `Axis ${n}`,
    button: (n: number) => `Button ${n}`,
    pair: (a: string, b: string) => `${a} and ${b}`,
    hat: (input: string, way: 'x' | 'y') => `Hat (${input}), ${way === 'x' ? 'left and right' : 'up and down'}`,
  },
  controls: { throttle: 'Power (throttle)', yaw: 'Yaw (rudder)', pitch: 'Pitch (elevator)', roll: 'Roll (aileron)' },
  auxControls: {
    collective: 'Collective', flaps: 'Flaps', gear: 'Landing gear', flightMode: 'Flight mode', arm: 'Arm motors',
    reset: 'Reset',
    view: 'Change view',
    fastForward: 'Fast forward',
    throttleHold: 'Throttle hold',
    governor: 'Rotor governor',
    brake: 'Wheel brakes',
    turtle: 'Turtle mode',
    menu: 'Menu (pause)',
    parkingBrake: 'Parking brake',
    spoilers: 'Spoilers',
    trim: 'Elevator trim',
    lookSide: 'Look left and right',
    lookUp: 'Look up and down',
    resetView: 'Reset view',
    outsideView: 'Cockpit or outside',
    engineStop: 'Engine stop',
    rescue: 'Rescue (back to level)',
    rates: 'Rates (low and high)',
    twistGrip: 'Throttle twist grip (governor off)',
  },
  setupScreen: { groups: {
      all: 'All aircraft', drones: 'Drones', airplanes: 'Airplanes', helicopter: 'Helicopter', simulator: 'Simulator',
    } },
};
