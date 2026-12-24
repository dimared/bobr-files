import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, stat, unlink, writeFile} from 'node:fs/promises';
import {basename, dirname, isAbsolute, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

import {app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, shell} from 'electron';
import type {IpcMainEvent, IpcMainInvokeEvent, MenuItemConstructorOptions} from 'electron';

import {channel, isSmbAddress, volumesPath} from './api';
import type {Listing, Place, PreviewContent, Result, Thumbnail} from './api';
import {Files, removePermanently} from './files';
import {preferences, savePreferences} from './preferences';
import {openTerminal} from './terminal';
import {checkUpdates, releasesPage, Updater} from './updates';
import {connectSmb, mountedVolumePaths, smbVolumeLabel, unmountVolume} from './volumes';

const indexPath = join(__dirname, '../ui/index.html');
const indexUrl = pathToFileURL(indexPath).href;
const run = promisify(execFile);
const trashPath = () => join(app.getPath('home'), '.Trash');
type FileWindow = {
    owner: BrowserWindow;
    files: Files;
    pending: boolean;
    lifetime: AbortController;
    thumbnailBatchPending?: boolean;
    nativePreview?: Promise<Thumbnail>;
    sizeRequest?: {id: string; controller: AbortController};
    previewRequest?: AbortController;
};

const fileWindows = new Map<number, FileWindow>();
let favoriteWrites: Promise<unknown> = Promise.resolve();

function errorMessage(error: unknown): string {
    const code = (error as {code?: string} | null)?.code;
    if (code === 'EACCES' || code === 'EPERM') return 'macOS did not grant access to this location.';
    if (code === 'ENOENT') return 'This path or item no longer exists.';
    if (code === 'EEXIST') return 'An item with that name already exists. Choose another name.';
    if (code === 'ENOTDIR') return 'This path is not a folder.';
    return error instanceof Error ? error.message : 'The action could not be completed.';
}

function senderWindow(event: IpcMainInvokeEvent | IpcMainEvent): FileWindow | undefined {
    const window = fileWindows.get(event.sender.id);
    const frame = event.senderFrame;
    if (window?.owner.webContents === event.sender && frame && !frame.parent && frame.url === indexUrl) {
        return window;
    }
}

function stringList(value: unknown, max: number, allowEmpty = false): string[] {
    if (!Array.isArray(value) || (!allowEmpty && value.length === 0) || value.length > max ||
        value.some((item: unknown) => typeof item !== 'string' || !item || item.includes('\0'))) {
        throw new Error('Invalid selection or too many items.');
    }
    return [...new Set(value as string[])];
}

function handle<T>(name: string, operation: (window: FileWindow, ...args: unknown[]) => Promise<T> | T, exclusive = true) {
    ipcMain.handle(name, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<Result<T>> => {
        const window = senderWindow(event);
        if (!window) return {ok: false, error: 'This action is unavailable.'};
        if (exclusive && updater.progress.state === 'installing') return {ok: false, error: 'Installing update.'};
        if (exclusive && window.pending) return {ok: false, error: 'Wait for the current action to finish.'};
        if (exclusive) window.pending = true;
        try {
            return {ok: true, value: await operation(window, ...args)};
        } catch (error) {
            return {ok: false, error: errorMessage(error)};
        } finally {
            if (exclusive) window.pending = false;
        }
    });
}

function broadcast(name: string, value: unknown) {
    for (const {owner} of fileWindows.values()) {
        if (!owner.isDestroyed()) owner.webContents.send(name, value);
    }
}

function updatePreferences(change: Parameters<typeof savePreferences>[0]) {
    const updated = savePreferences(change);
    broadcast(channel.preferencesChanged, updated);
    return updated;
}

handle(channel.preferences, preferences, false);
handle(channel.autoUpdates, (_owner, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid setting.');
    return updatePreferences({autoUpdates: enabled});
}, false);
let restarting = false;
const updater = new Updater(progress => broadcast(channel.updateProgress, progress), () => {
    restarting = true;
    app.quit();
});
app.on('before-quit', event => {
    if (updater.progress.state === 'installing' && !restarting) event.preventDefault();
});
app.on('will-quit', () => updater.dispose());
handle(channel.checkUpdates, checkUpdates, false);
handle(channel.updateProgress, () => updater.progress, false);
handle(channel.downloadUpdate, (_owner, version) => updater.prepare(version), false);
handle(channel.installUpdate, async (_owner, version) => {
    await favoriteWrites;
    await updater.install(version, () => !Array.from(fileWindows.values()).some(window => window.pending));
}, false);
handle(channel.viewRelease, () => shell.openExternal(releasesPage), false);
handle(channel.startupFolder, async ({owner}, mode) => {
    if (mode === 'home' || mode === 'last') return updatePreferences({startupFolder: {mode}});
    if (mode !== 'custom') throw new Error('Invalid startup folder setting.');
    const current = preferences().startupFolder;
    const pick = await dialog.showOpenDialog(owner, {
        title: 'Choose a startup folder',
        defaultPath: current.mode === 'custom' ? current.path : app.getPath('home'),
        properties: ['openDirectory'],
    });
    const path = pick.filePaths[0];
    if (pick.canceled || !path) return preferences();
    return updatePreferences({startupFolder: {mode: 'custom', path}});
});
handle(channel.terminalPreference, async ({owner}, choose) => {
    if (choose === false) return updatePreferences({terminal: null});
    if (choose !== true) throw new Error('Invalid terminal preference.');
    const pick = await dialog.showOpenDialog(owner, {
        title: 'Choose a terminal application', defaultPath: '/Applications',
        properties: ['openFile'], filters: [{name: 'Applications', extensions: ['app']}],
    });
    if (pick.canceled) return preferences();
    const terminal = pick.filePaths[0];
    if (!isAbsolute(terminal) || !terminal.endsWith('.app')) throw new Error('Choose a macOS application.');
    return updatePreferences({terminal});
});
handle(channel.openTerminal, async ({files}, revision, id) => {
    if (typeof revision !== 'string' || (id !== undefined && typeof id !== 'string')) throw new Error('Invalid folder.');
    await openTerminal(await files.terminalDirectory(revision, id), preferences().terminal);
});

handle<Place[]>(channel.places, () => {
    const home = app.getPath('home');
    return [
        {id: 'home', label: basename(home), path: home},
        {id: 'desktop', label: 'Desktop', path: app.getPath('desktop')},
        {id: 'downloads', label: 'Downloads', path: app.getPath('downloads')},
        {id: 'documents', label: 'Documents', path: app.getPath('documents')},
        {id: 'trash', label: 'Trash', path: trashPath()},
        {id: 'volumes', label: 'Volumes', path: volumesPath},
    ];
});

const favoritesFile = () => join(app.getPath('appData'), 'Bobr Files', 'favorites.json');

async function readFavorites(file = favoritesFile()): Promise<string[]> {
    try {
        const paths: unknown = JSON.parse(await readFile(file, 'utf8'));
        if (!Array.isArray(paths) || !paths.every((item) => typeof item === 'string' && isAbsolute(item))) {
            throw new Error('Could not read saved favorites.');
        }
        return [...new Set<string>(paths)];
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return file === favoritesFile() ? readFavorites(join(app.getPath('appData'), 'Folderline', 'favorites.json')) : [];
        }
        throw error;
    }
}

