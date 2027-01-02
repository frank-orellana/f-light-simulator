// Names the device the page opened on, and its row below. Without this the page still says everything.
// ?as=quest, android, iphone or computer: how it looks on another device.
const agent = navigator.userAgent;
const iPad = agent.includes('Macintosh') && navigator.maxTouchPoints > 1; // an iPad says it is a Mac
const device = new URLSearchParams(location.search).get('as')
  ?? (/OculusBrowser|Quest/.test(agent) ? 'quest'
    : agent.includes('Android') ? 'android'
      : /iPhone|iPad|iPod/.test(agent) || iPad ? 'iphone'
        : /Windows|Macintosh|Linux|CrOS/.test(agent) ? 'computer' : '');

const line = document.getElementById('device');
if (line.dataset[device]) {
  line.textContent = line.dataset[device];
  document.querySelector(`[data-for="${device}"]`).classList.add('here');
}

// The build's time where the reader is; the page has it in UTC.
const built = document.getElementById('built');
built.textContent = new Date(built.dateTime).toLocaleString(document.documentElement.lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// What it sends: a popup. The address opens it too, and without this script it is all that does (page.css).
document.documentElement.classList.add('script');
const popup = document.getElementById('what-it-sends'), asks = document.querySelectorAll('[href="#what-it-sends"]');
let asked = asks[0];
const open = (event) => {
  event?.preventDefault();
  asked = event?.currentTarget ?? asks[0];
  popup.showModal();
};
for (const ask of asks) {
  ask.setAttribute('aria-haspopup', 'dialog');
  ask.addEventListener('click', open);
}
popup.querySelector('.close').addEventListener('click', (event) => {
  event.preventDefault();
  popup.close();
});
popup.addEventListener('close', () => asked.focus());
// A click outside is one on the popup itself, whose content fills it; not one that began inside, selecting text.
let outside = false;
popup.addEventListener('pointerdown', ({ target }) => { outside = target === popup; });
popup.addEventListener('click', ({ target }) => { if (outside && target === popup) popup.close(); });
if (location.hash === '#what-it-sends') open();

// The picture's moving parts (hero.ts made them): loaded after the page, drawn over the still, in sight only. Those who
// asked for less motion or less data keep the still, as does whoever loses the connection.
const canvas = document.querySelector('canvas'), still = canvas.parentElement.querySelector('img'), button = document.querySelector('.still');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let motion, wanted = '', inSight = false, stopped = false, running = 0, time = 0, last = 0;

async function load() {
  const picture = still.currentSrc.split('/').at(-1);
  if (picture === wanted) return;
  wanted = picture;
  motion = undefined;
  canvas.width = canvas.height = 0; // drawn for another picture
  const address = new URL(canvas.dataset.motion, location.href);
  const { fps, pictures } = await (await fetch(address)).json();
  const { atlas, size: [width, height], regions, frames } = pictures[picture];
  const patches = await createImageBitmap(await (await fetch(new URL(atlas, address))).blob());
  if (wanted !== picture) return; // the window changed meanwhile
  Object.assign(canvas, { width, height });
  motion = { fps, regions, frames, patches, shown: regions.map(() => -1), on: canvas.getContext('2d') };
  time = 0;
}

function draw(now) {
  running = requestAnimationFrame(draw);
  time += Math.max(0, Math.min(now - last, 100)) / 1000; // the first frame's time can be from before `last`
  last = now;
  const { fps, regions, frames, patches, shown, on } = motion;
  frames[Math.floor(time * fps) % frames.length].forEach((patch, i) => {
    if (patch === shown[i]) return;
    shown[i] = patch;
    const { at: [x, y, width, height], top, across } = regions[i];
    on.clearRect(x, y, width, height);
    if (patch >= 0) on.drawImage(patches, patch % across * width, top + Math.floor(patch / across) * height, width, height, x, y, width, height); // -1: as in the still
  });
}

async function move() {
  cancelAnimationFrame(running);
  const may = () => inSight && !calm.matches && !navigator.connection?.saveData;
  if (may()) await load().catch(() => {});
  cancelAnimationFrame(running); // begun meanwhile by another call
  canvas.hidden = button.hidden = !motion || calm.matches;
  if (!may() || !motion || stopped) return;
  last = performance.now();
  running = requestAnimationFrame(draw);
}

button.addEventListener('click', () => {
  stopped = button.classList.toggle('off');
  [button.ariaLabel, button.dataset.play] = [button.dataset.play, button.ariaLabel];
  move();
});
const begin = () => {
  new IntersectionObserver(([{ isIntersecting }]) => {
    inSight = isIntersecting;
    move();
  }).observe(canvas.parentElement);
  still.addEventListener('load', move); // another size of it
  calm.addEventListener('change', move);
};
if (document.readyState === 'complete') begin();
else addEventListener('load', begin);
