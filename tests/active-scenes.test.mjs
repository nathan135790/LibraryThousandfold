import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

test('ships only the gate and aligned atrium floors as scene templates', () => {
  const dir = new URL('../data/scenes/', import.meta.url);
  assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('.json')).sort(), [
    'grand-gate.json',
    'grand-library-first-floor-atrium.json',
    'grand-library-second-floor.json'
  ]);
  const importer = readFileSync(new URL('../scripts/import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(importer, /\b(?:importInterior|importExpandedInterior|expandSceneGeometry|interiorImported|expandedInteriorImported)\b/);
  assert.match(importer, /importAtriumFirstFloor/);
  assert.match(importer, /importSecondFloor/);
  assert.ok(existsSync(new URL('../assets/maps/grand-library-first-floor.webp', import.meta.url)),
    'retain the original background for already imported world scenes');
});
