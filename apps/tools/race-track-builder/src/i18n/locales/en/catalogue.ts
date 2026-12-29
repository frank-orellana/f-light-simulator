export const catalogue = {
  catalogue: {
    open: 'Models', openTip: 'Search every model by name or category, with pictures',
    addTitle: 'Add a copy of a model', placeTitle: 'Model to place', swapTitle: 'Swap it for', replaceTitle: 'Replace the building with',
    search: 'Search: chair, bridge, kart…', searchTip: 'Words of the name, in any order. Enter picks the first; the down arrow goes to the pictures',
    found: (n: number) => (n === 1 ? '1 model' : `${n} models`), none: 'No model has all those words. Try fewer, or another category.',
    all: 'All', allTip: 'Every category', category: 'Category', categoryTip: 'Only these; again for all', closeTip: 'Close (Esc)',
    size: (x: string, y: string, z: string) => `${x} × ${y} × ${z} m`,
    noCategory: 'None yet', editTip: 'The shelf of the catalogue it is on',
    order: { name: 'By name', size: 'By size', triangles: 'By triangles' }, orderTip: 'Order: by name, the smallest first, or the most triangles first',
    seasons: { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' }, seasonTip: 'The season forest trees are shown in: their leaves\' colour, or bare in winter. Only to look at: the models keep their summer leaves',
    triangles: (n: string) => `${n} triangles`, total: (high: string, low: string) => `${high} triangles in all, ${low} in low detail`,
    recent: 'Recent', recentTip: 'The models you picked last in this browser', sets: 'Sets', setTip: 'Models from every category that make one kind of map; again for all',
    themes: { japaneseGarden: 'Japanese garden', minigolf: 'Minigolf' }, themesTip: 'The sets of the catalogue it belongs to',
    details: {
      title: 'About this model', triangles: (high: string, low: string) => `${high} triangles, ${low} in low detail`,
      boxes: (n: number) => (n === 0 ? 'Not solid: aircraft go through it' : n === 1 ? 'Solid: 1 box' : `Solid: ${n} boxes`),
      stretch: 'Can be stretched each way on its own', source: (origin: string, licence: string) => `From ${origin}, ${licence}`, own: 'Our own', bends: 'Can be bent round corners', materials: (n: number) => (n === 1 ? '1 material' : `${n} materials`), materialsTip: 'On a map each material is drawn on its own: fewer is faster',
      uses: (places: string) => `Used in: ${places}`, flown: 'Flown in the game', unused: 'On no released map: no build carries it',
      usesTip: 'The released maps and races that place it. A build of the game carries only the models its own maps and races use',
      hint: 'Point at a model to see it here',
    },
    categories: {
      aircraft: 'Aircraft', vehicles: 'Vehicles', people: 'People', racetrack: 'Racetrack', playground: 'Playground', buildings: 'Buildings',
      bridges: 'Bridges', fences: 'Fences and walls', street: 'Street', nature: 'Nature', forest: 'Forest trees', indoor: 'Indoor',
    },
  },
};
