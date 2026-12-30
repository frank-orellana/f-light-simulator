// The built-in models' names in Spanish; test/modelNames.test.ts checks that none is missing.
export const es: Readonly<Record<string, string>> = {
  // Aircraft
  aerobat: 'Avión acrobático', biplane: 'Biplano', airliner: 'Avión de pasajeros', airlinerRegional: 'Avión de pasajeros regional', airlinerWide: 'Avión de pasajeros de fuselaje ancho',
  businessJet: 'Jet ejecutivo', cadet: 'Cadet', kestrel: 'Kestrel',
  floatplane: 'Hidroavión de flotadores', heliPiston: 'Helicóptero de pistón', heliTrainer: 'Helicóptero RC', lowWingTourer: 'Avioneta de ala baja', motorGlider: 'Motovelero',
  racer: 'Dron de carreras', tourer: 'Avioneta de ala alta', whoop: 'Whoop',
  // Vehicles
  dirtBuggy: 'Buggy todoterreno', formulaCar: 'Monoplaza', gtCar: 'Coche GT', kart: 'Kart', kartRacing: 'Kart con piloto',
  pickupTruck: 'Camioneta', raceTransporter: 'Camión de carreras', safetyCar: 'Coche de seguridad', stepVan: 'Furgón de reparto',
  touringCar: 'Turismo de carreras',
  // People
  airlinePilot: 'Piloto de línea', businessTraveller: 'Viajero de negocios', child: 'Niño', childWithPlane: 'Niño con avión',
  farmer: 'Granjero', fpvPilot: 'Piloto FPV', groundCrew: 'Personal de pista', mechanic: 'Mecánico', photographer: 'Fotógrafo',
  pilot: 'Piloto', pilotSeated: 'Piloto sentado', raceMarshal: 'Comisario de pista', racingDriver: 'Piloto de carreras',
  rcPilot: 'Piloto RC', spectator: 'Espectador', spectatorCheering: 'Espectador animando', spectatorSitting: 'Espectador sentado',
  spectatorWaving: 'Espectador saludando',
  // Racetrack
  brakeBoard1: 'Cartel de frenada 1', brakeBoard2: 'Cartel de frenada 2', brakeBoard3: 'Cartel de frenada 3',
  catchFence: 'Valla de contención', concreteBarrier: 'Barrera de hormigón', container: 'Contenedor', containerOpen: 'Contenedor abierto',
  cornerBoard: 'Cartel de curva', foamBarrier: 'Barrera de espuma', grandstand: 'Tribuna', guardRail: 'Guardarraíl', hayBale: 'Bala de heno',
  jumpRamp: 'Rampa de salto', kerb: 'Piano de pista', marshalPost: 'Puesto de comisarios', pillar: 'Pilar', pitGarage: 'Garaje de boxes',
  pitWall: 'Muro de boxes', podium: 'Podio', roadTunnel: 'Túnel de carretera', startGantry: 'Pórtico de salida', trackWall: 'Muro de pista',
  trafficCone: 'Cono de tráfico', tyreWall: 'Muro de neumáticos', waterBarrier: 'Barrera de agua',
  // Playground
  climbingDome: 'Cúpula de trepar', climbingFrame: 'Estructura de trepar', crawlTunnel: 'Túnel de gateo', merryGoRound: 'Tiovivo',
  monkeyBars: 'Pasamanos', picnicTable: 'Mesa de pícnic', playgroundFence: 'Valla de parque', sandbox: 'Arenero', seesaw: 'Balancín',
  slide: 'Tobogán', springRider: 'Balancín de muelle', swings: 'Columpios',
  // Buildings
  barn: 'Granero', castleGate: 'Puerta de castillo', castleTower: 'Torre de castillo', clockTower: 'Torre del reloj',
  controlTower: 'Torre de control', cottage: 'Casa de campo', farmWindPump: 'Molino de bombeo', gardenShed: 'Caseta de jardín', gazebo: 'Cenador',
  greenhouse: 'Invernadero', lighthouse: 'Faro', marketStall: 'Puesto de mercado', marquee: 'Carpa', pagoda: 'Pagoda',
  petrolStation: 'Gasolinera', radioMast: 'Torre de radio', silo: 'Silo', smallHangar: 'Hangar pequeño', templeRuin: 'Ruinas de un templo',
  townHouse: 'Casa de ciudad', waterTower: 'Torre de agua', windTurbine: 'Aerogenerador', windmill: 'Molino de viento',
  // Bridges
  coveredBridge: 'Puente cubierto', footbridge: 'Pasarela', pier: 'Muelle', ropeBridge: 'Puente de cuerda', stoneBridge: 'Puente de piedra',
  suspensionBridge: 'Puente colgante', trussBridge: 'Puente de celosía', woodenBridge: 'Puente de madera',
  // Fences
  brickWall: 'Muro de ladrillo', chainLinkFence: 'Valla metálica', farmGate: 'Portón de granja', gardenArch: 'Arco de jardín', hedge: 'Seto',
  ironFence: 'Verja de hierro', palisade: 'Empalizada', picketFence: 'Valla de jardín', ranchFence: 'Valla de rancho', stoneWall: 'Muro de piedra',
  // Street
  bench: 'Banco', billboard: 'Valla publicitaria', bollard: 'Bolardo', busShelter: 'Parada de autobús', dumpster: 'Contenedor de basura',
  fireHydrant: 'Boca de incendios', flagpole: 'Mástil con bandera', fountain: 'Fuente', litterBin: 'Papelera', parkingBarrier: 'Barrera de aparcamiento',
  phoneBox: 'Cabina telefónica', postBox: 'Buzón', powerPole: 'Poste eléctrico', statue: 'Estatua', stopSign: 'Señal de stop',
  streetLamp: 'Farola', trafficLight: 'Semáforo',
  // Nature
  boulder: 'Peñasco', cactus: 'Cactus', campfire: 'Hoguera', fallenLog: 'Tronco caído', flowerBed: 'Parterre de flores',
  pondReeds: 'Estanque con juncos', rockPile: 'Montón de rocas', roundBale: 'Bala redonda', snowman: 'Muñeco de nieve', treeStump: 'Tocón',
  // Forest
  spruceTree: 'Pícea',
  blackOak: 'Roble negro',
  cambridgeOak: 'Roble de Cambridge',
  whitePine: 'Pino blanco',
  tallWhitePine: 'Pino blanco alto',
  mapleTree: 'Arce',
  tallMaple: 'Arce alto',
  weepingWillow: 'Sauce llorón',
  birchTree: 'Abedul',
  birchClump: 'Grupo de abedules',
  lombardyPoplar: 'Álamo lombardo',
  spreadingOak: 'Roble ancho',
  cedarTree: 'Cedro',
  forestBush: 'Arbusto de bosque',
  // Japanese garden
  bambooFence: 'Valla de bambú', bambooFountain: 'Fuente de bambú', bambooGrove: 'Bosquecillo de bambú', bonsai: 'Bonsái',
  cherryBlossom: 'Cerezo en flor', cloudPine: 'Pino podado en nubes', gardenGate: 'Portal de jardín japonés', gardenWall: 'Muro con tejas',
  koiPond: 'Estanque de carpas koi', lanternString: 'Farolillos colgantes', moonBridge: 'Puente arqueado rojo', moonGate: 'Puerta de la luna',
  parasolBench: 'Banco con sombrilla', redMaple: 'Arce rojo', rockWaterfall: 'Cascada de rocas', shojiScreen: 'Biombo de papel',
  steppingStones: 'Piedras de paso', stoneLantern: 'Farol de piedra', teaHouse: 'Casa de té', templeBell: 'Campana de templo',
  toriiGate: 'Puerta torii', zenGarden: 'Jardín zen', zigzagBridge: 'Pasarela en zigzag',
  // Minigolf
  giantGolfBall: 'Bola de golf gigante', golfBridge: 'Minigolf: puente', golfCastle: 'Minigolf: castillo', golfClubRack: 'Minigolf: soporte de palos',
  golfCorner: 'Minigolf: esquina', golfDoubleHump: 'Minigolf: dos lomas', golfFlag: 'Minigolf: hoyo con bandera', golfGreen: 'Minigolf: final con hoyo',
  golfHoleSign: 'Minigolf: señal de hoyo', golfHump: 'Minigolf: loma', golfKiosk: 'Minigolf: quiosco', golfLane: 'Minigolf: recta',
  golfLaneHigh: 'Minigolf: recta elevada', golfLoop: 'Minigolf: rizo', golfPegs: 'Minigolf: clavijas', golfPipes: 'Minigolf: tubos',
  golfRamp: 'Minigolf: rampa', golfSpinner: 'Minigolf: aspas giratorias', golfTee: 'Minigolf: salida', golfTunnel: 'Minigolf: túnel',
  golfVolcano: 'Minigolf: volcán', golfWhale: 'Minigolf: ballena', golfWindmill: 'Minigolf: molino', golfZigzag: 'Minigolf: zigzag',
  // Indoor
  armchair: 'Sillón', barStool: 'Taburete de bar', basketballHoop: 'Canasta de baloncesto', bathtub: 'Bañera', bed: 'Cama', bookshelf: 'Estantería de libros',
  cardboardBoxes: 'Cajas de cartón', ceilingFan: 'Ventilador de techo', coffeeTable: 'Mesa de centro', deskLamp: 'Lámpara de escritorio',
  diningChair: 'Silla de comedor', diningTable: 'Mesa de comedor', doorway: 'Pared con puerta', exitSign: 'Señal de salida', fireplace: 'Chimenea',
  floorLamp: 'Lámpara de pie', fridge: 'Nevera', hoopGate: 'Aro de vuelo', kitchenCounter: 'Encimera de cocina', officeChair: 'Silla de oficina',
  officeDesk: 'Escritorio', pallet: 'Palé', piano: 'Piano', pictureEasel: 'Caballete', poolTable: 'Mesa de billar', pottedPlant: 'Planta en maceta',
  rug: 'Alfombra', schoolDesk: 'Pupitre', sofa: 'Sofá', staircase: 'Escalera', toilet: 'Inodoro', tvStand: 'Mueble de televisión',
  ventDuct: 'Conducto de ventilación', wallPanel: 'Pared', wardrobe: 'Armario', warehouseRack: 'Estantería de almacén', windowWall: 'Pared con ventana',
  bicycle: 'Bicicleta', cafeSet: 'Mesa de café', kartPro: 'Kart de carreras detallado', kerbSausage: 'Piano de salchicha', kerbWide: 'Piano ancho', kettleGrill: 'Barbacoa',
  ornateLamp: 'Farola antigua', raceTrophy: 'Trofeo', scooter: 'Escúter clásica', toolTrolley: 'Carro de herramientas',
  radioController: 'Emisora RC',
};
