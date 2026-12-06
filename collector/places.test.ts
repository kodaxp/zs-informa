import { describe, expect, it } from 'vitest';
import { loadComunas } from './config.ts';
import { createPlaceDetector } from './places.ts';

const detect = createPlaceDetector(loadComunas());

describe('detectPlaces', () => {
  it('finds a commune through one of its localities', () => {
    expect(detect('Osorno: cortes de agua no programados en Rahue Alto')).toMatchObject({
      comunas: ['osorno'],
      provincia: 'osorno',
      enRegion: true,
    });
    expect(detect('Incendio estructural en Entre Lagos').comunas).toEqual(['puyehue']);
  });

  it('ignores accents and case', () => {
    expect(detect('Alerta en PUERTO MONTT y Quellon').comunas).toEqual(['puerto-montt', 'quellon']);
  });

  it('rejects places outside the region even when the road is the same', () => {
    expect(detect('Choque de Carabineros en la Ruta 5, km 22, en Lampa')).toMatchObject({
      comunas: [],
      enRegion: false,
    });
  });

  it('does not take the Los Lagos commune of Los Ríos as the region', () => {
    expect(detect('Corte de luz en la comuna de Los Lagos, Región de Los Ríos').enRegion).toBe(false);
  });

  it('accepts a region-wide mention with no commune', () => {
    expect(detect('Alerta Temprana Preventiva para la Región de Los Lagos por calor extremo')).toEqual({
      comunas: [],
      provincia: null,
      enRegion: true,
      ubicacion: null,
    });
  });

  it('accepts a province mention with no commune', () => {
    expect(detect('Cortes de luz en Chiloé por el temporal')).toMatchObject({
      comunas: [],
      provincia: 'chiloe',
      enRegion: true,
    });
  });

  it('needs regional context for names that are also common words or surnames', () => {
    expect(detect('El diputado Juan Castro presentó un proyecto').enRegion).toBe(false);
    expect(detect('Corte de luz en Castro, Chiloé').comunas).toEqual(['castro']);
  });

  it('accepts an ambiguous name when the source query is about that commune', () => {
    expect(detect('Incendio forestal en Alerce').enRegion).toBe(false);
    expect(detect('Incendio forestal en Alerce', { comuna: 'puerto-montt' }).comunas).toEqual(['puerto-montt']);
  });

  it('finds the communes of a regional road by its number', () => {
    expect(detect('Corte de la Ruta 215 por accidente').comunas).toEqual(['osorno', 'puyehue']);
    expect(detect('Taco en la ruta V-505 hacia Nueva Braunau').comunas).toEqual(['puerto-varas']);
    expect(detect('Cierran el bypass de la W-55 por socavón').comunas).toEqual(['castro', 'dalcahue']);
    // Whole words only: U-40 is not U-400.
    expect(detect('Corte en la ruta U-400').enRegion).toBe(false);
  });

  it('needs regional context for the Carretera Austral, which also crosses Aysén', () => {
    expect(detect('Derrumbe corta la Carretera Austral').enRegion).toBe(false);
    expect(detect('Derrumbe corta la Carretera Austral en Hualaihué')).toMatchObject({ provincia: 'palena', enRegion: true });
    expect(detect('Derrumbe corta la Carretera Austral en Hualaihué').comunas).toContain('hualaihue');
    expect(detect('Derrumbe corta la Carretera Austral', { comuna: 'chaiten' }).comunas).toEqual(['chaiten']);
  });

  it('counts a street only for its commune, and only when the source is about that commune', () => {
    expect(detect('Cierran calle Ramírez frente a la Plaza de Armas', { comuna: 'osorno' }).comunas).toEqual(['osorno']);
    expect(detect('Cierran calle Ramírez frente a la Plaza de Armas').enRegion).toBe(false);
    // Streets with the same name in several communes do not add the others.
    expect(detect("Cortan calle O'Higgins en Osorno por desfile").comunas).toEqual(['osorno']);
    expect(detect('Desvíos en calle San Martín por feria', { comuna: 'castro' }).comunas).toEqual(['castro']);
    expect(detect('Taco en avenida Mackenna por obras', { comuna: 'osorno' }).comunas).toEqual(['osorno']);
  });

  it('needs the street type before a street name, which is often a surname or a common word', () => {
    expect(detect('El canciller Francisco Pérez Mackenna anuncia consulado móvil', { comuna: 'osorno' }).enRegion).toBe(false);
    expect(detect('Crucero de 285 metros recala en Valparaíso', { comuna: 'puerto-montt' }).enRegion).toBe(false);
  });

  it('leaves the province empty when communes span several provinces', () => {
    expect(detect('Lluvias en Osorno y Puerto Montt')).toMatchObject({
      comunas: ['osorno', 'puerto-montt'],
      provincia: null,
    });
  });

  it('returns the first commune center as the location', () => {
    expect(detect('Corte de agua en Frutillar').ubicacion).toEqual({ lat: -41.1258, lng: -73.0604 });
  });
});

describe('fixed commune of a source', () => {
  it('is used only when the text names no place', () => {
    expect(detect('Convocatoria Foodtrucks', { fija: 'puerto-montt' }).comunas).toEqual(['puerto-montt']);
    expect(detect('Operativo en Frutillar', { fija: 'puerto-montt' }).comunas).toEqual(['frutillar']);
  });
});

describe('query hint and ambiguous commune names', () => {
  it('does not accept an ambiguous commune name just because the query was about it', () => {
    expect(detect('Arrancó la cosecha de cerezas en Río Negro, Argentina', { comuna: 'rio-negro' }).enRegion).toBe(false);
    expect(detect('Los goles fueron del argentino Nicolás Castro', { comuna: 'castro' }).enRegion).toBe(false);
  });
});

describe('query with regional context', () => {
  it('vouches for an ambiguous commune name when the search itself had regional context', () => {
    expect(detect('Alertan por cicuta en distintos sectores de Castro', { comuna: 'castro', contexto: true }).comunas).toEqual([
      'castro',
    ]);
  });
});
