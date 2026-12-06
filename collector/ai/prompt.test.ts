import { describe, expect, it } from 'vitest';
import type { Candidato } from '../filter.ts';
import { buildPrompt, parseAiResponse, RESPONSE_SCHEMA, SYSTEM_INSTRUCTION } from './prompt.ts';

const cand = (over: Partial<Candidato> = {}): Candidato => ({
  id: 'a1',
  fuente: { id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: 'https://example.cl/a' },
  medio: 'El Llanquihue',
  titulo: 'Corte de agua en Frutillar',
  texto: 'Suralis informa corte hasta las 18:00.',
  publicado_en: '2026-12-04T12:00:00.000Z',
  detectado_en: '2026-12-04T12:05:00.000Z',
  comunas: ['frutillar'],
  provincia: 'llanquihue',
  region: 'los-lagos',
  alcance: 'regional',
  ubicacion: null,
  categoria_sugerida: 'servicios',
  nivel_oficial: null,
  uso: 'publicar',
  ...over,
});

const ok = {
  id: 'a1',
  descartar: false,
  motivo: null,
  porque: null,
  repetida_de: null,
  categoria: 'servicios',
  nivel: 'medio',
  puntajes: { urgencia: 3, alcance: 2 },
  comunas: ['frutillar'],
  efecto_regional: null,
  titulo: 'Corte de agua en Frutillar hasta las 18:00',
  resumen: 'Suralis informa un corte de agua en Frutillar hasta las 18:00.',
  cita_oficial: null,
  vigente_desde: null,
  vigente_hasta: '2026-12-04T21:00:00.000Z',
  tipo_evento: 'ninguno',
  estado_evento: null,
  evento_id: null,
  relacionadas: [],
};

describe('buildPrompt', () => {
  it('sends each candidate with its id, source and text, and the published titles', () => {
    const prompt = buildPrompt([cand()], [{ id: 'p9', titulo: 'Alerta por calor extremo' }]);
    expect(prompt).toContain('"id":"a1"');
    expect(prompt).toContain('Suralis informa corte hasta las 18:00.');
    expect(prompt).toContain('El Llanquihue');
    expect(prompt).toContain('p9: Alerta por calor extremo');
  });

  it('marks title-only items so the summary adds nothing beyond the title', () => {
    const prompt = buildPrompt([cand({ texto: '' })], []);
    expect(prompt).toContain('"solo_titulo":true');
    expect(SYSTEM_INSTRUCTION).toContain('Si solo_titulo es true, resumen es ""');
    expect(SYSTEM_INSTRUCTION).toContain('El titulo sigue la regla del titulo usando solo lo que dice el título original');
    expect(SYSTEM_INSTRUCTION).toContain('puedes agregar la comuna solo si está en comunas_detectadas');
    expect(SYSTEM_INSTRUCTION).toContain('No agregues horas, plazos, cifras ni causas que el título no diga');
    expect(SYSTEM_INSTRUCTION).not.toContain('se reescribe corto y sin adjetivos');
  });

  it('defines the official instruction: who gives it, what it asks, copied word for word', () => {
    expect(SYSTEM_INSTRUCTION).toContain('cita_oficial: una instrucción que una autoridad o el servicio afectado (Senapred, Carabineros, Bomberos, Conaf, Seremi, municipio, Suralis, SAESA, Armada)');
    expect(SYSTEM_INSTRUCTION).toContain('Copiada tal cual del texto, una sola frase, sin comillas');
    expect(SYSTEM_INSTRUCTION).toContain('si el texto la cuenta ("Suralis recomendó dejar correr el agua unos momentos antes de tomarla"), copia solo la instrucción');
    expect(SYSTEM_INSTRUCTION).toContain('Declaraciones, opiniones o balances no son instrucciones: null');
    expect(buildPrompt([cand()], [])).toContain('"solo_titulo":false');
  });

  it('asks the national question only for national items', () => {
    expect(buildPrompt([cand()], [])).not.toContain('efecto_regional: responde');
    expect(buildPrompt([cand({ alcance: 'nacional', comunas: [] })], [])).toContain('efecto_regional: responde');
    expect(buildPrompt([cand({ alcance: 'nacional', comunas: [] })], [])).toContain('en los próximos 7 días, o trae un plazo o una fecha concreta (postular a un bono hasta el 31, un alza desde enero');
    expect(buildPrompt([cand({ alcance: 'nacional', comunas: [] })], [])).not.toContain('esta semana');
  });

  it('keeps the closed category list without sports', () => {
    const categorias = RESPONSE_SCHEMA.properties.items.items.properties.categoria.enum;
    expect(categorias).toEqual(['emergencias', 'servicios', 'clima', 'comunidad', 'seguridad']);
  });
});

