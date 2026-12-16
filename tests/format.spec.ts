import { expect, test } from '@playwright/test';
import { FORMAT_VERSION, PROJECT_FORMAT, folderOf, newManifest, parseManifest, safeFolderName, serializeManifest } from '../src/lib/project/format';
import { defaultPlayers } from '../src/lib/things/model';

test('a manifest is saved with a fixed key order and read back', () => {
  const m = newManifest('  Island Test ');
  const text = serializeManifest(m);
  expect(text.startsWith(`{\n  "format": "${PROJECT_FORMAT}",\n  "version": ${FORMAT_VERSION},\n  "name": "Island Test",\n  "unit": "cm",\n  "snap": 5,\n  "players": {\n    "min": 2,\n    "max": 4,\n    "seats": [\n`)).toBe(true);
  expect(JSON.parse(text).players.seats[0]).toEqual({ name: 'Player 1', color: '#fc3f3f' });
  expect(parseManifest(text)).toEqual(m);
  const inches = newManifest('Inch game', 'in');
  expect(inches.snap).toBeCloseTo(3.175);
  expect(parseManifest(serializeManifest(inches))).toEqual(inches);
});

test('a version 1 manifest (Stage 1) is brought forward to centimetres', () => {
  const m = parseManifest(`{"format":"${PROJECT_FORMAT}","version":1,"name":"Old"}`);
  expect(m).toEqual({ format: PROJECT_FORMAT, version: FORMAT_VERSION, name: 'Old', unit: 'cm', snap: 5, players: defaultPlayers() });
});

test('a version 2 manifest (Stage 2) is brought forward with 2 to 4 players', () => {
  const m = parseManifest(`{"format":"${PROJECT_FORMAT}","version":2,"name":"G","unit":"in","snap":3.175}`);
  expect(m.unit).toBe('in');
  expect(m.players).toEqual(defaultPlayers());
});

test('a version 4 manifest (Stage 4) is brought forward with nothing else changed: its project simply has no rules yet', () => {
  const players = { min: 2, max: 3, seats: [{ name: 'North', color: '#002657' }, { name: 'South', color: '#fc3f3f' }, { name: 'East', color: '#d9a441' }] };
  const m = parseManifest(JSON.stringify({ format: PROJECT_FORMAT, version: 4, name: 'G', unit: 'cm', snap: 5, players }));
  expect(m).toEqual({ format: PROJECT_FORMAT, version: 5, name: 'G', unit: 'cm', snap: 5, players });
});

test('players are made sound: counts from 1 to 12, lowest not above highest, one seat per player', () => {
  const m = parseManifest(`{"format":"${PROJECT_FORMAT}","version":3,"name":"G","players":{"min":5,"max":3,"seats":[{"name":"North","color":"#00FF00"},{"name":"","color":"red"}]}}`);
  expect(m.players.min).toBe(3);
  expect(m.players.max).toBe(3);
  expect(m.players.seats).toEqual([
    { name: 'North', color: '#00ff00' },
    { name: 'Player 2', color: '#3d6fb6' },
    { name: 'Player 3', color: '#d9a441' },
  ]);
  expect(parseManifest(`{"format":"${PROJECT_FORMAT}","version":3,"players":{"min":0,"max":40}}`).players.max).toBe(12);
});

test('a version 2 manifest with an unknown unit or a bad step gets the defaults', () => {
  const m = parseManifest(`{"format":"${PROJECT_FORMAT}","version":2,"name":"G","unit":"furlongs","snap":-1}`);
  expect(m.unit).toBe('cm');
  expect(m.snap).toBe(5);
});

test('manifests that are not projects, or are from a newer app, are refused', () => {
  expect(() => parseManifest('not json')).toThrow('not valid JSON');
  expect(() => parseManifest('[]')).toThrow('does not hold a project');
  expect(() => parseManifest('{"format":"other","version":1}')).toThrow('not a Board Game Design Sandbox project');
  expect(() => parseManifest(`{"format":"${PROJECT_FORMAT}","version":0}`)).toThrow('no valid version');
  expect(() => parseManifest(`{"format":"${PROJECT_FORMAT}","version":${FORMAT_VERSION + 1}}`)).toThrow('newer version');
});

test('a manifest with no name gets one', () => {
  expect(parseManifest(`{"format":"${PROJECT_FORMAT}","version":1}`).name).toBe('Untitled game');
});

test('files are placed in the project folders by their first part', () => {
  expect(folderOf('rules/robber.txt')?.key).toBe('rules');
  expect(folderOf('assets/art/a.png')?.key).toBe('assets');
  expect(folderOf('rules')).toBeUndefined();
  expect(folderOf('notes.md')).toBeUndefined();
});

test('folder names made from game names are safe', () => {
  expect(safeFolderName('My: Game/2')).toBe('My Game 2');
  expect(safeFolderName('..hidden')).toBe('hidden');
  expect(safeFolderName('   ')).toBe('Untitled game');
});
