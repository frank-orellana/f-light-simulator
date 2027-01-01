import type { HowWay } from '../en/training';

/** A way to move a stick, for the training's how phrases. */
const HOW_WAY_ES: Record<HowWay, string> = { up: 'arriba', down: 'abajo', left: 'a la izquierda', right: 'a la derecha', sides: 'a los lados', upDown: 'arriba y abajo' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const training = {
  training: {
    stepOf: (n: number, total: number) => `Paso ${n} de ${total}`,
    stepComplete: 'Paso completado',
    viewLocked: 'Esta lección se queda en esta vista.',
    lessonComplete: 'Lección completada',
    lessonNotPassed: 'Aún no',
    passMark: (score: number) => `Nota mínima ${score}%`,
    passNeeded: (score: number) => `Necesitas un ${score}% para completar esta lección.`,
    pointsOf: (earned: number, possible: number) => `${earned} de ${possible}`,
    tryAgain: 'Repetir',
    bestScore: (score: number) => `Mejor nota ${score}%`,
    bestTime: (time: string) => `Mejor tiempo ${time}`,
    trackSoon: 'Pronto',
    acroNote: 'Esta lección vuela sin autonivelado. Pon el interruptor de modo de vuelo en Acro.',
    rowCompleted: (score?: number, time?: string) =>
      score !== undefined && time ? `Completada · ${score}% · ${time}`
        : score !== undefined ? `Completada · ${score}%`
        : 'Completada',
    rowLowScore: (best: number, pass: number) => `Mejor ${best}% · pide ${pass}%`,
    // "Tu mando" (docs/TRAINING.md): how, el mando del jugador en palabras; banners, los
    // mensajes grandes (pocas palabras); tags, las etiquetas en las partes del avión.
    how: {
      trigger: (left: boolean) => `aprieta el gatillo ${left ? 'izquierdo' : 'derecho'}`,
      stick: (left: boolean, way: HowWay) => `palanca ${left ? 'izquierda' : 'derecha'} ${HOW_WAY_ES[way]}`,
      drag: (left: boolean, way: HowWay) => `arrastra la palanca ${left ? 'izquierda' : 'derecha'} ${HOW_WAY_ES[way]}`,
      keys: (keys: string) => `pulsa ${keys}`,
      menuRemote: 'el botón Menú del mando izquierdo',
      menuStart: 'el botón Start',
    },
    // Junto al botón Menú en una pantalla plana, con una flecha hacia él.
    pauseNote: 'Pausa cuando quieras',
    banners: {
      start: '¡Empecemos!',
      pause: (how: string) => `Pausa cuando quieras: ${how}`,
      good: '¡Bien!',
      flew: '¡Volaste!',
      // Un control que pasa al jugador, o todos.
      steerYours: 'Ahora diriges tú; la potencia se mantiene',
      powerYours: 'Ahora también la potencia es tuya',
      noseYours: 'Ahora el morro: despega',
      heightYours: 'Ahora también mantienes la altura',
      tiltYours: 'Ahora también lo inclinas; la altura se mantiene',
      turnsYours: 'Ahora diriges tú; la altura se mantiene',
      pedalsYours: 'Ahora los pedales; la altura se mantiene',
      turnYours: 'Ahora el giro; la altura se mantiene',
      rollYours: 'Ahora la inclinación: se queda donde la dejas',
      pitchYours: 'Ahora también el morro: se queda donde lo dejas',
      sidesSwap: 'Viene hacia ti: izquierda y derecha se invierten',
      flareYours: 'Ahora el morro: aterriza suave',
      allYours: 'Ahora todo, por tu cuenta',
      // Put in the air, where it waits for the throttle or collective.
      raiseToFly: (how: string) => `Sube la potencia hasta que vuele: ${how}`,
      powerShow: (how: string) => `Potencia: ${how}`,
      powerApply: (how: string) => `Ahora en el avión: ${how}`,
      yawShow: (how: string) => `Girar el morro: ${how}`,
      yawRight: 'Muévela a la derecha',
      yawLeft: 'Ahora a la izquierda',
      // Los aviones: primero la pieza sola, el avión quieto; luego el avión responde.
      rudderShow: (how: string) => `Mira el timón: ${how}`,
      rudderSeen: '¿Ves moverse el timón?',
      noseRight: (how: string) => `Ahora gira el morro: ${how}`,
      noseLeft: (how: string) => `Y de vuelta: ${how}`,
      noseNotice: 'El morro va hacia donde va el timón.',
      elevatorShow: (how: string) => `Mira el elevador: ${how}`,
      elevatorSeen: '¿Ves moverse el elevador?',
      pitchUp: (how: string) => `${capital(how)}: el morro sube`,
      pitchDown: (how: string) => `Ahora ${how}: el morro baja`,
      pitchNotice: 'Morro arriba, y sube.',
      aileronsShow: (how: string) => `Mira los alerones: ${how}`,
      aileronsSeen: '¿Ves? Uno sube, otro baja.',
      bankRight: 'Inclínate a la derecha',
      bankLeft: 'Ahora a la izquierda',
      rollNotice: 'Las alas se inclinan, y gira.',
      turn: (bank: string, rudder: string) => `Gira a la derecha: alabea (${bank}), un poco de timón (${rudder})`,
      turnLeft: (bank: string, rudder: string) => `Ahora gira a la izquierda: alabea (${bank}), un poco de timón (${rudder})`,
      rings: 'Todo junto: pasa por los aros',
      rcStart: 'Ahora como piloto RC',
      rcScreen: 'La pantalla de tu radio muestra la vista del avión: úsala cuando esté lejos',
      rcScreenVr: 'La pantalla de tu radio muestra su velocidad y altura: mira hacia abajo', // no video there
      rcPower: (how: string) => `Toda la potencia: ${how}`,
      rcLift: (how: string) => `Luego morro arriba: ${how}`,
      rcRings: (how: string) => `Gira a la derecha por los aros: ${how}`,
      cockpitStart: 'Ahora desde la cabina',
      cockpitLift: (how: string) => `Cuando vaya rápido, morro arriba: ${how}`,
      gogglesStart: 'Ahora por su propia cámara',
      liftShow: (how: string) => `Subir: ${how}`,
      liftApply: (how: string) => `Despega: ${how}`,
      spinNotice: 'Gira sin moverse del sitio.',
      tiltShow: (how: string) => `Adelante y atrás: ${how}`,
      discShow: (how: string) => `Mira cómo se inclina el rotor: ${how}`,
      discSeen: 'El helicóptero va hacia donde se inclina el rotor.',
      discSideSeen: 'De lado también: va hacia donde se inclina el rotor.',
      tiltForward: (how: string) => `${capital(how)}: se inclina y avanza`,
      tiltBack: (how: string) => `Ahora ${how}: vuelve atrás`,
      tiltNotice: 'Va hacia donde se inclina. Suelta y se nivela.',
      slideShow: (how: string) => `De lado: ${how}`,
      slideRight: 'Muévete a la derecha',
      slideLeft: 'Ahora a la izquierda',
      slideNotice: 'El morro sigue mirando al frente.',
      pilotLift: (how: string) => `Despega: ${how}`,
      setDown: (how: string) => `Ahora aterriza, suave: ${how}`,
    },
    tags: {
      tagPower: 'Potencia',
      tagRudder: 'Timón',
      tagElevator: 'Elevador',
      tagAilerons: 'Alerones',
    },
    scoreLabels: {
      controls: 'Controles',
      boxes: 'Cajas de pista',
      rings: 'Aros',
      stopBox: 'Recuadro final',
      takeoff: 'Despegue',
      landing: 'Aterrizaje',
      levelOut: 'Vuelo nivelado',
      pursuit: 'Persecución',
      hover: 'Estacionario',
      turns: 'Giros',
      step: 'Objetivo',
    },
    retryStep: 'Reiniciar paso',
    restartLesson: 'Reiniciar lección',
    skipStep: 'Saltar',
    replay: 'Repetir',
    nextLesson: 'Siguiente lección',
    backToMenu: 'Lecciones',
    elapsed: (seconds: string) => `Tiempo ${seconds} s`,
    attempts: (n: number) => (n === 1 ? '1 intento' : `${n} intentos`),
    gatesProgress: (done: number, total: number) => `Puertas ${done}/${total}`,
    holdRemaining: (seconds: string) => `Mantén ${seconds} s`,
    achievementUnlocked: 'Logro desbloqueado',
    trackUnlocked: (track: string) => `Categoría completada: ${track}`,
    warnings: {
      assistMismatch: 'Vuelve al nivel de asistencia de la lección',
      lowRpm: 'RPM de rotor bajas',
      vortexRing: 'Anillo de vórtice: avanza suavemente',
      lowG: 'Bajo G: suaviza el cíclico',
      stall: 'Aviso de pérdida: baja el morro o añade potencia',
      tooFast: 'Más despacio — reduce el acelerador',
      steerLeft: 'Te desvías a la derecha — gira a la izquierda',
      steerRight: 'Te desvías a la izquierda — gira a la derecha',
    },
    speedGood: 'Buena velocidad — mantén el ritmo',
    checklistItem: (phase: string, item: string) => `Lista de comprobación, ${phase.toLowerCase()}: ${item}`,
    checklistKey: (key: string) => `Hazlo ahora (tecla ${key}), o comprueba que ya está así.`,
    checklistRead: 'Compruébalo y la lista sigue.',
    liveCues: {
      stall: 'Baja el morro o añade potencia',
      lowRpm: 'Baja colectivo — RPM bajas',
      vortexRing: 'Inclina adelante para salir del vórtice',
      lowG: 'Suaviza el cíclico',
      assistMismatch: 'Vuelve a la asistencia de la lección',
      moreThrottle: 'Más acelerador',
      lessThrottle: 'Menos acelerador',
      cutThrottle: 'Corta el gas a cero',
      holdSpeed: 'Buena velocidad — mantén',
      steerLeft: 'Gira a la izquierda',
      steerRight: 'Gira a la derecha',
      pullBack: 'Tira suave atrás para despegar',
      holdClimb: 'Despegando — mantén estable',
      pullUp: 'Tira atrás para ascender',
      noseDown: 'Baja suave el morro',
      turnLeft: 'Alabea a la izquierda hacia la línea',
      turnRight: 'Alabea a la derecha hacia la línea',
      climbHigher: 'Sube más',
      descendLower: 'Baja un poco',
      holdLevel: 'Buena altura — mantén nivelado',
      morePower: 'Añade potencia suave',
      lessPower: 'Reduce potencia suave',
      yawLeft: 'Gira a la izquierda',
      yawRight: 'Gira a la derecha',
      lowerCollective: 'Baja el colectivo suave',
      raiseCollective: 'Sube colectivo para frenar la caída',
      landedHold: 'En los patines — baja el colectivo',
      onSkidsOk: 'Posado — mantén firme',
      disarmedOk: 'Aterrizado — gas en cero',
      slowDown: 'Frena suavemente',
      holdHover: 'Estacionario estable — aguanta',
      braking: 'Frenando — mantén gas en cero',
      orbLocked: 'En rango — sigue así',
      followOrb: 'Sigue la esfera luminosa',
      moveRudder: 'Mueve el timón a los lados',
      moveElevator: 'Mueve el elevador arriba o abajo',
      moveAilerons: 'Mueve los alerones a los lados',
    },
    restartingIn: (seconds: number) => `Reiniciando paso en ${seconds}…`,
    fails: {
      crashed: 'Choque.',
      crashedWater: 'Has caído al agua.',
      outOfArea: 'Demasiado lejos de la zona de práctica.',
      timeout: 'Probemos otra vez.',
      leftGround: 'Mantente en el suelo durante el rodaje.',
      touchedGround: 'Mantente en el aire en este paso.',
      overshotBox: 'Te pasaste del recuadro de parada.',
      overshotRunway: 'Te pasaste de la pista.',
      missedTurn: 'Te pasaste del giro: dirige con el timón.',
      notByHand: 'Voló solo. Esta vez, tira atrás para ascender.',
    },
    cues: {
      stickLeft: 'Stick izquierdo',
      stickRight: 'Stick derecho',
      moveStick: (stick: string, dir: string) => `${stick} ${dir}`,
      dragStick: (stick: string, dir: string) => `Arrastra ${stick.toLowerCase()} ${dir}`,
      pressKeys: (keys: string) => `Teclas: ${keys}`,
      flaps: (input: string) => `Flaps: ${input}`,
      flightstick: {
        yaw: (dir: string) => `Gira el joystick ${dir}`,
        pitch: (dir: string) => `Mueve el joystick ${dir}`,
        roll: (dir: string) => `Inclina el joystick ${dir}`,
        throttle: (dir: string) => `Palanca de gas ${dir}`,
      },
      yoke: {
        yaw: (dir: string) => `Pedales de timón ${dir}`,
        pitch: (dir: string) => `Cuernos ${dir}`,
        roll: (dir: string) => `Gira los cuernos ${dir}`,
        throttle: (dir: string) => `Palanca de gas ${dir}`,
      },
      wheel: {
        yaw: (dir: string) => `Pedales ${dir}`,
        pitch: (dir: string) => `Levas ${dir}`,
        roll: (dir: string) => `Gira el volante ${dir}`,
        throttle: (dir: string) => `Pedal de gas ${dir}`,
      },
    },
    steps: {
      'rcPlaneController.start': { prompt: 'Cómo volar', hint: '' },
      'rcPlaneController.pause': { prompt: 'Pausa', hint: '' },
      'rcPlaneController.power': { prompt: 'Potencia', hint: '' },
      'rcPlaneController.yaw': { prompt: 'Timón', hint: '' },
      'rcPlaneController.pitch': { prompt: 'Profundidad', hint: '' },
      'rcPlaneController.roll': { prompt: 'Alerones', hint: '' },
      'rcPlaneController.turn': { prompt: 'Girar', hint: '' },
      'rcPlaneController.rings': { prompt: 'Aros', hint: '' },
      'rcPlaneController.rcStart': { prompt: 'Piloto RC', hint: '' },
      'rcPlaneController.liftOff': { prompt: 'Despegue', hint: '' },
      'rcPlaneController.rcRings': { prompt: 'Giro a la derecha', hint: '' },
      'rcPlaneController.cockpit': { prompt: 'Cabina', hint: '' },
      'rotorController.lift': { prompt: 'Subir', hint: '' },
      'rotorController.yaw': { prompt: 'Girar', hint: '' },
      'rotorController.pitch': { prompt: 'Adelante y atrás', hint: '' },
      'rotorController.roll': { prompt: 'De lado', hint: '' },
      'rotorController.setDown': { prompt: 'Aterrizar', hint: '' },
      'rotorController.goggles': { prompt: 'Su cámara', hint: '' },
      'rcPlaneControls.taxiGatesRc': {
        prompt: 'Ahora todo desde el suelo, como piloto RC: potencia y dirección.',
        hint: 'Visto desde el suelo, izquierda y derecha se invierten cuando el avión viene hacia ti.',
      },
      'rcPlaneControls.stopInBoxRc': {
        prompt: 'Baja el gas a cero y detente dentro del recuadro.',
        hint: 'Lleva el acelerador al mínimo: el freno automático te detendrá en la zona.',
      },
      'rcPlaneControls.stopInBox': {
        prompt: 'Baja el gas a cero para frenar y detenerte dentro del recuadro.',
        hint: 'Lleva el acelerador al mínimo: el freno automático te detendrá en la zona.',
      },
      'rcPlaneControls.rollAhead': {
        prompt: 'Da un poco de potencia: rueda recto.',
        hint: 'Basta con poco. La dirección se mantiene por ti.',
      },
      'rcPlaneControls.steer': {
        prompt: 'Dirige con el timón por la guía luminosa.',
        hint: 'La potencia se mantiene por ti. Movimientos pequeños y al centro.',
      },
      'rcPlaneTakeoff.rollOut': {
        prompt: 'Toda la potencia: corre por la pista.',
        hint: 'Potencia al máximo. Va recto por ti.',
      },
      'rcPlaneTakeoff.liftoff': {
        prompt: 'Tira suavemente hacia atrás para despegar.',
        hint: 'Mantén la potencia. Las alas se mantienen niveladas por ti.',
      },
      'rcPlaneTakeoff.climbGates': {
        prompt: 'Mantén el morro arriba por los dos aros.',
        hint: 'Un poco atrás la palanca, y mantenla ahí.',
      },
      'rcPlaneTakeoff.levelOut': {
        prompt: 'Deja que el morro baje hasta nivelar.',
        hint: 'Centra la palanca: vuela nivelado.',
      },
      'rcPlaneTakeoff.powerBack': {
        prompt: 'Baja la potencia hasta la mitad.',
        hint: 'Volar nivelado pide menos potencia que subir.',
      },
      'rcPlaneTakeoff.soloTakeoff': {
        prompt: 'Por tu cuenta: despega y sube por los aros.',
        hint: 'Toda la potencia, poco timón para ir recto y luego morro arriba con suavidad.',
      },
      'rcPlaneTakeoff.soloLevel': {
        prompt: 'Nivela entre 20 m y 55 m y mantenlo 3 s.',
        hint: 'Centra la palanca y baja la potencia hasta la mitad.',
      },
      'rcPlaneTurns.turnAway': {
        prompt: 'Alabea a la izquierda por los dos aros.',
        hint: 'Inclina las alas para girar. La altura se mantiene por ti.',
      },
      'rcPlaneTurns.turnHeight': {
        prompt: 'Alabea otra vez a la izquierda, un toque atrás para no bajar.',
        hint: 'Un ala inclinada sustenta menos: tira un poco.',
      },
      'rcPlaneTurns.soloOval': {
        prompt: 'Por tu cuenta: el óvalo entero por cuatro aros.',
        hint: 'Alabea, un toque atrás, y nivela las alas al salir de cada giro.',
      },
      'rcPlaneTurns.flyBack': {
        prompt: 'Gira hacia ti, por el aro.',
        hint: 'Cuando viene hacia ti, lleva la palanca hacia el ala baja para nivelarlo.',
      },
      'rcPlaneTurns.completeOval': {
        prompt: 'Sigue la esfera luminosa alrededor del óvalo.',
        hint: 'Mantén un gas constante y alabea suave siguiendo la estela azul.',
      },
      'rcPlaneLanding.approachGates': {
        prompt: 'Por tu cuenta: baja por los dos aros.',
        hint: 'La potencia para la altura, el morro para la velocidad.',
      },
      'rcPlaneLanding.descend': {
        prompt: 'Menos potencia: baja por los aros.',
        hint: '¿Muy bajo? Un poco más de potencia. El morro sigue nivelado solo.',
      },
      'rcPlaneLanding.cutPower': {
        prompt: 'La pista está cerca: corta la potencia.',
        hint: 'Hasta abajo del todo, y déjala así. Planea hasta la pista.',
      },
      'rcPlaneLanding.flare': {
        prompt: 'Justo sobre el suelo, tira suavemente hacia atrás.',
        hint: 'Toca suave y se detiene solo.',
      },
      'rcPlaneLanding.touchdown': {
        prompt: 'Corta la potencia, tira suavemente y deja que se detenga.',
        hint: 'Tira solo justo encima de la pista.',
      },
      'fpvHover.lift': {
        prompt: 'Sube el acelerador suavemente: hasta el anillo bajo.',
        hint: 'El dron se mantiene nivelado solo. Para en el anillo.',
      },
      'fpvHover.higher': {
        prompt: 'Un poco más de acelerador: hasta el anillo de arriba.',
        hint: 'Afloja para parar ahí.',
      },
      'fpvHover.lookRight': {
        prompt: 'Guiñada a la derecha: gira un cuarto de vuelta.',
        hint: 'Gira en el sitio y la vista gira con él.',
      },
      'fpvHover.lookLeft': {
        prompt: 'Guiñada a la izquierda: vuelve a mirar donde antes.',
        hint: 'Suelta la palanca justo antes de llegar.',
      },
      'fpvHover.ahead': {
        prompt: 'Cabeceo un poco adelante: entra en el anillo de delante y para.',
        hint: 'Suelta para nivelarlo, un poco atrás para parar.',
      },
      'fpvHover.lowHover': {
        prompt: 'Despega y quédate en el anillo bajo.',
        hint: 'Sube el acelerador suavemente.',
      },
      'fpvHover.highHover': {
        prompt: 'Sube al anillo de arriba y quédate ahí.',
        hint: 'Más acelerador para subir, menos para parar.',
      },
      'fpvHover.turnRight': {
        prompt: 'Gira media vuelta a la derecha.',
        hint: 'Solo guiñada, despacio, sin salir de la plataforma.',
      },
      'fpvHover.turnLeft': {
        prompt: 'Ahora media vuelta a la izquierda, de regreso.',
        hint: 'Solo guiñada, despacio, sin salir de la plataforma.',
      },
      'fpvForward.pitchDown': {
        prompt: 'Cabeceo un poco adelante: pasa por los dos anillos.',
        hint: 'La altura se mantiene. Cuanto más se inclina, más corre.',
      },
      'fpvForward.turnRight': {
        prompt: 'Gira a la derecha: alabeo y guiñada a la derecha a la vez.',
        hint: 'Mantén un poco de cabeceo adelante, por los dos anillos.',
      },
      'fpvForward.turnLeft': {
        prompt: 'Ahora a la izquierda: alabeo y guiñada a la izquierda a la vez.',
        hint: 'Mantén un poco de cabeceo adelante, por los dos anillos.',
      },
      'fpvForward.climb': {
        prompt: 'Más acelerador: sube por los dos anillos.',
        hint: 'Súbelo un poco y sigue volando hacia delante.',
      },
      'fpvForward.pitchForward': {
        prompt: 'Despega y pasa por el anillo.',
        hint: 'Acelerador arriba y luego un poco de cabeceo adelante.',
      },
      'fpvForward.slalom': {
        prompt: 'Derecha, izquierda, derecha: pasa por los tres anillos.',
        hint: 'Alabeo y guiñada a la vez en cada giro.',
      },
      'fpvForward.orbChase': {
        prompt: 'Sigue la esfera.',
        hint: 'Mira hacia dónde va y gira pronto.',
      },
      'fpvAcro.holdHeight': {
        prompt: 'Solo el acelerador: mantén la altura.',
        hint: 'Movimientos pequeños. Un poco más si baja, un poco menos si sube.',
      },
      'fpvAcro.bankRight': {
        prompt: 'Toca el alabeo a la derecha y céntralo: se queda inclinado. Guiñada a la derecha para girar.',
        hint: 'Un cuarto de vuelta. Un poco más de acelerador mientras está inclinado.',
      },
      'fpvAcro.bankLeft': {
        prompt: 'Alabeo a la izquierda pasando el nivel y céntralo. Guiñada a la izquierda para girar.',
        hint: 'Luego alabeo a la derecha hasta que el horizonte quede nivelado.',
      },
      'fpvAcro.noseDown': {
        prompt: 'Toca el cabeceo adelante y céntralo: acelera.',
        hint: 'El morro se queda abajo hasta que tiras de él. Mantén la altura.',
      },
      'fpvAcro.holdLevel': {
        prompt: 'Vuela nivelado y mantén la altura.',
        hint: 'Corrige con toques pequeños y centra las palancas.',
      },
      'fpvAcro.airGates': {
        prompt: 'Pasa por los tres anillos: izquierda y luego derecha.',
        hint: 'Inclina, gira y vuelve a nivelar cada vez.',
      },
      'fpvAcro.turnLeft': {
        prompt: 'Un cuarto de vuelta a la izquierda.',
        hint: 'Alabeo a la izquierda, centra, guiñada a la izquierda; luego nivela.',
      },
      'fpvAcro.turnRight': {
        prompt: 'Ahora un cuarto de vuelta a la derecha.',
        hint: 'Alabeo a la derecha, centra, guiñada a la derecha; luego nivela.',
      },
      'fpvLanding.easeAhead': {
        prompt: 'Cabeceo un poco adelante: vuela despacio hasta el anillo.',
        hint: 'La altura se mantiene.',
      },
      'fpvLanding.comeDown': {
        prompt: 'Un poco menos de acelerador: baja por los dos anillos.',
        hint: 'Despacio hacia delante. Un poco atrás si corre mucho.',
      },
      'fpvLanding.settle': {
        prompt: 'Para sobre la plataforma y pósalo.',
        hint: 'Un poco atrás para parar y luego menos acelerador, a cero en el suelo.',
      },
      'fpvLanding.approach': {
        prompt: 'Baja despacio por los dos anillos hacia la plataforma.',
        hint: 'Menos acelerador, un poco de cabeceo adelante.',
      },
      'fpvLanding.touchdown': {
        prompt: 'Para sobre la plataforma y pósalo.',
        hint: 'Acelerador a cero cuando esté en el suelo.',
      },
      'realPlaneCockpit.rollAhead': {
        prompt: 'Un poco de potencia: rueda por la calle de rodaje.',
        hint: 'Sube la potencia con suavidad. Va recto por ti.',
      },
      'realPlaneCockpit.steer': {
        prompt: 'Dirige con el timón: sigue la línea y gira a la izquierda.',
        hint: 'Toques cortos, y vuelve a centrarlo. La potencia se mantiene.',
      },
      'realPlaneCockpit.stop': {
        prompt: 'Potencia abajo del todo: detente en el recuadro.',
        hint: '¿Muy rápido? Usa los frenos de las ruedas.',
      },
      'realPlaneCockpit.taxiRunway': {
        prompt: 'Por tu cuenta: rueda hacia la pista siguiendo la línea.',
        hint: 'Un poco de potencia y luego toques cortos de timón.',
      },
      'realPlaneCockpit.holdShort': {
        prompt: 'Gira a la derecha y detente en el recuadro, antes de la pista.',
        hint: 'Potencia abajo del todo y luego los frenos de las ruedas.',
      },
      'realPlaneTakeoff.fullPower': {
        prompt: 'Toda la potencia: corre por la pista.',
        hint: 'Potencia al máximo. Va recto por ti.',
      },
      'realPlaneTakeoff.rotate': {
        prompt: 'Tira suavemente hacia atrás y mantén: despega cuando va rápido.',
        hint: 'Mantén la potencia. Las alas se mantienen niveladas por ti.',
      },
      'realPlaneTakeoff.climbOut': {
        prompt: 'Mantén el morro un poco arriba por los dos aros.',
        hint: '¿Pierde velocidad? Baja un poco el morro.',
      },
      'realPlaneTakeoff.levelOut': {
        prompt: 'Deja que el morro baje hasta nivelar.',
        hint: 'Centra los controles y déjalos ahí.',
      },
      'realPlaneTakeoff.powerBack': {
        prompt: 'Baja la potencia a unos tres cuartos.',
        hint: 'Volar nivelado pide menos potencia que subir.',
      },
      'realPlaneTakeoff.soloTakeoff': {
        prompt: 'Por tu cuenta: despega y sube por los aros.',
        hint: 'Toda la potencia, poco timón para ir recto y luego morro arriba con suavidad.',
      },
      'realPlaneTakeoff.soloLevel': {
        prompt: 'Nivela y mantén la altura.',
        hint: 'Baja el morro hasta nivelar y la potencia a tres cuartos.',
      },
      'realPlaneCircuit.turnLeft': {
        prompt: 'Alabea a la izquierda y sigue los aros.',
        hint: 'Inclina las alas para girar. La altura se mantiene por ti.',
      },
      'realPlaneCircuit.turnRight': {
        prompt: 'Ahora alabea a la derecha, un toque atrás para no bajar.',
        hint: 'Un ala inclinada sustenta menos: tira un poco.',
      },
      'realPlaneCircuit.descend': {
        prompt: 'Menos potencia: baja.',
        hint: 'Deja el morro casi nivelado. Las alas se mantienen niveladas por ti.',
      },
      'realPlaneCircuit.crosswind': {
        prompt: 'Por tu cuenta: alabea a la izquierda por el aro.',
        hint: 'Nivela las alas cuando la pista quede detrás.',
      },
      'realPlaneCircuit.downwind': {
        prompt: 'Gira otra vez a la izquierda y vuela junto a la pista, por los dos aros.',
        hint: 'Mantén la altura: la pista queda a tu izquierda.',
      },
      'realPlaneCircuit.baseFinal': {
        prompt: 'Menos potencia, y dos giros más a la izquierda hasta ver la pista de frente.',
        hint: 'Baja con suavidad. Alas niveladas con la pista delante.',
      },
      'realPlaneLanding.setFlaps': {
        prompt: 'Baja los flaps un punto: puede volar más despacio.',
        hint: 'Luego reduce la potencia.',
      },
      'realPlaneLanding.followDown': {
        prompt: 'Poca potencia: baja por los aros.',
        hint: '¿Muy bajo? Un poco más de potencia. Va alineado por ti.',
      },
      'realPlaneLanding.flare': {
        prompt: 'Sobre la pista: corta la potencia y tira suavemente hacia atrás.',
        hint: 'Deja que se pose en las ruedas y frena hasta parar.',
      },
      'realPlaneLanding.soloFlaps': {
        prompt: 'Por tu cuenta: flaps un punto y más despacio.',
        hint: 'El mismo aterrizaje, ahora también lo alineas tú.',
      },
      'realPlaneLanding.glideslope': {
        prompt: 'Baja por los tres aros.',
        hint: 'La potencia para la altura, el morro para la velocidad.',
      },
      'realPlaneLanding.touchdown': {
        prompt: 'Corta la potencia, tira suavemente y frena hasta parar.',
        hint: 'Mantente en el eje con poco timón.',
      },
      'rcHeliHover.lift': {
        prompt: 'Sube el colectivo suavemente hasta que quede en estacionario.',
        hint: 'El cíclico y los pedales están fijos. Un poco más de colectivo y para ahí.',
      },
      'rcHeliHover.tiltRight': {
        prompt: 'Inclínalo a la derecha, hasta el anillo de tu derecha.',
        hint: 'Una inclinación pequeña lo mueve. Inclina al lado contrario para pararlo.',
      },
      'rcHeliHover.tiltLeft': {
        prompt: 'Ahora a la izquierda, hasta el anillo de tu izquierda.',
        hint: 'Inclina a la izquierda para empezar y un toque a la derecha para parar.',
      },
      'rcHeliHover.backToPad': {
        prompt: 'Vuelve sobre la plataforma y mantenlo quieto.',
        hint: 'Inclinaciones pequeñas: a los lados, alejándolo y acercándolo.',
      },
      'rcHeliHover.lower': {
        prompt: 'Baja un poco el colectivo: hasta la plataforma.',
        hint: 'Despacio. Cuando se apoye en los patines, bájalo del todo.',
      },
      'rcHeliHover.liftHover': {
        prompt: 'Despega y quédate en estacionario sobre la plataforma.',
        hint: 'Sube el colectivo despacio y para cuando esté dentro del anillo.',
      },
      'rcHeliHover.steadyHover': {
        prompt: 'Mantenlo ahí, con la cola hacia ti.',
        hint: 'Inclinaciones pequeñas contra la deriva; pedales para la cola.',
      },
      'rcHeliHover.setDown': {
        prompt: 'Aterriza en la plataforma.',
        hint: 'Baja el colectivo despacio, y del todo cuando esté en el suelo.',
      },
      'rcHeliOrientation.pedalLeft': {
        prompt: 'Pedal izquierdo: gira el morro hacia tu izquierda.',
        hint: 'Solo gira el morro. Para cuando lo veas de lado.',
      },
      'rcHeliOrientation.pedalRight': {
        prompt: 'Pedal derecho: gira hasta que el morro mire a tu derecha.',
        hint: 'Pasa por la cola hasta que veas el otro lado.',
      },
      'rcHeliOrientation.noseFirst': {
        prompt: 'Baja un poco el morro: va hacia tu derecha. Páralo en el anillo.',
        hint: 'Va adonde apunta el morro. Sube un poco el morro para pararlo.',
      },
      'rcHeliOrientation.faceYou': {
        prompt: 'Gira el morro hacia ti y vuelve sobre la plataforma.',
        hint: 'De frente a ti, inclinarlo a la derecha lo lleva a tu izquierda.',
      },
      'rcHeliOrientation.tailIn': {
        prompt: 'Despega y haz estacionario, con la cola hacia ti.',
        hint: 'Inclinaciones pequeñas contra la deriva.',
      },
      'rcHeliOrientation.sideLeft': {
        prompt: 'Morro a tu izquierda, y mantenlo ahí.',
        hint: 'Pedal izquierdo un cuarto de vuelta y luego inclinaciones pequeñas.',
      },
      'rcHeliOrientation.sideRight': {
        prompt: 'Morro a tu derecha, y mantenlo ahí.',
        hint: 'Pedal derecho media vuelta, pasando por la cola.',
      },
      'rcHeliOrientation.noseIn': {
        prompt: 'Morro hacia ti, y mantenlo ahí.',
        hint: 'Izquierda y derecha se cambian: mueve la palanca hacia donde se va para pararlo.',
      },
      'rcHeliForward.noseDown': {
        prompt: 'Baja un poco el morro: pasa por el anillo de delante.',
        hint: 'La altura se mantiene. Cuanto más bajo el morro, más rápido va.',
      },
      'rcHeliForward.turnRight': {
        prompt: 'Gira a la derecha: inclina a la derecha con un poco de pedal derecho.',
        hint: 'Sigue la línea por los dos anillos.',
      },
      'rcHeliForward.turnLeft': {
        prompt: 'Ahora a la izquierda: inclina a la izquierda con un poco de pedal izquierdo.',
        hint: 'Sigue la línea por los dos anillos.',
      },
      'rcHeliForward.stop': {
        prompt: 'Sube un poco el morro: frena y para en el anillo.',
        hint: 'Al frenar, vuelve a nivelar el morro.',
      },
      'rcHeliForward.depart': {
        prompt: 'Despega y aléjate pasando por el anillo.',
        hint: 'Baja un poco el morro y añade un toque de colectivo.',
      },
      'rcHeliForward.ovalOrb': {
        prompt: 'Sigue la esfera por el óvalo.',
        hint: 'Inclinación y pedal juntos en los giros; mantén su altura.',
      },
      'rcHeliForward.returnHover': {
        prompt: 'Vuelve y quédate en estacionario sobre la plataforma.',
        hint: 'Sube un poco el morro para frenar, bastante antes del anillo.',
      },
      'rcHeliLanding.moveOver': {
        prompt: 'Baja un poco el morro: llévalo sobre la plataforma y páralo.',
        hint: 'La altura se mantiene. Sigue la línea despacio.',
      },
      'rcHeliLanding.lower': {
        prompt: 'Baja un poco el colectivo: hasta el anillo bajo.',
        hint: 'Despacio y recto hacia abajo. Inclina un poco si deriva.',
      },
      'rcHeliLanding.settle': {
        prompt: 'Un poco más abajo: pósalo en la plataforma.',
        hint: 'Cuando se apoye en los patines, baja el colectivo del todo.',
      },
      'rcHeliLanding.hoverTaxi': {
        prompt: 'Despega, llévalo sobre la plataforma y páralo ahí.',
        hint: 'Despacio, siguiendo la línea.',
      },
      'rcHeliLanding.descend': {
        prompt: 'Baja hasta el anillo bajo y espera ahí.',
        hint: 'Baja un poco el colectivo, nunca deprisa.',
      },
      'rcHeliLanding.touchdown': {
        prompt: 'Pósalo en la plataforma.',
        hint: 'Baja el colectivo despacio, y del todo cuando esté en el suelo.',
      },
      'realHeliHover.lift': {
        prompt: 'Sube el colectivo suavemente hasta que quede en estacionario.',
        hint: 'El cíclico y los pedales están fijos. Deja de subirlo en cuanto despegue.',
      },
      'realHeliHover.pedalLeft': {
        prompt: 'Pedal izquierdo: gira el morro a la izquierda, hacia la pista.',
        hint: 'Un cuarto de vuelta. Suelta el pedal para parar.',
      },
      'realHeliHover.pedalRight': {
        prompt: 'Pedal derecho: devuelve el morro a donde estaba.',
        hint: 'Afloja el pedal antes de llegar.',
      },
      'realHeliHover.moveAhead': {
        prompt: 'Cíclico un poco adelante: entra en el anillo de delante y para.',
        hint: 'Una inclinación pequeña lo mueve. Un poco atrás lo para.',
      },
      'realHeliHover.liftHover': {
        prompt: 'Despega y quédate en estacionario sobre la plataforma.',
        hint: 'Sube el colectivo despacio; los pedales mantienen el morro recto.',
      },
      'realHeliHover.holdHover': {
        prompt: 'Mantenlo quieto, dentro del anillo.',
        hint: 'Mira lejos, no hacia abajo. Movimientos pequeños del cíclico.',
      },
      'realHeliHover.turnLeft': {
        prompt: 'Gira el morro un cuarto de vuelta a la izquierda.',
        hint: 'Pedal izquierdo, despacio, sin salir de la plataforma.',
      },
      'realHeliHover.turnRight': {
        prompt: 'Ahora un cuarto de vuelta a la derecha, y mantenlo ahí.',
        hint: 'Pedal derecho, despacio, sin salir de la plataforma.',
      },
      'realHeliTransition.lift': {
        prompt: 'Sube el colectivo suavemente hasta un estacionario bajo.',
        hint: 'El cíclico y los pedales están fijos.',
      },
      'realHeliTransition.noseDown': {
        prompt: 'Cíclico un poco adelante: acelera a través de los dos anillos.',
        hint: 'La altura se mantiene. El morro baja y gana velocidad.',
      },
      'realHeliTransition.climb': {
        prompt: 'Sube el colectivo: asciende por los dos anillos.',
        hint: 'Mantén la velocidad con el cíclico. Vigila que las vueltas del rotor sigan en verde.',
      },
      'realHeliTransition.levelOff': {
        prompt: 'Baja un poco el colectivo: detén el ascenso y conserva la velocidad.',
        hint: 'Por encima de 18 m/s, entre 30 y 85 m de altura.',
      },
      'realHeliTransition.hoverCheck': {
        prompt: 'Sube a un estacionario bajo y mantenlo.',
        hint: 'Comprueba que está estable antes de irte.',
      },
      'realHeliTransition.climbGates': {
        prompt: 'Cíclico adelante y luego asciende por los dos anillos.',
        hint: 'Primero velocidad, luego más colectivo.',
      },
      'realHeliTransition.cruise': {
        prompt: 'Nivela y conserva la velocidad.',
        hint: 'Por encima de 18 m/s, entre 30 y 85 m de altura.',
      },
      'realHeliApproach.keepSpeed': {
        prompt: 'Cíclico un poco adelante: conserva la velocidad hasta el anillo.',
        hint: 'La altura se mantiene. Morro abajo, más rápido; morro arriba, más lento.',
      },
      'realHeliApproach.comeDown': {
        prompt: 'Baja un poco el colectivo: desciende por los tres anillos.',
        hint: 'Cíclico un poco atrás: cuanto más cerca, más despacio.',
      },
      'realHeliApproach.stopOver': {
        prompt: 'Para sobre la plataforma y quédate en estacionario.',
        hint: 'Al frenar necesita más colectivo.',
      },
      'realHeliApproach.settle': {
        prompt: 'Baja un poco el colectivo: pósalo.',
        hint: 'Despacio. Cuando se apoye en los patines, bájalo del todo.',
      },
      'realHeliApproach.glidepath': {
        prompt: 'Baja por los tres anillos, frenando todo el camino.',
        hint: 'Un poco menos de colectivo y el morro un poco arriba.',
      },
      'realHeliApproach.flareHover': {
        prompt: 'Para sobre la plataforma y quédate en estacionario.',
        hint: 'Morro arriba para parar, luego nivela, con más colectivo.',
      },
      'realHeliApproach.touchdown': {
        prompt: 'Pósalo en la plataforma.',
        hint: 'Baja el colectivo despacio, y del todo cuando esté en el suelo.',
      },
    },
  },
};
