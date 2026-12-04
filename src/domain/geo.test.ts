import { describe, expect, it } from 'vitest';
import { distanceLabel, nearestCity } from './geo';

describe('nearestCity', () => {
  it('finds Puerto Montt for the Alerce sector', () => {
    const near = nearestCity({ lat: -41.398, lng: -72.903 });
    expect(near.city).toBe('Puerto Montt');
    expect(near.km).toBeGreaterThan(7);
    expect(near.km).toBeLessThan(11);
  });

  it('finds Castro in central Chiloé', () => {
    expect(nearestCity({ lat: -42.48, lng: -73.76 }).city).toBe('Castro');
  });
});

describe('distanceLabel', () => {
  it('rounds to whole kilometers', () => {
    expect(distanceLabel({ city: 'Osorno', km: 12.4 })).toBe('A 12 km de Osorno');
  });

  it('says "En" when it is inside the city', () => {
    expect(distanceLabel({ city: 'Osorno', km: 0.6 })).toBe('En Osorno');
  });
});
