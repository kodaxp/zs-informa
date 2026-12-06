// Writing rules shared by every call that writes a title and a summary (classification, combined coverage,
// event rewrite), so a card reads the same whichever step wrote it.
import { decodeEntities } from '../text.ts';

export const TITLE_RULE =
  'máximo 80 caracteres. Parte por lo que le pasa a la gente: qué, dónde (comuna o sector) y, si se sabe, hasta cuándo. ' +
  'Sin adjetivos, sin signos de exclamación ni preguntas, sin el nombre del medio ni de quien lo informa, ' +
  'salvo que esa institución sea parte del hecho ("Senapred declara alerta roja en Chaitén"). ' +
  'Bien: "Corte de luz en Rahue Alto, Osorno, hasta las 18:00". ' +
  'Mal: "SAESA informa interrupción del suministro", "¿Qué pasará con el agua en Castro?".';

export const SUMMARY_RULE =
  '2 a 4 frases, máximo 400 caracteres. No repite el título: lo completa. ' +
  'Primero a quiénes afecta y hasta cuándo; después qué hacer, solo si el texto lo dice (horarios, desvíos, teléfonos, dónde informarse); ' +
  'al final quién lo informó. Sin adjetivos. ' +
  'Usa solo lo que dicen los títulos y textos que recibes: no inventes cifras, horas, lugares, causas, recomendaciones ni declaraciones.';

/** A control character where a letter should be: one answer wrote "le\u0011a" for "leña". */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const isDamaged = (v: unknown): boolean => typeof v === 'string' && CONTROL.test(v);

/** Text written by the AI: trimmed, with entities it copied decoded; null when empty or damaged. */
export function aiText(v: unknown): string | null {
  if (typeof v !== 'string' || isDamaged(v)) return null;
  const s = decodeEntities(v).trim();
  return s || null;
}

const tokens = (s: string): string[] => s.normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const mixed = (w: string): boolean => /\p{L}/u.test(w) && /\p{N}/u.test(w);

/**
 * Words of AI text that mix letters and digits and are not in the source: one answer wrote
 * "Cocham3" for "Cochamó". Real ones ("COVID19", "4G") are kept when the source has them.
 */
export function garbledWords(text: string, source: string): string[] {
  const known = new Set(tokens(source).map((w) => w.toLowerCase()));
  return tokens(text).filter((w) => mixed(w) && !known.has(w.toLowerCase()));
}
