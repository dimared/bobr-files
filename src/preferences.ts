import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';

import {app} from 'electron';

import type {Preferences, StartupFolder} from './api';

type Stored = Omit<Preferences, 'version'>;
const defaultSettings: Stored = {autoUpdates: false, startupFolder: {mode: 'home'}, terminal: null};
const settingsFile = () => join(app.getPath('userData'), 'settings.json');

function readStartupFolder(value: unknown): StartupFolder {
    if (value && typeof value === 'object' && 'mode' in value) {
        if (value.mode === 'last') return {mode: 'last'};
        if (value.mode === 'custom' && 'path' in value && typeof value.path === 'string' &&
            isAbsolute(value.path) && !value.path.includes('\0')) {
            return {mode: 'custom', path: value.path};
        }
    }
    return defaultSettings.startupFolder;
}

function read(): Stored {
    try {
        const value = JSON.parse(readFileSync(settingsFile(), 'utf8'));
        return {autoUpdates: value.autoUpdates === true, startupFolder: readStartupFolder(value.startupFolder),
            terminal: typeof value.terminal === 'string' && isAbsolute(value.terminal) ? value.terminal : null};
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return defaultSettings;
        throw new Error('Could not read settings.');
    }
}

export function preferences(): Preferences {
    return {...read(), version: app.getVersion()};
}

export function savePreferences(change: Partial<Stored>): Preferences {
    const next = {...read(), ...change};
    mkdirSync(app.getPath('userData'), {recursive: true});
    const file = settingsFile();
    const temp = file + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(next), {mode: 0o600, flag: 'wx'});
    renameSync(temp, file);
    return preferences();
}
