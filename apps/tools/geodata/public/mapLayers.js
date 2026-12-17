// What the map shows of a place: its built scenery, the next build, taxiways and the flying area,
// and the "Map layers" box that names and switches each. A classic script loaded before the one in
// index.html; it uses that script's S, map, $, esc and api, so nothing here runs on load.
// Coordinates: metres east (x) and north (z) of the place's origin, as in place.json.

const COLOURS={far:'#1d4ed8',near:'#7c3aed',pilot:'#db2777',zone:'#0891b2',terrain:'#1a7f37',area:'#e11d48',next:'#ea580c'};
const TREE_COLOURS={'broadleaf':'#7fbf3f','conifer':'#14532d','swamp broadleaf':'#a3a635','swamp conifer':'#3f6212','scrub broadleaf':'#c2a25a','scrub conifer':'#8a6d3b'}; // by species (core treeFile.ts TREE_SPECIES)
const BUILDING_COLOURS={hangar:'#0ea5e9',house:'#f59e0b',building:'#a855f7'};
const km=m=>`${(m/1000).toFixed(m%1000?1:0)} km`;
const metres=m=>`${Math.round(m).toLocaleString()} m`;
const ML={groups:{},keys:{},data:{},aeroways:{},renderer:null,scenery:null};

/** [lat, lon] of x, z: the reverse of core's geoToLocal. */
function toLatLon(o,x,z){
  const phi=o.lat*Math.PI/180;
  const perLat=111132.92-559.82*Math.cos(2*phi)+1.175*Math.cos(4*phi), perLon=111412.84*Math.cos(phi)-93.5*Math.cos(3*phi);
  return [o.lat+z/perLat,o.lon+x/perLon];
}
/** [x, z] of a Leaflet latLng. */
function toLocal(o,ll){
  const [lat1,lon1]=toLatLon(o,1,1);
  return [(ll.lng-o.lon)/(lon1-o.lon),(ll.lat-o.lat)/(lat1-o.lat)];
}
const squareBounds=(o,x,z,half)=>[toLatLon(o,x-half,z-half),toLatLon(o,x+half,z+half)];

/** Trees and water: too many for Leaflet's own shapes, so drawn straight onto one canvas. */
function sceneryLayer(){
  const Layer=L.Layer.extend({
    onAdd(m){
      this._canvas=L.DomUtil.create('canvas','leaflet-zoom-hide',m.getPane('dots'));
      m.on('moveend zoomend resize',this.draw,this); this.draw();
    },
    onRemove(m){m.off('moveend zoomend resize',this.draw,this);this._canvas.remove()},
    set(scene){
      const was=this._scene;
      if(was===scene||(was&&scene&&was.trees===scene.trees&&was.water===scene.water&&was.origin===scene.origin))return;
      this._scene=scene; this.draw();
    },
    draw(){
      const s=this._scene, size=map.getSize(), c=this._canvas;
      L.DomUtil.setPosition(c,map.containerPointToLayerPoint([0,0]));
      c.width=size.x; c.height=size.y;
      if(!s)return;
      // A place is small: its frame is a plain scale on the screen.
      const at=(x,z)=>map.latLngToContainerPoint(toLatLon(s.origin,x,z));
      const p0=at(0,0), sx=(at(5000,0).x-p0.x)/5000, sz=(at(0,5000).y-p0.y)/5000, g=c.getContext('2d');
      if(s.water){
        const {cell,reach,rows}=s.water;
        g.fillStyle='rgba(14,116,214,.45)';
        rows.forEach((runs,j)=>{
          const top=Math.round(p0.y+(-reach+(j+1)*cell)*sz), bottom=Math.round(p0.y+(-reach+j*cell)*sz);
          if(bottom<0||top>size.y||bottom<=top)return;
          for(let i=0;i<runs.length;i+=2)g.fillRect(p0.x+(-reach+runs[i]*cell)*sx,top,(runs[i+1]-runs[i])*cell*sx,bottom-top);
        });
      }
      if(s.trees){
        const r=Math.max(1.5,5*sx);
        for(const {name,xz} of s.trees.species){
          g.fillStyle=TREE_COLOURS[name]||COLOURS.far;
          for(let i=0;i<xz.length;i+=2){
            const x=p0.x+xz[i]*sx, y=p0.y+xz[i+1]*sz;
            if(x>=-r&&y>=-r&&x<=size.x+r&&y<=size.y+r)g.fillRect(x-r/2,y-r/2,r,r);
          }
        }
      }
    },
  });
  return new Layer();
}

