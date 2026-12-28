// The words `pnpm lessons` writes around the game's own texts, in each language it can print. Every
// function here has the same shape in both languages, so a missing one fails the type check.
export type Lang = 'en' | 'es';

export interface Labels {
  steps: (n: number) => string;
  passMark: (score: number) => string;
  viewStays: string;
  views: Record<'ground' | 'cockpit' | 'chase', string>;
  lessonView: string;
  still: string;
  flying: string;
  parts: Record<'propeller' | 'rudder' | 'elevator' | 'ailerons' | 'throttle', string>;
  tagOn: (part: string, text: string) => string;
  arrowOn: (part: string) => string;
  heldNeutral: (controls: string) => string;
  autopilotHolds: Record<'speed' | 'height' | 'wings' | 'hover' | 'easy', string>;
  autopilot: (holds: string) => string;
  noIntro: string;
  headsetOnly: string;
  intro: string;
  noBig: string;
  missing: (key: string) => string;
  stickLeft: string;
  stickRight: string;
  axis: Record<'roll' | 'pitch' | 'yaw' | 'throttle', string>;
  backToStep: (n: number, id: string) => string;
  backToCheckpoint: string;
  lessonStart: string;
  afterFail: (seconds: number) => string;
  forSeconds: (seconds: number) => string;
  newScene: string;
  sameScene: string;
  fades: string;
  noFade: string;
  teleports: string;
  points: (weight: number, label: string) => string;
  /** Goals. */
  goalWait: (seconds: number) => string;
  goalPause: string;
  held: (seconds: number) => string;
  atLeast: (percent: number) => string;
  atMost: (percent: number) => string;
  eitherWay: (percent: number) => string;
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
  gates: (count: number, radius: number, order: string, forgiving: string) => string;
  gatesInOrder: string;
  gatesAnyOrder: string;
  gateMissedSkipped: string;
  heading: (text: string) => string;
  headingTurn: (degrees: number, side: string) => string;
  headingWithin: (target: number, tolerance: number) => string;
  right: string;
  left: string;
  hover: (center: string, radius: number, min: number, max: number, speed: number) => string;
  hoverNoseIn: string;
  hoverNoseOut: string;
  landing: (sink: number, stop: number, throttle: number | undefined) => string;
  pursuit: (radius: number, seconds: number, orbSpeed: number) => string;
  all: (goals: string) => string;
  allSequential: (goals: string) => string;
  any: (goals: string) => string;
  /** Fails. */
  failDistance: (radius: number) => string;
  failLeaveGround: string;
  failTouchGround: string;
  failOvershoot: (margin: number) => string;
  failTimeout: (seconds: number) => string;
  anyPosition: string;
  speedOnly: (max: number) => string;
  atAnchor: (right: number, forward: number) => string;
  verticalSpeed: (max: number) => string;
  yawAngle: (degrees: number) => string;
  noAutopilot: string;
  /** Points and the rest. */
  noPoints: string;
  /** The stick cue's arrows: the move in words. */
  /** Title and headers. */
  stepHead: (n: number, id: string) => string;
  noLessons: string;
  copy: string;
  /** The field headings of a step, and the picture's stand-in. */
  heads: Record<Head, string>;
  noPicture: string;
}

export type Head = 'big' | 'card' | 'world' | 'graded' | 'where' | 'camera' | 'parts' | 'held' | 'autopilot' | 'cue' | 'pass' | 'fails' | 'back' | 'after' | 'scene' | 'points';

