// Share buttons: [data-share] with data-share-url and data-share-title.
// Uses the native share sheet when available; otherwise copies the link.

function toast(message: string): void {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}

async function share(url: string, title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Enlace copiado');
  } catch {
    window.prompt('Copia el enlace:', url);
  }
}

export function initShare(): void {
  document.addEventListener('click', (event) => {
    const btn = (event.target as Element | null)?.closest<HTMLElement>('[data-share]');
    if (!btn) return;
    event.preventDefault();
    const path = btn.dataset.shareUrl ?? location.pathname;
    void share(new URL(path, location.origin).toString(), btn.dataset.shareTitle ?? document.title);
  });
}
