// "Same name" signal for grouping: the distinctive words two texts share (a place like Alerce or
// Rahue, a subject like "cámara hiperbárica"). Common words, news verbs, dates, commune names and
// generic incident words are left out, so two items only match on what makes them specific.

const STOPWORDS = new Set(
  (
    'del las los una uno unos unas por para con sin sobre entre desde hasta tras ante bajo que como mas este esta estos estas ' +
    'ese esa sus son fue han hay ser era muy ya otro otra al lo le les se su en el la de y a o u e ' +
    // News verbs and generic actors.
    'anuncia anuncian confirma confirman informa informan reporta reportan registra registran realiza realizan realizara ' +
    'inicia inician abre abren lanza lanzan llega llegan afecta afectan evalua evaluan proyecta proyectan aprueba aprueban ' +
    'denuncia denuncian oficia despliega despliegan ajusta ajustan extienden extiende controlan controla habilita habilitan ' +
    'autoridad autoridade gobierno municipalidad municipal alcalde delegacion seremi servicio nuevo nueva dia semana ano ' +
    'vecino familia persona sector sectore region regional lago provincia comuna chile nacional ' +
    // Dates.
    'lunes martes miercoles jueves viernes sabado domingo hoy manana ayer enero febrero marzo abril mayo junio julio agosto ' +
    'septiembre octubre noviembre diciembre ' +
    // Generic incident words: they tell the type, not which incident.
    'corte agua luz energia electrica electricidad suministro reposicion programado programada incendio forestal estructural fuego ' +
    'bombero conaf alerta emergencia ruta transito'
  ).split(' '),
);

const ENTITIES: Record<string, string> = { aacute: 'a', eacute: 'e', iacute: 'i', oacute: 'o', uacute: 'u', ntilde: 'n', amp: ' ' };

/** Lowercase, without accents or HTML entities (some feeds send "re&uacute;ne"). */
export function normalize(text: string): string {
  return text
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Distinctive words of a text; `comunas` (ids like "puerto-montt") are left out too. */
export function distinctive(text: string, comunas: string[] = []): Set<string> {
  const places = new Set(comunas.flatMap((c) => c.split('-')));
  const out = new Set<string>();
  for (const raw of normalize(text).split(/[^a-z0-9]+/)) {
    // Plural to singular, so "cortes" and "corte" are the same word.
    const w = raw.length > 4 && raw.endsWith('s') ? raw.slice(0, -1) : raw;
    if (w.length < 3 || /^\d+$/.test(w) || STOPWORDS.has(w) || places.has(w)) continue;
    out.add(w);
  }
  return out;
}

export function shared(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}