function initMapLayers(){
  for(const [name,z] of [['aerial',250],['dots',370],['scenery',380]])map.createPane(name).style.zIndex=z;
  map.getPane('dots').style.pointerEvents='none';
  ML.renderer=L.canvas({pane:'scenery',padding:.3,tolerance:5});
  for(const g of ['photos','outlines','buildings','taxi','area','next','handles'])ML.groups[g]=L.layerGroup().addTo(map);
  ML.scenery=sceneryLayer().addTo(map);
  map.on('zoomend',sizeTaxiways);
}

const tipHtml=(title,...lines)=>`<div class="tt-title">${esc(title)}</div>`+lines.filter(Boolean).map(l=>`<div class="tt-sub">${esc(l)}</div>`).join('');
const addTip=(layer,html)=>layer.bindTooltip(html,{sticky:true,className:'poi-tt',opacity:.97});
/** An outline that says what it is when the pointer is on its line. */
function outline(group,o,x,z,half,style,html){
  addTip(L.rectangle(squareBounds(o,x,z,half),{renderer:ML.renderer,fill:false,weight:2.5,...style}),html).addTo(group);
}

// ---- what is built, and what the next build would be

const DEFAULT_AREA_HALF=1500; // core PERIMETER.ground
/** The flying area of the built place as the game has it, or null. */
const builtArea=pl=>pl?.spawn?.pilot?(pl.flyingArea||{x:Math.round(pl.spawn.pilot[0]),z:Math.round(pl.spawn.pilot[2]),half_m:DEFAULT_AREA_HALF}):null;
/** The frame, start and pilot the map works in: the built place's, else the plan's. */
const frameOf=d=>({origin:d.place?.origin||d.recommendedBuild?.origin,spawn:d.place?.spawn||d.recommendedBuild?.spawn});
/** The flying area to show and save: as edited, else as built, else the default. S.areaEdit: undefined unchanged, null the default. */
function currentArea(d){
  if(S.areaEdit)return S.areaEdit;
  if(S.areaEdit===null)return builtArea({spawn:frameOf(d).spawn});
  return builtArea(d.place)||d.recommendedBuild?.flyingArea||null;
}
const areaLimits=d=>d.recommendedBuild?.flyingAreaHalf||{min:200,max:2500};
const wholeArea=a=>[a.x,a.z,a.half_m].every(Number.isFinite);
/** Why an area cannot be saved, or ''. The server checks the same (src/place/plan.ts). */
function areaProblem(d,a){
  const lim=areaLimits(d), {spawn}=frameOf(d);
  if(!wholeArea(a))return 'Fill in all three numbers.';
  if(a.half_m<lim.min||a.half_m>lim.max)return `The half side must be ${lim.min} to ${lim.max} m.`;
  for(const [name,p] of [['aircraft start',spawn?.start],['pilot',spawn?.pilot]])
    if(p&&Math.max(Math.abs(p[0]-a.x),Math.abs(p[2]-a.z))>a.half_m)return `The ${name} is outside the flying area.`;
  return '';
}

/** What Build would make with the settings in the panel, as buildPlace.ts decides it. */
function plannedBuild(d){
  const rec=d.recommendedBuild; if(!rec?.spawn)return null;
  const half={pilot:S.buildPilotHalf,near:S.buildNearHalf,far:S.buildFarHalf};
  const rings=S.buildSrc?rec.rings.map(r=>{
    const own=Number(half[r.name]);
    return {...r,half:own>=100?Math.min(8000,Math.round(own)):r.half};
  }).sort((a,b)=>b.half-a.half):[];
  const radius=S.buildDetailRadius===''?undefined:Number(S.buildDetailRadius), zoom=S.buildDetailZoom==='auto'?undefined:Number(S.buildDetailZoom);
  const last=d.place?.detailZones?.[0];
  let zone=rec.detailZone;
  if(radius===0||zoom<=13)zone=null;
  else if(radius!==undefined||zoom!==undefined)zone={...zone,radius_m:Math.round(Math.min(10000,Math.max(500,radius??zone.radius_m))),maxZoom:zoom??zone.maxZoom};
  else if(last&&!S.buildClean)zone=last;
  return {origin:rec.origin,src:S.buildSrc,rings,zone,area:currentArea(d)};
}

/** The differences between the built place and the next build, in words. */
function buildChanges(d){
  const pl=d.place, next=plannedBuild(d), out=[];
  if(!pl||!next)return out;
  const was=pl.imagery?.rings||[], wasSrc=was[0]?.sourceId||'';
  if(wasSrc!==next.src)out.push(`Imagery source: ${wasSrc||'none'} → ${next.src||'none'}`);
  for(const r of next.rings){
    const b=was.find(x=>x.name===r.name);
    if(!b)out.push(`New ${r.name} photo ring: ±${metres(r.half)}`);
    else if(b.half_m!==r.half)out.push(`${r.name} photo ring: ±${metres(b.half_m)} → ±${metres(r.half)}`);
  }
  const zoneText=z=>z?`${metres(z.radius_m)} radius at z${z.maxZoom}`:'none', wasZone=zoneText(pl.detailZones?.[0]), zone=zoneText(next.zone);
  if(wasZone!==zone)out.push(`Streaming zone: ${wasZone} → ${zone}`);
  const a=builtArea(pl), b=next.area;
  if(a&&b&&(a.x!==b.x||a.z!==b.z||a.half_m!==b.half_m))out.push(`Flying area: ±${metres(a.half_m)} → ±${metres(b.half_m)}${a.x!==b.x||a.z!==b.z?', moved':''}`);
  if(pl.needsRebuild)out.push(`Builder: v${pl.builderVersion||'?'} → v${pl.currentBuilderVersion}`);
  return out;
}

