// Bakes the Blender trees into a whole set of the game's tree pictures: billboards.png,
// impostor.png, impostor-normal.png and trees.json, as models/trees.py writes them. From the
// repo root, after derive.py (README.md):
//   pnpm exec node apps/tools/asset-pipeline/tree-review/bakeSet.mjs
// reads ../data/trees/review, writes ../data/trees/blender. To see it in the game (pnpm dev):
// ?tree_set=blender, or "Trees" in the 3D preview. Of the review trees it takes the shapes and
// the pines' needles (painted by generate.py); bark and oak leaves are the game's own CC0 photos
// (models/textures), not the add-on's pictures, whose licence does not let the game use them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { launch } from '../../../web/e2e/game.ts';
import { addOutlines } from '../models/treeOutlines.ts';

const data = resolve(process.env.F_LIGHT_DATA ?? '../data', 'trees');
// Per kind of the game: the tree it is made of, how wide and tall of it, its turn (degrees),
// and how far it is sunk in the ground (the bush: a crown without its trunk).
const KINDS = {
  round: { tree: 'O1', wide: 1, tall: 1, turn: 0, sink: 0 },
  tall: { tree: 'P3', wide: 1, tall: 1, turn: 0, sink: 0 },
  spread: { tree: 'O1', wide: 1.1, tall: 0.8, turn: 70, sink: 0 },
  spruce: { tree: 'P1', wide: 1, tall: 1, turn: 0, sink: 0 },
  bush: { tree: 'O1', wide: 0.95, tall: 0.75, turn: 200, sink: 0.2 },
};
/** Pixels a billboard view and an impostor view. Drawn 4 times as large, then averaged. */
const VIEW = Number(process.env.VIEW ?? 256), CELL = Number(process.env.CELL ?? 96), SIDES = 6, GRID = 8;

const read = (tree, file) => readFileSync(join(data, 'review', tree, file), 'base64');
const photo = (name) => readFileSync(new URL(`../models/textures/${name}.jpg`, import.meta.url), 'base64');
const photos = { bark: photo('Bark012_Color'), leaves: photo('LeafSet016_Color'), cover: photo('LeafSet016_Opacity') };
const trees = Object.fromEntries([...new Set(Object.values(KINDS).map((k) => k.tree))].map((tree) => [tree, {
  needles: tree.startsWith('P') && read(tree, 'spray.png'),
  parts: ['wood0', 'rect0'].map((part) => [read(tree, `${part}.vertices`), read(tree, `${part}.indices`)]),
}]));
const browser = await launch();
try {
  const page = await browser.newPage();
  const { images, info } = await page.evaluate(bake, { trees, photos, kinds: KINDS, VIEW, CELL, SIDES, GRID });
  const out = join(data, 'blender');
  mkdirSync(out, { recursive: true });
  for (const [name, image] of Object.entries(images)) writeFileSync(join(out, `${name}.png`), png(image));
  writeFileSync(join(out, 'trees.json'), JSON.stringify(info, null, 1));
  await addOutlines(out);
  console.log(`Wrote ${out}`, info.radius);
} finally {
  await browser.close();
}

