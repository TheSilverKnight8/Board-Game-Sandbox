import { expect, test } from '@playwright/test';
import { zipSync } from 'fflate';
import { packFiles, unpackFiles } from '../src/lib/project/pack';

const enc = (s: string) => new TextEncoder().encode(s);
const files = () =>
  new Map<string, Uint8Array>([
    ['rules/robber.txt', enc('on roll(dice)')],
    ['manifest.json', enc('{"format":"board-game-design-sandbox","version":1,"name":"T"}\n')],
    ['assets/a.png', new Uint8Array([137, 80, 78, 71, 0, 1, 2])],
  ]);

test('packing and unpacking gives back the same files', () => {
  const out = unpackFiles(packFiles(files()));
  expect([...out.keys()].sort()).toEqual(['assets/a.png', 'manifest.json', 'rules/robber.txt']);
  for (const [path, data] of files()) expect([...out.get(path)!]).toEqual([...data]);
});

test('packing the same files twice gives the same bytes', () => {
  expect([...packFiles(files())]).toEqual([...packFiles(files())]);
});

test('hidden files are left out of a pack', () => {
  const f = files();
  f.set('.git/HEAD', enc('ref'));
  f.set('rules/.DS_Store', enc('x'));
  expect([...unpackFiles(packFiles(f)).keys()].sort()).toEqual(['assets/a.png', 'manifest.json', 'rules/robber.txt']);
});

test('a zip with everything in one folder is read from inside it', () => {
  const zip = zipSync({ 'My Game/manifest.json': enc('{}'), 'My Game/rules/r.txt': enc('x'), '__MACOSX/My Game/._r.txt': enc('junk') });
  expect([...unpackFiles(zip).keys()].sort()).toEqual(['manifest.json', 'rules/r.txt']);
});

test('packs that are not projects or reach outside their folder are refused', () => {
  expect(() => unpackFiles(enc('not a zip'))).toThrow('not a zip');
  expect(() => unpackFiles(zipSync({ 'notes.txt': enc('x') }))).toThrow('no manifest.json');
  expect(() => unpackFiles(zipSync({ 'manifest.json': enc('{}'), '../evil.txt': enc('x') }))).toThrow('outside its folder');
  expect(() => packFiles(new Map([['rules/a.txt', enc('x')]]))).toThrow('no manifest');
});