// ---- drawing

/** Redraws a group only when what it shows has changed. */
function drawGroup(name,key,draw){
  if((ML.keys[name]||'')===key)return;
  ML.keys[name]=key; ML.groups[name].clearLayers();
  if(key)draw(ML.groups[name]);
}

/** A tree file (core treeFile.ts, 'FLTE') as {count, species: [{name, xz: [x, z, …] in m}]}. */
function readTrees(buffer){
  const v=new DataView(buffer), text=(at,n)=>String.fromCharCode(...new Uint8Array(buffer,at,n));
  if(buffer.byteLength<36||text(0,4)!=='FLTE'||v.getUint16(4,true)!==1)throw new Error('trees.bin is in an old format: build the place again');
  const ox=v.getFloat64(8,true), oz=v.getFloat64(16,true), tiles=v.getUint32(28,true), count=v.getUint32(32,true), species=[];
  let at=36;
  for(let i=v.getUint16(6,true);i>0;i--){const n=v.getUint8(at);species.push({name:text(at+1,n),xz:[]});at+=1+n}
  at=Math.ceil(at/4)*4+tiles*12;
  for(let i=0;i<count;i++,at+=8)species[v.getUint8(at+6)].xz.push(ox+v.getInt16(at,true)/10,oz+v.getInt16(at+2,true)/10);
  return {count,species};
}

/** The built files behind the map: buildings, trees and water. Read once per version. */
function builtData(pl){
  const key=`${pl.slug}@${pl.version}@${pl.built}`;
  if(ML.data[key])return ML.data[key];
  const entry=ML.data[key]={loading:true,error:'',buildings:null,trees:null,water:null};
  const read=async(kind,json)=>{
    const f=pl.features?.[kind]; if(!f)return;
    const r=await fetch(`/places/${encodeURIComponent(pl.slug)}/${encodeURIComponent(f.file)}?v=${pl.version}`);
    if(!r.ok)throw new Error(`${f.file}: ${r.status}`);
    entry[kind]=json?await r.json():readTrees(await r.arrayBuffer());
  };
  Promise.all([read('buildings',true),read('trees',false),read('water',true)])
    .catch(e=>{entry.error=e.message||String(e);delete ML.data[key]})
    .finally(()=>{entry.loading=false;if(!entry.error)syncMapLayers();else renderLayerBox(entry,null)});
  return entry;
}

function drawBuiltOutlines(g,pl){
  const o=pl.origin, v=S.view;
  if(v.zones){
    if(pl.bounds?.half_m)outline(g,o,0,0,pl.bounds.half_m,{color:COLOURS.terrain,dashArray:'6 4'},tipHtml(`Terrain edge: ±${metres(pl.bounds.half_m)}`,'This place’s own detailed ground ends here. Streamed world terrain carries on.'));
    for(const z of pl.detailZones||[]){
      addTip(L.circle(toLatLon(o,z.x||0,z.z||0),{renderer:ML.renderer,radius:z.radius_m,color:COLOURS.zone,weight:2.5,dashArray:'8 5',fill:false}),
        tipHtml(`Streaming zone: ${metres(z.radius_m)} radius, z${z.maxZoom}`,'Inside it the game streams sharper world terrain and photos.')).addTo(g);
    }
  }
  if(v.rings)for(const r of [...(pl.imagery?.rings||[])].sort((a,b)=>b.half_m-a.half_m)){
    outline(g,o,r.centre?.[0]||0,r.centre?.[1]||0,r.half_m,{color:COLOURS[r.name]||COLOURS.far},
      tipHtml(`Built photo: ${r.name} ring, ±${metres(r.half_m)}`,`${r.pixels} px, ${(2*r.half_m/r.pixels).toFixed(2)} m per pixel`,`Source: ${r.sourceId}`));
  }
  if(v.spawn)drawSpawn(g,o,pl.spawn);
}
function drawSpawn(g,o,spawn){
  const dot=(p,fill,html)=>addTip(L.circleMarker(toLatLon(o,p[0],p[2]),{renderer:ML.renderer,radius:6,color:'#fff',weight:2,fillColor:fill,fillOpacity:1}),html).addTo(g);
  if(spawn?.start)dot(spawn.start,'#ff8a3d',tipHtml('Aircraft start',`Heading ${Math.round(((spawn.startHeading_deg||0)+360)%360)}°`));
  if(spawn?.pilot)dot(spawn.pilot,'#1a7f37',tipHtml('RC pilot','Where the ground view is seen from.'));
}

