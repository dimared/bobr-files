import {mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {expect, test} from 'vitest';

import {Files, removePermanently} from '../src/files';

async function fixture() {
    const dir = await mkdtemp(join(await realpath(tmpdir()), 'bobr-test-'));
    const path = (...parts: string[]) => join(dir, ...parts);
    const files = new Files();
    await mkdir(path('src'));
    await writeFile(path('index.ts'), 'demo');
    const listing = await files.list(dir);
    const id = (name: string) => listing.entries.find(entry => entry.name === name)!.id;
    return {files, dir, path, revision: listing.revision, folder: id('src'), file: id('index.ts')};
}

const check = test.extend<{workspace: Awaited<ReturnType<typeof fixture>>}>({
    workspace: async ({}, use) => {
        const workspace = await fixture();
        try {
            await use(workspace);
        } finally {
            await rm(workspace.dir, {recursive: true, force: true});
        }
    },
});

check('resolves terminal and clipboard paths against the current listing', async ({workspace: w}) => {
    expect(w.files.getPath(null)).toBe(w.dir);
    expect(w.files.getPath(w.file)).toBe(w.path('index.ts'));
    expect(await w.files.terminalDirectory(w.revision, w.folder)).toBe(w.path('src'));
    await expect(w.files.terminalDirectory(w.revision, w.file)).rejects.toThrow(/folder/);
    await w.files.list('src');
    await expect(w.files.terminalDirectory(w.revision)).rejects.toThrow(/Refresh/);
});

check('completes folders and filters hidden entries', async ({workspace: w}) => {
    await mkdir(w.path('.config'));
    expect(await w.files.suggest('S', false)).toEqual(['src/']);
    expect(await w.files.suggest('.', false)).toEqual([]);
    expect(await w.files.suggest('.', true)).toEqual(['.config/']);
});

check('rejects invalid names and preserves existing files', async ({workspace: w}) => {
    for (const name of ['', '.', '..', 'src/nested', 'bad\nname']) {
        await expect(w.files.create(w.revision, 'file', name)).rejects.toThrow(/name/);
    }
    await expect(w.files.create(w.revision, 'file', 'index.ts')).rejects.toThrow();
    await expect(w.files.rename(w.file, 'src')).rejects.toThrow();
    expect(await readFile(w.path('index.ts'), 'utf8')).toBe('demo');
});

check('copies only when requested and refuses conflicting drops', async ({workspace: w}) => {
    const drop = (copy: boolean) => w.files.importFiles([w.path('index.ts')], w.revision, w.folder, copy);
    expect(await drop(true)).toEqual({operation: 'copy', completed: 1, failures: []});
    await writeFile(w.path('index.ts'), 'changed');
    for (const copy of [true, false]) {
        const result = await drop(copy);
        expect(result.completed).toBe(0);
        expect(result.failures).toHaveLength(1);
    }
    expect(await readFile(w.path('src', 'index.ts'), 'utf8')).toBe('demo');
    expect(await readFile(w.path('index.ts'), 'utf8')).toBe('changed');
});

check('moves a local file and invalidates its old selection', async ({workspace: w}) => {
    const result = await w.files.importFiles([w.path('index.ts')], w.revision, w.folder, false);
    expect(result).toEqual({operation: 'move', completed: 1, failures: []});
    expect(await readFile(w.path('src', 'index.ts'), 'utf8')).toBe('demo');
    await expect(readFile(w.path('index.ts'))).rejects.toMatchObject({code: 'ENOENT'});
    expect(() => w.files.getPath(w.file)).toThrow();
});

check('prevents moving or copying a folder into itself', async ({workspace: w}) => {
    const drop = (copy: boolean) => w.files.importFiles([w.path('src')], w.revision, w.folder, copy);
    await expect(drop(false)).rejects.toThrow(/itself/);
    expect((await drop(true)).failures).toHaveLength(1);
});

check('checks file identity again after deletion confirmation', async ({workspace: w}) => {
    const cancel = await w.files.remove([w.file], async () => false, removePermanently);
    expect(cancel.cancelled).toBe(true);
    const result = await w.files.remove([w.file], async () => {
        await rename(w.path('index.ts'), w.path('saved'));
        await writeFile(w.path('index.ts'), 'replacement');
        return true;
    }, removePermanently);
    expect(result.failures).toHaveLength(1);
    expect(await readFile(w.path('index.ts'), 'utf8')).toBe('replacement');
});

check('counts nested files without following links during size calculation or removal', async ({workspace: w}) => {
    await mkdir(w.path('src', 'lib'));
    await writeFile(w.path('src', 'lib', 'main'), 'abc');
    await symlink(w.path('index.ts'), w.path('src', 'alias'));
    expect(await w.files.folderMetric(w.folder, 'count')).toBe(2);
    expect(await w.files.folderMetric(w.folder, 'size')).toBe(3);
    const result = await w.files.remove([w.folder], async () => true, removePermanently);
    expect(result.completed).toBe(1);
    expect(await readFile(w.path('index.ts'), 'utf8')).toBe('demo');
});
