// Crítico and Alto cases, shared by the classification and the second reading: when one list
// changes, the other must not lag behind (it did once, and the second reading lowered the new cases).
export const CRITICO_CASOS = 'alerta roja, evacuación, alerta o evacuación por tsunami, volcán en alerta EAV 3 o más';

export const ALTO_CASOS =
  'alerta amarilla, un incendio activo de cualquier tipo (forestal, de una casa o un edificio, de un relleno o vertedero), ' +
  'esté o no cerca de zonas pobladas (un incendio es un fuego concreto en un lugar; refuerzos, prohibiciones de quemas, ' +
  'prevención o balances de la temporada no son un incendio), Ruta 5, Ruta 215, Ruta 226, Carretera Austral o paso ' +
  'Cardenal Samoré cortados, barcazas del canal de Chacao suspendidas, un corte de agua o de luz no programado que sigue ' +
  'afectando a un sector o una comuna, sea del tamaño que sea, un corte de agua o de luz programado para hoy';

/** What opens an event, shared by the classification and the regrouping. */
export const INCIDENTE_RULE =
  'un incidente real que está pasando o acaba de pasar en un lugar y que termina (un incendio, un corte de luz o de agua ' +
  'no programado, una ruta cortada, una alerta declarada por la autoridad, un volcán, un temporal con daños), su tipo: ' +
  'incendio, alerta, corte_luz, corte_agua, ruta, volcan, clima u otro. No son eventos (van como "ninguno"): pronósticos, ' +
  'medidas preventivas, la llegada de recursos, planes, inspecciones, advertencias generales ("Pronostican lluvias", ' +
  '"Delegan acciones preventivas ante el calor", "Llega avión de Conaf", "Alertan por cicuta"). Los cortes programados, ' +
  'avisos, trámites y el resto: "ninguno".';

/** How an incident is, shared by the classification and the regrouping. Finished is final (events.ts). */
export const ESTADO_RULE =
  'en_curso solo si la fuente dice que sigue (sigue, aún sin agua, se extiende), seguimiento (el servicio ya está volviendo, ' +
  'con restricción, alerta rebajada) o finalizado solo si la fuente dice explícitamente que el incidente terminó (incendio ' +
  'controlado, apagado o extinguido; suministro repuesto o normalizado; ruta habilitada; alerta cancelada). Un corte cuya ' +
  'reposición se extiende, se atrasa o tiene nuevo plazo sigue en_curso: todavía no se arregla.';
