/// <reference lib="dom" />
// The pictures of a tree set (treeSet.ts), drawn in a browser page: `bake` runs there, so it uses nothing from outside itself.

/** A mesh to draw, in the game's axes. vertices: x y z, normal, u v, colour, for each corner; both packed in base64. */
export interface BakeMesh { vertices: string; indices: string; picture: number; leaf: boolean }
/** A kind as it stands. */
export interface BakeKind { meshes: BakeMesh[]; roof: Roof }
/** m of a tree 1 m tall: how high the picture from above is drawn, in its middle and at its edge; how high the crown's middle is, and half the crown's height. */
export interface Roof { middle: number; edge: number; centre: number; half: number }
export interface BakeOptions {
  kinds: BakeKind[];
  /** The meshes' pictures, base64. */
  pictures: string[];
  /** Pixels of a billboard view and of an impostor view; views round a tree, and a side of the impostor's square of them. */
  view: number; cell: number; sides: number; grid: number;
  /** Columns and rows of kinds in the impostor pictures. */
  impostorCols: number; impostorRows: number;
  /** Half of what a billboard view shows, and an impostor's, m. */
  frame: number; radius: number;
}
export interface Picture { width: number; height: number; data: string }
type Crop = [number, number, number, number];
export interface Baked {
  images: Record<'billboards' | 'impostor' | 'impostor-normal', Picture>;
  crops: { billboards: Crop[][]; impostor: Crop[]; sprigs: [] };
  tops: ({ crop: Crop } & Roof)[];
  /** Per kind: how bright its leaves are in the billboards, 0 to 1, and how much of a billboard view it covers. */
  leaves: number[]; covered: number[];
}

