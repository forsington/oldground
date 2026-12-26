import { describe, expect, it } from 'vitest';
import { cross, dot, fromLatLon, normalize, platesAt, rotate, toLatLon } from '../src/core/math';

const about = (axis: number[], deg: number) => {
  const a = (deg * Math.PI) / 360, u = normalize(axis);
  return [u[0] * Math.sin(a), u[1] * Math.sin(a), u[2] * Math.sin(a), Math.cos(a)];
};

describe('sphere maths', () => {
  it('turns latitude and longitude into vectors and back', () => {
    for (const [lat, lon] of [[0, 0], [63.8, 20.3], [-45, -170], [89, 12]]) {
      const [a, b] = toLatLon(fromLatLon(lat, lon));
      expect(a).toBeCloseTo(lat, 6);
      expect(b).toBeCloseTo(lon, 6);
    }
  });
  it('rotates about the north pole as an increase in longitude', () => {
    const [lat, lon] = toLatLon(rotate(about([0, 0, 1], 30), 0, fromLatLon(10, 20)));
    expect(lat).toBeCloseTo(10, 6);
    expect(lon).toBeCloseTo(50, 6);
  });
  it('undoes a rotation with its inverse and keeps lengths', () => {
    const q = about([1, 2, -0.5], 77), v = fromLatLon(33, -120);
    const there = rotate(q, 0, v), back = rotate(q, 0, there, true);
    expect(dot(there, there)).toBeCloseTo(1, 10);
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(v[i], 10);
  });
  it('gives an east, north, up frame that is right-handed', () => {
    expect(cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
  });
});

describe('plates in time', () => {
  // one plate that turns 2 degrees about the pole every million years, for 10 million years
  const table = new Float32Array(11 * 4);
  for (let t = 0; t <= 10; t++) table.set(about([0, 0, 1], 2 * t), t * 4);
  const out = new Float32Array(4);
  it('hits the table at whole millions of years', () => {
    platesAt(table, 1, 10, 7, out);
    expect(toLatLon(rotate(out, 0, [1, 0, 0]))[1]).toBeCloseTo(14, 3);
  });
  it('moves smoothly in between', () => {
    platesAt(table, 1, 10, 3.25, out);
    expect(toLatLon(rotate(out, 0, [1, 0, 0]))[1]).toBeCloseTo(6.5, 3);
  });
  it('stays inside the table at both ends', () => {
    platesAt(table, 1, 10, 10, out);
    expect(toLatLon(rotate(out, 0, [1, 0, 0]))[1]).toBeCloseTo(20, 3);
    platesAt(table, 1, 10, -3, out);
    expect(out[3]).toBeCloseTo(1, 6);
  });
});
