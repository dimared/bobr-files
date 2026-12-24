import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, test, vi} from 'vitest';

import type {Entry} from '../src/api';
import {fileRows, pathSegments} from '../src/file-view';
import {preferences, savePreferences} from '../src/preferences';
import {checkUpdates} from '../src/updates';
import {connectSmb} from '../src/volumes';

const app = vi.hoisted(() => ({getPath: vi.fn(), getVersion: () => '0.14.0'}));
vi.mock('electron', () => ({app}));
afterEach(() => {
    vi.unstubAllGlobals();
    app.getPath.mockReset();
});

test('keeps spaces and Unicode in clickable path segments', () => {
    expect(pathSegments('/Work/Мой проект/')).toEqual([
        {label: '/', path: '/'},
        {label: 'Work', path: '/Work'},
        {label: 'Мой проект', path: '/Work/Мой проект'},
    ]);
});

test('sorts numerically within type groups and puts unknown sizes last', () => {
    const entries: Entry[] = ['v10.ts', 'docs', 'v2.ts'].map((name, i) => ({
        name, id: name, kind: i === 1 ? 'directory' : 'file', size: i === 1 ? null : i,
        modified: null, actionable: true, hidden: false,
    }));
    const rows = fileRows(entries, {key: 'name', direction: 'ascending'}, true);
    expect(rows.map(row => row.kind === 'group' ? row.count : row.entry.name))
        .toEqual([1, 'docs', 2, 'v2.ts', 'v10.ts']);
    const sizes = fileRows(entries, {key: 'size', direction: 'descending'}, false);
    expect(sizes.map(row => row.kind === 'entry' && row.entry.size)).toEqual([2, 0, null]);
});

test.each(['https://server', 'smb://', 'smb://server/share?x', 'smb://server/#folder', 'smb://user:pass@server/share'])(
    'rejects invalid SMB input %s before mounting', async address => {
        await expect(connectSmb(address, new AbortController().signal)).rejects.toThrow(/address|credentials/);
    },
);

test('persists preferences and ignores invalid startup paths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bobr-prefs-'));
    app.getPath.mockReturnValue(dir);
    try {
        expect(preferences().autoUpdates).toBe(false);
        savePreferences({autoUpdates: true});
        savePreferences({startupFolder: {mode: 'custom', path: dir}});
        expect(preferences()).toMatchObject({autoUpdates: true, startupFolder: {mode: 'custom', path: dir}});
        await writeFile(join(dir, 'settings.json'), '{"startupFolder":{"mode":"custom","path":"relative"}}');
        expect(preferences().startupFolder).toEqual({mode: 'home'});
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});

test.each([['0.9.9', 'current'], ['0.14.0', 'current'], ['0.14.1', 'available'], ['1.0.0', 'available']])(
    'compares stable release %s by version component', async (version, state) => {
        vi.stubGlobal('fetch', async () => Response.json({tag_name: 'v' + version}));
        expect(await checkUpdates()).toMatchObject({state, version});
    },
);

test('distinguishes missing releases from a private repository', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, {status: 404}));
    vi.stubGlobal('fetch', fetch);
    await expect(checkUpdates()).rejects.toThrow(/unavailable/);
    fetch.mockResolvedValueOnce(new Response(null, {status: 404})).mockResolvedValueOnce(Response.json({}));
    expect(await checkUpdates()).toEqual({state: 'empty'});
});
