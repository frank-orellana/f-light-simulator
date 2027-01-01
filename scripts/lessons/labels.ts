// The words `pnpm lessons` writes around the game's own texts, in each language it can print. Every
// function has the same shape in both languages, so a missing one fails the type check.
export type Lang = 'en' | 'es';
export type Dir = 'left' | 'right' | 'up' | 'down';
export type Head = 'message' | 'card' | 'labels' | 'held' | 'autopilot' | 'camera' | 'cue' | 'pass' | 'after' | 'transition' | 'fails' | 'back' | 'points';

export interface Labels {
  steps: (n: number) => string;
  stepsRange: (from: number, to: number) => string;
  sceneHead: (index: number, from: number, to: number) => string;
  passMark: (score: number) => string;
  cameraFixed: string;
  cameraFree: string;
  views: Record<'ground' | 'cockpit' | 'chase', string>;
  still: string;
  flying: string;
  notGraded: string;
  headsetOnly: string;
  fades: string;
  teleports: string;
  parts: Record<'propeller' | 'rudder' | 'elevator' | 'ailerons' | 'throttle', string>;
  tagOn: (part: string, text: string) => string;
  arrowOn: (part: string) => string;
  radioLit: string;
  none: string;
  autopilotHolds: Record<'speed' | 'height' | 'wings' | 'hover' | 'straight' | 'taxi' | 'easy', string>;
  stickLeft: string;
  stickRight: string;
  axis: Record<'roll' | 'pitch' | 'yaw' | 'throttle', string>;
  dir: Record<Dir, string>;
  backToStep: (n: number, id: string) => string;
  backToCheckpoint: string;
  lessonStart: string;
  afterFail: (seconds: number) => string;
  forSeconds: (seconds: number) => string;
  points: (weight: number, label: string) => string;
  /** Goals. */
  goalWait: (seconds: number) => string;
  goalPause: string;
  held: (seconds: number) => string;
  atLeast: (percent: number, direction: string) => string;
  eitherWay: (percent: number) => string;
  atMost: (percent: number, direction: string) => string;
  between: (from: string, to: string) => string;
  centred: string;
  off: string;
  bothWays: (percent: number, seconds: number) => string;
  control: (name: string, condition: string) => string;
  takeoff: (agl: number | undefined) => string;
  zone: (size: string, where: string) => string;
  zoneCircle: (radius: number) => string;
  zoneRect: (width: number, length: number) => string;
  aboveGround: (minimum: number) => string;
  belowGround: (maximum: number) => string;
  standing: string;
  speedBetween: (kind: string, min: number, max: number) => string;
  speedAtLeast: (kind: string, min: number) => string;
  speedAtMost: (kind: string, max: number) => string;
  speedGround: string;
  speedAir: string;
  speedOnly: (max: number) => string;
  gates: (count: number, radius: number, order: string, forgiving: string) => string;
  gatesInOrder: string;
  gatesAnyOrder: string;
  gateMissedSkipped: string;
  byHand: string;
  heading: (text: string) => string;
  headingTurn: (degrees: number, side: string) => string;
  headingWithin: (target: number, tolerance: number) => string;
  right: string;
  left: string;
  hover: (center: string, radius: number, min: number, max: number, speed: number) => string;
  hoverNoseIn: string;
  hoverNoseOut: string;
  yawAngle: (degrees: number) => string;
  verticalSpeed: (max: number) => string;
  atAnchor: (right: number, forward: number) => string;
  landing: (sink: number, stop: number, throttle: number | undefined) => string;
  pursuit: (radius: number, seconds: number, orbSpeed: number) => string;
  all: (goals: string) => string;
  allSequential: (goals: string) => string;
  any: (goals: string) => string;
  anyPosition: string;
  /** Fails. */
  failDistance: (radius: number) => string;
  failLeaveGround: string;
  failTouchGround: string;
  failOvershoot: (margin: number) => string;
  failTimeout: (seconds: number) => string;
  /** Title and headers. */
  stepHead: (n: number, id: string) => string;
  noLessons: string;
  copy: string;
  heads: Record<Head, string>;
  missing: (key: string) => string;
}