function drawBuildings(g,o,rows){
  for(const [x,z,w,l,h,eave,ridge,kind] of rows){
    const s=Math.sin(h), c=Math.cos(h);
    const corner=(a,r)=>toLatLon(o,x+a*s+r*c,z+a*c-r*s);
    const colour=BUILDING_COLOURS[kind]||BUILDING_COLOURS.building;
    addTip(L.polygon([corner(-l/2,-w/2),corner(-l/2,w/2),corner(l/2,w/2),corner(l/2,-w/2)],{renderer:ML.renderer,color:colour,weight:1,fillColor:colour,fillOpacity:.5}),
      tipHtml(`Built ${kind}`,`${w} × ${l} m, walls ${eave} m${ridge>eave?`, roof ${ridge} m`:', flat roof'}`,'Height and roof are guessed from its size.')).addTo(g);
  }
}

function loadAeroways(d){
  const key=poiKey(d);
  if(ML.aeroways[key])return ML.aeroways[key];
  const entry=ML.aeroways[key]={loading:true,error:'',data:null};
  const widest=Math.max(0,...(d.faa?.runways||[]).map(r=>(r.width_ft||0)*.3048)), o=frameOf(d).origin||d;
  const radius=(d.recommendedBuild?.airportRadius_m||1500)+1000;
  api(`/api/aeroways?lat=${o.lat}&lon=${o.lon}&radius=${radius}&runway=${widest}`)
    .then(r=>{entry.data=r}).catch(e=>{entry.error=e.message||String(e)})
    .finally(()=>{entry.loading=false;syncMapLayers();renderPoiPanel()});
  return entry;
}
/** How many taxiways the map has, once asked for. */
function taxiText(d){
  const t=S.view.taxi?ML.aeroways[poiKey(d)]:null;
  if(!t)return '';
  if(t.loading)return 'Loading…';
  if(t.error)return `Could not load them: ${t.error}`;
  const a=t.data;
  return `${a.taxiways.length} taxiways, ${a.aprons.length} aprons, ${a.gates.length} gates${a.missing?` (${a.missing} tiles could not be fetched)`:''}`;
}
const poiKey=d=>`${d.code}|${d.lat}|${d.lon}`;
function sizeTaxiways(){
  const perPx=156543.03*Math.cos(map.getCenter().lat*Math.PI/180)/2**map.getZoom();
  ML.groups.taxi.eachLayer(l=>{if(l.taxiWidth)l.setStyle({weight:Math.max(2,l.taxiWidth/perPx)})});
}
function drawTaxiways(g,a){
  const from='From OpenStreetMap: the same tiles the game streams.';
  for(const ring of a.aprons)addTip(L.polygon(ring,{renderer:ML.renderer,color:'#94a3b8',weight:1,fillColor:'#94a3b8',fillOpacity:.45}),tipHtml('Apron',from)).addTo(g);
  for(const t of a.taxiways){
    const line=L.polyline(t.points,{renderer:ML.renderer,color:'#facc15',opacity:.65,lineCap:'round'});
    line.taxiWidth=t.width;
    addTip(line,tipHtml(`Taxiway${t.ref?' '+t.ref:''}`,`${t.width} m wide`,from)).addTo(g);
  }
  for(const h of a.helipads)addTip(L.circle(h.at,{renderer:ML.renderer,radius:h.radius,color:'#f472b6',weight:2,fillOpacity:.3}),tipHtml(`Helipad${h.ref?' '+h.ref:''}`,from)).addTo(g);
  for(const p of a.gates)addTip(L.circleMarker(p.at,{renderer:ML.renderer,radius:3,color:'#fff',weight:1,fillColor:'#475569',fillOpacity:1}),tipHtml(`Gate${p.ref?' '+p.ref:''}`,from)).addTo(g);
  sizeTaxiways();
}

