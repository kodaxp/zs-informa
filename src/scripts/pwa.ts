import { registerSW } from 'virtual:pwa-register';

// autoUpdate: a new service worker takes over on its own; no prompt needed.
registerSW({ immediate: true });
