// Writing rules shared by every call that writes a title and a summary (classification, combined coverage,
// event rewrite), so a card reads the same whichever step wrote it.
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
