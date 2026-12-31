// Squawk - icone dell'interfaccia (disegni originali, griglia 20x20, solo tratto)
const ICONS = {
  search:  '<circle cx="8.5" cy="8.5" r="5.5"/><path d="m12.6 12.6 4.9 4.9"/>',
  close:   '<path d="M5 5l10 10M15 5 5 15"/>',
  fold:    '<path d="M4 4.5h12M5.5 13 10 8.5l4.5 4.5"/>',
  unfold:  '<path d="M4 4.5h12M5.5 9l4.5 4.5L14.5 9"/>',
  sliders: '<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>',
  follow:  '<circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="1.5"/><path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3"/>',
  center:  '<path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"/><circle cx="10" cy="10" r="1.5"/>',
  route:   '<circle cx="4.5" cy="15.5" r="2"/><circle cx="15.5" cy="4.5" r="2"/><path d="M6.5 15.5H12a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h5.4"/>',
  up:      '<path d="M10 16V4M5.5 8.5 10 4l4.5 4.5"/>',
  down:    '<path d="M10 4v12M5.5 11.5 10 16l4.5-4.5"/>',
  left:    '<path d="M12.5 4 6.5 10l6 6"/>',
  right:   '<path d="M7.5 4l6 6-6 6"/>',
  to:      '<path d="M3 10h13M11.5 5.5 16 10l-4.5 4.5"/>',
  world:   '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.6 2.2 2.6 11.8 0 14M10 3c-2.6 2.2-2.6 11.8 0 14"/>',
  target:  '<circle cx="10" cy="10" r="4.5"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3"/><circle cx="10" cy="10" r="1"/>',
  warn:    '<path d="M10 3 18 16.5H2L10 3zM10 8.5v3.5M10 14.2v.3"/>'
};
const icon = (name, size = 18) => `<svg class="ic" viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true">${ICONS[name] || ''}</svg>`;
function setIcon(el, name) { el.querySelector(':scope > .ic')?.remove(); el.insertAdjacentHTML('afterbegin', icon(name)); }
document.querySelectorAll('[data-icon]').forEach(el => setIcon(el, el.dataset.icon));