describe('parseAiResponse', () => {
  it('returns the valid result for each requested id', () => {
    expect(parseAiResponse({ items: [ok] }, ['a1'])).toEqual(new Map([['a1', ok]]));
  });

  it('leaves out an answer with damaged text, so it is retried, and decodes copied entities', () => {
    expect(parseAiResponse({ items: [{ ...ok, titulo: 'Acopio de le\u0011a en Alerce' }] }, ['a1']).size).toBe(0);
    expect(parseAiResponse({ items: [{ ...ok, resumen: 'Acopio de le\u0011a.' }] }, ['a1']).size).toBe(0);
    expect(parseAiResponse({ items: [{ ...ok, titulo: 'Fin de a&ntilde;o' }] }, ['a1']).get('a1')?.titulo).toBe('Fin de año');
  });

  it('keeps the written reason of a discard, and null when it is missing', () => {
    const discarded = { ...ok, descartar: true, motivo: 'irrelevante', porque: ' Reunión institucional sin efecto práctico. ' };
    expect(parseAiResponse({ items: [discarded] }, ['a1']).get('a1')!.porque).toBe('Reunión institucional sin efecto práctico.');
    const { porque: _, ...without } = discarded;
    expect(parseAiResponse({ items: [without] }, ['a1']).get('a1')!.porque).toBeNull();
  });

  it('asks for the reason of each discard and to lead with the practical part of a controversy or anniversary', () => {
    expect(SYSTEM_INSTRUCTION).toContain('porque: si descartas, una frase corta');
    expect(SYSTEM_INSTRUCTION).toContain('se publica si trae algo práctico');
    expect(SYSTEM_INSTRUCTION).toContain('el titulo y el resumen parten por eso práctico');
    expect(SYSTEM_INSTRUCTION).toContain('Una actividad que ya ocurrió (ceremonia, celebración, inauguración, desfile) se descarta como "aniversario", salvo que deje algo que la gente pueda hacer después');
  });

  it('allows the name and description only in searches for missing people', () => {
    expect(SYSTEM_INSTRUCTION).toContain('Nunca escribas nombres de víctimas ni de detenidos');
    expect(SYSTEM_INSTRUCTION).toContain('Excepción: en la búsqueda de una persona extraviada');
    expect(SYSTEM_INSTRUCTION).toContain('Si es menor de edad, solo cuando la búsqueda la difunden Carabineros o la PDI');
  });

  it('raises the cases that cut off the region or affect people today', () => {
    expect(SYSTEM_INSTRUCTION).toContain('un incendio activo de cualquier tipo (forestal, de una casa o un edificio, de un relleno o vertedero), esté o no cerca de zonas pobladas');
    expect(SYSTEM_INSTRUCTION).not.toContain('incendio en combate cerca de zonas pobladas');
    expect(SYSTEM_INSTRUCTION).toContain('alerta o evacuación por tsunami');
    expect(SYSTEM_INSTRUCTION).toContain('barcazas del canal de Chacao suspendidas');
    expect(SYSTEM_INSTRUCTION).toContain('Ruta 5, Ruta 215, Ruta 226, Carretera Austral o paso Cardenal Samoré cortados');
    expect(SYSTEM_INSTRUCTION).toContain('un corte de agua o de luz programado para hoy');
    expect(SYSTEM_INSTRUCTION).toContain('cortes de servicios programados para otro día');
  });

  it('asks only for urgency and reach, with a defined scale', () => {
    expect(Object.keys(RESPONSE_SCHEMA.properties.items.items.properties.puntajes.properties)).toEqual(['urgencia', 'alcance']);
    expect(SYSTEM_INSTRUCTION).toContain('urgencia: 5 hay que actuar ahora, 4 hoy, 3 en los próximos días, 2 en semanas, 1 no pide nada');
    expect(SYSTEM_INSTRUCTION).toContain('alcance: a cuántas personas esto les cambia algo o les pide algo. 5 toda la región, 4 una comuna completa o más, 3 varios sectores o barrios, 2 un sector, una calle o un grupo, 1 pocas personas');
    expect(SYSTEM_INSTRUCTION).toContain('Si no le cambia nada a nadie (una ceremonia, un balance, un reconocimiento), 1');
    expect(SYSTEM_INSTRUCTION).not.toContain('cercania');
  });

  it('asks for the communes where it happens and sends the detected ones as a hint', () => {
    expect(buildPrompt([cand({ comunas: ['osorno'] })], [])).toContain('"comunas_detectadas":["osorno"]');
    expect(SYSTEM_INSTRUCTION).toContain('donde ocurre o a las que afecta, no las que se nombran de paso');
    expect(SYSTEM_INSTRUCTION).toContain('comunas_detectadas: las que encontró el buscador de lugares');
  });

  it('drops results for ids that were not asked, and malformed ones', () => {
    const res = parseAiResponse({ items: [{ ...ok, id: 'zz' }, { id: 'a1', descartar: 'no' }] }, ['a1']);
    expect(res.size).toBe(0);
  });

  it('removes unknown communes and clamps scores', () => {
    const res = parseAiResponse(
      { items: [{ ...ok, comunas: ['frutillar', 'santiago'], puntajes: { urgencia: 9, alcance: 0, cercania: 3 } }] },
      ['a1'],
    );
    expect(res.get('a1')).toMatchObject({ comunas: ['frutillar'], puntajes: { urgencia: 5, alcance: 1 } });
  });

  it('rejects a kept item without title or summary', () => {
    expect(parseAiResponse({ items: [{ ...ok, resumen: '  ' }] }, ['a1']).size).toBe(0);
    expect(parseAiResponse({ items: [{ ...ok, titulo: '' }] }, ['a1'], new Set(['a1'])).size).toBe(0);
  });

  it('accepts an empty summary for title-only items', () => {
    expect(parseAiResponse({ items: [{ ...ok, resumen: '' }] }, ['a1'], new Set(['a1'])).get('a1')?.resumen).toBe('');
  });

  it('reads times without a zone as Chile time and keeps times with a zone', () => {
    const r = parseAiResponse({ items: [{ ...ok, vigente_desde: '2026-12-08T09:00', vigente_hasta: '2026-12-08T23:59' }] }, ['a1']).get('a1')!;
    expect(r.vigente_desde).toBe('2026-12-08T12:00:00.000Z');
    expect(r.vigente_hasta).toBe('2026-12-09T02:59:00.000Z');
    expect(parseAiResponse({ items: [{ ...ok, vigente_hasta: '2026-12-04T23:55:00-03:00' }] }, ['a1']).get('a1')?.vigente_hasta).toBe('2026-12-05T02:55:00.000Z');
    expect(parseAiResponse({ items: [{ ...ok, vigente_desde: 'el martes' }] }, ['a1']).get('a1')?.vigente_desde).toBeNull();
  });

  it('opens events only for real incidents and lets follow-ups leave the state as it is', () => {
    expect(SYSTEM_INSTRUCTION).toContain('No son eventos (van como "ninguno"): pronósticos, medidas preventivas, la llegada de recursos, planes, inspecciones, advertencias generales');
    expect(SYSTEM_INSTRUCTION).toContain('en_curso solo si la fuente dice que sigue');
    expect(SYSTEM_INSTRUCTION).toContain('un incendio es un fuego concreto en un lugar; refuerzos, prohibiciones de quemas, prevención o balances de la temporada no son un incendio');
    expect(SYSTEM_INSTRUCTION).toContain('Una nota que no dice cómo está el incidente (una investigación, compensaciones, críticas, una querella, un balance): null, y el estado no cambia');
  });

  it('asks for start and end only for something that starts and ends, in Chile time', () => {
    expect(RESPONSE_SCHEMA.properties.items.items.required).toContain('vigente_desde');
    expect(SYSTEM_INSTRUCTION).toContain('vigente_desde y vigente_hasta: solo para algo que empieza y termina (un corte, una alerta, una calle cerrada, una restricción)');
    expect(SYSTEM_INSTRUCTION).toContain('Hora de Chile, formato "AAAA-MM-DDTHH:MM" sin zona horaria');
    expect(SYSTEM_INSTRUCTION).toContain('Si solo dice el día: vigente_desde a las 00:00 y vigente_hasta a las 23:59 de ese día');
    expect(SYSTEM_INSTRUCTION).toContain('Un alza, un plazo, un anuncio o un proyecto: los dos null');
  });

  it('rejects an invalid date for vigente_hasta by setting it to null', () => {
    expect(parseAiResponse({ items: [{ ...ok, vigente_hasta: 'mañana' }] }, ['a1']).get('a1')?.vigente_hasta).toBeNull();
  });

  it('returns nothing for a response that is not an object with items', () => {
    expect(parseAiResponse('hola', ['a1']).size).toBe(0);
  });
});