export const LABELS: Record<Lang, Labels> = {
  en: {
    steps: (n) => `${n} step${n === 1 ? '' : 's'}`,
    passMark: (score) => `pass mark ${score} %`,
    viewStays: 'the view stays as it is (the player cannot change it)',
    views: { ground: 'ground view', cockpit: 'cockpit view', chase: 'chase view' },
    lessonView: 'the lesson\'s view',
    still: 'still (the world is paused; the controls still read)',
    flying: 'flying',
    parts: { propeller: 'the propeller', rudder: 'the rudder', elevator: 'the elevator', ailerons: 'the ailerons', throttle: 'the throttle' },
    tagOn: (part, text) => `"${text}" on ${part}`,
    arrowOn: (part) => `an arrow on ${part}`,
    heldNeutral: (controls) => `held neutral: ${controls}`,
    autopilotHolds: { speed: 'the airspeed', height: 'the height', wings: 'the wings level', hover: 'the hover', easy: 'the easy level, whatever the player chose' },
    autopilot: (holds) => `flies for the player: ${holds}`,
    anyPosition: 'any position',
    speedOnly: (max) => `speed ${max} m/s or less`,
    atAnchor: (right, forward) => `${right} m right and ${forward} m forward of the lesson\x27s anchor`,
    verticalSpeed: (max) => `climbing or sinking under ${max} m/s`,
    yawAngle: (degrees) => `nose ${degrees}° from the pilot\x27s line`,
    noAutopilot: 'nothing',
    noIntro: 'yes',
    headsetOnly: 'headset only: a flat screen leaves it out',
    intro: 'no: meeting the controls',
    noBig: '(none)',
    missing: (key) => `[missing text: ${key}]`,
    stickLeft: 'left stick',
    stickRight: 'right stick',
    axis: { roll: 'roll', pitch: 'pitch', yaw: 'yaw', throttle: 'throttle' },
    backToStep: (n, id) => `step ${n} (${id}), the start of its scene`,
    backToCheckpoint: 'the start of this step (its checkpoint)',
    lessonStart: 'the start of the lesson',
    afterFail: (seconds) => `after ${seconds} s`,
    forSeconds: (seconds) => `for ${seconds} s`,
    newScene: 'a new scene (its first step)',
    sameScene: 'the same scene',
    fades: 'fades out and in',
    noFade: 'no fade',
    teleports: 'the aircraft is moved to its checkpoint on entry',
    points: (weight, label) => `${weight} (${label})`,
    goalWait: (seconds) => `nothing to do: waits ${seconds} s`,
    goalPause: 'opens the pause menu',
    held: (seconds) => `, held ${seconds} s`,
    atLeast: (percent) => `${percent} % or more`,
    atMost: (percent) => `${percent} % or less`,
    eitherWay: (percent) => `${percent} % or more either way`,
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
    gates: (count, radius, order, forgiving) => `through ${count} gate${count === 1 ? '' : 's'} (radius ${radius} m), ${order}${forgiving}`,
    gatesInOrder: 'in order',
    gatesAnyOrder: 'in any order',
    gateMissedSkipped: '; a missed gate is skipped',
    heading: (text) => `heading ${text}`,
    headingTurn: (degrees, side) => `turn ${degrees}° to the ${side} in all`,
    headingWithin: (target, tolerance) => `within ${tolerance}° of ${target}° from the anchor's heading`,
    right: 'right',
    left: 'left',
    hover: (center, radius, min, max, speed) => `hover within ${radius} m of ${center}, height ${min} to ${max} m, speed under ${speed} m/s`,
    hoverNoseIn: 'nose toward the pilot',
    hoverNoseOut: 'tail toward the pilot',
    landing: (sink, stop, throttle) => `land in the zone: sinking under ${sink} m/s, rolling out below ${stop} m/s${throttle === undefined ? '' : `, throttle under ${Math.round(throttle * 100)} % on the ground`}`,
    pursuit: (radius, seconds, orbSpeed) => `follow the orb (about ${orbSpeed} m/s): stay within ${radius} m of it for ${seconds} s in all`,
    all: (goals) => `all of: ${goals}`,
    allSequential: (goals) => `all of, one after another: ${goals}`,
    any: (goals) => `any one of: ${goals}`,
    failDistance: (radius) => `flies more than ${radius} m from the lesson's area`,
    failLeaveGround: 'leaves the ground',
    failTouchGround: 'touches the ground',
    failOvershoot: (margin) => `rolls past the end of the stop zone (by more than ${margin} m)`,
    failTimeout: (seconds) => `takes longer than ${seconds} s in the scene`,
    noPoints: 'no points',
    stepHead: (n, id) => `${n}. ${id}`,
    noLessons: 'no lessons',
    copy: 'Lessons, step by step (pnpm lessons)',
    heads: { big: 'Big message', card: 'Card', world: 'World', graded: 'Graded', where: 'Where', camera: 'Camera', parts: 'Labels on the aircraft', held: 'Held neutral', autopilot: 'Autopilot', cue: 'Stick cue', pass: 'To pass', fails: 'Fails when', back: 'Goes back to', after: 'Then', scene: 'Scene', points: 'Points' },
    noPicture: 'no picture yet',
  },
  es: {
    steps: (n) => `${n} paso${n === 1 ? '' : 's'}`,
    passMark: (score) => `nota para aprobar ${score} %`,
    viewStays: 'la vista se queda como está (el jugador no puede cambiarla)',
    views: { ground: 'vista desde el suelo', cockpit: 'vista desde la cabina', chase: 'vista de seguimiento' },
    lessonView: 'la vista de la lección',
    still: 'quieto (el mundo está en pausa; los mandos siguen leyéndose)',
    flying: 'volando',
    parts: { propeller: 'la hélice', rudder: 'el timón de dirección', elevator: 'el timón de profundidad', ailerons: 'los alerones', throttle: 'el acelerador' },
    tagOn: (part, text) => `«${text}» en ${part}`,
    arrowOn: (part) => `una flecha en ${part}`,
    heldNeutral: (controls) => `en neutro: ${controls}`,
    autopilotHolds: { speed: 'la velocidad', height: 'la altura', wings: 'las alas niveladas', hover: 'el vuelo estacionario', easy: 'el nivel fácil, sea cual sea el elegido' },
    autopilot: (holds) => `vuela por el jugador: ${holds}`,
    anyPosition: 'cualquier posición',
    speedOnly: (max) => `velocidad de ${max} m/s o menos`,
    atAnchor: (right, forward) => `${right} m a la derecha y ${forward} m por delante del anclaje de la lección`,
    verticalSpeed: (max) => `subiendo o bajando por debajo de ${max} m/s`,
    yawAngle: (degrees) => `morro a ${degrees}° de la línea del piloto`,
    noAutopilot: 'nada',
    noIntro: 'sí',
    headsetOnly: 'solo con gafas: en una pantalla plana se omite',
    intro: 'no: conocer los mandos',
    noBig: '(ninguno)',
    missing: (key) => `[falta el texto: ${key}]`,
    stickLeft: 'palanca izquierda',
    stickRight: 'palanca derecha',
    axis: { roll: 'alabeo', pitch: 'cabeceo', yaw: 'guiñada', throttle: 'potencia' },
    backToStep: (n, id) => `el paso ${n} (${id}), el inicio de su escena`,
    backToCheckpoint: 'el inicio de este paso (su punto de control)',
    lessonStart: 'el inicio de la lección',
    afterFail: (seconds) => `tras ${seconds} s`,
    forSeconds: (seconds) => `durante ${seconds} s`,
    newScene: 'una escena nueva (su primer paso)',
    sameScene: 'la misma escena',
    fades: 'se funde a negro y vuelve',
    noFade: 'sin fundido',
    teleports: 'el avión se coloca en su punto de control al entrar',
    points: (weight, label) => `${weight} (${label})`,
    goalWait: (seconds) => `nada que hacer: espera ${seconds} s`,
    goalPause: 'abre el menú de pausa',
    held: (seconds) => `, mantenido ${seconds} s`,
    atLeast: (percent) => `${percent} % o más`,
    atMost: (percent) => `${percent} % o menos`,
    eitherWay: (percent) => `${percent} % o más en cualquier sentido`,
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
    gates: (count, radius, order, forgiving) => `por ${count} puerta${count === 1 ? '' : 's'} (radio ${radius} m), ${order}${forgiving}`,
    gatesInOrder: 'en orden',
    gatesAnyOrder: 'en cualquier orden',
    gateMissedSkipped: '; una puerta fallada se salta',
    heading: (text) => `rumbo ${text}`,
    headingTurn: (degrees, side) => `girar ${degrees}° hacia la ${side} en total`,
    headingWithin: (target, tolerance) => `a ${tolerance}° de ${target}° respecto al rumbo del anclaje`,
    right: 'derecha',
    left: 'izquierda',
    hover: (center, radius, min, max, speed) => `mantenerse a ${radius} m de ${center}, altura de ${min} a ${max} m, velocidad por debajo de ${speed} m/s`,
    hoverNoseIn: 'morro hacia el piloto',
    hoverNoseOut: 'cola hacia el piloto',
    landing: (sink, stop, throttle) => `aterrizar en la zona: descenso por debajo de ${sink} m/s, rodaje por debajo de ${stop} m/s${throttle === undefined ? '' : `, potencia por debajo del ${Math.round(throttle * 100)} % en el suelo`}`,
    pursuit: (radius, seconds, orbSpeed) => `seguir la esfera (unos ${orbSpeed} m/s): estar a ${radius} m de ella durante ${seconds} s en total`,
    all: (goals) => `todo: ${goals}`,
    allSequential: (goals) => `todo, uno tras otro: ${goals}`,
    any: (goals) => `una de: ${goals}`,
    failDistance: (radius) => `vuela a más de ${radius} m de la zona de la lección`,
    failLeaveGround: 'deja el suelo',
    failTouchGround: 'toca el suelo',
    failOvershoot: (margin) => `pasa del final de la zona de parada (más de ${margin} m)`,
    failTimeout: (seconds) => `tarda más de ${seconds} s en la escena`,
    noPoints: 'sin puntos',
    stepHead: (n, id) => `${n}. ${id}`,
    noLessons: 'ninguna lección',
    copy: 'Lecciones, paso a paso (pnpm lessons)',
    heads: { big: 'Mensaje grande', card: 'Tarjeta', world: 'Mundo', graded: 'Evaluado', where: 'Dónde', camera: 'Cámara', parts: 'Etiquetas en el avión', held: 'En neutro', autopilot: 'Piloto automático', cue: 'Indicación de palanca', pass: 'Para aprobar', fails: 'Falla cuando', back: 'Vuelve a', after: 'Después', scene: 'Escena', points: 'Puntos' },
    noPicture: 'todavía sin imagen',
  },
};
