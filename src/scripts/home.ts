import { estadoLabel, freshness, lastUpdate, liveState, relativeTime, updatedLabel } from '../domain/feed';
import { getPrefs } from './prefs';

const POLL_MS = 60_000;

function qsa<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(sel)];
}

/** Category chips + national preference: hide cards that do not match. */
export function initFilters(): void {
  const chips = qsa<HTMLButtonElement>('.chip[data-cat]');
  const includeNational = getPrefs().nacional;

  const apply = (cat: string): void => {
    for (const card of qsa('[data-card]')) {
      const catOk = cat === '' || card.dataset.categoria === cat;
      const natOk = includeNational || card.dataset.alcance !== 'nacional';
      card.hidden = !(catOk && natOk);
    }
    let any = false;
    for (const group of qsa('[data-group]')) {
      const visible = qsa('[data-card]', group).some((c) => !c.hidden);
      group.hidden = !visible;
      any ||= visible;
    }
    const empty = document.querySelector<HTMLElement>('[data-empty]');
    if (empty) empty.hidden = any;
  };

  for (const chip of chips) {
    chip.addEventListener('click', () => {
      for (const c of chips) c.setAttribute('aria-pressed', String(c === chip));
      apply(chip.dataset.cat ?? '');
    });
  }
  apply('');
}

/** Step line on live cards: tapping a step swaps the card text. */
export function initSteps(): void {
  for (const card of qsa('[data-card]')) {
    const steps = qsa<HTMLButtonElement>('[data-step]', card);
    const text = card.querySelector<HTMLElement>('[data-step-text]');
    const info = card.querySelector<HTMLElement>('[data-step-info]');
    // Tapping the selected step again goes back to the event summary.
    const summary = { text: text?.textContent ?? '', info: info?.textContent ?? '' };
    for (const step of steps) {
      step.addEventListener('click', () => {
        const back = step.getAttribute('aria-pressed') === 'true';
        for (const s of steps) s.setAttribute('aria-pressed', String(!back && s === step));
        if (text) text.textContent = back ? summary.text : (step.dataset.text ?? '');
        if (info) info.textContent = back ? summary.info : (step.dataset.info ?? '');
      });
    }
  }
}

/** Thin red strip under the header when the Crítico card is scrolled out of view. */
function initCriticalStrip(): void {
  const strip = document.querySelector<HTMLButtonElement>('[data-crit-strip]');
  const card = document.querySelector<HTMLElement>('[data-critico]');
  if (!strip || !card) return;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry) return;
    strip.hidden = entry.isIntersecting || entry.boundingClientRect.top > 0;
  });
  observer.observe(card);
  strip.addEventListener('click', () => {
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/** Keeps "hace X min" labels current and reloads when new data is published. */
function initFreshness(): void {
  const main = document.querySelector<HTMLElement>('[data-generado]');
  if (!main?.dataset.generado) return;
  let generado = main.dataset.generado;
  const version = main.dataset.version;

  const tick = (): void => {
    const now = new Date();
    const f = freshness(generado, now);
    for (const el of qsa('[data-fresh]')) el.textContent = f.label.replace('Actualizado ', '');
    for (const el of qsa('[data-fresh-full]')) el.textContent = f.label;
    for (const el of qsa('[data-last-update]')) el.textContent = lastUpdate(generado, now);
    const stale = document.querySelector<HTMLElement>('[data-stale]');
    if (stale) stale.hidden = !f.stale;
    for (const el of qsa('[data-time]')) el.textContent = relativeTime(el.dataset.time ?? '', now);
    for (const el of qsa('[data-updated]')) el.textContent = `act. ${updatedLabel(el.dataset.updated ?? '', now)}`;
    for (const el of qsa('[data-live]')) {
      const estado = liveState({ estado: 'en_curso', actualizado_en: el.dataset.live ?? '' }, now);
      el.classList.toggle('estado--en_curso', estado === 'en_curso');
      el.classList.toggle('estado--seguimiento', estado === 'seguimiento');
      const icon = el.querySelector<HTMLElement>('.live-icon');
      if (icon) icon.hidden = estado !== 'en_curso';
      const label = el.querySelector<HTMLElement>('[data-live-label]');
      if (label) label.textContent = estadoLabel(estado);
    }
  };

  const poll = async (): Promise<void> => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/data/activos.json?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { generado_en?: string; version?: string };
      // Reload only when the content changed; a run with nothing new just refreshes "Actualizado hace X".
      if (data.version && data.version !== version) location.reload();
      else if (data.generado_en && data.generado_en !== generado) {
        generado = data.generado_en;
        tick();
      }
    } catch {
      // Offline: keep showing the cached page; the stale warning covers it.
    }
  };

  tick();
  setInterval(() => {
    tick();
    void poll();
  }, POLL_MS);
}

export function initHome(): void {
  initFilters();
  initSteps();
  initCriticalStrip();
  initFreshness();
}
