// Writes data/activos.json with example data whose timestamps are relative to
// "now", so the 48-hour window and freshness checks always show something.
// Based on the real cases of 4 Dec 2026 from the analysis; anything not stated
// by a source is a [placeholder]. The collector (phase 2) replaces this file.
//
// Usage: node scripts/sample-data.ts [--critico]
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Activos, Evento, Noticia } from '../src/domain/types.ts';

const now = Date.now();
const ago = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();
const inMinutes = (minutes: number): string => new Date(now + minutes * 60_000).toISOString();
const withCritical = process.argv.includes('--critico');

const PUERTO_MONTT = { lat: -41.4693, lng: -72.9424 };

const eventos: Evento[] = [
  {
    id: 'incendio-alerce-puerto-montt',
    tipo: 'incendio',
    categoria: 'emergencias',
    titulo: 'Incendio forestal en Alerce, Puerto Montt',
    estado: 'en_curso',
    nivel: 'alto',
    historial_nivel: [{ nivel: 'alto', desde: ago(140) }],
    comunas: ['puerto-montt'],
    region: 'los-lagos',
    alcance: 'regional',
    ubicacion: { lat: -41.398, lng: -72.903 },
    resumen_actual:
      'Conaf mantiene el incendio en combate en el sector de Alerce. Trabajan brigadas, bomberos y apoyo aéreo. Se pide no acercarse y dejar libres los accesos.',
    cita_oficial: null,
    actualizaciones: [
      { hora: ago(140), texto: 'Primer aviso: incendio forestal en el sector de Alerce.', fuente: 'Conaf', url: 'https://www.conaf.cl/incendios/situacion-actual-y-pronostico-de-incendios/' },
      { hora: ago(105), texto: 'Bomberos se suma por la cercanía de viviendas.', fuente: 'Radio Bío-Bío', url: 'https://www.biobiochile.cl/' },
      { hora: ago(35), texto: 'Sigue en curso, con brigadas y apoyo aéreo. Se pide no acercarse al sector.', fuente: 'Conaf', url: 'https://www.conaf.cl/incendios/situacion-actual-y-pronostico-de-incendios/' },
    ],
    creado_en: ago(140),
    actualizado_en: ago(35),
    fijado: true,
  },
  {
    id: 'paro-nacional-camioneros',
    tipo: 'otro',
    categoria: 'servicios',
    titulo: '[Ejemplo] Paro nacional de camioneros desde el lunes',
    estado: 'en_curso',
    nivel: 'alto',
    historial_nivel: [{ nivel: 'alto', desde: ago(170) }],
    comunas: [],
    region: 'los-lagos',
    alcance: 'nacional',
    ubicacion: null,
    resumen_actual:
      'Gremios anuncian un paro con posibles cortes en la Ruta 5. Podría afectar el abastecimiento de combustible y alimentos en la región.',
    cita_oficial: null,
    actualizaciones: [
      { hora: ago(170), texto: 'Posibles cortes en la Ruta 5; podría afectar el abastecimiento de combustible en la región.', fuente: 'Radio Bío-Bío', url: 'https://www.biobiochile.cl/' },
    ],
    creado_en: ago(170),
    actualizado_en: ago(170),
    fijado: true,
  },
];

if (withCritical) {
  eventos.unshift({
    id: 'alerta-roja-rio-lenca',
    tipo: 'alerta',
    categoria: 'emergencias',
    titulo: 'Alerta Roja en Puerto Montt por desborde del río Lenca',
    estado: 'en_curso',
    nivel: 'critico',
    historial_nivel: [{ nivel: 'critico', desde: ago(20) }],
    comunas: ['puerto-montt'],
    region: 'los-lagos',
    alcance: 'regional',
    ubicacion: PUERTO_MONTT,
    resumen_actual: 'Senapred declara Alerta Roja en la comuna por desborde del río.',
    cita_oficial: 'Evacuar la ribera del río Lenca',
    actualizaciones: [
      { hora: ago(40), texto: 'Vecinos reportan aumento del caudal del río Lenca.', fuente: 'Municipalidad de Puerto Montt', url: 'https://puertomontt.cl/' },
      { hora: ago(20), texto: 'Senapred declara Alerta Roja en la comuna por desborde del río.', fuente: 'Senapred', url: 'https://senapred.cl/' },
    ],
    creado_en: ago(40),
    actualizado_en: ago(20),
    fijado: true,
  });
}

