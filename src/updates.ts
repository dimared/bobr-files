import {app} from 'electron';

import type {UpdateInfo} from './api';
import {releaseToken} from './preferences';

const repository = 'dimared/bobr-files';
const endpoint = 'https://api.github.com/repos/' + repository;
export const releasesPage = 'https://github.com/' + repository + '/releases/latest';
const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export async function checkUpdates(): Promise<UpdateInfo> {
    const token = releaseToken();
    const headers: Record<string, string> = {Accept: 'application/vnd.github+json', 'User-Agent': 'Bobr-Files'};
    if (token) headers.Authorization = 'Bearer ' + token;
    const options = {headers, redirect: 'error' as const, signal: AbortSignal.timeout(15000)};
    const response = await fetch(endpoint + '/releases/latest', options);
    if (response.status === 404) {
        const repo = await fetch(endpoint, options);
        if (repo.ok) return {state: 'empty'};
        throw new Error('Cannot access the release repository. For private releases, save a GitHub token with Contents read access.');
    }
    if (!response.ok) throw new Error('GitHub update check failed (HTTP ' + response.status + ').');
    const data = await response.json();
    if (typeof data.tag_name !== 'string' || !stableTag.test(data.tag_name)) throw new Error('Unexpected release version.');
    const version: string = data.tag_name.slice(1);
    const latest = version.split('.').map(Number);
    const current = app.getVersion().split('.').map(Number);
    const difference = latest.findIndex((part, i) => part !== current[i]);
    return {state: difference >= 0 && latest[difference] > current[difference] ? 'available' : 'current', version};
}
