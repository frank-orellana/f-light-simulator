/** A way to move a stick, for the training's how phrases. */
export type HowWay = 'up' | 'down' | 'left' | 'right' | 'sides' | 'upDown';
const HOW_WAY_EN: Record<HowWay, string> = { up: 'up', down: 'down', left: 'left', right: 'right', sides: 'left and right', upDown: 'up and down' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const training = {
  training: {
    stepOf: (n: number, total: number) => `Step ${n} of ${total}`,
    stepComplete: 'Step complete',
    viewLocked: 'This lesson stays in this view.',
    lessonComplete: 'Lesson complete',
    lessonNotPassed: 'Not quite yet',
    passMark: (score: number) => `Pass mark ${score}%`,
    passNeeded: (score: number) => `You need ${score}% to complete this lesson.`,
    pointsOf: (earned: number, possible: number) => `${earned} of ${possible}`,
    tryAgain: 'Replay',
    bestScore: (score: number) => `Best score ${score}%`,
    bestTime: (time: string) => `Best time ${time}`,
    trackSoon: 'Soon',
    acroNote: 'This lesson flies without self-levelling. Set your controller’s flight mode switch to Acro.',
    rowCompleted: (score?: number, time?: string) =>
      score !== undefined && time ? `Completed · ${score}% · ${time}`
        : score !== undefined ? `Completed · ${score}%`
        : 'Completed',
    rowLowScore: (best: number, pass: number) => `Best ${best}% · needs ${pass}%`,
    // "Your controller" (docs/TRAINING.md): how, the player's own control in words; banners, the
    // big messages (a few words); tags, the labels on the airplane's parts.
    how: {
      trigger: (left: boolean) => `pull the ${left ? 'left' : 'right'} trigger`,
      stick: (left: boolean, way: HowWay) => `${left ? 'left' : 'right'} stick ${HOW_WAY_EN[way]}`,
      drag: (left: boolean, way: HowWay) => `drag the ${left ? 'left' : 'right'} stick ${HOW_WAY_EN[way]}`,
      keys: (keys: string) => `press ${keys}`,
      menuRemote: 'the Menu button, left remote',
      menuStart: 'the Start button',
    },
    // At the Menu button on a flat screen, an arrow to it.
    pauseNote: 'Pause any time',
    banners: {
      start: "Let's get started!",
      pause: (how: string) => `Pause any time: ${how}`,
      good: 'Good!',
      flew: 'You flew!',
      // A control handed over to the player, or all of them.
      steerYours: 'Now you steer; the power is held',
      powerYours: 'Now you have the power too',
      noseYours: 'Now the nose: lift off',
      heightYours: 'Now you hold the height too',
      tiltYours: 'Now you tilt it too; the height is held',
      turnsYours: 'Now you steer; the height is held',
      pedalsYours: 'Now the pedals; the height is held',
      turnYours: 'Now the turn; the height is held',
      rollYours: 'Now the bank: it stays where you leave it',
      pitchYours: 'Now the nose too: it stays where you leave it',
      sidesSwap: 'Coming towards you, left and right swap',
      flareYours: 'Now the nose: a soft landing',
      allYours: 'Now all of it, on your own',
      // Put in the air, where it waits for the throttle or collective.
      raiseToFly: (how: string) => `Power up until it flies: ${how}`,
      powerShow: (how: string) => `Power: ${how}`,
      powerApply: (how: string) => `Now on the plane: ${how}`,
      yawShow: (how: string) => `Turn the nose: ${how}`,
      yawRight: 'Move it right',
      yawLeft: 'Now left',
      // The airplanes: first the part alone, the airplane still, then the airplane answering.
      rudderShow: (how: string) => `Watch the rudder: ${how}`,
      rudderSeen: 'See the rudder swing?',
      noseRight: (how: string) => `Now turn the nose: ${how}`,
      noseLeft: (how: string) => `And back: ${how}`,
      noseNotice: 'The nose goes where the rudder goes.',
      elevatorShow: (how: string) => `Watch the elevator: ${how}`,
      elevatorSeen: 'See the elevator move?',
      pitchUp: (how: string) => `${capital(how)}: the nose goes up`,
      pitchDown: (how: string) => `Now ${how}: the nose goes down`,
      pitchNotice: 'Nose up, and it climbs.',
      aileronsShow: (how: string) => `Watch the ailerons: ${how}`,
      aileronsSeen: 'See? One up, one down.',
      bankRight: 'Bank right',
      bankLeft: 'Now bank left',
      rollNotice: 'The wings tilt, and it turns.',
      turn: (bank: string, rudder: string) => `Turn right: bank (${bank}), a little rudder (${rudder})`,
      turnLeft: (bank: string, rudder: string) => `Now turn left: bank (${bank}), a little rudder (${rudder})`,
      rings: 'Put it together: fly through the rings',
      rcStart: 'Now as an RC pilot',
      rcScreen: "Your radio's screen shows the airplane's view: use it when it is far away",
      rcScreenVr: "Your radio's screen shows its speed and height: look down at it", // no video there
      rcPower: (how: string) => `Full power: ${how}`,
      rcLift: (how: string) => `Then nose up: ${how}`,
      rcRings: (how: string) => `Turn right through the rings: ${how}`,
      cockpitStart: 'Now from the cockpit',
      cockpitLift: (how: string) => `Once it is fast, nose up: ${how}`,
      gogglesStart: 'Now through its own camera',
      liftShow: (how: string) => `Up: ${how}`,
      liftApply: (how: string) => `Lift off: ${how}`,
      spinNotice: 'It turns on the spot.',
      tiltShow: (how: string) => `Forward and back: ${how}`,
      // The helicopters: first the rotor disc alone, still, then the helicopter answering.
      discShow: (how: string) => `Watch the rotor lean: ${how}`,
      discSeen: 'The helicopter goes the way the rotor leans.',
      discSideSeen: 'Sideways too: it goes where the rotor leans.',
      tiltForward: (how: string) => `${capital(how)}: it leans and flies forward`,
      tiltBack: (how: string) => `Now ${how}: it comes back`,
      tiltNotice: 'It goes where it leans. Let go and it levels.',
      slideShow: (how: string) => `Sideways: ${how}`,
      slideRight: 'Slide right',
      slideLeft: 'Now slide left',
      slideNotice: 'The nose still points ahead.',
      pilotLift: (how: string) => `Lift off: ${how}`,
      setDown: (how: string) => `Now land, gently: ${how}`,
    },
    tags: {
      tagPower: 'Power',
      tagRudder: 'Rudder',
      tagElevator: 'Elevator',
      tagAilerons: 'Ailerons',
    },
    scoreLabels: {
      controls: 'Controls',
      boxes: 'Strip boxes',
      rings: 'Rings',
      stopBox: 'Final stop box',
      takeoff: 'Takeoff',
      landing: 'Landing',
      levelOut: 'Level flight',
      pursuit: 'Orb pursuit',
      hover: 'Hover',
      turns: 'Turns',
      step: 'Objective',
    },
    retryStep: 'Restart step',
    restartLesson: 'Restart lesson',
    skipStep: 'Skip',
    replay: 'Replay',
    nextLesson: 'Next lesson',
    backToMenu: 'Lessons',
    elapsed: (seconds: string) => `Time ${seconds} s`,
    attempts: (n: number) => (n === 1 ? '1 attempt' : `${n} attempts`),
    gatesProgress: (done: number, total: number) => `Gates ${done}/${total}`,
    holdRemaining: (seconds: string) => `Hold ${seconds} s`,
    achievementUnlocked: 'Achievement unlocked',
    trackUnlocked: (track: string) => `Track completed: ${track}`,
    warnings: {
      assistMismatch: 'Switch back to the lesson’s assist level',
      lowRpm: 'Low rotor RPM',
      vortexRing: 'Vortex ring: move forward gently',
      lowG: 'Low G: ease cyclic smoothly',
      stall: 'Stall warning: lower the nose or add power',
      tooFast: 'Slow down — ease off the throttle',
      steerLeft: 'Drifting right — steer left back to the strip',
      steerRight: 'Drifting left — steer right back to the strip',
    },
    speedGood: 'Good speed — hold steady',
    checklistItem: (phase: string, item: string) => `${phase} checklist: ${item}`,
    checklistKey: (key: string) => `Do it now (key ${key}), or check it is already so.`,
    checklistRead: 'Check it, then the checklist moves on.',
    liveCues: {
      stall: 'Lower nose or add power',
      lowRpm: 'Lower collective — low RPM',
      vortexRing: 'Pitch forward out of vortex ring',
      lowG: 'Ease cyclic smoothly',
      assistMismatch: 'Switch back to lesson assist',
      moreThrottle: 'More throttle',
      lessThrottle: 'Less throttle',
      cutThrottle: 'Cut throttle to zero',
      holdSpeed: 'Good speed — hold steady',
      steerLeft: 'Steer left',
      steerRight: 'Steer right',
      pullBack: 'Pull back gently to lift off',
      holdClimb: 'Lifting off — hold steady',
      pullUp: 'Pull back to climb',
      noseDown: 'Lower nose gently',
      turnLeft: 'Bank left toward the path',
      turnRight: 'Bank right toward the path',
      climbHigher: 'Climb higher',
      descendLower: 'Descend lower',
      holdLevel: 'Good height — hold level',
      morePower: 'Add gentle power',
      lessPower: 'Ease off power',
      yawLeft: 'Yaw left',
      yawRight: 'Yaw right',
      lowerCollective: 'Lower collective gently',
      raiseCollective: 'Add collective to slow descent',
      landedHold: 'On the skids — lower collective',
      onSkidsOk: 'Touchdown — hold steady',
      disarmedOk: 'Landed — throttle at zero',
      slowDown: 'Slow down gently',
      holdHover: 'Steady hover — hold it',
      braking: 'Braking — hold zero throttle',
      orbLocked: 'In range — keep following',
      followOrb: 'Follow the glowing orb',
      moveRudder: 'Move rudder left or right',
      moveElevator: 'Move elevator up or down',
      moveAilerons: 'Move ailerons left or right',
    },
    restartingIn: (seconds: number) => `Restarting step in ${seconds}…`,
    fails: {
      crashed: 'Crashed.',
      crashedWater: 'Crashed into the water.',
      outOfArea: 'Too far from the lesson area.',
      timeout: "Let's try that again.",
      leftGround: 'Stay on the ground during taxiing.',
      touchedGround: 'Stay airborne for this step.',
      overshotBox: 'You rolled past the stop box.',
      overshotRunway: 'You went past the strip.',
      missedTurn: 'You went past the turn: steer with the rudder.',
      notByHand: 'It flew by itself. This time, pull back to climb.',
    },
    cues: {
      stickLeft: 'Left stick',
      stickRight: 'Right stick',
      moveStick: (stick: string, dir: string) => `${stick} ${dir}`,
      dragStick: (stick: string, dir: string) => `Drag ${stick.toLowerCase()} ${dir}`,
      pressKeys: (keys: string) => `Keys: ${keys}`,
      flaps: (input: string) => `Flaps: ${input}`,
      flightstick: {
        yaw: (dir: string) => `Twist stick ${dir}`,
        pitch: (dir: string) => `Move stick ${dir}`,
        roll: (dir: string) => `Tilt stick ${dir}`,
        throttle: (dir: string) => `Throttle slider ${dir}`,
      },
      yoke: {
        yaw: (dir: string) => `Rudder pedals ${dir}`,
        pitch: (dir: string) => `Yoke ${dir}`,
        roll: (dir: string) => `Turn yoke ${dir}`,
        throttle: (dir: string) => `Throttle lever ${dir}`,
      },
      wheel: {
        yaw: (dir: string) => `Pedals ${dir}`,
        pitch: (dir: string) => `Paddles ${dir}`,
        roll: (dir: string) => `Turn wheel ${dir}`,
        throttle: (dir: string) => `Gas pedal ${dir}`,
      },
    },
    steps: {
      'rcPlaneController.start': { prompt: 'How to fly', hint: '' },
      'rcPlaneController.pause': { prompt: 'Pause', hint: '' },
      'rcPlaneController.power': { prompt: 'Power', hint: '' },
      'rcPlaneController.yaw': { prompt: 'Rudder', hint: '' },
      'rcPlaneController.pitch': { prompt: 'Elevator', hint: '' },
      'rcPlaneController.roll': { prompt: 'Ailerons', hint: '' },
      'rcPlaneController.turn': { prompt: 'Turning', hint: '' },
      'rcPlaneController.rings': { prompt: 'Rings', hint: '' },
      'rcPlaneController.rcStart': { prompt: 'RC pilot', hint: '' },
      'rcPlaneController.liftOff': { prompt: 'Lift off', hint: '' },
      'rcPlaneController.rcRings': { prompt: 'Turning right', hint: '' },
      'rcPlaneController.cockpit': { prompt: 'Cockpit', hint: '' },
      'rotorController.lift': { prompt: 'Up', hint: '' },
      'rotorController.yaw': { prompt: 'Turning', hint: '' },
      'rotorController.pitch': { prompt: 'Forward and back', hint: '' },
      'rotorController.roll': { prompt: 'Sideways', hint: '' },
      'rotorController.setDown': { prompt: 'Landing', hint: '' },
      'rotorController.goggles': { prompt: 'Its camera', hint: '' },
      'rcPlaneControls.taxiGatesRc': {
        prompt: 'Now all of it from the ground, as an RC pilot: power and steering.',
        hint: 'Seen from the ground, left and right turn round when the airplane comes towards you.',
      },
      'rcPlaneControls.stopInBoxRc': {
        prompt: 'Cut power to zero and stop inside the glowing box.',
        hint: 'Pull throttle all the way down — automatic brakes slow you down inside the box.',
      },
      'rcPlaneControls.stopInBox': {
        prompt: 'Cut power to zero to brake and stop inside the glowing box.',
        hint: 'Pull throttle all the way down — automatic brakes slow you down inside the box.',
      },
      'rcPlaneControls.rollAhead': {
        prompt: 'Add a little power: it rolls straight ahead.',
        hint: 'A small push is enough. Steering is held for you.',
      },
      'rcPlaneControls.steer': {
        prompt: 'Steer with the rudder along the glowing guide.',
        hint: 'The power is held for you. Small moves, then centre.',
      },
      'rcPlaneTakeoff.rollOut': {
        prompt: 'Full power: it rolls down the strip.',
        hint: 'Push the power all the way. It is kept straight for you.',
      },
      'rcPlaneTakeoff.liftoff': {
        prompt: 'Pull back gently to lift off.',
        hint: 'Keep the power up. The wings are kept level for you.',
      },
      'rcPlaneTakeoff.climbGates': {
        prompt: 'Hold the nose up through both rings.',
        hint: 'A little back on the stick, and hold it there.',
      },
      'rcPlaneTakeoff.levelOut': {
        prompt: 'Let the nose come down to level.',
        hint: 'Centre the stick: it flies level.',
      },
      'rcPlaneTakeoff.powerBack': {
        prompt: 'Ease the power back to about half.',
        hint: 'Level flight needs less power than a climb.',
      },
      'rcPlaneTakeoff.soloTakeoff': {
        prompt: 'On your own: take off and climb through the rings.',
        hint: 'Full power, small rudder to stay straight, then the nose up gently.',
      },
      'rcPlaneTakeoff.soloLevel': {
        prompt: 'Level out between 20 m and 55 m and hold it for 3 s.',
        hint: 'Centre the stick and ease the power back to about half.',
      },
      'rcPlaneTurns.turnAway': {
        prompt: 'Bank left through both rings.',
        hint: 'Lean the wings to turn. The height is held for you.',
      },
      'rcPlaneTurns.turnHeight': {
        prompt: 'Bank left again, a touch back to hold the height.',
        hint: 'A banked wing lifts less: pull back a little.',
      },
      'rcPlaneTurns.soloOval': {
        prompt: 'On your own: the whole oval through four rings.',
        hint: 'Bank, a touch back, and level the wings out of each turn.',
      },
      'rcPlaneTurns.flyBack': {
        prompt: 'Turn towards yourself, through the ring.',
        hint: 'Coming towards you, push the stick towards the lower wing to level it.',
      },
      'rcPlaneTurns.completeOval': {
        prompt: 'Follow the glowing orb around the oval.',
        hint: 'Keep steady throttle and bank smoothly along the blue path ribbon.',
      },
      'rcPlaneLanding.approachGates': {
        prompt: 'On your own: come down through both rings.',
        hint: 'Power for the height, the nose for the speed.',
      },
      'rcPlaneLanding.descend': {
        prompt: 'Less power: it comes down through the rings.',
        hint: 'Too low? A little more power. The nose stays level by itself.',
      },
      'rcPlaneLanding.cutPower': {
        prompt: 'The strip is near: cut the power.',
        hint: 'All the way down, and keep it there. It glides to the strip.',
      },
      'rcPlaneLanding.flare': {
        prompt: 'Just above the ground, pull back gently.',
        hint: 'It touches down softly and stops by itself.',
      },
      'rcPlaneLanding.touchdown': {
        prompt: 'Cut the power, pull back gently and let it stop.',
        hint: 'Pull back only just above the strip.',
      },
      'fpvHover.lift': {
        prompt: 'Raise the throttle gently: up into the low ring.',
        hint: 'The drone holds itself level. Stop in the ring.',
      },
      'fpvHover.higher': {
        prompt: 'A little more throttle: up to the higher ring.',
        hint: 'Ease off to stop there.',
      },
      'fpvHover.lookRight': {
        prompt: 'Yaw right: turn a quarter turn.',
        hint: 'It turns on the spot; the view turns with it.',
      },
      'fpvHover.lookLeft': {
        prompt: 'Yaw left: turn back to where you looked before.',
        hint: 'Let go of the stick just before you get there.',
      },
      'fpvHover.ahead': {
        prompt: 'Pitch forward a little: into the ring ahead, and stop.',
        hint: 'Let go to level it, a little back to stop.',
      },
      'fpvHover.lowHover': {
        prompt: 'Take off and hover in the low ring.',
        hint: 'Raise the throttle gently.',
      },
      'fpvHover.highHover': {
        prompt: 'Climb to the higher ring and stay there.',
        hint: 'More throttle to go up, less to stop.',
      },
      'fpvHover.turnRight': {
        prompt: 'Turn right, half a turn.',
        hint: 'Yaw only, slowly, staying over the pad.',
      },
      'fpvHover.turnLeft': {
        prompt: 'Now half a turn left, back again.',
        hint: 'Yaw only, slowly, staying over the pad.',
      },
      'fpvForward.pitchDown': {
        prompt: 'Pitch forward a little: fly through both rings.',
        hint: 'The height is held. The more it tilts, the faster it goes.',
      },
      'fpvForward.turnRight': {
        prompt: 'Turn right: roll and yaw right together.',
        hint: 'Keep a little forward pitch, through both rings.',
      },
      'fpvForward.turnLeft': {
        prompt: 'Now left: roll and yaw left together.',
        hint: 'Keep a little forward pitch, through both rings.',
      },
      'fpvForward.climb': {
        prompt: 'More throttle: climb through both rings.',
        hint: 'Raise it a little and keep flying forward.',
      },
      'fpvForward.pitchForward': {
        prompt: 'Take off and fly through the ring.',
        hint: 'Throttle up, then pitch forward a little.',
      },
      'fpvForward.slalom': {
        prompt: 'Right, left, right: fly through the three rings.',
        hint: 'Roll and yaw together in every turn.',
      },
      'fpvForward.orbChase': {
        prompt: 'Follow the orb.',
        hint: 'Look where it goes and turn early.',
      },
      'fpvAcro.holdHeight': {
        prompt: 'Throttle only: keep its height.',
        hint: 'Small moves. A little more when it sinks, a little less when it climbs.',
      },
      'fpvAcro.bankRight': {
        prompt: 'Tap roll right, then centre it: it stays banked. Yaw right to turn.',
        hint: 'A quarter turn. A little more throttle while banked.',
      },
      'fpvAcro.bankLeft': {
        prompt: 'Roll left past level, then centre it. Yaw left to turn.',
        hint: 'Then roll right until the horizon is level again.',
      },
      'fpvAcro.noseDown': {
        prompt: 'Tap pitch forward, then centre it: it speeds up.',
        hint: 'The nose stays down until you pull it back. Keep the height.',
      },
      'fpvAcro.holdLevel': {
        prompt: 'Fly level and keep the height.',
        hint: 'Correct with small taps, then centre the sticks.',
      },
      'fpvAcro.airGates': {
        prompt: 'Fly through the three rings: left, then right.',
        hint: 'Bank, turn, and roll back to level each time.',
      },
      'fpvAcro.turnLeft': {
        prompt: 'A quarter turn left.',
        hint: 'Roll left, centre, yaw left; then roll back to level.',
      },
      'fpvAcro.turnRight': {
        prompt: 'Now a quarter turn right.',
        hint: 'Roll right, centre, yaw right; then roll back to level.',
      },
      'fpvLanding.easeAhead': {
        prompt: 'Pitch forward a little: fly slowly to the ring.',
        hint: 'The height is held.',
      },
      'fpvLanding.comeDown': {
        prompt: 'A little less throttle: come down through both rings.',
        hint: 'Slowly forward. A little back if it gets fast.',
      },
      'fpvLanding.settle': {
        prompt: 'Stop over the pad and set it down.',
        hint: 'A little back to stop, then less throttle, to zero on the ground.',
      },
      'fpvLanding.approach': {
        prompt: 'Come down slowly through both rings to the pad.',
        hint: 'Less throttle, a little pitch forward.',
      },
      'fpvLanding.touchdown': {
        prompt: 'Stop over the pad and set it down.',
        hint: 'Throttle to zero once it is down.',
      },
      'realPlaneCockpit.rollAhead': {
        prompt: 'A little power: it rolls along the taxiway.',
        hint: 'Push the power up gently. It is kept straight for you.',
      },
      'realPlaneCockpit.steer': {
        prompt: 'Steer with the rudder: follow the line, then turn left.',
        hint: 'Small pushes, and centre it again. The power is held.',
      },
      'realPlaneCockpit.stop': {
        prompt: 'Power all the way down: stop in the box.',
        hint: 'Too fast? Use the wheel brakes.',
      },
      'realPlaneCockpit.taxiRunway': {
        prompt: 'On your own: taxi to the runway along the line.',
        hint: 'A little power, then small pushes of the rudder.',
      },
      'realPlaneCockpit.holdShort': {
        prompt: 'Turn right and stop in the box before the runway.',
        hint: 'Power all the way down, then the wheel brakes.',
      },
      'realPlaneTakeoff.fullPower': {
        prompt: 'Full power: it rolls down the runway.',
        hint: 'Push the power all the way. It is kept straight for you.',
      },
      'realPlaneTakeoff.rotate': {
        prompt: 'Pull back gently and hold: it lifts off when it is fast enough.',
        hint: 'Keep the power up. The wings are kept level for you.',
      },
      'realPlaneTakeoff.climbOut': {
        prompt: 'Hold the nose a little up through both rings.',
        hint: 'Slowing down? Lower the nose a little.',
      },
      'realPlaneTakeoff.levelOut': {
        prompt: 'Let the nose come down to level.',
        hint: 'Centre the yoke and leave it there.',
      },
      'realPlaneTakeoff.powerBack': {
        prompt: 'Ease the power back to about three quarters.',
        hint: 'Level flight needs less power than a climb.',
      },
      'realPlaneTakeoff.soloTakeoff': {
        prompt: 'On your own: take off and climb through the rings.',
        hint: 'Full power, small rudder to stay straight, then the nose up gently.',
      },
      'realPlaneTakeoff.soloLevel': {
        prompt: 'Level out and hold the height.',
        hint: 'Lower the nose to level and ease the power back to three quarters.',
      },
      'realPlaneCircuit.turnLeft': {
        prompt: 'Bank left and follow the rings around.',
        hint: 'Tilt the wings to turn. The height is held for you.',
      },
      'realPlaneCircuit.turnRight': {
        prompt: 'Now bank right, with a touch of back pull to hold the height.',
        hint: 'A banked wing lifts less: pull a little.',
      },
      'realPlaneCircuit.descend': {
        prompt: 'Less power: it comes down.',
        hint: 'Leave the nose near level. The wings are kept level for you.',
      },
      'realPlaneCircuit.crosswind': {
        prompt: 'On your own: bank left through the ring.',
        hint: 'Level the wings again when the runway is behind you.',
      },
      'realPlaneCircuit.downwind': {
        prompt: 'Turn left again and fly beside the runway, through both rings.',
        hint: 'Hold the height: the runway is on your left.',
      },
      'realPlaneCircuit.baseFinal': {
        prompt: 'Less power, and two more left turns to face the runway.',
        hint: 'Come down gently. Wings level when the runway is ahead.',
      },
      'realPlaneLanding.setFlaps': {
        prompt: 'Flaps down one notch: it can fly slower.',
        hint: 'Then ease the power back.',
      },
      'realPlaneLanding.followDown': {
        prompt: 'Little power: come down through the rings.',
        hint: 'Too low? A little more power. It is kept in line for you.',
      },
      'realPlaneLanding.flare': {
        prompt: 'Over the runway: cut the power and pull back gently.',
        hint: 'Let it sink onto the wheels, then brake to a stop.',
      },
      'realPlaneLanding.soloFlaps': {
        prompt: 'On your own: flaps down one notch and slow down.',
        hint: 'The same landing, now you keep it in line too.',
      },
      'realPlaneLanding.glideslope': {
        prompt: 'Come down through the three rings.',
        hint: 'Power for the height, the nose for the speed.',
      },
      'realPlaneLanding.touchdown': {
        prompt: 'Cut the power, pull back gently and brake to a stop.',
        hint: 'Stay on the centre line with small rudder.',
      },
      'rcHeliHover.lift': {
        prompt: 'Raise the collective gently until it hovers.',
        hint: 'The cyclic and the pedals are held. A little more collective, then stop there.',
      },
      'rcHeliHover.tiltRight': {
        prompt: 'Tilt it right, to the ring on your right.',
        hint: 'A small tilt moves it. Tilt the other way to stop it.',
      },
      'rcHeliHover.tiltLeft': {
        prompt: 'Now left, to the ring on your left.',
        hint: 'Tilt left to start, a touch right to stop.',
      },
      'rcHeliHover.backToPad': {
        prompt: 'Bring it back over the pad and keep it still.',
        hint: 'Small tilts: right and left, away from you and towards you.',
      },
      'rcHeliHover.lower': {
        prompt: 'Lower the collective a little: down onto the pad.',
        hint: 'Slowly. Once it stands on its skids, lower it all the way.',
      },
      'rcHeliHover.liftHover': {
        prompt: 'Lift off and hover over the pad.',
        hint: 'Raise the collective slowly, and stop when it is in the ring.',
      },
      'rcHeliHover.steadyHover': {
        prompt: 'Keep it there, its tail towards you.',
        hint: 'Small tilts against any drift; pedals for the tail.',
      },
      'rcHeliHover.setDown': {
        prompt: 'Land it on the pad.',
        hint: 'Lower the collective slowly, and all the way once it is down.',
      },
      'rcHeliOrientation.pedalLeft': {
        prompt: 'Left pedal: turn the nose to your left.',
        hint: 'Only the nose turns. Stop when you see its side.',
      },
      'rcHeliOrientation.pedalRight': {
        prompt: 'Right pedal: all the way round, nose to your right.',
        hint: 'Past its tail, until you see its other side.',
      },
      'rcHeliOrientation.noseFirst': {
        prompt: 'Nose down a little: it moves to your right. Stop it in the ring.',
        hint: 'It goes where its nose points. Nose up a little stops it.',
      },
      'rcHeliOrientation.faceYou': {
        prompt: 'Turn its nose towards you, and bring it back over the pad.',
        hint: 'Nose towards you, tilting it right moves it to your left.',
      },
      'rcHeliOrientation.tailIn': {
        prompt: 'Lift off and hover, tail towards you.',
        hint: 'Small tilts against any drift.',
      },
      'rcHeliOrientation.sideLeft': {
        prompt: 'Nose to your left, and hold it there.',
        hint: 'Left pedal a quarter turn, then small tilts.',
      },
      'rcHeliOrientation.sideRight': {
        prompt: 'Nose to your right, and hold it there.',
        hint: 'Right pedal half a turn, past its tail.',
      },
      'rcHeliOrientation.noseIn': {
        prompt: 'Nose towards you, and hold it there.',
        hint: 'Left and right are swapped now: push the stick towards the drift to stop it.',
      },
      'rcHeliForward.noseDown': {
        prompt: 'Nose down a little: fly through the ring ahead.',
        hint: 'The height is held. The more the nose is down, the faster it goes.',
      },
      'rcHeliForward.turnRight': {
        prompt: 'Turn right: tilt right with a little right pedal.',
        hint: 'Follow the line through both rings.',
      },
      'rcHeliForward.turnLeft': {
        prompt: 'Now left: tilt left with a little left pedal.',
        hint: 'Follow the line through both rings.',
      },
      'rcHeliForward.stop': {
        prompt: 'Nose up a little: slow down and stop in the ring.',
        hint: 'As it slows, bring the nose level again.',
      },
      'rcHeliForward.depart': {
        prompt: 'Lift off, then fly away through the ring.',
        hint: 'Nose down a little, and a touch more collective.',
      },
      'rcHeliForward.ovalOrb': {
        prompt: 'Follow the orb around the oval.',
        hint: 'Tilt and pedal together in the turns; keep its height.',
      },
      'rcHeliForward.returnHover': {
        prompt: 'Come back and hover over the pad.',
        hint: 'Nose up a little to slow down, well before the ring.',
      },
      'rcHeliLanding.moveOver': {
        prompt: 'Nose down a little: move it over the pad, and stop it.',
        hint: 'The height is held. Follow the line slowly.',
      },
      'rcHeliLanding.lower': {
        prompt: 'Lower the collective a little: down into the low ring.',
        hint: 'Slowly, straight down. Tilt a little if it drifts.',
      },
      'rcHeliLanding.settle': {
        prompt: 'A little lower: set it down on the pad.',
        hint: 'Once it stands on its skids, lower the collective all the way.',
      },
      'rcHeliLanding.hoverTaxi': {
        prompt: 'Lift off, bring it over the pad and stop it there.',
        hint: 'Slowly, along the line.',
      },
      'rcHeliLanding.descend': {
        prompt: 'Down into the low ring, and wait there.',
        hint: 'Lower the collective a little, never fast.',
      },
      'rcHeliLanding.touchdown': {
        prompt: 'Set it down on the pad.',
        hint: 'Lower the collective slowly, and all the way once it is down.',
      },
      'realHeliHover.lift': {
        prompt: 'Raise the collective gently until it hovers.',
        hint: 'The cyclic and the pedals are held. Stop raising it once it leaves the ground.',
      },
      'realHeliHover.pedalLeft': {
        prompt: 'Left pedal: turn the nose left, towards the runway.',
        hint: 'A quarter turn. Let go of the pedal to stop.',
      },
      'realHeliHover.pedalRight': {
        prompt: 'Right pedal: turn the nose back to where it was.',
        hint: 'Ease off the pedal before you get there.',
      },
      'realHeliHover.moveAhead': {
        prompt: 'Cyclic forward a little: move into the ring ahead, and stop.',
        hint: 'A small tilt moves it. A little back stops it.',
      },
      'realHeliHover.liftHover': {
        prompt: 'Lift off and hover over the pad.',
        hint: 'Raise the collective slowly; pedals keep the nose straight.',
      },
      'realHeliHover.holdHover': {
        prompt: 'Keep it still, inside the ring.',
        hint: 'Look far ahead, not down. Small moves of the cyclic.',
      },
      'realHeliHover.turnLeft': {
        prompt: 'Turn the nose a quarter turn left.',
        hint: 'Left pedal, slowly, staying over the pad.',
      },
      'realHeliHover.turnRight': {
        prompt: 'Now a quarter turn right, and hold it there.',
        hint: 'Right pedal, slowly, staying over the pad.',
      },
      'realHeliTransition.lift': {
        prompt: 'Raise the collective gently into a low hover.',
        hint: 'The cyclic and the pedals are held.',
      },
      'realHeliTransition.noseDown': {
        prompt: 'Cyclic forward a little: speed up through both rings.',
        hint: 'The height is held. The nose goes down and it gathers speed.',
      },
      'realHeliTransition.climb': {
        prompt: 'Raise the collective: climb through both rings.',
        hint: 'Keep the speed with the cyclic. Watch that the rotor speed stays in the green.',
      },
      'realHeliTransition.levelOff': {
        prompt: 'Lower the collective a little: stop the climb and keep the speed.',
        hint: 'Above 18 m/s, between 30 and 85 m high.',
      },
      'realHeliTransition.hoverCheck': {
        prompt: 'Lift into a low hover and hold it.',
        hint: 'Make sure it is steady before you leave.',
      },
      'realHeliTransition.climbGates': {
        prompt: 'Cyclic forward, then climb through both rings.',
        hint: 'Speed first, then more collective.',
      },
      'realHeliTransition.cruise': {
        prompt: 'Level off and keep the speed.',
        hint: 'Above 18 m/s, between 30 and 85 m high.',
      },
      'realHeliApproach.keepSpeed': {
        prompt: 'Cyclic forward a little: keep the speed, to the ring ahead.',
        hint: 'The height is held. Nose down is faster, nose up is slower.',
      },
      'realHeliApproach.comeDown': {
        prompt: 'Lower the collective a little: down through the three rings.',
        hint: 'Cyclic back a little: the closer, the slower.',
      },
      'realHeliApproach.stopOver': {
        prompt: 'Stop over the pad and hover.',
        hint: 'As it slows it needs more collective.',
      },
      'realHeliApproach.settle': {
        prompt: 'Lower the collective a little: set it down.',
        hint: 'Slowly. Once it stands on its skids, lower it all the way.',
      },
      'realHeliApproach.glidepath': {
        prompt: 'Come down through the three rings, slowing all the way.',
        hint: 'A little less collective, and the nose a little up.',
      },
      'realHeliApproach.flareHover': {
        prompt: 'Stop over the pad and hover.',
        hint: 'Nose up to stop, then level, with more collective.',
      },
      'realHeliApproach.touchdown': {
        prompt: 'Set it down on the pad.',
        hint: 'Lower the collective slowly, and all the way once it is down.',
      },
    },
  },
};