/** A PNG file. Not the browser's: its canvas forgets the colour of see-through pixels, and edges would darken. */
function png({ width, height, data }) {
  const pixels = Buffer.from(data, 'base64'), rows = Buffer.alloc(height * (4 * width + 1));
  for (let y = 0; y < height; y++) {
    const to = y * (4 * width + 1), from = 4 * y * width;
    rows[to] = 1; // each byte less the one of the pixel before: packs better
    for (let i = 0; i < 4 * width; i++) rows[to + 1 + i] = pixels[from + i] - (i < 4 ? 0 : pixels[from + i - 4]);
  }
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]); // 8 bits, RGBA
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** In the page. Blender's axes: z up; the game's x, y, z are its -x, z, -y (tree_views.py). */
async function bake({ trees, photos, kinds, VIEW, CELL, SIDES, GRID }) {
  const OVER = 4, names = Object.keys(kinds), FRAME = 0.6; // half of what a billboard view covers, for a tree 1 m tall
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.max(VIEW, CELL) * OVER;
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, `
    layout(location=0) in vec3 position; layout(location=1) in vec2 uv;
    uniform mat3 camera; uniform vec4 shape; uniform float frame;
    out vec2 st; out vec3 at; out vec3 seen;
    void main() {
      float c = cos(shape.z), s = sin(shape.z);
      vec3 p = vec3(mat2(c, s, -s, c) * position.xy * shape.x, (position.z - shape.w) * shape.y);
      at = p; st = uv;
      seen = (p - vec3(0., 0., .5)) * camera;
      gl_Position = vec4(seen.xy / frame, -seen.z / 2., 1.);
    }`], [gl.FRAGMENT_SHADER, `
    in vec2 st; in vec3 at; in vec3 seen;
    uniform sampler2D tex; uniform bool leaf, normals; uniform vec4 crown; uniform mat3 camera; uniform float mean;
    out vec4 colour;
    void main() {
      vec4 t = texture(tex, st);
      if (t.a < .35 || at.z < 0.) discard;
      // Out of the crown's middle: near its outside open to the sky, deep inside and below in shade.
      vec3 out3 = (at - vec3(0., 0., crown.x)) / vec3(crown.y, crown.y, crown.z);
      float open = clamp(.48 + .42 * length(out3) + .12 * out3.z, .4, 1.);
      if (normals) {
        vec3 card = normalize(cross(dFdx(seen), dFdy(seen)));
        vec3 n = normalize(normalize(out3) * camera * 1.6 + card);
        colour = vec4(n.xy * .5 + .5, float(leaf), 1.);
      } else if (leaf) {
        float v = dot(t.rgb, vec3(.3, .6, .1)) / mean;
        colour = vec4(vec3(clamp(open * (.35 + .65 * v), 0., 1.)), 1.); // grey: the game tints it by species and season
      } else colour = vec4(t.rgb * mix(1., .35, smoothstep(-.06, .04, at.z - crown.x + crown.z)), 1.);
    }`]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, `#version 300 es\nprecision highp float;${source}`);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name) => gl.getUniformLocation(program, name);
  gl.enable(gl.DEPTH_TEST);

  const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  async function image(file) {
    const img = new Image();
    img.src = `data:image;base64,${file}`;
    await img.decode();
    return img;
  }
  /** A spray of oak leaves: shoots fanning up from the foot, a leaf at each side and one at the tip. */
  async function oakSpray() {
    const [colour, cover] = [await image(photos.leaves), await image(photos.cover)];
    const sheet = new OffscreenCanvas(colour.width, colour.height), s = sheet.getContext('2d');
    s.drawImage(cover, 0, 0);
    const alpha = s.getImageData(0, 0, sheet.width, sheet.height);
    s.drawImage(colour, 0, 0);
    const px = s.getImageData(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = alpha.data[i];
    s.putImageData(px, 0, 0);
    const size = 512, out = new OffscreenCanvas(size, size), c = out.getContext('2d');
    const w = sheet.width / 3, h = sheet.height / 2;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same spray every time
    for (const turn of [-70, 68, -44, 42, -20, 22, 0]) {
      const length = 300 + 130 * random();
      const leaf = (along, to) => {
        const a = (turn * Math.PI) / 180, long = 74 + 26 * random(), n = Math.floor(6 * random());
        c.save();
        c.translate(size / 2 + Math.sin(a) * along, size - 12 - Math.cos(a) * along);
        c.rotate(a + to);
        c.filter = `brightness(${0.55 + 0.75 * random()})`;
        c.drawImage(sheet, (n % 3) * w, Math.floor(n / 3) * h, w, h, (-long * w) / h / 2, -long, (long * w) / h, long);
        c.restore();
      };
      for (let along = 50; along < length - 60; along += 30) for (const side of [-1, 1]) leaf(along, side * (0.7 + 0.4 * random()));
      leaf(length - 70, 0);
    }
    return out;
  }
  async function texture(img) {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    const px = c.getImageData(0, 0, img.width, img.height).data;
    let sum = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { sum += 0.3 * px[i] + 0.6 * px[i + 1] + 0.1 * px[i + 2]; n++; }
    return { texture: gl.getParameter(gl.TEXTURE_BINDING_2D), mean: sum / n / 255 };
  }
  const models = {}, bark = await texture(await image(photos.bark)), oak = await texture(await oakSpray());
  for (const [name, { needles, parts }] of Object.entries(trees)) {
    const textures = [bark, needles ? await texture(await image(needles)) : oak];
    models[name] = parts.map(([v, i], part) => {
      const vao = gl.createVertexArray(), vertices = new Float32Array(bytes(v).buffer), indices = bytes(i);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      for (const [slot, size, from] of [[0, 3, 0], [1, 2, 12]]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 20, from);
      }
      return { vao, vertices, count: indices.length / 4, ...textures[part] };
    });
  }

  // Each kind as it stands: its crown, and no wider than a billboard view shows.
  const shapes = names.map((name) => {
    const { tree, wide, tall, turn, sink } = kinds[name], leaves = models[tree][1].vertices;
    let out = 0, low = Infinity, high = -Infinity;
    for (let i = 0; i < leaves.length; i += 5) {
      out = Math.max(out, Math.hypot(leaves[i], leaves[i + 1]));
      const z = (leaves[i + 2] - sink) * tall;
      if (z > 0) { low = Math.min(low, z); high = Math.max(high, z); }
    }
    const across = Math.min(wide, (FRAME * 0.97) / out), r = out * across;
    return { tree, shape: [across, tall, (turn * Math.PI) / 180, sink], crown: [(low + high) / 2, r, (high - low) / 2, 0],
      radius: Math.hypot(r, Math.max(0.5, high - 0.5)) * 0.97 };
  });
  const radius = Math.max(...shapes.map((s) => s.radius));

  /** One view of a kind, size pixels square: averaged down, its colour spread a little past its edges. */
  function view(k, [x, y, z], frame, size, normals) {
    const { tree, shape, crown } = shapes[k], big = size * OVER, h = Math.hypot(x, y);
    gl.viewport(0, 0, big, big);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(at('camera'), false, h ? [-y / h, x / h, 0, -x * z / h, -y * z / h, h, x, y, z] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    gl.uniform4fv(at('shape'), shape);
    gl.uniform4fv(at('crown'), crown);
    gl.uniform1f(at('frame'), frame);
    gl.uniform1i(at('normals'), normals ? 1 : 0);
    const px = new Uint8Array(big * big * 4);
    const draw = (parts) => parts.forEach((part) => {
      const m = models[tree][part];
      gl.uniform1i(at('leaf'), part);
      gl.uniform1f(at('mean'), m.mean);
      gl.bindTexture(gl.TEXTURE_2D, m.texture);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
    });
    draw([0, 1]);
    gl.readPixels(0, 0, big, big, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = new Float32Array(size * size * 4);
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
  function spread(px, size) {
    let known = Uint8Array.from({ length: size * size }, (_, i) => px[4 * i + 3] > 0);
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
  const crop = (views, size, margin) => {
    let [l, b, r, t] = [size, size, 0, 0];
    for (const px of views) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (px[4 * (j * size + i) + 3] < 77) continue;
      l = Math.min(l, i); b = Math.min(b, j); r = Math.max(r, i + 1); t = Math.max(t, j + 1);
    }
    return [Math.max(0, l - margin), Math.max(0, b - margin), Math.min(size, r + margin), Math.min(size, t + margin)].map((v) => +(v / size).toFixed(4));
  };
  /** Views in a picture ([column, row from the bottom, pixels]), its rows top to bottom. */
  function picture(cols, rows, size, views) {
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

  const billboards = [], impostor = [], normal = [], crops = { billboards: [], impostor: [], sprigs: [] }, tops = [];
  names.forEach((_, k) => {
    const sides = Array.from({ length: SIDES }, (_v, i) => [-Math.sin((i * Math.PI) / SIDES), -Math.cos((i * Math.PI) / SIDES), 0]);
    const views = [...sides, [0, 0, 1]].map((dir) => view(k, dir, FRAME, VIEW, false)); // the last from above
    crops.billboards.push(views.slice(0, SIDES).map((v) => crop([v], VIEW, 3)));
    const [middle, , half] = shapes[k].crown;
    tops.push({ crop: crop([views[SIDES]], VIEW, 3), middle: +(middle + half * 0.6).toFixed(3), edge: +(middle + half * 0.05).toFixed(3) });
    views.forEach((v, i) => billboards.push([i, 2 * k, spread(v, VIEW)]));
    [...sides, [0, 0, 1]].forEach((dir, i) => {
      const leaves = view(k, dir, FRAME, VIEW, true);
      for (let p = 0; p < leaves.length; p += 4) leaves[p] = leaves[p + 1] = leaves[p + 2];
      billboards.push([i, 2 * k + 1, spread(leaves, VIEW)]);
    });
    const far = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = (i / (GRID - 1)) * 2 - 1, b = (j / (GRID - 1)) * 2 - 1, px = (a + b) / 2, pz = (a - b) / 2, py = 1 - Math.abs(px) - Math.abs(pz);
      const l = Math.hypot(px, py, pz), dir = [-px / l, -pz / l, py / l];
      const colour = view(k, dir, radius, CELL, false);
      far.push(colour);
      impostor.push([k * GRID + i, j, spread(colour, CELL)]);
      normal.push([k * GRID + i, j, spread(view(k, dir, radius, CELL, true), CELL)]);
    }
    crops.impostor.push(crop(far, CELL, 2));
  });
  return {
    images: {
      billboards: picture(SIDES + 1, 2 * names.length, VIEW, billboards),
      impostor: picture(GRID * names.length, GRID, CELL, impostor),
      'impostor-normal': picture(GRID * names.length, GRID, CELL, normal),
    },
    info: { kinds: names, sides: SIDES, grid: GRID, centre: [0, 0.5, 0], radius, crops, tops },
  };
}
