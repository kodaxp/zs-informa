// Title rule shared by every call that writes a title (classification, combined coverage, event rewrite),
// so a card reads the same whichever step wrote it.
export const TITLE_RULE =
  'máximo 80 caracteres. Parte por lo que le pasa a la gente: qué, dónde (comuna o sector) y, si se sabe, hasta cuándo. ' +
  'Sin adjetivos, sin signos de exclamación ni preguntas, sin el nombre del medio ni de quien lo informa, ' +
  'salvo que esa institución sea parte del hecho ("Senapred declara alerta roja en Chaitén"). ' +
  'Bien: "Corte de luz en Rahue Alto, Osorno, hasta las 18:00". ' +
  'Mal: "SAESA informa interrupción del suministro", "¿Qué pasará con el agua en Castro?".';
