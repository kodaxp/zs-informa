import { describe, expect, it } from 'vitest';
import { COVERAGE_SYSTEM } from './coverage.ts';
import { SYSTEM_INSTRUCTION } from './prompt.ts';
import { REWRITE_SYSTEM } from './rewrite.ts';
import { aiText, garbledWords, SUMMARY_RULE, TITLE_RULE } from './writing.ts';

describe('title rule', () => {
  it('asks for a short title that leads with the effect on people and the place', () => {
    expect(TITLE_RULE).toContain('máximo 80 caracteres');
    expect(TITLE_RULE).toContain('Parte por lo que le pasa a la gente');
    expect(TITLE_RULE).toContain('comuna o sector');
    expect(TITLE_RULE).toContain('sin signos de exclamación ni preguntas');
    expect(TITLE_RULE).toContain('sin el nombre del medio');
  });

  it('is the same rule in the classification, coverage and event rewrite calls', () => {
    for (const system of [SYSTEM_INSTRUCTION, COVERAGE_SYSTEM, REWRITE_SYSTEM]) {
      expect(system).toContain(`- titulo: ${TITLE_RULE}`);
      expect(system).not.toContain('titulo: corto, informativo');
    }
  });

  it('keeps the latest state in event titles', () => {
    expect(REWRITE_SYSTEM).toContain('Incluye el estado más reciente');
  });
});

describe('summary rule', () => {
  it('asks for a short summary that completes the title: who, until when, what to do, who said it', () => {
    expect(SUMMARY_RULE).toContain('2 a 4 frases, máximo 400 caracteres');
    expect(SUMMARY_RULE).toContain('No repite el título: lo completa');
    expect(SUMMARY_RULE).toContain('Primero a quiénes afecta y hasta cuándo');
    expect(SUMMARY_RULE).toContain('qué hacer, solo si el texto lo dice (horarios, desvíos, teléfonos, dónde informarse)');
    expect(SUMMARY_RULE).toContain('no inventes cifras, horas, lugares, causas, recomendaciones ni declaraciones');
  });

  it('is the same rule in the classification, coverage and event rewrite calls', () => {
    for (const system of [SYSTEM_INSTRUCTION, COVERAGE_SYSTEM, REWRITE_SYSTEM]) {
      expect(system).toContain(`- resumen: ${SUMMARY_RULE}`);
      expect(system).not.toContain('3 a 4 líneas');
    }
  });

  it('keeps what each call adds: every outlet in coverage, the latest state in events', () => {
    expect(COVERAGE_SYSTEM).toContain('Si un medio trae un dato que los otros no traen');
    expect(REWRITE_SYSTEM).toContain('la primera frase es el estado más reciente');
    expect(REWRITE_SYSTEM).toContain('Si solo hay títulos, el resumen solo puede juntar lo que dicen esos títulos');
  });
});

describe('aiText', () => {
  it('trims and decodes entities the model copied', () => {
    expect(aiText('  Fiestas de fin de a&ntilde;o ')).toBe('Fiestas de fin de año');
    expect(aiText('Primera línea.\nSegunda.')).toBe('Primera línea.\nSegunda.');
  });

  it('rejects empty and damaged text (a control character where a letter was)', () => {
    expect(aiText('  ')).toBeNull();
    expect(aiText(3)).toBeNull();
    expect(aiText('Centro de acopio de le\u0011a en Alerce')).toBeNull();
  });
});

describe('garbledWords', () => {
  it('finds words mixing letters and digits that the source does not have', () => {
    const source = 'Inician Programa para Pequeñas Localidades en Cochamó con $1.597 millones. Casos de COVID19 y la Ruta 5.';
    expect(garbledWords('Inician programa en Cocham3', source)).toEqual(['Cocham3']);
    expect(garbledWords('Programa en Cochamó por $1.597 millones; COVID19 en la Ruta 5 y el 4G', source)).toEqual(['4G']);
    expect(garbledWords('Sin cifras raras', source)).toEqual([]);
  });
});
