export type Kind = 'directory' | 'file' | 'link' | 'other';

export type Entry = {
    id: string;
    name: string;
    kind: Kind;
    size: number | null;
    modified: number | null;
    actionable: boolean;
    hidden: boolean;
    unmountable?: boolean;
};

export type Listing = {
    revision: string;
    path: string;
    parent: string | null;
    smbVolume?: {path: string; label: string};
    entries: Entry[];
    storage: {used: number; total: number} | null;
};

export type CreateKind = 'file' | 'directory';
export type RemoveMode = 'trash' | 'permanent';
export type BatchResult = {completed: number; failures: string[]; cancelled?: boolean};
export type DropResult = BatchResult & {operation: 'move' | 'copy'};
export type Thumbnail = {id: string; data: string | null};
export type PreviewContent = {id: string} & (
    {kind: 'image'; data: string} |
    {kind: 'text'; text: string; truncated: boolean} |
    {kind: 'unavailable'}
);
export const volumesPath = '/Volumes';

export type PlaceId = 'home' | 'desktop' | 'downloads' | 'documents' | 'trash' | 'volumes';
export type Place = {id: PlaceId; path: string; label: string};
export type Result<T> = {ok: true; value: T} | {ok: false; error: string};

export function isSmbAddress(value: string): boolean {
    return /^\s*smb:/i.test(value);
}

export function isPreviewableName(name: string): boolean {
    return /\.(avif|bmp|gif|heic|heif|jpe?g|m4v|mov|mp4|png|svg|tiff?|webm|webp)$/i.test(name);
}

const textExtensions = new Set((
    'asm bash bat c cc cfg cjs clj cmake cmd conf cpp cs csh css csv cts cxx dart diff env erl ex exs ' +
    'fish fs fsx go gql gradle graphql groovy h hh hpp hrl hs htm html hxx inc ini ipynb java jl js json ' +
    'json5 jsonc jsonl jsx kt kts less log lua m make markdown md mdx mk mjs mm mts patch php pl plist pm ' +
    'properties proto ps1 py pyi pyw r rb rs rst sass scala scss sh sql svelte swift tcl tf tfvars ' +
    'toml ts tsv tsx txt vue xml xsd xsl yaml yml zig zsh'
).split(' '));
const textFilenames = new Set([
    '.bash_profile', '.bashrc', '.dockerignore', '.editorconfig', '.gitattributes', '.gitconfig',
    '.gitignore', '.npmrc', '.profile', '.zprofile', '.zshrc', 'brewfile', 'build', 'cmakelists.txt',
    'gemfile', 'gnumakefile', 'jenkinsfile', 'license', 'makefile', 'procfile', 'rakefile', 'readme',
    'workspace', 'yarn.lock',
]);

export function isTextPreviewName(name: string): boolean {
    const lower = name.toLowerCase();
    const dot = lower.lastIndexOf('.');
    return (dot >= 0 && textExtensions.has(lower.slice(dot + 1))) || textFilenames.has(lower) ||
        /^(dockerfile|containerfile|\.env)(\.|$)/.test(lower);
}

export function isWordDocument(name: string): boolean {
    return /\.docx$/i.test(name);
}

export function canShowLargePreview(entry: Entry): boolean {
    return entry.actionable && entry.kind === 'file' &&
        (isPreviewableName(entry.name) || isTextPreviewName(entry.name) || isWordDocument(entry.name) ||
            /\.(pdf|pptx|xlsx)$/i.test(entry.name));
}

export type StartupFolder = {mode: 'home' | 'last'} | {mode: 'custom'; path: string};
export type Preferences = {autoUpdates: boolean; startupFolder: StartupFolder; terminal: string | null; version: string};
export type UpdateInfo = {state: 'empty'} | {state: 'current'; version: string} | {state: 'available'; version: string; notes: string; signed: boolean};
export type UpdateProgress =
    | {state: 'idle'}
    | {state: 'downloading'; version: string; percent: number}
    | {state: 'verifying' | 'ready' | 'installing'; version: string};