handle(channel.favorites, () => readFavorites());
handle(channel.setFavorite, (_window, path, enabled) => {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || typeof enabled !== 'boolean') {
        throw new Error('Invalid favorite folder.');
    }
    const write = favoriteWrites.then(async () => {
        const saved = await readFavorites();
        if (saved.includes(path) === enabled) return saved;
        if (enabled && !(await stat(path)).isDirectory()) throw new Error('Choose a folder to add to Favorites.');
        const next = enabled ? [...saved, path] : saved.filter((item) => item !== path);
        const file = favoritesFile();
        await mkdir(dirname(file), {recursive: true});
        const temp = file + '.' + randomUUID();
        try {
            await writeFile(temp, JSON.stringify(next), {mode: 0o600, flag: 'wx'});
            await rename(temp, file);
        } finally {
            await unlink(temp).catch(() => {});
        }
        broadcast(channel.favoritesChanged, next);
        return next;
    });
    favoriteWrites = write.catch(() => {});
    return write;
});

handle(channel.suggest, ({files}, input, showHidden) => {
    if (typeof input !== 'string' || typeof showHidden !== 'boolean') throw new Error('Invalid folder path.');
    return isSmbAddress(input) ? [] : files.suggest(input, showHidden);
}, false);

async function showListing(owner: BrowserWindow, listing: Listing): Promise<Listing> {
    const smbVolume = await smbVolumeLabel(listing.path);
    const volumeLabel = smbVolume?.path === listing.path ? smbVolume.label : undefined;
    if (!owner.isDestroyed()) owner.setTitle(volumeLabel ?? (basename(listing.path) || listing.path));
    if (listing.path === volumesPath) {
        const mounts = await mountedVolumePaths();
        return {...listing, entries: listing.entries.map((entry) =>
            entry.kind === 'directory' && entry.actionable && mounts.has(join(volumesPath, entry.name))
                ? {...entry, unmountable: true} : entry,
        )};
    }
    return smbVolume ? {...listing, smbVolume} : listing;
}

