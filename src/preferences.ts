import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';

import {app, safeStorage} from 'electron';

import type {Preferences} from './api';

type Stored = {autoUpdates: boolean; terminal: string | null; encryptedToken?: string};
const settingsFile = () => join(app.getPath('userData'), 'settings.json');

function read(): Stored {
    try {
        const value = JSON.parse(readFileSync(settingsFile(), 'utf8'));
        return {autoUpdates: value.autoUpdates === true,
            terminal: typeof value.terminal === 'string' && isAbsolute(value.terminal) ? value.terminal : null,
            encryptedToken: typeof value.encryptedToken === 'string' ? value.encryptedToken : undefined};
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {autoUpdates: false, terminal: null};
        throw new Error('Could not read settings.');
    }
}

export function preferences(): Preferences {
    const {terminal, autoUpdates, encryptedToken} = read();
    return {terminal, autoUpdates, hasToken: Boolean(encryptedToken), version: app.getVersion()};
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

export function saveToken(value: string) {
    if (!value) return savePreferences({encryptedToken: undefined});
    if (value.length > 1024 || /\s/.test(value)) throw new Error('Enter a valid GitHub access token.');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS Keychain is unavailable.');
    return savePreferences({encryptedToken: safeStorage.encryptString(value).toString('base64')});
}

export function releaseToken(): string | undefined {
    const {encryptedToken} = read();
    return encryptedToken ? safeStorage.decryptString(Buffer.from(encryptedToken, 'base64')) : undefined;
}
