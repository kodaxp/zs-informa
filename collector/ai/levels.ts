// Crítico and Alto cases, shared by the classification and the second reading: when one list
// changes, the other must not lag behind (it did once, and the second reading lowered the new cases).
export const CRITICO_CASOS = 'alerta roja, evacuación, alerta o evacuación por tsunami, volcán en alerta EAV 3 o más';

export const ALTO_CASOS =
  'alerta amarilla, un incendio activo de cualquier tipo (forestal, de una casa o un edificio, de un relleno o vertedero), ' +
  'esté o no cerca de zonas pobladas (un incendio es un fuego concreto en un lugar; refuerzos, prohibiciones de quemas, ' +
  'prevención o balances de la temporada no son un incendio), Ruta 5, Ruta 215, Ruta 226, Carretera Austral o paso ' +
  'Cardenal Samoré cortados, barcazas del canal de Chacao suspendidas, un corte de agua o de luz no programado que sigue ' +
  'afectando a un sector o una comuna, sea del tamaño que sea, un corte de agua o de luz programado para hoy';
