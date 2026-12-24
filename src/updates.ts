import {execFile, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, rmSync} from 'node:fs';
import {lstat, mkdtemp, open, realpath, rm} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {promisify} from 'node:util';

import {app} from 'electron';

import type {UpdateInfo, UpdateProgress} from './api';
import {archiveName, stableTag, verifiedDigest} from './update-signature';

const repository = 'dimared/bobr-files';
const endpoint = 'https://api.github.com/repos/' + repository;
export const releasesPage = 'https://github.com/' + repository + '/releases/latest';
const run = promisify(execFile);
const maxZip = 512 * 1024 * 1024;

export async function checkUpdates(): Promise<UpdateInfo> {
    const headers = {Accept: 'application/vnd.github+json', 'User-Agent': 'Bobr-Files'};
    const options = {headers, redirect: 'error' as const, signal: AbortSignal.timeout(15000)};
    const response = await fetch(endpoint + '/releases/latest', options);
    if (response.status === 404) {
        const repo = await fetch(endpoint, options);
        if (repo.ok) return {state: 'empty'};
        throw new Error('GitHub releases are unavailable.');
    }
    if (!response.ok) throw new Error('GitHub update check failed (HTTP ' + response.status + ').');
    const data = await response.json();
    if (data.draft || data.prerelease || typeof data.tag_name !== 'string' || !stableTag.test(data.tag_name)) {
        throw new Error('Unexpected release version.');
    }
    const version: string = data.tag_name.slice(1);
    const latest = version.split('.').map(Number);
    const current = app.getVersion().split('.').map(Number);
    const difference = latest.findIndex((part, i) => part !== current[i]);
    if (difference < 0 || latest[difference] < current[difference]) return {state: 'current', version};
    const assets = new Set((data.assets ?? []).map((a: {name: string}) => a.name));
    const signed = [archiveName(version), 'SHA256SUMS', 'SHA256SUMS.sigstore.json'].every(name => assets.has(name));
    const notes = typeof data.body === 'string' ? data.body.trim().slice(0, 12000) : '';
    return {state: 'available', version, notes, signed};
}

async function asset(version: string, name: string, limit: number, write: (chunk: Uint8Array, percent: number) => Promise<void>) {
    const url = 'https://github.com/' + repository + '/releases/download/v' + version + '/' + name;
    const response = await fetch(url, {signal: AbortSignal.timeout(limit === maxZip ? 600000 : 30000)});
    const size = Number(response.headers.get('content-length'));
    if (!response.ok || !response.body || size > limit) throw new Error('Could not download ' + name + '.');
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
        const {done, value: chunk} = await reader.read();
        if (done) break;
        total += chunk.byteLength;
        if (total > limit) throw new Error('Update exceeds the size limit.');
        await write(chunk, size > 0 ? Math.min(100, Math.floor(total * 100 / size)) : -1);
    }
    if (!total || (size > 0 && total !== size)) throw new Error('Incomplete update download.');
}

async function metadata(version: string, name: string) {
    const chunks: Uint8Array[] = [];
    await asset(version, name, 256 * 1024, async chunk => {chunks.push(chunk);});
    return Buffer.concat(chunks);
}

export async function verifyArchive(path: string, digest: string) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest('hex') !== digest) throw new Error('Update checksum mismatch. Installation stopped.');
}

export async function extractUpdate(archive: string, dir: string, version: string) {
    await run('/usr/bin/ditto', ['-x', '-k', archive, dir], {timeout: 120000});
    const candidate = join(dir, 'Bobr Files.app');
    if (!(await lstat(candidate)).isDirectory() || await realpath(candidate) !== candidate) {
        throw new Error('Invalid app bundle.');
    }
    const plist = join(candidate, 'Contents', 'Info.plist');
    for (const [key, expected] of [['CFBundleIdentifier', 'io.github.dimared.bobrfiles'],
        ['CFBundleShortVersionString', version], ['CFBundleExecutable', 'Bobr Files']]) {
        const {stdout} = await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
        if (stdout.trim() !== expected) throw new Error('Wrong application or version in update.');
    }
    const arch = process.arch === 'x64' ? 'x86_64' : 'arm64';
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--architecture', arch, candidate],
        {timeout: 90000});
    return candidate;
}

