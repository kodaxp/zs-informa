import { readFileSync } from 'node:fs';
import type { Provincia } from '../src/domain/types.ts';

export interface Localidad {
  nombre: string;
  /** Also a common word: only counts with regional context. */
  ambigua?: boolean;
}

export interface Comuna {
  id: string;
  nombre: string;
  provincia: Provincia;
  lat: number;
  lng: number;
  ambigua?: boolean;
  localidades: Localidad[];
}

export interface ComunasConfig {
  region: { id: string; nombre: string; menciones: string[] };
  provincias: { id: Provincia; nombre: string; menciones: string[] }[];
  comunas: Comuna[];
}

const CONFIG_DIR = new URL('../config/', import.meta.url);

export function readConfig<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, CONFIG_DIR), 'utf8')) as T;
}

export function loadComunas(): ComunasConfig {
  return readConfig<ComunasConfig>('comunas.json');
}