function drawArea(g,d){
  const {origin}=frameOf(d), a=currentArea(d); if(!origin||!a)return;
  const bad=areaProblem(d,a), edited=S.areaEdit!==undefined;
  const reach=Math.max(2500,d.place?.worldReach_m||10000);
  outline(g,origin,0,0,reach,{color:COLOURS.area,weight:2,dashArray:'2 6'},
    tipHtml(`Flying area, chase and cockpit views: ±${km(reach)}`,'As far as world tiles are built around this place. Not edited here.'));
  if(wholeArea(a))outline(g,origin,a.x,a.z,a.half_m,{color:COLOURS.area,weight:4,...(edited?{dashArray:'10 6'}:{})},
    tipHtml(`Flying area, ground view: ±${metres(a.half_m)}`,bad||(edited?'Edited, not saved yet.':''),'The haze wall for model aircraft seen from the ground. Larger aircraft may go farther, up to ±2.5 km.'));
}
/** Drag handles: the middle moves the area, the north-east corner sizes it. */
function drawAreaHandles(g,d){
  const {origin}=frameOf(d), a=currentArea(d); if(!origin||!a||!wholeArea(a))return;
  const handle=(at,cls,html)=>L.marker(at,{draggable:true,icon:L.divIcon({className:`area-handle ${cls}`,iconSize:[18,18]}),zIndexOffset:1000}).bindTooltip(html,{direction:'top',className:'poi-tt'}).addTo(g);
  const middle=handle(toLatLon(origin,a.x,a.z),'move',tipHtml('Drag to move the flying area'));
  const corner=handle(toLatLon(origin,a.x+a.half_m,a.z+a.half_m),'size',tipHtml('Drag to resize the flying area'));
  const lim=areaLimits(d);
  const show=next=>{
    S.areaEdit=next; ML.dragging=true; // keeps these handles while they move
    for(const [id,k] of [['#areaX','x'],['#areaZ','z'],['#areaHalf','half_m']])if($(id))$(id).value=next[k];
    syncMapLayers();
  };
  middle.on('drag',()=>{
    const [x,z]=toLocal(origin,middle.getLatLng()), next={...currentArea(d),x:Math.round(x),z:Math.round(z)};
    corner.setLatLng(toLatLon(origin,next.x+next.half_m,next.z+next.half_m)); show(next);
  });
  corner.on('drag',()=>{
    const [x,z]=toLocal(origin,corner.getLatLng()), now=currentArea(d);
    show({...now,half_m:Math.round(Math.min(lim.max,Math.max(lim.min,x-now.x,z-now.z)))});
  });
  for(const m of [middle,corner])m.on('dragend',()=>{ML.dragging=false;syncMapLayers();renderPoiPanel()});
}

function drawNext(g,d){
  const next=plannedBuild(d); if(!next)return;
  const was=d.place?.imagery?.rings||[], style={color:COLOURS.next,weight:3,dashArray:'10 6'};
  for(const r of next.rings){
    const b=was.find(x=>x.name===r.name);
    outline(g,next.origin,r.centre[0],r.centre[1],r.half,style,tipHtml(`Next build: ${r.name} photo ring, ±${metres(r.half)}`,`Source: ${next.src}`,
      !d.place?'':!b?'New.':b.half_m===r.half?'Same size as built.':`Built now: ±${metres(b.half_m)}.`));
  }
  if(next.zone)addTip(L.circle(toLatLon(next.origin,next.zone.x||0,next.zone.z||0),{renderer:ML.renderer,radius:next.zone.radius_m,...style,fill:false}),
    tipHtml(`Next build: streaming zone, ${metres(next.zone.radius_m)} radius at z${next.zone.maxZoom}`)).addTo(g);
  if(!d.place)drawSpawn(g,next.origin,d.recommendedBuild.spawn);
}