handle(channel.newTab, ({owner}) => openWindow(false, owner), false);

handle(channel.unmount, async ({owner, files}, id) => {
    if (typeof id !== 'string') throw new Error('Select a mounted volume.');
    const path = await files.volumePath(id);
    await unmountVolume(path);
    return showListing(owner, await files.list(volumesPath));
});

handle(channel.list, async ({owner, files}, path) => {
    if (path !== undefined && typeof path !== 'string') throw new Error('Invalid folder path.');
    return showListing(owner, await files.list(path));
});

handle(channel.connectSmb, async ({owner, files, lifetime}, address) => {
    if (typeof address !== 'string' || address.length > 4096) throw new Error('Invalid SMB address.');
    const path = await connectSmb(address.trim(), lifetime.signal);
    if (!path || lifetime.signal.aborted) return null;
    return showListing(owner, await files.list(path));
});

handle(channel.open, async ({files, owner}, id) => {
    if (typeof id !== 'string') throw new Error('Select an item.');
    const item = await files.open(id);
    if ('listing' in item) return showListing(owner, item.listing);
    const error = await shell.openPath(item.filePath);
    if (error) throw new Error(error);
    return null;
});

handle(channel.openTrashInFinder, async () => {
    try {
        await run('/usr/bin/open', ['-b', 'com.apple.finder', trashPath()]);
    } catch {
        throw new Error('Could not open Trash in Finder. Open Trash from the Dock.');
    }
});

handle(channel.copyPath, ({files}, ids) => {
    const selection = stringList(ids, 10000, true);
    clipboard.writeText(selection.length ? files.getDragPaths(selection).join('\n') : files.getPath(null));
});

async function makeThumbnail(files: Files, id: string, large = false): Promise<Thumbnail> {
    try {
        const path = await files.getThumbnailPath(id, large);
        if (path) {
            const size = large ? {width: 640, height: 520} : {width: 64, height: 48};
            const image = await nativeImage.createThumbnailFromPath(path, size);
            if (!image.isEmpty()) return {id, data: image.toDataURL()};
        }
    } catch {
        // Unsupported files keep their ordinary icon.
    }
    return {id, data: null};
}

handle(channel.thumbnails, async (window, ids) => {
    const selection = stringList(ids, 6);
    if (window.thumbnailBatchPending) throw new Error('Thumbnails are busy.');
    window.thumbnailBatchPending = true;
    try {
        return await Promise.all(selection.map((id) => makeThumbnail(window.files, id)));
    } finally {
        window.thumbnailBatchPending = false;
    }
}, false);

