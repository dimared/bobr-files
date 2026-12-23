import {execFile} from 'node:child_process';
import {isAbsolute, join} from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);
const helper = join(__dirname, 'mount-smb');

export async function connectSmb(address: string, signal: AbortSignal): Promise<string | null> {
    if (!/^smb:\/\//i.test(address) || /[\x00-\x1f\x7f]/.test(address)) {
        throw new Error('Enter an SMB address like smb://server or smb://server/share.');
    }
    const url = URL.parse(address);
    if (!url || url.protocol !== 'smb:' || !url.hostname || url.search || url.hash) {
        throw new Error('Enter an SMB address like smb://server or smb://server/share.');
    }
    if (url.username || url.password) {
        throw new Error('Enter your credentials in the macOS connection dialog.');
    }

    let output: string;
    try {
        const {stdout} = await run(helper, [url.href], {timeout: 300000, signal});
        output = stdout;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new Error('The SMB helper is missing. Rebuild Bobr Files.');
        }
        throw new Error('Could not connect to the SMB server. Check the address and your access to the share.');
    }
    const paths: unknown = JSON.parse(output);
    if (paths === null) return null;
    if (!Array.isArray(paths) || typeof paths[0] !== 'string' || !isAbsolute(paths[0]) || paths[0].includes('\0')) {
        throw new Error('macOS did not return a mounted share.');
    }
    return paths[0];
}

export async function smbVolumeLabel(path: string): Promise<{path: string; label: string} | undefined> {
    const volumePath = /^\/Volumes\/[0-9a-f]{4}-[0-9a-f]{4}(?=\/|$)/i.exec(path)?.[0];
    if (!volumePath) return undefined;
    try {
        const {stdout} = await run(helper, ['--host', volumePath], {timeout: 2000});
        const host = stdout.trim();
        if (host) return {path: volumePath, label: 'SMB · ' + host};
    } catch {
        // The share may have been disconnected between reading the folder and looking up its label.
    }
}

export async function mountedVolumePaths(): Promise<Set<string>> {
    try {
        const {stdout} = await run(helper, ['--volumes'], {timeout: 2000});
        const paths: unknown = JSON.parse(stdout);
        if (Array.isArray(paths)) return new Set(paths.filter((path): path is string => typeof path === 'string'));
    } catch {
        // Volume actions are unavailable if macOS cannot enumerate mounted volumes.
    }
    return new Set();
}

export async function unmountVolume(path: string): Promise<void> {
    try {
        await run(helper, ['--unmount', path], {timeout: 30000});
    } catch {
        throw new Error('Could not unmount the volume. It may still be in use or disconnected.');
    }
}