/** Puts on the map exactly what S.view asks for, then redraws the box that says what it is. */
function syncMapLayers(){
  const d=S.poi, pl=d?.place, v=S.view;
  const next=d?plannedBuild(d):null;
  if((v.aerial==='built'&&!pl?.imagery)||(v.aerial==='next'&&!next?.rings.length)||(v.aerial==='source'&&!S.src))v.aerial='none';
  const stamp=pl?`${pl.slug}@${pl.version}@${pl.built}`:'', poi=d?poiKey(d):'', built=v.built&&pl;

  // One aerial photo at a time, so it is never a question which one this is.
  if(S.overlay){const on=v.aerial==='source';if(on!==map.hasLayer(S.overlay))on?S.overlay.addTo(map):map.removeLayer(S.overlay)}
  drawGroup('photos',v.aerial==='built'?`built ${stamp}`:v.aerial==='next'?`next ${poi} ${next.src} ${JSON.stringify(next.rings[0])}`:'',g=>{
    if(v.aerial==='next'){
      const far=next.rings[0], s=S.sources.find(x=>x.id===next.src);
      L.tileLayer(`/api/tile/${next.src}/{z}/{x}/{y}`,{maxNativeZoom:s?.maxZoom||19,maxZoom:22,errorTileUrl:EMPTY_TILE,zIndex:5,bounds:squareBounds(next.origin,far.centre[0],far.centre[1],far.half)}).addTo(g);
    } else for(const r of [...pl.imagery.rings].sort((a,b)=>b.half_m-a.half_m)){
      L.imageOverlay(`/places/${encodeURIComponent(pl.slug)}/${encodeURIComponent(r.file)}?v=${pl.version}`,squareBounds(pl.origin,r.centre?.[0]||0,r.centre?.[1]||0,r.half_m),{pane:'aerial',interactive:false}).addTo(g);
    }
  });
  const data=built?builtData(pl):null;
  ML.scenery.set(built?{origin:pl.origin,trees:v.trees?data.trees:null,water:v.water?data.water:null}:null);
  drawGroup('buildings',built&&v.buildings&&data.buildings?stamp:'',g=>drawBuildings(g,pl.origin,data.buildings));
  const taxi=d&&v.taxi?loadAeroways(d):null;
  drawGroup('taxi',taxi?.data?poi:'',g=>drawTaxiways(g,taxi.data));
  // Outlines last: whatever is drawn last answers the pointer first.
  const below=`${ML.keys.buildings||''}${ML.keys.taxi||''}`;
  const area=d&&v.area?`${poi} ${stamp} ${JSON.stringify(currentArea(d))} ${S.areaEdit!==undefined}`:'';
  drawGroup('area',area&&area+below,g=>drawArea(g,d));
  drawGroup('outlines',built?`${stamp} ${v.rings} ${v.zones} ${v.spawn} ${below}`:'',g=>drawBuiltOutlines(g,pl));
  drawGroup('next',next&&v.next?`${poi} ${stamp} ${JSON.stringify(next)} ${below}`:'',g=>drawNext(g,d));
  if(!ML.dragging)drawGroup('handles',area&&S.areaEditing?area:'',g=>drawAreaHandles(g,d));
  renderLayerBox(data,taxi);
}

/** Everything on the map over the street map, whichever button put it there: {label, tip, hide}. */
function shownLayers(name){
  const v=S.view, pl=S.poi?.place, out=[];
  const redraw=()=>{syncMapLayers();renderPoiPanel();renderSources()};
  const add=(on,label,tip,hide)=>{if(on)out.push({label,tip,hide:()=>{hide();redraw()}})};
  const off=k=>()=>{v[k]=false};
  for(const [id,job] of Object.entries(S.previews))out.push({label:`Saved tiles: ${job.label}`,tip:'Tiles of a download job, shown with its Preview on map button. They cover the photo underneath.',hide:()=>preview(id)});
  const photo={source:['Photo: '+S.src?.id,'Live tiles of the source picked in Step 2.'],built:[`Photo: built ${name}`,'The photo files of the last build.'],next:['Photo: next build, '+S.buildSrc,'Live tiles of the source the next build uses.']}[v.aerial];
  if(photo)add(true,...photo,()=>{v.aerial='none'});
  add(v.built&&pl,`Built scenery ${name}`,'What the last build made, drawn over the photo. Choose its parts below.',off('built'));
  add(v.next&&S.poi,`Next build ${name}`,'Dashed: what the next build would make.',off('next'));
  add(v.taxi&&S.poi,'Taxiways','Taxiways and aprons from OpenStreetMap.',off('taxi'));
  add(v.area&&S.poi,'Flying area','Where an aircraft may fly.',off('area'));
  add(S.rwyOverlay.ids.size,`Runways ${S.rwyOverlay.code||''}`,'Runways drawn from the panel’s table.',clearRunwayOverlay);
  add(v.cov,'Coverage','Every downloaded tile job and built place.',()=>{v.cov=false;drawCoverage().catch(e=>alert(e.message||String(e)))});
  return out;
}

