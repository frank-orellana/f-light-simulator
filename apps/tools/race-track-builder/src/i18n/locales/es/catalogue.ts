export const catalogue = {
  catalogue: {
    open: 'Modelos', openTip: 'Busca entre todos los modelos por nombre o categoría, con imágenes',
    addTitle: 'Añadir una copia de un modelo', placeTitle: 'Modelo a colocar', swapTitle: 'Cambiarlo por', replaceTitle: 'Reemplazar el edificio por',
    search: 'Buscar: silla, puente, kart…', searchTip: 'Palabras del nombre, en cualquier orden. Intro elige el primero; la flecha abajo va a las imágenes',
    found: (n: number) => (n === 1 ? '1 modelo' : `${n} modelos`), none: 'Ningún modelo tiene todas esas palabras. Prueba con menos o con otra categoría.',
    all: 'Todos', allTip: 'Todas las categorías', category: 'Categoría', categoryTip: 'Solo estos; otra vez para todos', closeTip: 'Cerrar (Esc)',
    size: (x: string, y: string, z: string) => `${x} × ${y} × ${z} m`,
    noCategory: 'Ninguna aún', editTip: 'El estante del catálogo donde está',
    order: { name: 'Por nombre', size: 'Por tamaño', triangles: 'Por triángulos' }, orderTip: 'Orden: por nombre, los más pequeños primero o los de más triángulos primero',
    seasons: { spring: 'Primavera', summer: 'Verano', autumn: 'Otoño', winter: 'Invierno' }, seasonTip: 'La estación en que se muestran los árboles de bosque: el color de sus hojas, o sin ellas en invierno. Solo para verlos: los modelos conservan sus hojas de verano',
    triangles: (n: string) => `${n} triángulos`, total: (high: string, low: string) => `${high} triángulos en total, ${low} con poco detalle`,
    recent: 'Recientes', recentTip: 'Los últimos modelos que elegiste en este navegador', sets: 'Conjuntos', setTip: 'Modelos de todas las categorías para un tipo de mapa; otra vez para todos',
    themes: { japaneseGarden: 'Jardín japonés', minigolf: 'Minigolf' }, themesTip: 'Los conjuntos del catálogo a los que pertenece',
    details: {
      title: 'Sobre este modelo', triangles: (high: string, low: string) => `${high} triángulos, ${low} con poco detalle`,
      boxes: (n: number) => (n === 0 ? 'No es sólido: las aeronaves lo atraviesan' : n === 1 ? 'Sólido: 1 caja' : `Sólido: ${n} cajas`),
      stretch: 'Se puede estirar en cada dirección', source: (origin: string, licence: string) => `De ${origin}, ${licence}`, own: 'Nuestro', bends: 'Se puede curvar para seguir esquinas', materials: (n: number) => (n === 1 ? '1 material' : `${n} materiales`), materialsTip: 'En un mapa cada material se dibuja aparte: con menos va más rápido',
      uses: (places: string) => `Se usa en: ${places}`, flown: 'Se vuela en el juego', unused: 'En ningún mapa publicado: ninguna versión lo lleva',
      usesTip: 'Los mapas y carreras publicados que lo colocan. Cada versión del juego lleva solo los modelos que usan sus mapas y carreras',
      hint: 'Apunta a un modelo para verlo aquí',
    },
    categories: {
      aircraft: 'Aeronaves', vehicles: 'Vehículos', people: 'Personas', racetrack: 'Circuito', playground: 'Parque infantil', buildings: 'Edificios',
      bridges: 'Puentes', fences: 'Vallas y muros', street: 'Calle', nature: 'Naturaleza', forest: 'Árboles de bosque', indoor: 'Interior',
    },
  },
};
