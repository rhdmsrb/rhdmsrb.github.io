const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const button = (name, label) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'clip-button'; b.innerHTML = icon(name); b.setAttribute('aria-label', label);
  return b;
};

/* Viewer: photos and clips open large on the page. Without this script the links still open the files. */
const viewer = document.querySelector('.viewer');
const stage = viewer.querySelector('.viewer-stage');
let set = [], at = 0;

const caption = (item) => (item.closest('figure')?.querySelector('figcaption') ?? item.closest('article').querySelector('h3')).textContent;
function show(i) {
  at = (i + set.length) % set.length;
  const item = set[at];
  let media;
  if (item.matches('video')) {
    media = document.createElement('video');
    Object.assign(media, { src: item.currentSrc || item.src, poster: item.poster, controls: true, loop: true, muted: true, playsInline: true });
    if (!calm.matches) media.autoplay = true;
    media.setAttribute('aria-label', item.getAttribute('aria-label'));
    media.width = item.getAttribute('width'); media.height = item.getAttribute('height');
  } else {
    media = document.createElement('img');
    media.src = item.href; media.alt = item.querySelector('img').alt.replace(/ Opens .*$/, '');
  }
  stage.replaceChildren(media);
  viewer.querySelector('.viewer-text').textContent = caption(item);
  viewer.querySelector('.viewer-count').textContent = set.length > 1 ? `${at + 1} / ${set.length}` : '';
  viewer.querySelectorAll('[data-go]').forEach((b) => { b.hidden = set.length < 2; });
}
function open(item) {
  set = [...item.closest('article').querySelectorAll('a:has(> img), video')];
  show(set.indexOf(item));
  viewer.showModal();
}
viewer.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) show(at + Number(go.dataset.go));
  else if (e.target.closest('[data-close]') || e.target === stage) viewer.close();
});
viewer.addEventListener('keydown', (e) => {
  if (e.target.matches('video') || set.length < 2) return;
  if (e.key === 'ArrowRight') show(at + 1);
  if (e.key === 'ArrowLeft') show(at - 1);
});
viewer.addEventListener('close', () => stage.replaceChildren());
let from = null;
stage.addEventListener('touchstart', (e) => { from = e.touches.length === 1 && !e.target.matches('video') ? e.touches[0] : null; }, { passive: true });
stage.addEventListener('touchend', (e) => {
  if (!from || set.length < 2) return;
  const dx = e.changedTouches[0].clientX - from.clientX, dy = e.changedTouches[0].clientY - from.clientY;
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) show(at + (dx < 0 ? 1 : -1));
});

document.querySelectorAll('.work a:has(> img)').forEach((link) => link.addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); open(link);
}));

/* Clips: the browser's own controls cover the picture, so small buttons replace them here. The viewer has the full controls. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const held = new WeakSet(); // paused by the visitor, so scrolling back does not restart it
const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) if (isIntersecting && !held.has(target) && !calm.matches) target.play().catch(() => {}); else target.pause();
}, { threshold: .4 });

document.querySelectorAll('.work video').forEach((clip) => {
  const box = document.createElement('div');
  box.className = 'clip'; clip.controls = false; clip.replaceWith(box); box.append(clip);
  if (clip.closest('.stage')) {
    const b = button('play', `Play: ${caption(clip)}`);
    b.classList.add('is-cover'); b.addEventListener('click', () => open(clip)); box.append(b);
    return;
  }
  const toggle = button('play', 'Play clip'), grow = button('expand', 'Open clip large');
  toggle.addEventListener('click', () => { if (clip.paused) { held.delete(clip); clip.play(); } else { held.add(clip); clip.pause(); } });
  grow.addEventListener('click', () => open(clip));
  for (const type of ['play', 'pause']) clip.addEventListener(type, () => { toggle.innerHTML = icon(clip.paused ? 'play' : 'pause'); toggle.setAttribute('aria-label', clip.paused ? 'Play clip' : 'Pause clip'); });
  const bar = document.createElement('div'); bar.className = 'clip-bar'; bar.append(toggle, grow); box.append(bar);
  seen.observe(clip);
});

/* Once the page scrolls under the menu, a thin line marks where the menu ends. */
const header = document.querySelector('.site-header');
const markHeader = () => header.classList.toggle('is-stuck', scrollY > 8);
addEventListener('scroll', markHeader, { passive: true });
markHeader();

/* The menu marks the section being read. */
const links = new Map([...document.querySelectorAll('nav a')].map((a) => [a.hash.slice(1), a]));
const reading = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) { const a = links.get(target.id); if (isIntersecting) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
}, { rootMargin: '-35% 0px -64%' });
links.forEach((_, id) => reading.observe(document.getElementById(id)));

/* The robot arm is heavy, so it loads only when its section is close. */
const arm = document.getElementById('arm');
new IntersectionObserver(([entry], watch) => {
  if (!entry.isIntersecting) return;
  watch.disconnect();
  import('./arm.js?v=3').then((m) => m.start(arm, 'assets/panda.glb', 'assets/studio.hdr')).catch(() => {
    // No WebGL: show a still of the arm instead.
    arm.innerHTML = '<img src="assets/panda-still.jpg" alt="">';
    arm.classList.add('is-live');
  });
}, { rootMargin: '600px' }).observe(arm);
