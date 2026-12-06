// Domain model. Mirrors section 4 of the spec ("Modelo de datos"),
// with the decisions of 4 Dec 2026 (region, alcance, general event states).

export type Categoria = 'emergencias' | 'servicios' | 'clima' | 'comunidad' | 'seguridad' | 'deporte';
export type Nivel = 'critico' | 'alto' | 'medio' | 'informativo';
export type Provincia = 'osorno' | 'llanquihue' | 'chiloe' | 'palena';
export type Alcance = 'regional' | 'nacional';
export type EstadoEvento = 'en_curso' | 'seguimiento' | 'finalizado';
export type TipoEvento =
  | 'incendio'
  | 'alerta'
  | 'corte_luz'
  | 'corte_agua'
  | 'ruta'
  | 'volcan'
  | 'clima'
  | 'otro';

export interface Ubicacion {
  lat: number;
  lng: number;
}

export interface Fuente {
  id: string;
  nombre: string;
  tipo: 'oficial' | 'medio' | 'reporte';
  url: string;
}

/** AI scores from 1 to 5, to order news of the same level: how soon people must act, and how many it affects. */
export interface Puntajes {
  urgencia: number;
  alcance: number;
}

/** Another outlet that told the same story, with its own headline. */
export interface OtraFuente extends Fuente {
  titulo?: string;
}

export interface Noticia {
  id: string;
  titulo: string;
  resumen: string;
  categoria: Categoria;
  nivel: Nivel;
  comunas: string[];
  provincia: Provincia | null;
  region: string;
  alcance: Alcance;
  fuente: Fuente;
  cita_oficial: string | null;
  ubicacion: Ubicacion | null;
  publicado_en: string;
  detectado_en: string;
  /** When the effect starts (a scheduled cut), to raise the news on its day. Absent in news published before it existed. */
  vigente_desde?: string | null;
  vigente_hasta: string | null;
  evento_id: string | null;
  /** sin_verificar: the second reading could not run; the next run tries again while the news is recent. */
  validacion: 'no_aplica' | 'aprobada' | 'rebajada' | 'pendiente' | 'sin_verificar';
  /** The level proposed before a second reading that could not run, to check it again. */
  nivel_propuesto?: Nivel;
  /** Missing in news published before 6 Dec 2026. */
  puntajes?: Puntajes;
  /** Id of the news kept in its place: the same story told by another source (hidden from lists). */
  duplicada_de?: string;
  /** Other sources that told the same story (shown next to the source). */
  otras_fuentes?: OtraFuente[];
  /** Optional key facts shown on the news page (label -> value). */
  datos?: { etiqueta: string; valor: string }[];
}

export interface Actualizacion {
  hora: string;
  texto: string;
  fuente: string;
  url: string;
  /** Level of the news behind this update and whether its source is official (decide the event level). */
  nivel?: Nivel;
  oficial?: boolean;
}

// Assumption A1: categoria, region, alcance and cita_oficial are not listed
// in the spec's event model but the UI needs them.
export interface Evento {
  id: string;
  tipo: TipoEvento;
  categoria: Categoria;
  titulo: string;
  estado: EstadoEvento;
  nivel: Nivel;
  historial_nivel: { nivel: Nivel; desde: string }[];
  comunas: string[];
  region: string;
  alcance: Alcance;
  ubicacion: Ubicacion | null;
  resumen_actual: string;
  cita_oficial: string | null;
  actualizaciones: Actualizacion[];
  creado_en: string;
  actualizado_en: string;
  /** When it finished; later updates are post-incident notes that bring the card back to the list. */
  finalizado_en?: string;
  /** Water or power cut: the announced end time; once passed, the event is finished. */
  hasta?: string;
  fijado: boolean;
}

/** Shape of data/activos.json: what the home page reads. */
export interface Activos {
  generado_en: string;
  region: string;
  eventos: Evento[];
  noticias: Noticia[];
}