function renderLayerBox(data,taxi){
  const box=$('#layerBox'), d=S.poi, pl=d?.place, v=S.view, name=d?.code||d?.name||'';
  const radio=(value,label,enabled,tip)=>`<label class="${enabled?'':'off'}" data-tip="${esc(tip)}"><input type="radio" name="aerial" value="${value}" ${v.aerial===value?'checked':''} ${enabled?'':'disabled'}> <span>${label}</span></label>`;
  const check=(key,label,tip,colour)=>`<label data-tip="${esc(tip)}"><input type="checkbox" data-layer="${key}" ${v[key]?'checked':''}> ${colour?`<i style="background:${colour}"></i>`:''}<span>${label}</span></label>`;
  const count=list=>!v.built?'':list?` (${list.length.toLocaleString()})`:data?.loading?' (loading…)':' (none)';
  let trees=count(data?.trees?[]:null);
  if(v.built&&data?.trees?.count){
    const {count:n,species}=data.trees, conifers=species.reduce((sum,t)=>sum+(t.name.includes('conifer')?t.xz.length/2:0),0);
    trees=` (${n.toLocaleString()}, ${Math.round(conifers/n*100)}% conifers)`;
  }
  const opened=Object.fromEntries([...box.querySelectorAll('details')].map(x=>[x.dataset.part,x.open]));
  // The place's own parts start closed, so the box leaves the map in view; what is on shows as chips at the top.
  const part=(id,title,tip,body)=>`<details class="part" data-part="${id}" ${opened[id]?'open':''}><summary data-tip="${esc(tip)}">${title}</summary>${body}</details>`;
  const canNext=!!(S.buildSrc&&d?.recommendedBuild?.spawn);
  const chips=shownLayers(name).map((c,i)=>`<span class="chip" data-tip="${esc(c.tip)}">${esc(c.label)}<button type="button" data-chip="${i}" aria-label="Hide ${esc(c.label)}" data-tip="Hide it">×</button></span>`).join('');
  box.innerHTML=`<details data-part="box" ${opened.box??true?'open':''}><summary>Map layers</summary>
    <h4>On the map now</h4>
    <div class="chips">${chips||'<span class="small">Only the street map.</span>'}</div>
    <h4 data-tip="Photos cover each other, so choosing one hides the last.">Photo underneath: choose one</h4>
    ${radio('none','None, only the street map',true,'OpenStreetMap, always underneath.')}
    ${radio('source',S.src?`Picked in Step 2: <code>${esc(S.src.id)}</code>`:'Picked in Step 2 (none yet)',!!S.src,'Live tiles of the source you are looking at. Looking does not change what a build uses.')}
    ${radio('built',pl?.imagery?`Built ${esc(name)} v${pl.version}: <code>${esc(pl.imagery.rings?.[0]?.sourceId)}</code>`:'Built place (none here)',!!pl?.imagery,'The photo files of the last build: what the game shows.')}
    ${radio('next',canNext?`Next build of ${esc(name)}: <code>${esc(S.buildSrc)}</code>`:'Next build (no airport open)',canNext,'Live tiles of the source the next build uses, over its widest photo ring. Whole tiles, so a little beyond it.')}
    <h4 data-tip="These are drawn over whichever photo is chosen above.">Drawn on top: any of them together</h4>
    ${d?part('place',`${esc(name||'This place')}: outlines`,`${d.code?`${d.code} is the airport code of ${d.name}`:d.name||'This place'}, the place open in the panel on the right. Its taxiways, its flying area and what the next build would make, whether it is built or not.`,`
    ${check('taxi',`Taxiways and aprons${taxi?.loading?' (loading…)':taxi?.error?' (failed)':taxi?.data?` (${taxi.data.taxiways.length})`:''}`,'From OpenStreetMap: the tiles the game streams, made by this tool on demand.','#facc15')}
    ${check('area','Flying area','Where an aircraft may fly. Thick: seen from the ground. Dotted: from the chase and cockpit views. Edit it in the panel.',COLOURS.area)}
    ${check('next','Next build (dashed)','Photo rings and streaming zone as the next build would make them. Buildings, trees and water only show once built.',COLOURS.next)}`):''}
    ${pl?part('built',`<input type="checkbox" data-layer="built" data-tip="Shows or hides everything in this group." ${v.built?'checked':''}> ${esc(name)}: built scenery, v${pl.version}`,`What the last build of ${d.name||name} made: what the game has. Photos are chosen above; this is what stands on them.`,`
    <div class="${v.built?'':'off'}">
    ${check('rings','Photo ring outlines','Where each built photo ends. Blue: far. Violet: near. Pink: pilot.',COLOURS.far)}
    ${check('zones','Terrain edge, streaming zone','Green: how far the place’s own ground reaches. Teal: where sharper world tiles stream.',COLOURS.zone)}
    ${check('buildings',`Buildings${count(data?.buildings)}`,'Blue: hangars. Orange: houses. Purple: others.',BUILDING_COLOURS.house)}
    ${check('trees',`Trees${trees}`,'Light green: broadleaf. Dark green: conifer. Olive: in swamps. Brown: scrub.',TREE_COLOURS.conifer)}
    ${check('water','Water','Where the game has water.','#0e74d6')}
    ${check('spawn','Aircraft start and pilot','Orange: the aircraft. Green: the RC pilot.','#ff8a3d')}
    </div>`)+(data?.error?`<div class="err">${esc(data.error)}</div>`:''):''}
    ${check('cov','Coverage of all places','Every downloaded tile job (orange) and every built place’s photo rings (green).','#16a34a')}
  </details>`;
  box.querySelectorAll('[data-chip]').forEach(b=>b.onclick=()=>shownLayers(name)[b.dataset.chip]?.hide());
  box.querySelectorAll('input[name=aerial]').forEach(r=>r.onchange=()=>{v.aerial=r.value;syncMapLayers();renderSources()});
  box.querySelectorAll('[data-layer]').forEach(c=>c.onchange=()=>{
    const k=c.dataset.layer; v[k]=c.checked;
    if(k==='cov')drawCoverage().catch(e=>alert(e.message||String(e)));
    if(c.checked&&['rings','zones','buildings','trees','water','spawn'].includes(k))v.built=true;
    syncMapLayers(); renderPoiPanel();
  });
}

