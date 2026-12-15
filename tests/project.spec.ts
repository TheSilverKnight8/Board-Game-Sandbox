import { expect, test } from '@playwright/test';
import { browserPlatform, memoryDisk } from '../src/lib/platform/browser';
import { bytesToText, textToBytes } from '../src/lib/platform/bytes';
import { createProject, isDirty, openProject, packProject, pendingChanges, saveProject, unpackProject, withManifest } from '../src/lib/project/project';

// These run on the in-memory folders, which work like the Mac's for these calls.
const platform = browserPlatform;

test.beforeEach(() => {
  memoryDisk.files.clear();
  memoryDisk.dirs = new Set(['/']);
});

test('a new project is a folder with a manifest and the project folders', async () => {
  const p = await createProject(platform, '/Projects', 'Island: Test');
  expect(p.root).toBe('/Projects/Island Test');
  expect([...memoryDisk.files.keys()]).toEqual(['/Projects/Island Test/manifest.json']);
  for (const f of ['boards', 'types', 'templates', 'rules', 'tables', 'assets']) expect(memoryDisk.dirs.has(`/Projects/Island Test/${f}`)).toBe(true);
  expect(isDirty(p)).toBe(false);
});

test('a project is not made over a folder that has files in it', async () => {
  memoryDisk.write('/Projects/Taken/notes.txt', textToBytes('x'));
  await expect(createProject(platform, '/Projects', 'Taken')).rejects.toThrow('already exists');
});

test('saving writes only what changed, and deletes what went', async () => {
  memoryDisk.write('/P/G/manifest.json', textToBytes('{"format":"board-game-design-sandbox","version":1,"name":"G"}'));
  memoryDisk.write('/P/G/rules/a.txt', textToBytes('a'));
  memoryDisk.write('/P/G/rules/b.txt', textToBytes('b'));
  memoryDisk.write('/P/G/.git/HEAD', textToBytes('ref'));
  let p = await openProject(platform, '/P/G');
  expect([...p.files.keys()].sort()).toEqual(['manifest.json', 'rules/a.txt', 'rules/b.txt']);

  const files = new Map(p.files);
  files.delete('rules/b.txt');
  p = withManifest({ ...p, files }, { ...p.manifest, name: 'Renamed' });
  expect(pendingChanges(p)).toEqual({ write: ['manifest.json'], remove: ['rules/b.txt'] });

  const before = memoryDisk.files.get('/P/G/rules/a.txt');
  const result = await saveProject(platform, p);
  expect(result).toMatchObject({ written: 1, removed: 1 });
  expect(isDirty(result.project)).toBe(false);
  expect(memoryDisk.files.has('/P/G/rules/b.txt')).toBe(false);
  expect(memoryDisk.files.get('/P/G/rules/a.txt')).toBe(before);
  expect(JSON.parse(bytesToText(memoryDisk.files.get('/P/G/manifest.json')!)).name).toBe('Renamed');
  expect(memoryDisk.files.has('/P/G/.git/HEAD')).toBe(true);
});

test('a folder without a manifest does not open', async () => {
  memoryDisk.write('/P/Not/readme.txt', textToBytes('x'));
  await expect(openProject(platform, '/P/Not')).rejects.toThrow('has no manifest.json');
});

test('a packed project unpacks into a new folder named after the game', async () => {
  const p = await createProject(platform, '/P', 'Pack Me');
  await packProject(platform, p, '/Share/Pack Me.bgsandbox');
  const first = await unpackProject(platform, '/Share/Pack Me.bgsandbox', '/P');
  expect(first).toBe('/P/Pack Me 2');
  const second = await unpackProject(platform, '/Share/Pack Me.bgsandbox', '/P');
  expect(second).toBe('/P/Pack Me 3');
  expect((await openProject(platform, second)).manifest.name).toBe('Pack Me');
});
