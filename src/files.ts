import {execFile, spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import type {BigIntStats, Dirent} from 'node:fs';
import {lstat, mkdir, mkdtemp, open as openFile, readdir, realpath, rm, stat, statfs, unlink} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {promisify} from 'node:util';

import {canShowLargePreview, isPreviewableName, isTextPreviewName, isWordDocument, volumesPath} from './api';
import type {BatchResult, CreateKind, DropResult, Entry, Kind, Listing, PreviewContent} from './api';

const run = promisify(execFile);
const textPreviewLines = 60;
const textPreviewBytes = 48 * 1024;
const maxWordInputBytes = 32n * 1024n * 1024n;
const directImageBytes = 2 * 1024 * 1024;

function rasterMime(bytes: Buffer, name: string): string | undefined {
    if (/\.png$/i.test(name) && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
        return 'image/png';
    }
    if (/\.jpe?g$/i.test(name) && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
    if (/\.webp$/i.test(name) && bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return undefined;
}

function textPreview(id: string, bytes: Buffer): PreviewContent {
    const capped = bytes.length > textPreviewBytes;
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
        bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding, {fatal: true})
        .decode(bytes.subarray(0, textPreviewBytes), {stream: capped});
    if (text.includes('\0')) return {id, kind: 'unavailable'};
    const lines = text.split(/\r\n|\n|\r/);
    if (lines.at(-1) === '') lines.pop();
    return {
        id,
        kind: 'text',
        text: lines.slice(0, textPreviewLines).join('\n'),
        truncated: capped || lines.length > textPreviewLines,
    };
}

// Pass the verified open file to the macOS document importer. Keep only the
// preview prefix even when the document contains many pages of text.
async function wordPreview(id: string, fd: number, signal: AbortSignal): Promise<PreviewContent | null> {
    const child = spawn('/usr/bin/textutil', [
        '-format', 'docx', '-convert', 'txt', '-encoding', 'UTF-8', '-stdin', '-stdout',
    ], {stdio: [fd, 'pipe', 'ignore'], signal, timeout: 8000});
    const chunks: Buffer[] = [];
    let length = 0;
    const code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
        child.stdout!.on('data', (chunk: Buffer) => {
            const prefix = chunk.subarray(0, textPreviewBytes + 1 - length);
            chunks.push(prefix);
            length += prefix.length;
            if (length > textPreviewBytes) {
                child.stdout!.destroy();
                child.kill();
            }
        });
    });
    if (signal.aborted || (code !== 0 && length <= textPreviewBytes)) return null;
    const preview = textPreview(id, Buffer.concat(chunks, length));
    return preview.kind === 'text' && preview.text.trim() ? preview : null;
}

// Use Foundation's no-replace move in the same directory. Paths are arguments,
// never part of the script, and neither a shell nor Finder automation is used.
const renameScript = `
ObjC.import('Foundation');
function run(args) {
    var error = Ref();
    if ($.NSFileManager.defaultManager.moveItemAtPathToPathError($(args[0]), $(args[1]), error)) return 'ok';
    return String(error[0].code);
}
`;

type Row = {entry: Entry; path: string; identity: BigIntStats | null};
type Snapshot = {listing: Listing; directory: BigIntStats; rows: Map<string, Row>};
type Target = {path: string; identity: BigIntStats};

async function moveWithoutReplacing(source: string, target: string): Promise<void> {
    const {stdout} = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', renameScript, '--', source, target]);
    switch (stdout.trim()) {
        case 'ok': return;
        case '516': throw new Error('An item with that name already exists.');
        case '257':
        case '513': throw new Error('macOS did not grant permission to write here.');
        default: throw new Error('macOS could not move this item.');
    }
}

function failure(error: unknown): string {
    const code = (error as {code?: string} | null)?.code;
    if (code === 'EACCES' || code === 'EPERM') return 'macOS denied access.';
    if (code === 'ENOENT') return 'The item no longer exists.';
    if (code === 'ENOSPC') return 'The volume is full.';
    return error instanceof Error ? error.message.split('\n')[0] : 'The action could not be completed.';
}

