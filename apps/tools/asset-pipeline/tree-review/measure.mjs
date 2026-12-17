// From the repository root. Render only the offline review data, never the live asset directory.
import { readFileSync, writeFileSync } from 'node:fs';
import { launch } from '../../../web/e2e/game.ts';

const browser = await launch();
try {
  for (const key of ['O2','P1','O1','P3']) {
    const path = '../data/trees/review/' + key + '/';
    const read = file => readFileSync(path + file, 'base64');
    const model = JSON.parse(readFileSync(path+'model.json', 'utf8'));
    const files = { bark: read('bark.png'), spray: read('spray.png') };
    for (const name in model.stats) {
      if (name.startsWith('cards')) continue;
      files[name] = [read(name+'.vertices'), read(name+'.indices')];
    }
    const page = await browser.newPage();
    const { images, report } = await page.evaluate(measure, { files, model });
    for (const [name, data] of Object.entries(images))
      writeFileSync(path+name+'.png', Buffer.from(data.split(',')[1], 'base64'));
    console.log(key, report);
    writeFileSync(path+'results.json', JSON.stringify(report,null,2));
    await page.close();
  }
} finally {
  await browser.close();
}

async function measure({ files, model }) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {antialias:false, premultipliedAlpha:false, preserveDrawingBuffer:true});
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const report = { trees:64, draws:2, textureBytes:2796200, gpu: gl.getParameter(info.UNMASKED_RENDERER_WEBGL), rows: [] };
  const images = {};
  const program = gl.createProgram();
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n'+source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER, `
    layout(location=0) in vec3 position;
    layout(location=1) in vec2 uv;
    uniform mat3 camera;
    uniform float radius, grid;
    out vec2 st;
    out float light;
    out vec3 view;
    void main() {
      vec3 p = position - vec3(0.,0.,.5);
      st = uv;
      light = clamp(.48 + p.z*.6 + length(p.xy)*.85,.35,1.15);
      view = p * camera;
      float i = float(gl_InstanceID);
      vec2 cell = vec2(mod(i,grid),floor(i/grid));
      gl_Position = vec4((view.xy/radius + 2.*cell+1.)/grid-1.,-view.z/2.,1.);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    in vec2 st;
    in float light;
    in vec3 view;
    uniform sampler2D tex;
    uniform int mode, leaf;
    out vec4 colour;
    void main() {
      vec4 t = texture(tex,st);
      if (mode == 3) { colour = vec4(1./255.); return; }
      if (t.a < .35) discard;
      vec3 n = normalize(cross(dFdx(view),dFdy(view)));
      colour = vec4(t.rgb*light,1.);
      if (mode == 1) colour.rgb = vec3(float(leaf));
      if (mode == 2) colour.rgb = vec3(n.xy*.5+.5,float(leaf));
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = name => gl.getUniformLocation(program,name);
  const mode = loc('mode'), leaf = loc('leaf'), camera = loc('camera'), grid = loc('grid');
  gl.uniform1f(loc('radius'),model.radius);
  gl.enable(gl.DEPTH_TEST);
  const textures = [];
  for (const name of ['bark','spray']) {
    const img = new Image();
    img.src = 'data:image/png;base64,'+files[name];
    await img.decode();
    if (img.width !== 512 || img.height !== 512) throw Error('Unexpected review texture size');
    const texture = gl.createTexture();
    textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (name === 'spray') for (const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
  }
  const meshes = {};
  for (const [name,pair] of Object.entries(files)) {
    if (!Array.isArray(pair)) continue;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const [vertices,indices] = pair.map(s=>Uint8Array.from(atob(s), c=>c.charCodeAt(0)));
    for (const [target,data] of [[gl.ARRAY_BUFFER,vertices],[gl.ELEMENT_ARRAY_BUFFER,indices]]) {
      gl.bindBuffer(target,gl.createBuffer());
      gl.bufferData(target,data,gl.STATIC_DRAW);
    }
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);
    gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);
    meshes[name] = {vao, count:indices.length/4, bytes:vertices.length+indices.length};
  }
  function draw(name, instances, index) {
    gl.uniform1i(leaf,index);
    gl.bindTexture(gl.TEXTURE_2D,textures[index]);
    gl.bindVertexArray(meshes[name].vao);
    gl.drawElementsInstanced(gl.TRIANGLES,meshes[name].count,gl.UNSIGNED_INT,0,instances);
  }
  function size(w,h) {
    canvas.width=w; canvas.height=h;
    gl.viewport(0,0,w,h);
  }
  function look([x,y,z]) {
    const h = Math.hypot(x,y);
    gl.uniformMatrix3fv(camera,false,h ? [-y/h,x/h,0,-x*z/h,-y*z/h,h,x,y,z] : [1,0,0,0,1,0,0,0,1]);
  }
  let level=0, shape='rect';
  function tree(n=1) {
    draw('wood'+level,n,0);
    draw(shape+level,n,1);
  }
  function clear() { gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT); }
  gl.uniform1f(grid,1);
  function atlas(name, directions, cols, cell, pass) {
    size(cols*cell, directions.length/cols*cell);
    clear();
    gl.uniform1i(mode,pass);
    directions.forEach((dir,i)=>{
      gl.viewport(i%cols*cell,Math.floor(i/cols)*cell,cell,cell);
      look(dir);
      tree();
    });
    images[name]=canvas.toDataURL();
  }
  atlas('billboards',model.sides,model.sides.length,model.view,0);
  atlas('billboard-mask',model.sides,model.sides.length,model.view,1);
  atlas('impostor',model.directions,model.grid,model.cell,0);
  atlas('impostor-normal',model.directions,model.grid,model.cell,2);
  const views = [0,40,90].map(a=>a*Math.PI/180).map(a=>[.6*Math.cos(a),-.8*Math.cos(a),Math.sin(a)]);
  for (level of [0,1]) for (shape of ['rect','fit','fold']) atlas(shape+level,views,3,384,0);
  size(1280,1280);
  const counter = new Uint8Array(1280*1280*4);
  const sync = () => gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,counter);
  gl.uniform1f(grid,8);
  const rows = [];
  for (level of [0,1]) for (shape of ['rect','fit','fold']) {
    look(views[1]);
    gl.uniform1i(mode,3);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE);
    clear();
    draw(shape+level,64,1);
    gl.readPixels(0,0,1280,1280,gl.RGBA,gl.UNSIGNED_BYTE,counter);
    let fragments=0, area=0;
    for(let i=0;i<counter.length;i+=4) {
      fragments+=counter[i];
      if(counter[i]) area++;
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1i(mode,0);
    const wood=meshes['wood'+level], leaves=meshes[shape+level];
    if (!area) throw Error('Empty foliage pass');
    rows.push({shape,level, triangles:(wood.count+leaves.count)/3, bytes:wood.bytes+leaves.bytes,
      layers: +(fragments/area).toFixed(2), fragments, times:[], submit:[]});
  }
  // Rotate order to distribute warmup and clock changes. Read back once per batch.
  for (let round=0;round<6;round++) for (let i=0;i<rows.length;i++) {
    const row=rows[(i+round)%rows.length];
    ({shape,level}=row);
    clear(); tree(64); sync();
    const start=performance.now();
    for(let frame=0;frame<24;frame++) {
      look(views[frame%3]);
      clear();
      tree(64);
    }
    const sent=performance.now();
    sync();
    if(round) {
      row.times.push((performance.now()-start)/24);
      row.submit.push((sent-start)/24);
    }
  }
  // Also measure browser-paced frames. The throughput run above deliberately
  // excludes presentation, whereas this pass includes scheduling and vsync.
  document.body.append(canvas);
  const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
  for (const row of rows) {
    ({shape,level}=row);
    for (let i=0;i<4;i++) { await frame(); clear(); tree(64); }
    const start = await frame();
    for (let i=0;i<30;i++) {
      look(views[i%3]);
      clear();
      tree(64);
      await frame();
    }
    row.pacedFps = Math.round(30000/(performance.now()-start));
  }
  if(gl.isContextLost() || gl.getError()) throw Error('WebGL failure');
  const median = values => values.sort((a,b)=>a-b)[2];
  for (const {times,submit,...row} of rows)
    report.rows.push({...row, batchFps:Math.round(1000/median(times)), submitMs:+median(submit).toFixed(3), ms:times});
  return { images, report };
}