export type BobrApi = {
    preferences(): Promise<Result<Preferences>>;
    onPreferencesChanged(listener: (preferences: Preferences) => void): () => void;
    autoUpdates(enabled: boolean): Promise<Result<Preferences>>;
    startupFolder(mode: StartupFolder['mode']): Promise<Result<Preferences>>;
    terminalPreference(choose: boolean): Promise<Result<Preferences>>;
    onOpenSettings(listener: () => void): () => void;
    checkUpdates(): Promise<Result<UpdateInfo>>;
    updateProgress(): Promise<Result<UpdateProgress>>;
    downloadUpdate(version: string): Promise<Result<void>>;
    installUpdate(version: string): Promise<Result<void>>;
    onUpdateProgress(listener: (progress: UpdateProgress) => void): () => void;
    viewRelease(): Promise<Result<void>>;
    openTerminal(revision: string, id?: string): Promise<Result<void>>;
    places(): Promise<Result<Place[]>>;
    favorites(): Promise<Result<string[]>>;
    onFavoritesChanged(listener: (favorites: string[]) => void): () => void;
    setFavorite(path: string, enabled: boolean): Promise<Result<string[]>>;
    suggest(input: string, showHidden: boolean): Promise<Result<string[]>>;
    newTab(): Promise<Result<void>>;
    unmount(id: string): Promise<Result<Listing>>;
    connectSmb(address: string): Promise<Result<Listing | null>>;
    list(path?: string): Promise<Result<Listing>>;
    open(id: string): Promise<Result<Listing | null>>;
    openTrashInFinder(): Promise<Result<void>>;
    copyPath(ids: string[]): Promise<Result<void>>;
    remove(ids: string[], mode: RemoveMode): Promise<Result<BatchResult>>;
    create(revision: string, kind: CreateKind, name: string, folderId?: string): Promise<Result<void>>;
    rename(id: string, name: string): Promise<Result<void>>;
    thumbnails(ids: string[]): Promise<Result<Thumbnail[]>>;
    preview(id: string): Promise<Result<PreviewContent>>;
    folderMetric(id: string, metric: 'count' | 'size'): Promise<Result<number>>;
    cancelFolderSize(id: string): void;
    startDrag(ids: string[]): void;
    importFiles(files: File[], revision: string, folderId?: string, copyOnly?: boolean): Promise<Result<DropResult>>;
};

export const channel = {
    preferences: 'bobr:preferences',
    preferencesChanged: 'bobr:preferences-changed',
    autoUpdates: 'bobr:autoUpdates',
    startupFolder: 'bobr:startup-folder',
    terminalPreference: 'bobr:terminalPreference',
    openSettings: 'bobr:open-settings',
    checkUpdates: 'bobr:checkUpdates',
    updateProgress: 'bobr:updateProgress',
    downloadUpdate: 'bobr:downloadUpdate',
    installUpdate: 'bobr:installUpdate',
    viewRelease: 'bobr:viewRelease',
    openTerminal: 'bobr:openTerminal',
    places: 'bobr:places',
    favorites: 'bobr:favorites',
    favoritesChanged: 'bobr:favorites-changed',
    setFavorite: 'bobr:set-favorite',
    suggest: 'bobr:suggest',
    newTab: 'bobr:new-tab',
    unmount: 'bobr:unmount',
    connectSmb: 'bobr:connect-smb',
    list: 'bobr:list',
    open: 'bobr:open',
    openTrashInFinder: 'bobr:open-trash-in-finder',
    copyPath: 'bobr:copy-path',
    remove: 'bobr:remove',
    create: 'bobr:create',
    rename: 'bobr:rename',
    thumbnails: 'bobr:thumbnails',
    preview: 'bobr:preview',
    folderMetric: 'bobr:folder-metric',
    cancelFolderSize: 'bobr:cancel-folder-size',
    startDrag: 'bobr:start-drag',
    importFiles: 'bobr:import-files',
} as const;
