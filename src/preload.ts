import {contextBridge, ipcRenderer, webUtils} from 'electron';

import {channel} from './api';
import type {BobrApi} from './api';

let settingsListener: (() => void) | undefined;
let settingsRequested = false;

ipcRenderer.on(channel.openSettings, () => {
    if (settingsListener) settingsListener();
    else settingsRequested = true;
});

function listen<T>(name: string, listener: (value: T) => void): () => void {
    const receive = (_event: unknown, value: T) => listener(value);
    ipcRenderer.on(name, receive);
    return () => {ipcRenderer.removeListener(name, receive);};
}

const api: BobrApi = {
    preferences: () => ipcRenderer.invoke(channel.preferences),
    onPreferencesChanged: (listener) => listen(channel.preferencesChanged, listener),
    autoUpdates: (enabled) => ipcRenderer.invoke(channel.autoUpdates, enabled),
    startupFolder: (mode) => ipcRenderer.invoke(channel.startupFolder, mode),
    terminalPreference: (choose) => ipcRenderer.invoke(channel.terminalPreference, choose),
    onOpenSettings: (listener) => {
        settingsListener = listener;
        if (settingsRequested) {
            settingsRequested = false;
            listener();
        }
        return () => {settingsListener = undefined;};
    },
    checkUpdates: () => ipcRenderer.invoke(channel.checkUpdates),
    updateProgress: () => ipcRenderer.invoke(channel.updateProgress),
    onUpdateProgress: (listener) => listen(channel.updateProgress, listener),
    downloadUpdate: (version) => ipcRenderer.invoke(channel.downloadUpdate, version),
    installUpdate: (version) => ipcRenderer.invoke(channel.installUpdate, version),
    viewRelease: () => ipcRenderer.invoke(channel.viewRelease),
    openTerminal: (revision, id) => ipcRenderer.invoke(channel.openTerminal, revision, id),
    places: () => ipcRenderer.invoke(channel.places),
    favorites: () => ipcRenderer.invoke(channel.favorites),
    onFavoritesChanged: (listener) => listen(channel.favoritesChanged, listener),
    setFavorite: (path, enabled) => ipcRenderer.invoke(channel.setFavorite, path, enabled),
    suggest: (input, showHidden) => ipcRenderer.invoke(channel.suggest, input, showHidden),
    newTab: () => ipcRenderer.invoke(channel.newTab),
    unmount: (id) => ipcRenderer.invoke(channel.unmount, id),
    connectSmb: (address) => ipcRenderer.invoke(channel.connectSmb, address),
    list: (path) => ipcRenderer.invoke(channel.list, path),
    open: (id) => ipcRenderer.invoke(channel.open, id),
    openTrashInFinder: () => ipcRenderer.invoke(channel.openTrashInFinder),
    copyPath: (ids) => ipcRenderer.invoke(channel.copyPath, ids),
    remove: (ids, mode) => ipcRenderer.invoke(channel.remove, ids, mode),
    create: (revision, kind, name, folderId) => ipcRenderer.invoke(channel.create, revision, kind, name, folderId),
    rename: (id, name) => ipcRenderer.invoke(channel.rename, id, name),
    thumbnails: (ids) => ipcRenderer.invoke(channel.thumbnails, ids),
    preview: (id) => ipcRenderer.invoke(channel.preview, id),
    folderMetric: (id, metric) => ipcRenderer.invoke(channel.folderMetric, id, metric),
    cancelFolderSize: (id) => ipcRenderer.send(channel.cancelFolderSize, id),
    startDrag: (ids) => ipcRenderer.send(channel.startDrag, ids),
    importFiles: (files, revision, folderId, copyOnly = false) => ipcRenderer.invoke(
        channel.importFiles, files.map((file) => webUtils.getPathForFile(file)).filter(Boolean), revision, folderId, copyOnly,
    ),
};

contextBridge.exposeInMainWorld('bobr', api);
