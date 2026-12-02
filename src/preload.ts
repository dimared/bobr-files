import {contextBridge, ipcRenderer, webUtils} from 'electron';

import {channel} from './api';
import type {BobrApi} from './api';

const api: BobrApi = {
    preferences: () => ipcRenderer.invoke(channel.preferences),
    autoUpdates: (enabled) => ipcRenderer.invoke(channel.autoUpdates, enabled),
    terminalPreference: (choose) => ipcRenderer.invoke(channel.terminalPreference, choose),
    updateToken: (token) => ipcRenderer.invoke(channel.updateToken, token),
    checkUpdates: () => ipcRenderer.invoke(channel.checkUpdates),
    viewRelease: () => ipcRenderer.invoke(channel.viewRelease),
    openTerminal: (revision, id) => ipcRenderer.invoke(channel.openTerminal, revision, id),
    places: () => ipcRenderer.invoke(channel.places),
    favorites: () => ipcRenderer.invoke(channel.favorites),
    setFavorite: (path, enabled) => ipcRenderer.invoke(channel.setFavorite, path, enabled),
    suggest: (input, showHidden) => ipcRenderer.invoke(channel.suggest, input, showHidden),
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