async function storageFor(path: string): Promise<Listing['storage']> {
    try {
        const {bsize, blocks, bfree} = await statfs(path, {bigint: true});
        if (bsize <= 0n || blocks <= 0n || bfree < 0n || bfree > blocks) return null;
        return {used: Number((blocks - bfree) * bsize), total: Number(blocks * bsize)};
    } catch {
        return null;
    }
}

function sameItem(a: BigIntStats, b: BigIntStats): boolean {
    return (
        a.dev === b.dev &&
        a.ino === b.ino &&
        a.birthtimeNs === b.birthtimeNs &&
        (a.mode & 0o170000n) === (b.mode & 0o170000n)
    );
}

function kindOf(item: Dirent<Buffer> | BigIntStats): Kind {
    if (item.isDirectory()) return 'directory';
    if (item.isSymbolicLink()) return 'link';
    return item.isFile() ? 'file' : 'other';
}

function validateName(name: string) {
    if (!name.trim() || name === '.' || name === '..' || /[/\x00-\x1f\x7f]/.test(name)) {
        throw new Error('Enter a name without slashes or control characters.');
    }
}

function resolveInput(input: string | undefined, base: string): string {
    if (input === undefined || input === '~') return homedir();
    if (!input || input.includes('\0')) throw new Error('Enter a folder path.');
    if (input.startsWith('~/')) return resolve(homedir(), input.slice(2).replace(/^\/+/, ''));
    return resolve(base, input);
}

// Node's Stats omits BSD file flags. Read UF_HIDDEN alongside ordinary dotfiles.
async function hiddenFlags(path: string): Promise<Set<string>> {
    const {stdout} = await run('/usr/bin/find', [
        '-H', path, '-mindepth', '1', '-maxdepth', '1', '!', '-name', '.*', '-flags', '+hidden', '-print0',
    ], {maxBuffer: 16 * 1024 * 1024}).catch((error: NodeJS.ErrnoException & {stdout?: string}) => {
        // A concurrently removed or inaccessible entry can make find exit early.
        // Keep the flags already returned and let readdir report folder-level errors.
        return {stdout: error.stdout ?? ''};
    });
    return new Set(stdout.split('\0').filter(Boolean).map((item) => basename(item)));
}

async function readSnapshot(input: string): Promise<Snapshot> {
    const path = await realpath(input);
    const directory = await stat(path, {bigint: true});
    if (!directory.isDirectory()) throw new Error('This path is not a folder.');

    const [names, flagged] = await Promise.all([
        readdir(path, {encoding: 'buffer', withFileTypes: true}),
        hiddenFlags(path),
    ]);
    const revision = randomUUID();
    const rows: Row[] = new Array(names.length);
    let cursor = 0;
    await Promise.all(
        Array.from({length: Math.min(24, names.length)}, async () => {
            while (cursor < names.length) {
                const index = cursor++;
                const dirent = names[index];
                const name = dirent.name.toString('utf8');
                const target = join(path, name);
                // Do not operate on a different file whose name happens to match a lossy display name.
                const validName = Buffer.from(name, 'utf8').equals(dirent.name);
                const identity = validName ? await lstat(target, {bigint: true}).catch(() => null) : null;
                rows[index] = {
                    entry: {
                        id: `${revision}:${index}`,
                        name,
                        kind: kindOf(identity ?? dirent),
                        size: identity?.isFile() ? Number(identity.size) : null,
                        modified: identity ? Number(identity.mtimeMs) : null,
                        actionable: identity !== null,
                        hidden: name.startsWith('.') || flagged.has(name),
                    },
                    path: target,
                    identity,
                };
            }
        }),
    );
    if (!sameItem(directory, await lstat(path, {bigint: true}))) {
        throw new Error('The folder changed while it was being read. Refresh the list.');
    }
    const parent = dirname(path);
    return {
        listing: {revision, path, parent: parent === path ? null : parent,
            entries: rows.map(({entry}) => entry), storage: await storageFor(path)},
        directory,
        rows: new Map(rows.map((row) => [row.entry.id, row])),
    };
}