const base = { region: 'los-lagos', alcance: 'regional' as const, cita_oficial: null, evento_id: null, validacion: 'no_aplica' as const };

const noticias: Noticia[] = [
  {
    ...base,
    id: 'alerta-calor-extremo',
    titulo: 'Alerta por calor extremo hasta esta tarde',
    resumen: 'La Dirección Meteorológica mantiene la alerta por calor extremo. Evita exponerte al sol en las horas de más calor.',
    categoria: 'clima',
    nivel: 'medio',
    comunas: [],
    provincia: null,
    fuente: { id: 'dmc', nombre: 'Dirección Meteorológica', tipo: 'oficial', url: 'https://www.meteochile.gob.cl/' },
    ubicacion: null,
    publicado_en: ago(120),
    detectado_en: ago(118),
    vigente_hasta: inMinutes(240),
  },
  {
    ...base,
    id: 'corte-luz-saesa-puerto-montt',
    titulo: 'Corte de luz programado en Puerto Montt',
    resumen: 'SAESA programó una desconexión por trabajos en la red eléctrica. Revisa en la fuente si tu sector está incluido y el horario.',
    categoria: 'servicios',
    nivel: 'medio',
    comunas: ['puerto-montt'],
    provincia: 'llanquihue',
    fuente: { id: 'saesa', nombre: 'SAESA', tipo: 'oficial', url: 'https://web.gruposaesa.cl/web/saesa/desconexiones-programadas' },
    ubicacion: null,
    publicado_en: ago(180),
    detectado_en: ago(175),
    vigente_hasta: null,
    datos: [
      { etiqueta: 'Cuándo', valor: '[Fecha y horario según SAESA]' },
      { etiqueta: 'Sectores', valor: '[Sectores según SAESA]' },
    ],
  },
  {
    ...base,
    id: 'incendio-relleno-la-laja',
    titulo: 'Controlado incendio en relleno sanitario La Laja',
    resumen: 'El fuego en el relleno de Puerto Varas quedó controlado y sin heridos. La recolección de basura sigue normal.',
    categoria: 'emergencias',
    nivel: 'medio',
    comunas: ['puerto-varas'],
    provincia: 'llanquihue',
    fuente: { id: 'municipios', nombre: 'Municipalidad de Puerto Varas', tipo: 'oficial', url: 'https://www.ptovaras.cl/' },
    ubicacion: null,
    publicado_en: ago(300),
    detectado_en: ago(295),
    vigente_hasta: null,
  },
  {
    ...base,
    id: 'luces-navidad-osorno',
    titulo: 'Encendido de luces de Navidad en Osorno',
    resumen: 'La municipalidad invita al encendido en la Plaza de Armas. Habrá cortes de tránsito en el centro durante el evento.',
    categoria: 'comunidad',
    nivel: 'informativo',
    comunas: ['osorno'],
    provincia: 'osorno',
    fuente: { id: 'municipios', nombre: 'Municipalidad de Osorno', tipo: 'oficial', url: 'https://www.imo.cl/' },
    ubicacion: null,
    publicado_en: ago(480),
    detectado_en: ago(470),
    vigente_hasta: null,
  },
  {
    ...base,
    id: 'resumen-semanal-seguridad',
    titulo: 'Resumen semanal de seguridad',
    resumen: 'Osorno: 4 robos a viviendas en Rahue Alto. Puerto Montt y Castro: [cifras por tipo y sector].',
    categoria: 'seguridad',
    nivel: 'informativo',
    comunas: [],
    provincia: null,
    fuente: { id: 'resumen', nombre: 'Carabineros y medios', tipo: 'medio', url: 'https://www.carabineros.cl/' },
    ubicacion: null,
    publicado_en: ago(4 * 24 * 60),
    detectado_en: ago(4 * 24 * 60),
    vigente_hasta: inMinutes(3 * 24 * 60),
  },
];

const activos: Activos = { generado_en: ago(3), region: 'los-lagos', eventos, noticias };

mkdirSync('data', { recursive: true });
writeFileSync('data/activos.json', JSON.stringify(activos, null, 2) + '\n');
console.log(`data/activos.json written (${eventos.length} events, ${noticias.length} news${withCritical ? ', with Crítico' : ''})`);
