// Collapsed map block. Leaflet (JS + CSS) is downloaded only when opened.

const LEVEL_COLOR: Record<string, string> = {
  critico: '#B42318',
  alto: '#B93815',
  medio: '#7A4E00',
  informativo: '#475467',
};

async function render(block: HTMLElement, canvas: HTMLElement): Promise<void> {
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  const lat = Number(block.dataset.lat);
  const lng = Number(block.dataset.lng);
  const color = LEVEL_COLOR[block.dataset.nivel ?? ''] ?? '#475467';
  const map = L.map(canvas, { scrollWheelZoom: false }).setView([lat, lng], 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L.circle([lat, lng], { radius: 2500, color, weight: 2, fillOpacity: 0.18 }).addTo(map);
  L.circleMarker([lat, lng], { radius: 7, color, fillColor: color, fillOpacity: 1 })
    .addTo(map)
    .bindTooltip(block.dataset.titulo ?? '');
}

export function initMaps(): void {
  for (const block of document.querySelectorAll<HTMLElement>('[data-map]')) {
    const toggle = block.querySelector<HTMLButtonElement>('[data-map-toggle]');
    const canvas = block.querySelector<HTMLElement>('[data-map-canvas]');
    const label = block.querySelector<HTMLElement>('[data-map-label]');
    if (!toggle || !canvas) continue;
    let rendered = false;
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      canvas.hidden = !open;
      if (label) label.textContent = open ? 'Ocultar mapa' : 'Ver mapa';
      if (open && !rendered) {
        rendered = true;
        render(block, canvas).catch(() => {
          canvas.textContent = 'No se pudo cargar el mapa. Revisa tu conexión.';
        });
      }
    });
  }
}