handle(channel.preview, async (window, id): Promise<PreviewContent> => {
    if (typeof id !== 'string') throw new Error('Select an item.');
    window.previewRequest?.abort();
    const request = new AbortController();
    window.previewRequest = request;
    const quick = await window.files.readQuickPreview(id, request.signal);
    if (quick) return quick;

    // A new text or small raster preview does not wait behind Quick Look.
    // For other files, only the most recent selection may start the next render.
    while (window.nativePreview && !request.signal.aborted) await window.nativePreview;
    if (request.signal.aborted) return {id, kind: 'unavailable'};
    window.nativePreview = makeThumbnail(window.files, id, true).finally(() => {window.nativePreview = undefined;});
    const image = await window.nativePreview;
    return image.data ? {id, kind: 'image', data: image.data} : {id, kind: 'unavailable'};
}, false);

ipcMain.on(channel.startDrag, (event, ids: unknown) => {
    const window = senderWindow(event);
    if (!window || window.pending) return;
    try {
        const paths = window.files.getDragPaths(stringList(ids, 1000));
        let icon = nativeImage.createFromNamedImage(paths.length > 1 ? 'NSMultipleDocuments' : 'NSGenericDocument');
        if (icon.isEmpty()) icon = nativeImage.createFromNamedImage('NSFolder');
        if (icon.isEmpty()) icon = nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 0xff), {width: 16, height: 16});
        window.owner.webContents.startDrag({file: paths[0], files: paths, icon});
    } catch {
        // Stale selections cannot start a native drag.
    }
});

handle(channel.folderMetric, async (window, id, metric) => {
    if (typeof id !== 'string' || (metric !== 'count' && metric !== 'size')) throw new Error('Invalid folder.');
    if (metric === 'count') return window.files.folderMetric(id, metric);
    window.sizeRequest?.controller.abort();
    const controller = new AbortController();
    window.sizeRequest = {id, controller};
    try {
        return await window.files.folderMetric(id, metric, controller.signal);
    } finally {
        if (window.sizeRequest?.controller === controller) window.sizeRequest = undefined;
    }
}, false);

ipcMain.on(channel.cancelFolderSize, (event, id: unknown) => {
    const size = senderWindow(event)?.sizeRequest;
    if (size && size.id === id) size.controller.abort();
});

handle(channel.importFiles, ({files}, value, revision, folderId, copyOnly) => {
    const paths = stringList(value, 1000);
    if (paths.some((path) => !isAbsolute(path)) || typeof revision !== 'string' ||
        (folderId !== undefined && typeof folderId !== 'string')) throw new Error('Invalid drop.');
    if (typeof copyOnly !== 'boolean') throw new Error('Invalid drop action.');
    return files.importFiles(paths, revision, folderId, copyOnly);
});

handle(channel.create, ({files}, revision, kind, name, folderId) => {
    if (typeof revision !== 'string' || (kind !== 'file' && kind !== 'directory') || typeof name !== 'string' ||
        (folderId !== undefined && typeof folderId !== 'string')) throw new Error('Invalid item or destination.');
    return files.create(revision, kind, name, folderId);
});

handle(channel.rename, ({files}, id, name) => {
    if (typeof id !== 'string' || typeof name !== 'string') throw new Error('Invalid item or name.');
    return files.rename(id, name);
});

