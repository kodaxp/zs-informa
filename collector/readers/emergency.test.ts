import { describe, expect, it } from 'vitest';
import { chileClock, feedPost } from '../config.ts';
import { parseDirectemar } from './directemar.ts';
import { parseSec, SEC_MIN_CLIENTES } from './sec.ts';
import { parseSuralis } from './suralis.ts';

// 2026-12-06 12:30 in Chile (summer time, UTC-3).
const NOW = new Date('2026-12-06T15:30:00Z');

describe('chile clock and POST bodies', () => {
  it('gives the Chile date and hour of an instant', () => {
    expect(chileClock(NOW)).toEqual({ anho: 2026, mes: 12, dia: 6, hora: 12, minuto: 30 });
    // Winter time (UTC-4): 03:10 UTC is still the previous day in Chile.
    expect(chileClock(new Date('2026-07-01T03:10:00Z'))).toEqual({ anho: 2026, mes: 6, dia: 30, hora: 23, minuto: 10 });
  });

  it('fills the date placeholders of a POST body with the Chile date and hour of the run', () => {
    const post = { anho: '{anho}', mes: '{mes}', dia: '{dia}', hora: '{hora}', otro: 'x' };
    expect(feedPost({ url: 'https://x', post }, NOW)).toBe('{"anho":2026,"mes":12,"dia":6,"hora":12,"otro":"x"}');
    expect(feedPost({ url: 'https://x', post: {} }, NOW)).toBe('{}');
    expect(feedPost({ url: 'https://x' }, NOW)).toBeUndefined();
  });
});

describe('parseSec', () => {
  const rows = [
    { NOMBRE_REGION: 'Antofagasta', NOMBRE_COMUNA: 'Calama', CLIENTES_AFECTADOS: 9000 },
    { NOMBRE_REGION: 'Los Lagos', NOMBRE_COMUNA: 'Calbuco', CLIENTES_AFECTADOS: 44 },
    { NOMBRE_REGION: 'Los Lagos', NOMBRE_COMUNA: 'Puerto Montt', CLIENTES_AFECTADOS: 1520 },
    { NOMBRE_REGION: 'Los Lagos', NOMBRE_COMUNA: 'Chaiten', CLIENTES_AFECTADOS: SEC_MIN_CLIENTES, NOMBRE_EMPRESA: 'SAESA' },
  ];

  it('keeps Los Lagos communes at or over the threshold, one item per commune and Chile day', () => {
    expect(SEC_MIN_CLIENTES).toBe(500);
    expect(parseSec(JSON.stringify(rows), NOW)).toEqual([
      {
        titulo: 'Corte de luz afecta a 1.520 clientes en Puerto Montt',
        texto: 'Según la SEC, a las 12:00 hay 1.520 clientes sin suministro eléctrico en Puerto Montt, región de Los Lagos.',
        url: 'https://www.sec.cl/#clientes-sin-luz/puerto-montt/2026-12-06',
        publicado_en: '2026-12-06T15:00:00.000Z',
        medio: null,
      },
      {
        titulo: 'Corte de luz afecta a 500 clientes en Chaiten',
        texto: 'Según la SEC, a las 12:00 hay 500 clientes sin suministro eléctrico en Chaiten, región de Los Lagos. Empresa distribuidora: SAESA.',
        url: 'https://www.sec.cl/#clientes-sin-luz/chaiten/2026-12-06',
        publicado_en: '2026-12-06T15:00:00.000Z',
        medio: null,
      },
    ]);
  });

  it('returns nothing for invalid or unexpected JSON', () => {
    expect(parseSec('<html>Error</html>', NOW)).toEqual([]);
    expect(parseSec('{"error":1}', NOW)).toEqual([]);
    expect(parseSec('[null, 3, {"NOMBRE_REGION":"Los Lagos"}]', NOW)).toEqual([]);
  });
});

