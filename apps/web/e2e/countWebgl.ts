/** What a page's WebGL contexts hold now. */
export interface Held { contexts: number; textures: number; textureMB: number; buffers: number; bufferMB: number; programs: number }

/** Run in the page before its scripts (so it uses nothing from outside): globalThis.__held() says what its WebGL contexts hold, in number and in bytes. */
export function countWebgl() {
  const live = new Map<object, { textures: Map<object, Map<string, number>>; buffers: Map<object, number>; programs: Set<object>; bound: Map<number, object | null>; unit: number; units: Map<string, object | null> }>();
  const sum = (all: Iterable<number>) => [...all].reduce((a, b) => a + b, 0);
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...asked: unknown[]) {
    const gl = (getContext as (...all: unknown[]) => unknown).apply(this, asked) as WebGL2RenderingContext | null;
    if (!gl || asked[0] !== 'webgl2' || live.has(gl)) return gl;
    const held = { textures: new Map<object, Map<string, number>>(), buffers: new Map<object, number>(), programs: new Set<object>(), bound: new Map<number, object | null>(), unit: 0, units: new Map<string, object | null>() };
    live.set(gl, held);
    this.addEventListener('webglcontextlost', () => { live.delete(gl); });
    const after = (name: string, then: (given: any[], made: any) => void) => {
      const own = (gl as any)[name].bind(gl);
      (gl as any)[name] = (...given: any[]) => { const made = own(...given); then(given, made); return made; };
    };
    const faces = (target: number) => (target >= 0x8515 && target <= 0x851a ? 0x8513 : target);
    const texture = (target: number) => held.units.get(`${held.unit} ${faces(target)}`);
    /** A texture's bytes by part: what is given to a part again takes the place of what it had. */
    const put = (target: number, part: string, bytes: number) => { const it = texture(target); if (it) held.textures.get(it)?.set(part, bytes); };
    /** Bytes of a texel, near enough: half floats and floats told apart, packed formats below. */
    const texel = (format: number) => ({ 0x8229: 1, 0x822b: 2, 0x8d62: 2, 0x8056: 2, 0x8057: 2, 0x1903: 1, 0x1907: 3, 0x8051: 3, 0x881a: 8, 0x8814: 16, 0x81a5: 2 } as Record<number, number>)[format] ?? 4;
    /** Packed: bytes of a block of 4 by 4. ETC2 and DXT1 without alpha 8, the rest 16. */
    const block = (format: number) => ([0x9274, 0x9275, 0x9276, 0x9277, 0x83f0, 0x83f1].includes(format) ? 8 : 16);
    after('activeTexture', ([unit]) => { held.unit = unit; });
    after('bindTexture', ([target, it]) => { held.units.set(`${held.unit} ${target}`, it); });
    after('createTexture', (_, it) => { held.textures.set(it, new Map()); });
    after('deleteTexture', ([it]) => { held.textures.delete(it); });
    const packed = (format: number) => (format >= 0x9270 && format <= 0x9279) || (format >= 0x83f0 && format <= 0x83f3) || (format >= 0x93b0 && format <= 0x93dd) || (format >= 0x8e8c && format <= 0x8e8f);
    const storage = (levels: number, format: number, w: number, h: number) => {
      let bytes = 0;
      for (let i = 0; i < levels; i++) {
        const wide = Math.max(1, w >> i), high = Math.max(1, h >> i);
        bytes += packed(format) ? Math.ceil(wide / 4) * Math.ceil(high / 4) * block(format) : wide * high * texel(format);
      }
      return bytes;
    };
    after('texStorage2D', ([target, levels, format, w, h]) => { put(target, 'all', storage(levels, format, w, h) * (target === 0x8513 ? 6 : 1)); });
    after('texStorage3D', ([target, levels, format, w, h, deep]) => { put(target, 'all', storage(levels, format, w, h) * deep); });
    after('texImage2D', (given) => {
      const [target, level, format] = given, image = given.at(-1);
      const [w, h] = given.length >= 9 ? [given[3], given[4]] : [image?.width ?? 0, image?.height ?? 0];
      put(target, `${level} ${target}`, w * h * texel(format));
    });
    after('texImage3D', ([target, level, format, w, h, deep]) => { put(target, `${level} ${target}`, w * h * deep * texel(format)); });
    after('compressedTexImage2D', ([target, level, , , , , data]) => { put(target, `${level} ${target}`, typeof data === 'number' ? data : data?.byteLength ?? 0); });
    // Called each time a picture is painted anew: the smaller levels are the same ones, and of storage they are counted already.
    after('generateMipmap', ([target]) => {
      const parts = [...held.textures.get(texture(target) ?? gl) ?? []];
      if (parts.some(([part]) => part === 'all')) return;
      put(target, 'smaller', sum(parts.filter(([part]) => part.startsWith('0 ')).map(([, bytes]) => bytes)) / 3);
    });
    after('bindBuffer', ([target, it]) => { held.bound.set(target, it); });
    after('createBuffer', (_, it) => { held.buffers.set(it, 0); });
    after('deleteBuffer', ([it]) => { held.buffers.delete(it); });
    after('bufferData', ([target, data]) => { const it = held.bound.get(target); if (it) held.buffers.set(it, typeof data === 'number' ? data : data?.byteLength ?? 0); });
    after('createProgram', (_, it) => { held.programs.add(it); });
    after('deleteProgram', ([it]) => { held.programs.delete(it); });
    return gl;
  } as typeof getContext;
  Object.assign(globalThis, {
    __held: () => {
      const all = [...live.values()];
      return {
        contexts: all.length, textures: sum(all.map((one) => one.textures.size)), textureMB: sum(all.map((one) => sum([...one.textures.values()].map((parts) => sum(parts.values()))))) / 2 ** 20,
        buffers: sum(all.map((one) => one.buffers.size)), bufferMB: sum(all.map((one) => sum(one.buffers.values()))) / 2 ** 20, programs: sum(all.map((one) => one.programs.size)),
      };
    },
  });
}