describe('events in the classification call', () => {
  it('defines each category with examples and settles the doubtful cases', () => {
    expect(SYSTEM_INSTRUCTION).toContain('emergencias: riesgo para personas o bienes ahora');
    expect(SYSTEM_INSTRUCTION).toContain('servicios: algo que deja de funcionar o cambia');
    expect(SYSTEM_INSTRUCTION).toContain('clima: pronósticos, alertas y avisos meteorológicos');
    expect(SYSTEM_INSTRUCTION).toContain('comunidad: actividades, eventos y anuncios sin urgencia');
    expect(SYSTEM_INSTRUCTION).toContain('seguridad: delitos que piden una acción');
    expect(SYSTEM_INSTRUCTION).toContain('Si hay riesgo para personas, emergencias');
  });

  it('lists the open events so updates join them instead of being discarded as repeated', () => {
    const prompt = buildPrompt([cand()], [], [
      { id: 'e-1', tipo: 'incendio', titulo: 'Incendio forestal en Alerce', comunas: ['puerto-montt'], estado: 'en_curso' },
    ]);
    expect(prompt).toContain('e-1 [incendio, en_curso] Incendio forestal en Alerce (puerto-montt)');
    expect(SYSTEM_INSTRUCTION).toContain('no la descartes como "repetida"');
    expect(SYSTEM_INSTRUCTION).toContain('corte de agua o de luz no programado que sigue afectando');
    expect(SYSTEM_INSTRUCTION).toContain('planes, evaluaciones, proyectos, obras futuras o trámites administrativos son informativo');
    expect(buildPrompt([cand()], [])).toContain('No hay eventos abiertos.');
  });

  it('finishes an event only when the source says the incident ended, and lists finished events for later notes', () => {
    expect(SYSTEM_INSTRUCTION).toContain('finalizado solo si la fuente dice explícitamente que el incidente terminó (incendio controlado, apagado o extinguido; suministro repuesto o normalizado; ruta habilitada; alerta cancelada)');
    expect(SYSTEM_INSTRUCTION).toContain('Si el evento está finalizado, solo para notas posteriores sobre ese mismo incidente');
    const prompt = buildPrompt([cand()], [], [{ id: 'e-2', tipo: 'corte_agua', titulo: 'Corte de agua en Osorno', comunas: ['osorno'], estado: 'finalizado' }]);
    expect(prompt).toContain('e-2 [corte_agua, finalizado] Corte de agua en Osorno (osorno)');
  });

  it('says what day and time it is in Chile, and when each item was published in Chile time', () => {
    const prompt = buildPrompt([cand({ publicado_en: '2026-12-04T17:54:48.000Z' })], [], [], new Date('2026-12-06T21:46:00Z'));
    expect(prompt).toContain('Ahora en Chile: domingo, 6 de diciembre de 2026, 18:46.');
    expect(prompt).toContain('"publicado_en":"2026-12-04 14:54 (hora de Chile)"');
  });

  it('reads the event type, state and suggested event', () => {
    const raw = { items: [{ ...ok, tipo_evento: 'incendio', estado_evento: 'seguimiento', evento_id: 'e-1' }] };
    const r = parseAiResponse(raw, ['a1']).get('a1');
    expect([r?.tipo_evento, r?.estado_evento, r?.evento_id]).toEqual(['incendio', 'seguimiento', 'e-1']);
  });

  it('treats a missing or unknown event type as no event', () => {
    const raw = { items: [{ ...ok, tipo_evento: 'terremoto', estado_evento: 'raro', evento_id: '' }] };
    const r = parseAiResponse(raw, ['a1']).get('a1');
    expect([r?.tipo_evento, r?.estado_evento, r?.evento_id]).toEqual(['ninguno', null, null]);
  });

  it('reads the published news about the same incident, ignoring anything that is not an id', () => {
    const raw = { items: [{ ...ok, tipo_evento: 'corte_agua', relacionadas: ['p1', 7, '', 'p2'] }] };
    expect(parseAiResponse(raw, ['a1']).get('a1')?.relacionadas).toEqual(['p1', 'p2']);
    expect(SYSTEM_INSTRUCTION).toContain('relacionadas:');
  });
});
