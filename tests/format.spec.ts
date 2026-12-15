import { expect, test } from '@playwright/test';
import { FORMAT_VERSION, PROJECT_FORMAT, folderOf, newManifest, parseManifest, safeFolderName, serializeManifest } from '../src/lib/project/format';

test('a manifest is saved with a fixed key order and read back', () => {
  const m = newManifest('  Island Test ');
  const text = serializeManifest(m);
  expect(text).toBe(`{\n  "format": "${PROJECT_FORMAT}",\n  "version": ${FORMAT_VERSION},\n  "name": "Island Test",\n  "unit": "cm",\n  "snap": 5\n}\n`);
  expect(parseManifest(text)).toEqual(m);
  const inches = newManifest('Inch game', 'in');
  expect(inches.snap).toBeCloseTo(3.175);
  expect(parseManifest(serializeManifest(inches))).toEqual(inches);
});

test('a version 1 manifest (Stage 1) is brought forward to centimetres', () => {
  const m = parseManifest(`{"format":"${PROJECT_FORMAT}","version":1,"name":"Old"}`);
  expect(m).toEqual({ format: PROJECT_FORMAT, version: FORMAT_VERSION, name: 'Old', unit: 'cm', snap: 5 });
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