export async function bake({ kinds, pictures, view: VIEW, cell: CELL, sides: SIDES, grid: GRID, impostorCols, impostorRows, frame: FRAME, radius }: BakeOptions): Promise<Baked> {
  const OVER = 4; // drawn so many times larger, then averaged
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.max(VIEW, CELL) * OVER;
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true })!;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, `
    layout(location=0) in vec3 position; layout(location=1) in vec3 normal; layout(location=2) in vec2 uv; layout(location=3) in vec3 colour;
    uniform mat3 camera; uniform float frame;
    out vec2 st; out vec3 seen; out vec3 across; out vec3 paint;
    void main() {
      st = uv; paint = colour;
      seen = (position - vec3(0., .5, 0.)) * camera; // to its right, up, towards it
      across = normal * camera;
      gl_Position = vec4(seen.xy / frame, -seen.z / 4., 1.);
    }`], [gl.FRAGMENT_SHADER, `
    in vec2 st; in vec3 seen; in vec3 across; in vec3 paint;
    uniform sampler2D tex; uniform bool leaf, normals;
    out vec4 colour;
    void main() {
      vec4 t = texture(tex, st);
      if (t.a < .5) discard;
      vec3 lit = min(t.rgb * paint, 1.);
      if (normals) {
        vec3 n = normalize(across);
        if (leaf) n = normalize(n * 1.6 + normalize(cross(dFdx(seen), dFdy(seen)))); // the cards show a little
        colour = vec4(n.xy * .5 + .5, leaf ? lit.r : 0., 1.); // leaves are grey
      } else colour = vec4(lit, 1.);
    }`]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, `#version 300 es\nprecision highp float;${source}`);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.enable(gl.DEPTH_TEST);

  const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const textures: WebGLTexture[] = [];
  for (const picture of pictures) {
    const img = new Image();
    img.src = `data:image;base64,${picture}`;
    await img.decode();
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    textures.push(texture);
  }
  const drawn = kinds.map(({ meshes }) => meshes.map(({ vertices, indices, picture, leaf }) => {
    const vao = gl.createVertexArray(), index = bytes(indices);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, bytes(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    for (const [slot, size, from] of [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 3, 32]]) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 44, from);
    }
    return { vao, count: index.length / 4, texture: textures[picture], leaf };
  }));

  /** One view of a kind from [x, y, z], size pixels square, rows from the bottom: averaged down. */
  function view(k: number, [x, y, z]: number[], frame: number, size: number, normals: boolean) {
    const big = size * OVER, h = Math.hypot(x, z);
    gl.viewport(0, 0, big, big);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(at('camera'), false, h ? [-z / h, 0, x / h, -x * y / h, h, -z * y / h, x, y, z] : [-1, 0, 0, 0, 0, -1, 0, 1, 0]);
    gl.uniform1f(at('frame'), frame);
    gl.uniform1i(at('normals'), normals ? 1 : 0);
    for (const { vao, count, texture, leaf } of drawn[k]) {
      gl.uniform1i(at('leaf'), leaf ? 1 : 0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    }
    const px = new Uint8Array(big * big * 4), out = new Float32Array(size * size * 4);
    gl.readPixels(0, 0, big, big, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const sum = [0, 0, 0, 0];
      for (let b = 0; b < OVER; b++) for (let a = 0; a < OVER; a++) {
        const p = 4 * ((j * OVER + b) * big + i * OVER + a);
        if (px[p + 3]) { for (let c = 0; c < 3; c++) sum[c] += px[p + c]; sum[3]++; }
      }
      const o = 4 * (j * size + i);
      if (sum[3]) for (let c = 0; c < 3; c++) out[o + c] = sum[c] / sum[3];
      out[o + 3] = (sum[3] / OVER ** 2) * 255;
    }
    return out;
  }
  /** Colour into the empty pixels beside the covered ones, so filtering there takes in no black. */
  function spread(px: Float32Array, size: number) {
    let known = Uint8Array.from({ length: size * size }, (_, i) => px[4 * i + 3] > 0 ? 1 : 0);
    for (let step = 0; step < 6; step++) {
      const next = known.slice();
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const o = j * size + i;
        if (known[o]) continue;
        const near = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < size && b < size && known[b * size + a]);
        if (!near.length) continue;
        for (let c = 0; c < 3; c++) px[4 * o + c] = near.reduce((sum, [a, b]) => sum + px[4 * (b * size + a) + c], 0) / near.length;
        next[o] = 1;
      }
      known = next;
    }
    return px;
  }
  const crop = (views: Float32Array[], size: number, margin: number): Crop => {
    let l = size, b = size, r = 0, t = 0;
    for (const px of views) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (px[4 * (j * size + i) + 3] < 77) continue;
      l = Math.min(l, i); b = Math.min(b, j); r = Math.max(r, i + 1); t = Math.max(t, j + 1);
    }
    return [Math.max(0, l - margin), Math.max(0, b - margin), Math.min(size, r + margin), Math.min(size, t + margin)].map((v) => +(v / size).toFixed(4)) as Crop;
  };
  /** Views in a picture ([column, row from the bottom, pixels]), its rows top to bottom. */
  function picture(cols: number, rows: number, size: number, views: [number, number, Float32Array][]): Picture {
    const width = cols * size, height = rows * size, out = new Uint8Array(width * height * 4);
    for (const [col, row, px] of views) {
      for (let j = 0; j < size; j++) {
        out.set(Uint8Array.from(px.subarray(4 * j * size, 4 * (j + 1) * size), Math.round), 4 * ((height - 1 - row * size - j) * width + col * size));
      }
    }
    let text = '';
    for (let i = 0; i < out.length; i += 32768) text += String.fromCharCode(...out.subarray(i, i + 32768));
    return { width, height, data: btoa(text) };
  }

  const billboards: [number, number, Float32Array][] = [], impostor: typeof billboards = [], normal: typeof billboards = [];
  const crops: Baked['crops'] = { billboards: [], impostor: [], sprigs: [] }, tops: Baked['tops'] = [], leaves: number[] = [], covered: number[] = [];
  kinds.forEach(({ roof }, k) => {
    const dirs = [...Array.from({ length: SIDES }, (_, i) => [Math.sin((i * Math.PI) / SIDES), 0, Math.cos((i * Math.PI) / SIDES)]), [0, 1, 0]]; // the last from above
    const views = dirs.map((dir) => view(k, dir, FRAME, VIEW, false)), covers = dirs.map((dir) => view(k, dir, FRAME, VIEW, true));
    crops.billboards.push(views.slice(0, SIDES).map((v) => crop([v], VIEW, 3)));
    tops.push({ crop: crop([views[SIDES]], VIEW, 3), ...roof });
    let bright = 0, many = 0, cover = 0;
    views.slice(0, SIDES).forEach((v, i) => {
      for (let p = 0; p < v.length; p += 4) {
        cover += v[p + 3] / 255;
        if (v[p + 3] > 127 && covers[i][p + 2] > v[p] / 2) { bright += v[p]; many++; } // mostly leaves
      }
    });
    leaves.push(many ? bright / many / 255 : 0);
    covered.push(cover / SIDES / VIEW ** 2);
    views.forEach((v, i) => billboards.push([i, 2 * k, spread(v, VIEW)]));
    covers.forEach((v, i) => {
      for (let p = 0; p < v.length; p += 4) v[p] = v[p + 1] = v[p + 2];
      billboards.push([i, 2 * k + 1, spread(v, VIEW)]);
    });
    const far: Float32Array[] = [];
    const kc = k % impostorCols, kr = Math.floor(k / impostorCols);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = (i / (GRID - 1)) * 2 - 1, b = (j / (GRID - 1)) * 2 - 1, x = (a + b) / 2, z = (a - b) / 2, y = 1 - Math.abs(x) - Math.abs(z);
      const dir = [x, y, z].map((v) => v / Math.hypot(x, y, z)), colour = view(k, dir, radius, CELL, false);
      far.push(colour);
      impostor.push([kc * GRID + i, kr * GRID + j, spread(colour, CELL)]);
      normal.push([kc * GRID + i, kr * GRID + j, spread(view(k, dir, radius, CELL, true), CELL)]);
    }
    crops.impostor.push(crop(far, CELL, 2));
  });
  return {
    images: {
      billboards: picture(SIDES + 1, 2 * kinds.length, VIEW, billboards),
      impostor: picture(GRID * impostorCols, GRID * impostorRows, CELL, impostor),
      'impostor-normal': picture(GRID * impostorCols, GRID * impostorRows, CELL, normal),
    },
    crops, tops, leaves, covered,
  };
}
