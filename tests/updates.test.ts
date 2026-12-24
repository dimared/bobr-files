import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {verify} from 'sigstore';
import {afterEach, expect, test, vi} from 'vitest';

import {archiveName, verifiedDigest} from '../src/update-signature';
import {checkUpdates, Updater, verifyArchive} from '../src/updates';

const app = vi.hoisted(() => ({getPath: vi.fn(), getVersion: () => '1.0.0', isPackaged: true, quit: vi.fn()}));
vi.mock('electron', () => ({app}));
vi.mock('sigstore', () => ({verify: vi.fn()}));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

const version = '1.1.0';
const name = archiveName(version);
const zip = Buffer.from('mock archive');
const digest = createHash('sha256').update(zip).digest('hex');
const sums = Buffer.from(digest + '  ' + name + '\n');
const signature = Buffer.from('{"messageSignature":{}}');
const identity = 'https://github.com/dimared/bobr-files/.github/workflows/macos.yml@refs/tags/v1.1.0';
const release = {
    tag_name: 'v1.1.0', body: 'New features',
    assets: [name, 'SHA256SUMS', 'SHA256SUMS.sigstore.json'].map(name => ({name})),
};

function signer(uri: string) {
    vi.mocked(verify).mockResolvedValue({identity: {subjectAlternativeName: uri}} as Awaited<ReturnType<typeof verify>>);
}

test('selects the running architecture and fails closed on unsupported builds', () => {
    expect(archiveName(version, 'arm64')).toBe('Bobr-Files-1.1.0-macOS-arm64.zip');
    expect(archiveName(version, 'x64')).toBe('Bobr-Files-1.1.0-macOS-x64.zip');
    expect(() => archiveName(version, 'ia32')).toThrow();
    expect(() => archiveName('../1.1.0')).toThrow();
});

test('shows notes but disables download for releases missing the signature', async () => {
    vi.stubGlobal('fetch', async () => Response.json({...release, assets: release.assets.slice(0, 2)}));
    expect(await checkUpdates()).toEqual({state: 'available', version, notes: release.body, signed: false});
});

test('requires a detached signature for this workflow and tag', async () => {
    signer(identity + '-another');
    await expect(verifiedDigest(version, sums, signature, '/unused')).rejects.toThrow(/signer/);
    expect(verify).toHaveBeenCalledWith(expect.anything(), sums, expect.objectContaining({
        certificateIssuer: 'https://token.actions.githubusercontent.com',
        certificateIdentityURI: '^' + identity.replaceAll('.', '\\.') + '$',
        tlogThreshold: 1, ctLogThreshold: 1,
    }));
    signer(identity);
    const envelope = Buffer.from('{"dsseEnvelope":{},"messageSignature":{}}');
    await expect(verifiedDigest(version, sums, envelope, '/unused')).rejects.toThrow(/detached/);
    await expect(verifiedDigest(version, Buffer.concat([sums, sums]), signature, '/unused')).rejects.toThrow(/ambiguous/);
});

test('checks a downloaded ZIP again before restart and refuses replacement during file operations', async () => {
    const dir = await mkdtemp(join(await realpath(tmpdir()), 'bobr-update-test-'));
    const exe = join(dir, 'Bobr Files.app', 'Contents', 'MacOS', 'Bobr Files');
    await mkdir(join(dir, 'Bobr Files.app'), {recursive: true});
    app.getPath.mockImplementation(key => key === 'exe' ? exe : dir);
    const notify = vi.fn();
    const updater = new Updater(notify);
    const fetch = vi.fn(async (url: string) => {
        if (url.endsWith('latest')) return Response.json(release);
        const bytes = url.endsWith('.json') ? signature : url.endsWith('SUMS') ? sums : zip;
        return new Response(new Uint8Array(bytes), {headers: {'content-length': String(bytes.length)}});
    });
    vi.stubGlobal('fetch', fetch);
    try {
        vi.mocked(verify).mockRejectedValueOnce(new Error('Invalid signature'));
        await expect(updater.prepare(version)).rejects.toThrow(/signature/);
        expect(fetch.mock.calls.some(([url]) => url.endsWith('.zip'))).toBe(false);
        signer(identity);
        await updater.prepare(version);
        expect(notify).toHaveBeenCalledWith({state: 'downloading', version, percent: 100});
        expect(updater.progress.state).toBe('ready');
        await expect(updater.install(version, () => false)).rejects.toThrow(/file operations/);
        const stage = (await readdir(dir)).find(file => file.startsWith('.bobr-update-'))!;
        const path = join(dir, stage, name);
        await verifyArchive(path, digest);
        await writeFile(path, 'corrupted');
        await expect(updater.install(version, () => true)).rejects.toThrow(/checksum/);
        expect(app.quit).not.toHaveBeenCalled();
        expect(await readdir(dir)).toEqual(['Bobr Files.app']);
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});
