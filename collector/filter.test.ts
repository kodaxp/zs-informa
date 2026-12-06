import { describe, expect, it } from 'vitest';
import { loadComunas, type Exclusiones, type FuenteConfig, readConfig } from './config.ts';
import { createFilter, type SourcedItem } from './filter.ts';
import { createPlaceDetector } from './places.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

const GOOGLE: FuenteConfig = { id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: 'https://news.google.com/', lector: 'rss', cada_min: 10, feeds: [] };
const SENAPRED: FuenteConfig = { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'https://senapred.cl/', lector: 'telegram', cada_min: 10, categoria: 'emergencias', feeds: [] };
const NACIONAL: FuenteConfig = {
  id: 'nacional', nombre: 'Noticias nacionales', tipo: 'medio', url: 'https://news.google.com/', lector: 'rss', cada_min: 30, alcance: 'nacional', feeds: [],
  palabras_clave: ['paro', 'feriado', 'ley', 'bono', 'alza', 'cambio de horario', 'elecciones', 'alerta nacional'],
};
const MUNI_PM: FuenteConfig = { id: 'municipios', nombre: 'Municipalidad de Puerto Montt', tipo: 'oficial', url: 'https://puertomontt.cl/', lector: 'rss', cada_min: 60, categoria: 'comunidad', feeds: [] };

function setup(ventanaHoras?: number) {
  return createFilter({
    detectPlaces: createPlaceDetector(loadComunas()),
    exclusiones: readConfig<Exclusiones>('exclusiones.json'),
    now: NOW,
    seen: new Set(),
    ventanaHoras,
  });
}

const item = (over: Partial<SourcedItem> = {}): SourcedItem => ({
  titulo: 'Corte de agua en Frutillar',
  texto: '',
  url: 'https://example.cl/a',
  publicado_en: hoursAgo(1),
  medio: 'Diario Llanquihue',
  fuente: GOOGLE,
  ...over,
});

describe('discard without AI', () => {
  it('drops repeated links and repeated titles', () => {
    const evaluate = setup();
    expect(evaluate(item()).motivo).toBeUndefined();
    expect(evaluate(item()).motivo).toBe('duplicado');
    expect(evaluate(item({ url: 'https://otro.cl/b', titulo: 'CORTE de agua en Frutillar' })).motivo).toBe('duplicado');
  });

  it('drops items older than 48 hours', () => {
    expect(setup()(item({ publicado_en: hoursAgo(49) })).motivo).toBe('antiguo');
  });

  it('accepts older items when the window is widened for a backfill', () => {
    expect(setup(168)(item({ publicado_en: hoursAgo(100) })).motivo).toBeUndefined();
    expect(setup(168)(item({ publicado_en: hoursAgo(169) })).motivo).toBe('antiguo');
  });

  it('drops items from outside the region even if they mention Ruta 5', () => {
    expect(setup()(item({ titulo: 'Choque de Carabineros en la Ruta 5, km 22, en Lampa' })).motivo).toBe('fuera_de_region');
  });

  it('drops excluded topics and sports', () => {
    const evaluate = setup();
    expect(evaluate(item({ titulo: 'Farándula: concejal de Osorno canta en festival' })).motivo).toBe('exclusion');
    expect(evaluate(item({ titulo: 'Deportes Puerto Montt gana el campeonato', url: 'https://example.cl/d' })).motivo).toBe('deporte');
  });

  it('drops obituaries, but keeps a death in an emergency and court rulings', () => {
    const evaluate = setup();
    expect(evaluate(item({ titulo: 'Falleció Don. Elean Serón Paredes', texto: 'Velatorio en Maullín.', url: 'https://example.cl/o1' })).motivo).toBe('exclusion');
    expect(evaluate(item({ titulo: 'Falleció la Sra. Cristina Bustamante Núñez', texto: 'Puerto Montt.', url: 'https://example.cl/o2' })).motivo).toBe('exclusion');
    // A ruling can carry practical information; the AI decides whether it matters.
    expect(evaluate(item({ titulo: 'Corte de Apelaciones ordena a Suralis reponer el agua en Osorno', url: 'https://example.cl/c1' })).candidato).toBeDefined();
    expect(evaluate(item({ titulo: 'Conductor falleció en accidente en la Ruta 5 en Purranque', url: 'https://example.cl/a1' })).candidato).toBeDefined();
  });

  it('keeps the commune of a municipal feed when the text names no place', () => {
    const r = setup()(item({ titulo: 'Convocatoria Foodtrucks', fuente: MUNI_PM, comuna: 'puerto-montt' }));
    expect(r.candidato).toMatchObject({ comunas: ['puerto-montt'], provincia: 'llanquihue', alcance: 'regional' });
  });
});