export const LABELS: Record<Lang, Labels> = {
  en: {
    steps: (n) => `${n} step${n === 1 ? '' : 's'}`,
    stepsRange: (from, to) => (from === to ? `step ${from}` : `steps ${from}–${to}`),
    sceneHead: (index, from, to) => `Scene ${index}: ${from === to ? `step ${from}` : `steps ${from}–${to}`}`,
    passMark: (score) => `pass mark ${score} %`,
    cameraFixed: 'camera fixed: the player cannot change it',
    cameraFree: 'the player can change the camera',
    views: { ground: 'ground view', cockpit: 'cockpit view', chase: 'chase view' },
    still: 'still',
    flying: 'flying',
    notGraded: 'not graded',
    headsetOnly: 'headset only',
    fades: 'fades out and in',
    teleports: 'moved to its checkpoint',
    parts: { propeller: 'the propeller', rudder: 'the rudder', elevator: 'the elevator', ailerons: 'the ailerons', throttle: 'the throttle' },
    tagOn: (part, text) => `"${text}" on ${part}`,
    arrowOn: (part) => `an arrow on ${part}`,
    radioLit: 'a lit frame round the radio\'s screen',
    none: 'none',
    autopilotHolds: { speed: 'the airspeed', height: 'the height', wings: 'the wings level', hover: 'the hover', straight: 'the line straight ahead', taxi: 'a slow taxi speed', easy: 'the easy level' },
    stickLeft: 'left stick',
    stickRight: 'right stick',
    axis: { roll: 'roll', pitch: 'pitch', yaw: 'yaw', throttle: 'throttle' },
    dir: { left: 'to the left', right: 'to the right', up: 'up', down: 'down' },
    backToStep: (n, id) => `step ${n} (${id}), the start of its scene`,
    backToCheckpoint: 'the start of this step (its checkpoint)',
    lessonStart: 'the start of the lesson',
    afterFail: (seconds) => `after ${seconds} s`,
    forSeconds: (seconds) => `for ${seconds} s`,
    points: (weight, label) => `${weight} points (${label})`,
    goalWait: (seconds) => `nothing to do: waits ${seconds} s`,
    goalPause: 'opens the pause menu',
    held: (seconds) => `, held ${seconds} s`,
    atLeast: (percent, direction) => `${percent} % or more${direction ? ` ${direction}` : ''}`,
    eitherWay: (percent) => `${percent} % or more either way`,
    atMost: (percent, direction) => `${percent} % or less${direction ? ` ${direction}` : ''}`,
    between: (from, to) => `between ${from} and ${to}`,
    centred: 'centred',
    off: 'off',
    bothWays: (percent, seconds) => `${percent} % or more each way, ${seconds} s in all on each side`,
    control: (name, condition) => `${name}, ${condition}`,
    takeoff: (agl) => (agl === undefined ? 'in the air' : `in the air, at least ${agl} m above the ground`),
    zone: (size, where) => `in the zone (${size}), ${where}`,
    zoneCircle: (radius) => `circle of ${radius} m radius`,
    zoneRect: (width, length) => `rectangle ${width} m wide, ${length} m long`,
    aboveGround: (minimum) => `at least ${minimum} m above the ground`,
    belowGround: (maximum) => `at most ${maximum} m above the ground`,
    standing: 'standing on the ground',
    speedBetween: (kind, min, max) => `${kind} speed ${min} to ${max} m/s`,
    speedAtLeast: (kind, min) => `${kind} speed ${min} m/s or more`,
    speedAtMost: (kind, max) => `${kind} speed ${max} m/s or less`,
    speedGround: 'ground',
    speedAir: 'air',
    speedOnly: (max) => `speed ${max} m/s or less`,
    gates: (count, radius, order, forgiving) => `through ${count} gate${count === 1 ? '' : 's'} (radius ${radius} m), ${order}${forgiving}`,
    gatesInOrder: 'in order',
    gatesAnyOrder: 'in any order',
    gateMissedSkipped: '; a missed gate is skipped',
    byHand: '; and the cue\'s control moved by the player',
    heading: (text) => `heading ${text}`,
    headingTurn: (degrees, side) => `turn ${degrees}° to the ${side} in all`,
    headingWithin: (target, tolerance) => `within ${tolerance}° of ${target}° from the anchor's heading`,
    right: 'right',
    left: 'left',
    hover: (center, radius, min, max, speed) => `hover within ${radius} m of ${center}, height ${min} to ${max} m, speed under ${speed} m/s`,
    hoverNoseIn: 'nose toward the pilot',
    hoverNoseOut: 'tail toward the pilot',
    yawAngle: (degrees) => `nose ${degrees}° from the pilot's line`,
    verticalSpeed: (max) => `climbing or sinking under ${max} m/s`,
    atAnchor: (right, forward) => `${right} m right and ${forward} m forward of the lesson's anchor`,
    landing: (sink, stop, throttle) => `land in the zone: sinking under ${sink} m/s, rolling out below ${stop} m/s${throttle === undefined ? '' : `, throttle under ${Math.round(throttle * 100)} % on the ground`}`,
    pursuit: (radius, seconds, orbSpeed) => `follow the orb (about ${orbSpeed} m/s): stay within ${radius} m of it for ${seconds} s in all`,
    all: (goals) => `all of: ${goals}`,
    allSequential: (goals) => `all of, one after another: ${goals}`,
    any: (goals) => `any one of: ${goals}`,
    anyPosition: 'any position',
    failDistance: (radius) => `flies more than ${radius} m from the lesson's area`,
    failLeaveGround: 'leaves the ground',
    failTouchGround: 'touches the ground',
    failOvershoot: (margin) => `rolls past the end of the stop zone (by more than ${margin} m)`,
    failTimeout: (seconds) => `takes longer than ${seconds} s in the scene`,
    stepHead: (n, id) => `${n}. ${id}`,
    noLessons: 'no lessons',
    copy: 'Lessons, step by step (pnpm lessons)',
    heads: { message: 'Message', card: 'Card', labels: 'Labels', held: 'Held neutral', autopilot: 'Autopilot', camera: 'Camera', cue: 'Cue', pass: 'To pass', after: 'Then', transition: 'Transition', fails: 'Fails when', back: 'Goes back to', points: 'Points' },
    missing: (key) => `[missing text: ${key}]`,
  },
  es: {
    steps: (n) => `${n} paso${n === 1 ? '' : 's'}`,
    stepsRange: (from, to) => (from === to ? `paso ${from}` : `pasos ${from}–${to}`),
    sceneHead: (index, from, to) => `Escena ${index}: ${from === to ? `paso ${from}` : `pasos ${from}–${to}`}`,
    passMark: (score) => `nota para aprobar ${score} %`,
    cameraFixed: 'cámara fija: el jugador no puede cambiarla',
    cameraFree: 'el jugador puede cambiar la cámara',
    views: { ground: 'vista desde el suelo', cockpit: 'vista desde la cabina', chase: 'vista de seguimiento' },
    still: 'quieto',
    flying: 'volando',
    notGraded: 'no evaluado',
    headsetOnly: 'solo con gafas',
    fades: 'se funde a negro y vuelve',
    teleports: 'se coloca en su punto de control',
    parts: { propeller: 'la hélice', rudder: 'el timón de dirección', elevator: 'el timón de profundidad', ailerons: 'los alerones', throttle: 'el acelerador' },
    tagOn: (part, text) => `«${text}» en ${part}`,
    arrowOn: (part) => `una flecha en ${part}`,
    radioLit: 'un marco encendido en la pantalla de la radio',
    none: 'ninguno',
    autopilotHolds: { speed: 'la velocidad', height: 'la altura', wings: 'las alas niveladas', hover: 'el vuelo estacionario', straight: 'la línea recta', taxi: 'una velocidad lenta de rodaje', easy: 'el nivel fácil' },
    stickLeft: 'palanca izquierda',
    stickRight: 'palanca derecha',
    axis: { roll: 'alabeo', pitch: 'cabeceo', yaw: 'guiñada', throttle: 'potencia' },
    dir: { left: 'a la izquierda', right: 'a la derecha', up: 'arriba', down: 'abajo' },
    backToStep: (n, id) => `el paso ${n} (${id}), el inicio de su escena`,
    backToCheckpoint: 'el inicio de este paso (su punto de control)',
    lessonStart: 'el inicio de la lección',
    afterFail: (seconds) => `tras ${seconds} s`,
    forSeconds: (seconds) => `durante ${seconds} s`,
    points: (weight, label) => `${weight} puntos (${label})`,
    goalWait: (seconds) => `nada que hacer: espera ${seconds} s`,
    goalPause: 'abre el menú de pausa',
    held: (seconds) => `, mantenido ${seconds} s`,
    atLeast: (percent, direction) => `${percent} % o más${direction ? ` ${direction}` : ''}`,
    eitherWay: (percent) => `${percent} % o más en cualquier sentido`,
    atMost: (percent, direction) => `${percent} % o menos${direction ? ` ${direction}` : ''}`,
    between: (from, to) => `entre ${from} y ${to}`,
    centred: 'centrado',
    off: 'apagado',
    bothWays: (percent, seconds) => `${percent} % o más en cada sentido, ${seconds} s en total en cada lado`,
    control: (name, condition) => `${name}, ${condition}`,
    takeoff: (agl) => (agl === undefined ? 'en el aire' : `en el aire, al menos ${agl} m sobre el suelo`),
    zone: (size, where) => `en la zona (${size}), ${where}`,
    zoneCircle: (radius) => `círculo de ${radius} m de radio`,
    zoneRect: (width, length) => `rectángulo de ${width} m de ancho y ${length} m de largo`,
    aboveGround: (minimum) => `al menos ${minimum} m sobre el suelo`,
    belowGround: (maximum) => `como mucho ${maximum} m sobre el suelo`,
    standing: 'apoyado en el suelo',
    speedBetween: (kind, min, max) => `velocidad ${kind} de ${min} a ${max} m/s`,
    speedAtLeast: (kind, min) => `velocidad ${kind} de ${min} m/s o más`,
    speedAtMost: (kind, max) => `velocidad ${kind} de ${max} m/s o menos`,
    speedGround: 'sobre el suelo',
    speedAir: 'aerodinámica',
    speedOnly: (max) => `velocidad de ${max} m/s o menos`,
    gates: (count, radius, order, forgiving) => `por ${count} puerta${count === 1 ? '' : 's'} (radio ${radius} m), ${order}${forgiving}`,
    gatesInOrder: 'en orden',
    gatesAnyOrder: 'en cualquier orden',
    gateMissedSkipped: '; una puerta fallada se salta',
    byHand: '; y el jugador ha movido el control de la palanca indicada',
    heading: (text) => `rumbo ${text}`,
    headingTurn: (degrees, side) => `girar ${degrees}° hacia la ${side} en total`,
    headingWithin: (target, tolerance) => `a ${tolerance}° de ${target}° respecto al rumbo del anclaje`,
    right: 'derecha',
    left: 'izquierda',
    hover: (center, radius, min, max, speed) => `mantenerse a ${radius} m de ${center}, altura de ${min} a ${max} m, velocidad por debajo de ${speed} m/s`,
    hoverNoseIn: 'morro hacia el piloto',
    hoverNoseOut: 'cola hacia el piloto',
    yawAngle: (degrees) => `morro a ${degrees}° de la línea del piloto`,
    verticalSpeed: (max) => `subiendo o bajando por debajo de ${max} m/s`,
    atAnchor: (right, forward) => `${right} m a la derecha y ${forward} m por delante del anclaje de la lección`,
    landing: (sink, stop, throttle) => `aterrizar en la zona: descenso por debajo de ${sink} m/s, rodaje por debajo de ${stop} m/s${throttle === undefined ? '' : `, potencia por debajo del ${Math.round(throttle * 100)} % en el suelo`}`,
    pursuit: (radius, seconds, orbSpeed) => `seguir la esfera (unos ${orbSpeed} m/s): estar a ${radius} m de ella durante ${seconds} s en total`,
    all: (goals) => `todo: ${goals}`,
    allSequential: (goals) => `todo, uno tras otro: ${goals}`,
    any: (goals) => `una de: ${goals}`,
    anyPosition: 'cualquier posición',
    failDistance: (radius) => `vuela a más de ${radius} m de la zona de la lección`,
    failLeaveGround: 'deja el suelo',
    failTouchGround: 'toca el suelo',
    failOvershoot: (margin) => `pasa del final de la zona de parada (más de ${margin} m)`,
    failTimeout: (seconds) => `tarda más de ${seconds} s en la escena`,
    stepHead: (n, id) => `${n}. ${id}`,
    noLessons: 'ninguna lección',
    copy: 'Lecciones, paso a paso (pnpm lessons)',
    heads: { message: 'Mensaje', card: 'Tarjeta', labels: 'Etiquetas', held: 'En neutro', autopilot: 'Piloto automático', camera: 'Cámara', cue: 'Palanca', pass: 'Para aprobar', after: 'Después', transition: 'Transición', fails: 'Falla cuando', back: 'Vuelve a', points: 'Puntos' },
    missing: (key) => `[falta el texto: ${key}]`,
  },
};
