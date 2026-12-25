import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const PUBLIC = new URL('../public/', import.meta.url);
const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('simgeler açılabilen PNG dosyalarıdır ve boyları manifestte yazanla aynı', () => {
  const png = readdirSync(PUBLIC).filter((f) => f.endsWith('.png'));
  assert.ok(png.length >= 6);
  for (const file of png) {
    const b = readFileSync(new URL(file, PUBLIC));
    assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file}: PNG imzası bozuk`);
    assert.equal(b.subarray(-8, -4).toString('latin1'), 'IEND', `${file}: dosya yarım`);
    const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
    const said = /-(\d+)(?:-maskable)?\.png$/.exec(file);
    assert.deepEqual([w, h], said ? [Number(said[1]), Number(said[1])] : [192, 192], file);
  }
  const ico = readFileSync(new URL('tj-icon-v6.ico', PUBLIC));
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3]);
});

test('manifest ve sayfa yalnızca var olan simgeleri gösterir', () => {
  const files = new Set(readdirSync(PUBLIC).filter((f) => /\.(png|ico|svg)$/.test(f)));
  const used = [...`${config}\n${page}`.matchAll(/["'](?:%BASE_URL%)?\/([\w.-]+\.(?:png|ico|svg))["']/g)].map((m) => m[1]);
  assert.ok(used.length >= 10);
  used.forEach((f) => assert.ok(files.has(f), `${f} yok`));
  files.forEach((f) => assert.ok(used.includes(f), `${f} kullanılmıyor`));
});