type Download = {dir: string; current: string; archive: string; digest: string; version: string};

export class Updater {
    progress: UpdateProgress = {state: 'idle'};
    private download?: Download;
    private stage?: string;
    private notify: (progress: UpdateProgress) => void;

    private restart: () => void;

    constructor(notify: (progress: UpdateProgress) => void, restart = () => app.quit()) {
        this.restart = restart;
        this.notify = notify;
    }

    private set(progress: UpdateProgress) {
        this.progress = progress;
        this.notify(progress);
    }

    dispose() {
        if (this.stage) {
            try {
                rmSync(this.stage, {recursive: true, force: true});
            } catch {
                // A failed cleanup must not prevent the user from quitting.
            }
        }
    }

    async prepare(version: unknown) {
        if (this.progress.state !== 'idle') throw new Error('An update is already in progress.');
        if (typeof version !== 'string' || !stableTag.test('v' + version)) throw new Error('Invalid version.');
        const current = resolve(app.getPath('exe'), '../../..');
        if (!app.isPackaged || process.platform !== 'darwin' || !current.endsWith('.app') ||
            current.includes('/AppTranslocation/') || current.startsWith('/Volumes/') || await realpath(current) !== current) {
            throw new Error('Move Bobr Files to Applications and open it there to update.');
        }
        if (this.progress.state !== 'idle') throw new Error('An update is already in progress.');
        this.set({state: 'verifying', version});
        let dir: string | undefined;
        try {
            const info = await checkUpdates();
            if (info.state !== 'available' || info.version !== version || !info.signed) {
                throw new Error('No matching signed update. Check again.');
            }
            const sums = await metadata(version, 'SHA256SUMS');
            const signature = await metadata(version, 'SHA256SUMS.sigstore.json');
            const digest = await verifiedDigest(version, sums, signature, join(app.getPath('userData'), 'sigstore'))
                .catch(() => {throw new Error('Cannot verify the release signature. Installation stopped.');});
            dir = await mkdtemp(join(dirname(current), '.bobr-update-'));
            this.stage = dir;
            const archive = join(dir, archiveName(version));
            const file = await open(archive, 'wx', 0o600);
            try {
                let previous = -2;
                await asset(version, basename(archive), maxZip, async (chunk, percent) => {
                    await file.writeFile(chunk);
                    if (percent !== previous) this.set({state: 'downloading', version, percent});
                    previous = percent;
                });
            } finally {
                await file.close();
            }
            this.set({state: 'verifying', version});
            await verifyArchive(archive, digest);
            this.download = {dir, current, archive, digest, version};
            this.set({state: 'ready', version});
        } catch (error) {
            this.stage = undefined;
            this.set({state: 'idle'});
            if (dir) await rm(dir, {recursive: true, force: true});
            throw error;
        }
    }

    async install(version: unknown, canQuit: () => boolean) {
        const item = this.download;
        if (this.progress.state !== 'ready' || !item || item.version !== version) throw new Error('No verified update.');
        if (!canQuit()) throw new Error('Wait for file operations to finish.');
        this.set({state: 'installing', version: item.version});
        try {
            await verifyArchive(item.archive, item.digest);
            const candidate = await extractUpdate(item.archive, item.dir, item.version);
            if (!canQuit()) throw new Error('Wait for file operations to finish.');
            const helper = join(process.resourcesPath, 'app.asar.unpacked/dist/electron/install-update');
            const child = spawn(helper, [String(process.pid), item.current, candidate], {detached: true, stdio: 'ignore'});
            await new Promise<void>((ok, fail) => {
                child.once('error', fail);
                child.once('spawn', ok);
            });
            child.unref();
            this.stage = undefined; // The helper now owns the staging directory.
            this.download = undefined;
        } catch (error) {
            this.download = undefined;
            this.stage = undefined;
            this.set({state: 'idle'});
            await rm(item.dir, {recursive: true, force: true});
            throw error;
        }
        this.restart();
    }
}