// ---- the panel's buttons

const fitSquare=(o,x,z,half)=>map.fitBounds(squareBounds(o,x,z,half),{padding:[40,40]});
function toggleBuilt(on=!S.view.built){
  const v=S.view, pl=S.poi?.place; if(!pl)return;
  v.built=on;
  if(on){v.taxi=v.area=true;if(pl.imagery)v.aerial='built';fitSquare(pl.origin,0,0,Math.max(1500,...(pl.imagery?.rings||[]).map(r=>r.half_m)))}
  else if(v.aerial==='built')v.aerial=S.src?.recommended?'source':'none';
  syncMapLayers(); renderPoiPanel(); renderSources();
}
function togglePreview(){
  const v=S.view, next=plannedBuild(S.poi); if(!next)return;
  v.next=!v.next;
  if(v.next){v.area=true;v.aerial='next';fitSquare(next.origin,0,0,Math.max(1500,next.rings[0]?.half||0))}
  else if(v.aerial==='next')v.aerial=v.built?'built':S.src?.recommended?'source':'none';
  syncMapLayers(); renderPoiPanel(); renderSources();
}

function flyingAreaHtml(d){
  const a=currentArea(d);
  if(!a)return '<div class="small">Needs a runway with both ends located.</div>';
  const problem=areaProblem(d,a), edited=S.areaEdit!==undefined, isDefault=S.areaEdit===null||(!edited&&!d.place?.flyingArea);
  const field=(id,label,value,tip)=>`<label class="small" data-tip="${esc(tip)}">${label}<input type="number" id="${id}" step="50" value="${value}" ${S.areaEditing?'':'disabled'} style="width:100%;margin-top:2px"></label>`;
  return `<div class="small">From the ground view, a model aircraft that leaves this square has to fly back or it is returned to the start.${isDefault?' Now the default: 1.5 km each way around the pilot.':''}</div>`+
    `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;margin:6px 0">`+
      field('areaX','Middle, m east',a.x,'Metres east of the place’s origin, the airport reference point.')+
      field('areaZ','Middle, m north',a.z,'Metres north of the place’s origin.')+
      field('areaHalf','Half side, m',a.half_m,'From the middle to each edge.')+`</div>`+
    (problem?`<div class="small err">${esc(problem)}</div>`:'')+
    `<div class="row">`+(S.areaEditing
      ?(d.place?`<button class="primary" id="areaSaveBtn" ${problem||!edited?'disabled':''} data-tip="Writes it to place.json now. Sync afterwards to ship it.">Save without rebuilding</button>`:'')+
        (isDefault?'':`<button id="areaAutoBtn" data-tip="1.5 km each way around the pilot.">Use default</button>`)+
        `<button id="areaCancelBtn">Cancel</button>`
      :`<button id="areaEditBtn" data-tip="Shows handles on the map: drag the middle to move the area, the corner to resize it.">Edit on map</button>`)+`</div>`+
    (S.areaEditing&&!d.place?'<div class="small">Saved when you build this airport.</div>':'');
}
function wireFlyingArea(d){
  const on=(id,f)=>{const el=$(id);if(el)el.onclick=f};
  const redraw=()=>{syncMapLayers();renderPoiPanel()};
  on('#areaEditBtn',()=>{S.areaEditing=true;S.view.area=true;const a=currentArea(d);fitSquare(frameOf(d).origin,a.x,a.z,a.half_m);redraw()});
  on('#areaCancelBtn',()=>{S.areaEditing=false;S.areaEdit=undefined;redraw()});
  on('#areaAutoBtn',()=>{S.areaEdit=d.place?.flyingArea?null:undefined;redraw()});
  on('#areaSaveBtn',async()=>{
    try{
      await api(`/api/places/${encodeURIComponent(d.place.slug)}/flying-area`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({area:S.areaEdit})});
      S.areaEditing=false; S.areaEdit=undefined;
      loadBuiltPlacesBox(); loadFeaturedPois();
      await openPoi({code:d.code,ident:d.ident,lat:d.lat,lon:d.lon,name:d.name});
    }catch(e){alert(e.message||String(e))}
  });
  const read=()=>{
    const n=id=>$(id).value===''?NaN:Math.round(Number($(id).value));
    S.areaEdit={x:n('#areaX'),z:n('#areaZ'),half_m:n('#areaHalf')}; redraw();
  };
  for(const id of ['#areaX','#areaZ','#areaHalf'])if($(id))$(id).onchange=read;
}