export class Files {
    #current: Snapshot | undefined;

    async list(input?: string): Promise<Listing> {
        const current = await readSnapshot(resolveInput(input, this.#current?.listing.path ?? homedir()));
        this.#current = current;
        return current.listing;
    }

    async suggest(input: string, showHidden: boolean): Promise<string[]> {
        if (!input || input.includes('\0') || input.length > 4096) return [];
        if (input === '~') return ['~/'];
        const slash = input.lastIndexOf('/') + 1;
        const prefix = input.slice(0, slash);
        const fragment = input.slice(slash).normalize('NFC').toLowerCase();
        const parent = resolveInput(prefix || '.', this.#current?.listing.path ?? homedir());
        const [entries, flagged] = await Promise.all([
            readdir(parent, {encoding: 'buffer', withFileTypes: true}),
            showHidden ? undefined : hiddenFlags(parent),
        ]);
        const matches = entries.filter((entry) => {
            const name = entry.name.toString();
            return (entry.isDirectory() || entry.isSymbolicLink()) && Buffer.from(name).equals(entry.name) &&
                (showHidden || (!name.startsWith('.') && !flagged?.has(name))) &&
                name.normalize('NFC').toLowerCase().startsWith(fragment);
        }).sort((a, b) => a.name.toString().localeCompare(b.name.toString(), 'en', {numeric: true}));
        const results: string[] = [];
        for (const entry of matches) {
            const name = entry.name.toString();
            if (entry.isSymbolicLink() && !(await stat(join(parent, name)).catch(() => null))?.isDirectory()) continue;
            results.push(prefix + name + '/');
            if (results.length === 8) break;
        }
        return results;
    }

    #getRow(id: string): Row {
        const row = this.#current?.rows.get(id);
        if (!row?.identity) throw new Error('This item is no longer available. Refresh the list.');
        return row;
    }

    async #checkItem(row: Row, snapshot: Snapshot, requireSameVolume = false): Promise<void> {
        const dir = await lstat(snapshot.listing.path, {bigint: true});
        const item = await lstat(row.path, {bigint: true});
        if (!row.identity || !sameItem(dir, snapshot.directory) || !sameItem(item, row.identity)) {
            throw new Error('The folder or item has changed. Refresh the list and select it again.');
        }
        if (requireSameVolume && item.dev !== dir.dev) {
            throw new Error('This action is unavailable for mounted volumes.');
        }
    }

    async #checkMutation(row: Row, snapshot: Snapshot): Promise<void> {
        await this.#checkItem(row, snapshot, true);
    }