describe('national news', () => {
  it('passes national items with a practical-effect keyword, with no commune', () => {
    const r = setup()(item({ titulo: 'Camioneros anuncian paro nacional desde el lunes', fuente: NACIONAL }));
    expect(r.candidato).toMatchObject({ alcance: 'nacional', comunas: [], provincia: null });
  });

  it('drops national items without a practical-effect keyword', () => {
    expect(setup()(item({ titulo: 'Senadores discuten en comisión', fuente: NACIONAL })).motivo).toBe('nacional_sin_efecto');
  });

  it('treats a national-feed item that names a commune as regional', () => {
    const r = setup()(item({ titulo: 'Incendio en Castro, Chiloé', fuente: NACIONAL }));
    expect(r.candidato).toMatchObject({ alcance: 'regional', comunas: ['castro'] });
  });
});

describe('classification by rules', () => {
  it('uses the source category first, then keywords', () => {
    const evaluate = setup();
    expect(evaluate(item({ titulo: 'Recomendaciones para Osorno', fuente: SENAPRED })).candidato?.categoria_sugerida).toBe('emergencias');
    expect(evaluate(item({ titulo: 'Incendio forestal en Puerto Octay', url: 'u1' })).candidato?.categoria_sugerida).toBe('emergencias');
    expect(evaluate(item({ titulo: 'Sistema frontal traerá lluvia a Ancud', url: 'u2' })).candidato?.categoria_sugerida).toBe('clima');
    expect(evaluate(item({ titulo: 'Corte de luz programado en Calbuco', url: 'u3' })).candidato?.categoria_sugerida).toBe('servicios');
    expect(evaluate(item({ titulo: 'Marea roja en Chonchi', url: 'u4' })).candidato?.categoria_sugerida).toBe('comunidad');
    expect(evaluate(item({ titulo: 'Nueva plaza en Quemchi', url: 'u5' })).candidato?.categoria_sugerida).toBeNull();
  });

  it('takes the official level from Senapred alerts only', () => {
    const evaluate = setup();
    const senapred = (titulo: string, url: string) => evaluate(item({ titulo, url, fuente: SENAPRED, medio: null }));
    expect(senapred('Se declara Alerta Roja para Puerto Montt por desborde', 's1').candidato?.nivel_oficial).toBe('critico');
    expect(senapred('Alerta Amarilla para la Región de Los Lagos por incendio', 's2').candidato?.nivel_oficial).toBe('alto');
    expect(senapred('Alerta Temprana Preventiva para la Región de Los Lagos por calor', 's3').candidato?.nivel_oficial).toBe('medio');
    expect(senapred('¡ATENCIÓN! EVACÚE sector Lenca, comuna de Puerto Montt', 's4').candidato?.nivel_oficial).toBe('critico');
    expect(evaluate(item({ titulo: 'Alerta Roja en Puerto Montt', url: 'm1' })).candidato?.nivel_oficial).toBeNull();
  });

  it('keeps police news only for the weekly summary unless it asks something of people', () => {
    const evaluate = setup();
    expect(evaluate(item({ titulo: 'Homicidio frustrado en Rahue Alto, Osorno', url: 'p1' })).candidato).toMatchObject({
      categoria_sugerida: 'seguridad',
      uso: 'resumen_seguridad',
    });
    expect(evaluate(item({ titulo: 'Buscan a joven con presunta desgracia en Osorno', url: 'p2' })).candidato).toMatchObject({
      categoria_sugerida: 'seguridad',
      uso: 'publicar',
    });
  });

  it('builds the candidate with source, id and detection time', () => {
    const r = setup()(item());
    expect(r.candidato).toMatchObject({
      fuente: { id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: 'https://example.cl/a' },
      medio: 'Diario Llanquihue',
      titulo: 'Corte de agua en Frutillar',
      region: 'los-lagos',
      detectado_en: NOW.toISOString(),
      ubicacion: { lat: -41.1258, lng: -73.0604 },
      uso: 'publicar',
    });
    expect(r.candidato?.id).toMatch(/^[0-9a-f]{16}$/);
  });
});