describe('parseSuralis', () => {
  const outage = (over: Record<string, unknown> = {}) => ({
    idAviso: 25025327,
    numeroCorte: 151,
    idLocalidad: 21,
    nombreLocalidad: 'OSORNO',
    tipoCorte: 'Aviso de suspensión temporal de suministro no programada - Prolongacion',
    fechaCorte: '2026-12-04T00:00:00',
    horario: 'Desde las 16:00 hasta las 23:55 hrs.',
    horaInicio: '16:00',
    horaFin: '23:55',
    sectores: 'SECTOR RAHUE ALTO SUR\r\nDESDE CALLE PARINACOTA HASTA RUTA U-400 ENTRE CHACARILLAS Y CALLE BELLAVISTA',
    motivo: 'Falla de equipos: Reductoras de presión, bombas de elevación.',
    solicitante: '',
    ...over,
  });

  it('reads active outages in Los Lagos communes', () => {
    const body = JSON.stringify([
      outage(),
      outage({ idAviso: 25025330, nombreLocalidad: 'LOS LAGOS' }),
      outage({ idAviso: 25025331, nombreLocalidad: 'RIO BUENO' }),
      outage({
        idAviso: 25025328,
        sectores: 'SECTOR RAHUE ALTO NORTE DESDE RUTA U-400 HASTA CALLE MONTE VERDE, SE INCLUYE SECTOR RAHUE ALTO SUR',
      }),
      outage({
        idAviso: 25025340,
        nombreLocalidad: 'PUERTO MONTT',
        tipoCorte: 'Aviso de suspensión temporal de suministro programada',
        fechaCorte: '2026-12-07T00:00:00',
        horaInicio: '09:00',
        horaFin: '13:00',
        sectores: 'VILLA LOS COLONOS',
        motivo: 'Trabajos de mantención.',
      }),
    ]);
    expect(parseSuralis(body)).toEqual([
      {
        titulo: 'Corte de agua en sector Rahue Alto Sur, Osorno',
        texto:
          'Corte de agua no programado en Osorno (región de Los Lagos) el 04/12/2026, desde las 16:00 hasta las 23:55. ' +
          'Sectores: SECTOR RAHUE ALTO SUR; DESDE CALLE PARINACOTA HASTA RUTA U-400 ENTRE CHACARILLAS Y CALLE BELLAVISTA. ' +
          'Motivo: Falla de equipos: Reductoras de presión, bombas de elevación.',
        url: 'https://www.suralis.cl/#corte/25025327',
        publicado_en: '2026-12-04T19:00:00.000Z',
        medio: null,
      },
      {
        titulo: 'Corte de agua en sector Rahue Alto Norte, Osorno',
        texto:
          'Corte de agua no programado en Osorno (región de Los Lagos) el 04/12/2026, desde las 16:00 hasta las 23:55. ' +
          'Sectores: SECTOR RAHUE ALTO NORTE DESDE RUTA U-400 HASTA CALLE MONTE VERDE, SE INCLUYE SECTOR RAHUE ALTO SUR. ' +
          'Motivo: Falla de equipos: Reductoras de presión, bombas de elevación.',
        url: 'https://www.suralis.cl/#corte/25025328',
        publicado_en: '2026-12-04T19:00:00.000Z',
        medio: null,
      },
      {
        titulo: 'Corte de agua en Villa Los Colonos, Puerto Montt',
        texto:
          'Corte de agua programado en Puerto Montt (región de Los Lagos) el 07/12/2026, desde las 09:00 hasta las 13:00. ' +
          'Sectores: VILLA LOS COLONOS. Motivo: Trabajos de mantención.',
        url: 'https://www.suralis.cl/#corte/25025340',
        publicado_en: '2026-12-07T12:00:00.000Z',
        medio: null,
      },
    ]);
  });

  it('skips records without id or date and returns nothing for invalid JSON', () => {
    expect(parseSuralis(JSON.stringify([outage({ idAviso: null }), outage({ fechaCorte: 'x' })]))).toEqual([]);
    expect(parseSuralis('{"message":"error"}')).toEqual([]);
    expect(parseSuralis('<html>Error</html>')).toEqual([]);
  });
});

describe('parseDirectemar', () => {
  const restriction = (over: Record<string, unknown> = {}) => ({
    bahia: 117,
    FCinicio: '06 Dec 2026 10:48:00:000',
    FCTermino: null,
    tipo: 'TODOS',
    Detalle: 'VIENTO DE 12 NDS. ',
    Observacion: 'SE ESTABLECE CONDICIÓN DE PUERTO VARIABLE CON SGTES RESTRICCIONES: 1-. NAVEGACION DENTRO DE LA BAHIA NORMAL.',
    tiporestriccion: 'LIMITES OPERACIONALES',
    MotivoRestriccion: 'VIENTO',
    IDRestriccion: 99077,
    GLBahia: 'BAHÍA QUELLÓN',
    ...over,
  });

  it('reads restrictions of Los Lagos bays and names their commune', () => {
    const body = JSON.stringify({
      recordsets: [
        [
          restriction(),
          restriction({ IDRestriccion: 98997, GLBahia: 'CALETA MICHILLA' }),
          restriction({
            IDRestriccion: 99100,
            GLBahia: 'CANAL HORNOPIRÉN',
            FCinicio: '05 Dec 2026 07:05:00:000',
            Detalle: '-',
            Observacion: 'PUERTO CERRADO PARA NAVES MENORES',
            MotivoRestriccion: 'OLA - MAREJADA',
          }),
        ],
      ],
    });
    expect(parseDirectemar(body)).toEqual([
      {
        titulo: 'Restricción en el puerto de Bahía Quellón: viento',
        texto:
          'Se establece condición de puerto variable con sgtes restricciones: 1-. Navegacion dentro de la bahia normal. ' +
          'Viento de 12 nds. Vigente desde el 06/12/2026 a las 10:48 (comuna de Quellón, región de Los Lagos).',
        url: 'https://sitport.directemar.cl/#restriccion/99077',
        publicado_en: '2026-12-06T13:48:00.000Z',
        medio: null,
      },
      {
        titulo: 'Restricción en el puerto de Canal Hornopirén: ola - marejada',
        texto: 'Puerto cerrado para naves menores. Vigente desde el 05/12/2026 a las 07:05 (comuna de Hualaihué, región de Los Lagos).',
        url: 'https://sitport.directemar.cl/#restriccion/99100',
        publicado_en: '2026-12-05T10:05:00.000Z',
        medio: null,
      },
    ]);
  });

  it('returns nothing for invalid or unexpected JSON', () => {
    expect(parseDirectemar('<html>Error</html>')).toEqual([]);
    expect(parseDirectemar('{"recordsets":[]}')).toEqual([]);
    expect(parseDirectemar(JSON.stringify({ recordsets: [[restriction({ FCinicio: 'x' }), null]] }))).toEqual([]);
  });
});