    async #checkProtectedFolder(row: Row): Promise<void> {
        if (row.entry.kind !== 'directory') return;
        const home = await realpath(homedir()).catch(() => homedir());
        const homeFromTarget = relative(row.path, home);
        if (
            !isAbsolute(homeFromTarget) &&
            homeFromTarget !== '..' &&
            !homeFromTarget.startsWith(`..${sep}`)
        ) {
            throw new Error('This action is unavailable for the home folder and its parent folders.');
        }
        if (row.path === join(home, '.Trash')) throw new Error('This action is unavailable for the system Trash.');
    }

    async open(id: string): Promise<{listing: Listing} | {filePath: string}> {
        const row = this.#getRow(id);
        await this.#checkItem(row, this.#current!);
        let kind = row.entry.kind;
        if (kind === 'link') {
            const target = await stat(row.path, {bigint: true});
            kind = kindOf(target);
        }
        if (kind === 'directory') return {listing: await this.list(row.path)};
        if (kind === 'file') return {filePath: row.path};
        throw new Error('This type of item cannot be opened.');
    }

    async volumePath(id: string): Promise<string> {
        const snapshot = this.#current;
        const row = this.#getRow(id);
        if (!snapshot || snapshot.listing.path !== volumesPath || row.entry.kind !== 'directory') {
            throw new Error('Select a mounted volume in Volumes.');
        }
        await this.#checkItem(row, snapshot);
        return row.path;
    }

    async terminalDirectory(revision: string, id?: string): Promise<string> {
        const snapshot = this.#current;
        if (!snapshot || snapshot.listing.revision !== revision) throw new Error('Refresh the folder and try again.');
        if (id !== undefined) {
            const row = this.#getRow(id);
            if (row.entry.kind !== 'directory') throw new Error('Select a folder.');
            await this.#checkItem(row, snapshot);
            return row.path;
        }
        await this.#checkTarget({path: snapshot.listing.path, identity: snapshot.directory});
        return snapshot.listing.path;
    }

    getPath(id: string | null): string {
        return id === null ? (this.#current?.listing.path ?? homedir()) : this.#getRow(id).path;
    }

    getDragPaths(ids: string[]): string[] {
        return ids.map((id) => this.#getRow(id).path);
    }

    async folderMetric(id: string, metric: 'count' | 'size', signal?: AbortSignal): Promise<number> {
        const snapshot = this.#current!;
        const row = this.#getRow(id);
        if (!row.identity || !row.identity.isDirectory()) throw new Error('Select a folder.');
        await this.#checkItem(row, snapshot);
        if (metric === 'count') return (await readdir(row.path, {encoding: 'buffer'})).length;

        let bytes = 0n;
        const dirs = [{path: Buffer.from(row.path), identity: row.identity}];
        while (dirs.length) {
            signal?.throwIfAborted();
            if (this.#current !== snapshot) throw new Error('The folder changed.');
            const dir = dirs.pop()!;
            if (!sameItem(dir.identity, await lstat(dir.path, {bigint: true}))) {
                throw new Error('The folder changed. Calculate its size again.');
            }
            const prefix = Buffer.concat([dir.path, Buffer.from(sep)]);
            const names = await readdir(dir.path, {encoding: 'buffer'});
            for (let i = 0; i < names.length; i += 24) {
                signal?.throwIfAborted();
                await Promise.all(names.slice(i, i + 24).map(async (name) => {
                    const path = Buffer.concat([prefix, name]);
                    const info = await lstat(path, {bigint: true});
                    if (info.isFile()) bytes += info.size;
                    else if (info.isDirectory() && info.dev === dir.identity.dev) dirs.push({path, identity: info});
                }));
            }
        }
        await this.#checkItem(row, snapshot);
        return Number(bytes);
    }

    async getThumbnailPath(id: string, large = false): Promise<string | null> {
        const snapshot = this.#current;
        const row = snapshot?.rows.get(id);
        if (!snapshot || !row?.identity || row.entry.kind !== 'file') return null;
        if (large ? !canShowLargePreview(row.entry) || isTextPreviewName(row.entry.name) :
            !isPreviewableName(row.entry.name)) return null;
        try {
            await this.#checkItem(row, snapshot);
            return this.#current === snapshot ? row.path : null;
        } catch {
            return null;
        }
    }

    async readQuickPreview(id: string, signal: AbortSignal): Promise<PreviewContent | null> {
        const snapshot = this.#current;
        const row = snapshot?.rows.get(id);
        if (!snapshot || !row?.identity || !canShowLargePreview(row.entry)) return {id, kind: 'unavailable'};
        const text = isTextPreviewName(row.entry.name);
        const word = isWordDocument(row.entry.name);
        if (!word && !text && (!/\.(jpe?g|png|svg|webp)$/i.test(row.entry.name) || row.identity.size > BigInt(directImageBytes))) {
            return null;
        }

        try {
            await this.#checkItem(row, snapshot);
            // O_NONBLOCK avoids hanging if a file is replaced with a FIFO between lstat and open.
            const file = await openFile(row.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            try {
                const info = await file.stat({bigint: true});
                if (!info.isFile() || !sameItem(row.identity, info) || this.#current !== snapshot) {
                    return {id, kind: 'unavailable'};
                }
                if (word) {
                    if (signal.aborted || info.size > maxWordInputBytes) return null;
                    return await wordPreview(id, file.fd, signal);
                }
                const limit = text ? textPreviewBytes : directImageBytes;
                if (!text && info.size > BigInt(limit)) return null;
                const buffer = Buffer.alloc(Number(info.size < BigInt(limit + 1) ? info.size : BigInt(limit + 1)));
                let offset = 0;
                while (offset < buffer.length) {
                    const {bytesRead} = await file.read(buffer, offset, buffer.length - offset, offset);
                    if (bytesRead === 0) break;
                    offset += bytesRead;
                }
                const bytes = buffer.subarray(0, offset);
                if (text) return textPreview(id, bytes);
                const mime = /\.svg$/i.test(row.entry.name) ? 'image/svg+xml' : rasterMime(bytes, row.entry.name);
                if (mime) return {id, kind: 'image', data: `data:${mime};base64,${bytes.toString('base64')}`};
            } finally {
                await file.close();
            }
        } catch {
            if (text) return {id, kind: 'unavailable'};
        }
        return null;
    }

    async #checkTarget(target: Target): Promise<void> {
        const current = await lstat(target.path, {bigint: true});
        if (!sameItem(current, target.identity)) throw new Error('The destination folder has changed.');
    }

    async #destination(revision: string, folderId?: string): Promise<Target> {
        const snapshot = this.#current;
        if (!snapshot || snapshot.listing.revision !== revision) {
            throw new Error('The destination folder changed. Refresh the list and try again.');
        }
        const current = {path: snapshot.listing.path, identity: snapshot.directory};
        await this.#checkTarget(current);
        let target = current;
        if (folderId !== undefined) {
            const row = this.#getRow(folderId);
            if (row.entry.kind !== 'directory' || !row.identity) throw new Error('Select a destination folder.');
            target = {path: row.path, identity: row.identity};
        }
        const homeTrash = join(await realpath(homedir()).catch(() => homedir()), '.Trash');
        if (target.path === homeTrash || target.path.startsWith(homeTrash + '/')) {
            throw new Error('Use Move to Trash to put an item in Trash.');
        }
        return target;
    }

    async create(revision: string, kind: CreateKind, name: string, folderId?: string): Promise<void> {
        validateName(name);
        const target = await this.#destination(revision, folderId);
        await this.#checkTarget(target);
        const path = join(target.path, name);
        if (kind === 'directory') await mkdir(path);
        else await (await openFile(path, 'wx')).close();
    }

    async #moveDroppedItems(rows: Row[], target: Target, folderId?: string): Promise<DropResult> {
        const snapshot = this.#current!;
        const result: DropResult = {operation: 'move', completed: 0, failures: []};
        if (!folderId) return result;
        if (rows.some((row) => row.entry.id === folderId)) throw new Error('A folder cannot be moved into itself.');
        for (const row of rows) {
            try {
                await this.#checkProtectedFolder(row);
                await this.#checkMutation(row, snapshot);
                await this.#checkTarget(target);
                if (sameItem(row.identity!, target.identity)) throw new Error('A folder cannot be moved into itself.');
                await moveWithoutReplacing(row.path, join(target.path, row.entry.name));
                snapshot.rows.delete(row.entry.id);
                result.completed++;
            } catch (error) {
                result.failures.push(`${row.entry.name}: ${failure(error)}`);
            }
        }
        return result;
    }

    async importFiles(paths: string[], revision: string, folderId: string | undefined, copyOnly: boolean): Promise<DropResult> {
        const target = await this.#destination(revision, folderId);
        // Native drags return to Electron as ordinary filesystem paths. Match those
        // against the displayed snapshot, including its captured inode checks.
        if (!copyOnly && paths.every((path) => dirname(path) === this.#current!.listing.path)) {
            const sources = new Set(paths);
            const rows = [...this.#current!.rows.values()].filter((row) => sources.has(row.path));
            if (rows.length !== sources.size) throw new Error('The dragged items changed. Refresh and try again.');
            return this.#moveDroppedItems(rows, target, folderId);
        }
        const result: DropResult = {operation: 'copy', completed: 0, failures: []};
        for (const source of paths) {
            try {
                await this.#copyInto(source, target);
                result.completed++;
            } catch (error) {
                result.failures.push(`${basename(source) || source}: ${failure(error)}`);
            }
        }
        return result;
    }

    async #copyInto(source: string, target: Target): Promise<void> {
        const name = basename(source);
        if (!name || name === '.' || name === '..') throw new Error('Invalid source name.');
        const sourceInfo = await lstat(source, {bigint: true});
        if (!sourceInfo.isFile() && !sourceInfo.isDirectory() && !sourceInfo.isSymbolicLink()) {
            throw new Error('This kind of item cannot be copied.');
        }
        if (sourceInfo.isDirectory()) {
            // Compare real file identities as well as paths, for aliases and mounted volumes.
            for (let ancestor = target.path;; ancestor = dirname(ancestor)) {
                const info = await stat(ancestor, {bigint: true});
                if (info.ino === sourceInfo.ino && info.dev === sourceInfo.dev) {
                    throw new Error('A folder cannot be copied into itself.');
                }
                if (dirname(ancestor) === ancestor) break;
            }
        }

        const destination = join(target.path, name);
        await this.#checkTarget(target);
        const exists = await lstat(destination).then(() => true, (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return false;
            throw error;
        });
        if (exists) throw new Error('An item with that name already exists.');

        // Stage on the destination volume, then publish without replacing any item.
        const temporary = await mkdtemp(join(target.path, '.bobr-copy-'));
        const temporaryIdentity = await lstat(temporary, {bigint: true});
        const staged = join(temporary, 'item');
        try {
            await run('/bin/cp', ['-cNpRPx', '--', source, staged]);
            await this.#checkTarget(target);
            await this.#checkTarget({path: temporary, identity: temporaryIdentity});
            await moveWithoutReplacing(staged, destination);
        } finally {
            // If the folder was moved or replaced, leave the temporary directory alone.
            await this.#checkTarget({path: temporary, identity: temporaryIdentity})
                .then(() => rm(temporary, {recursive: true, force: true})).catch(() => {});
        }
    }

    async rename(id: string, name: string): Promise<void> {
        const row = this.#getRow(id);
        const snapshot = this.#current!;
        validateName(name);
        if (name === row.entry.name) return;
        await this.#checkProtectedFolder(row);
        const target = join(snapshot.listing.path, name);
        await this.#checkMutation(row, snapshot);
        await moveWithoutReplacing(row.path, target);
        snapshot.rows.delete(id);
    }

    async remove(
        ids: string[],
        confirm: (items: {path: string; isDirectory: boolean}[]) => Promise<boolean>,
        remove: (path: string, isDirectory: boolean) => Promise<void>,
    ): Promise<BatchResult> {
        const rows = ids.map((id) => this.#getRow(id));
        const snapshot = this.#current!;
        for (const row of rows) {
            await this.#checkProtectedFolder(row);
            await this.#checkMutation(row, snapshot);
        }
        const result: BatchResult = {completed: 0, failures: []};
        if (!(await confirm(rows.map((row) => ({path: row.path, isDirectory: row.entry.kind === 'directory'}))))) {
            return {...result, cancelled: true};
        }
        for (const row of rows) {
            try {
                await this.#checkMutation(row, snapshot);
                await remove(row.path, row.entry.kind === 'directory');
                snapshot.rows.delete(row.entry.id);
                result.completed++;
            } catch (error) {
                result.failures.push(`${row.entry.name}: ${failure(error)}`);
            }
        }
        return result;
    }
}

export async function removePermanently(path: string, isDirectory: boolean): Promise<void> {
    if (!isDirectory) {
        await unlink(path);
        return;
    }
    // macOS rm -x does not cross mount points. Pass the path directly, without a shell.
    try {
        await run('/bin/rm', ['-rx', '--', path]);
    } catch (error) {
        const reason = (error as {stderr?: string}).stderr?.trim();
        throw new Error(
            `The folder could not be completely deleted. Some items may have been removed.${reason ? ` ${reason.slice(0, 500)}` : ''}`,
        );
    }
}