handle(channel.remove, ({owner, files}, ids, mode) => {
    const selection = stringList(ids, 10000);
    if (mode !== 'trash' && mode !== 'permanent') throw new Error('Invalid action.');
    return files.remove(
        selection,
        async (items) => {
            const toTrash = mode === 'trash';
            if (toTrash && items.some(({path}) => path.startsWith(trashPath() + '/'))) {
                throw new Error('This item is already in Trash.');
            }
            const quoted = items.slice(0, 6).map(({path}) =>
                JSON.stringify(path).replace(/[\u202a-\u202e\u2066-\u2069]/g, (c) =>
                    `\\u${c.charCodeAt(0).toString(16)}`));
            if (items.length > 6) quoted.push(`…and ${items.length - 6} more.`);
            const subject = items.length > 1 ? `${items.length} items` :
                items[0].isDirectory ? 'this folder and its contents' : 'this item';
            const paths = quoted.join('\n');
            const {response} = await dialog.showMessageBox(owner, {
                type: 'warning',
                message: toTrash ? `Move ${subject} to Trash?` : `Permanently delete ${subject}?`,
                detail: toTrash ? paths : `${paths}\n\nSelected items, including folder contents, will not be moved to Trash.`,
                buttons: ['Cancel', toTrash ? 'Move to Trash' : 'Delete Permanently'],
                defaultId: toTrash ? 1 : 0,
                cancelId: 0,
                noLink: true,
            });
            return response === 1;
        },
        mode === 'trash' ? (path) => shell.trashItem(path) : removePermanently,
    );
});

function openWindow(showSettings = false, tabGroup?: BrowserWindow) {
    const owner = new BrowserWindow({
        title: 'Bobr Files',
        width: 1020,
        height: 590,
        minWidth: 680,
        minHeight: 390,
        tabbingIdentifier: 'bobr-files',
        vibrancy: 'under-window',
        visualEffectState: 'followWindow',
        backgroundColor: '#00000000',
        show: false,
        webPreferences: {
            preload: join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            devTools: false,
            spellcheck: false,
        },
    });
    const {webContents} = owner;
    const contentsId = webContents.id;
    const window: FileWindow = {owner, files: new Files(), pending: false, lifetime: new AbortController()};
    fileWindows.set(contentsId, window);
    owner.on('new-window-for-tab', () => openWindow(false, owner));
    owner.on('page-title-updated', (event) => event.preventDefault());
    webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.on('will-attach-webview', (event) => event.preventDefault());
    webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    webContents.session.setPermissionCheckHandler(() => false);
    webContents.session.webRequest.onBeforeRequest(
        {urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']},
        (_details, callback) => callback({cancel: true}),
    );
    owner.once('ready-to-show', () => {
        if (tabGroup && !tabGroup.isDestroyed()) tabGroup.addTabbedWindow(owner);
        owner.show();
        if (showSettings) owner.webContents.send(channel.openSettings);
    });
    owner.on('closed', () => {
        window.lifetime.abort();
        window.sizeRequest?.controller.abort();
        window.previewRequest?.abort();
        fileWindows.delete(contentsId);
    });
    void owner.loadFile(indexPath).catch((error: unknown) => {
        dialog.showErrorBox('Could not open Bobr Files', errorMessage(error));
        owner.close();
    });
}

const menu: MenuItemConstructorOptions[] = [
    {
        label: app.name,
        submenu: [
            {role: 'about'},
            {type: 'separator'},
            {
                label: 'Settings…',
                accelerator: 'Command+,',
                click: () => {
                    const owner = BrowserWindow.getFocusedWindow() ?? fileWindows.values().next().value?.owner;
                    if (owner) {
                        owner.show();
                        owner.webContents.send(channel.openSettings);
                    } else {
                        openWindow(true);
                    }
                },
            },
            {type: 'separator'},
            {role: 'services'},
            {type: 'separator'},
            {role: 'hide'},
            {role: 'hideOthers'},
            {role: 'unhide'},
            {type: 'separator'},
            {role: 'quit'},
        ],
    },
    {
        label: 'File',
        submenu: [
            {
                label: 'New Tab',
                accelerator: 'CommandOrControl+T',
                click: () => openWindow(false, BrowserWindow.getFocusedWindow() ?? undefined),
            },
            {role: 'close'},
        ],
    },
    {role: 'editMenu'},
    {role: 'windowMenu'},
];

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

void app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
    openWindow();
    app.on('activate', () => {
        if (fileWindows.size === 0) openWindow();
    });
});
