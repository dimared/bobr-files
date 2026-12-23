import {
    ArrowDownToLine, ArrowLeft, ArrowRight, ArrowRotateRight, ArrowUp, ArrowUpFromLine, ChevronDown, ChevronRight, ChevronUp, Copy, Display, Ellipsis, Eye, EyeDashed, File,
    FilePlus, FileText, Folder, FolderOpen, FolderPlus, HardDrive, House, Layers, Link, Magnifier, Pencil, Plus, Star, StarFill, Terminal, TrashBin,
} from '@gravity-ui/icons';
import {Alert, Button, Dialog, Icon, Provider, Spin, TextInput} from '@gravity-ui/uikit';
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent} from 'react';
import {createRoot} from 'react-dom/client';

import {isSmbAddress} from './api';
import type {BatchResult, CreateKind, Entry, BobrApi, Listing, Place, PlaceId, RemoveMode, Result} from './api';
import {ColumnGrip, columns, minNameWidth, savedColumnWidths} from './column-grip';
import {fileRows, fileSize, pathSegments} from './file-view';
import type {Sort} from './file-view';
import {PathEditor} from './path-editor';
import {PreviewPane} from './preview-pane';
import {PreviewSplit} from './preview-split';
import {Settings} from './settings';
import {useThumbnails} from './use-thumbnails';

import '@gravity-ui/uikit/styles/fonts.css';
import '@gravity-ui/uikit/styles/styles.css';
import './ui.css';

declare global {
    interface Window {
        bobr: BobrApi;
    }
}

const api = window.bobr;
const rowHeight = 29;
const placeIcons: Record<PlaceId, {icon: typeof File; accent: string}> = {
    home: {icon: House, accent: 'lime'},
    desktop: {icon: Display, accent: 'plum'},
    downloads: {icon: ArrowDownToLine, accent: 'mint'},
    documents: {icon: FileText, accent: 'amber'},
    trash: {icon: TrashBin, accent: 'rose'},
    volumes: {icon: HardDrive, accent: 'mint'},
};
const count = new Intl.NumberFormat('en');
const date = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

type MenuState = {entry?: Entry; ids: string[]; x: number; y: number};
type NameDialog = {name: string; error?: string} & (
    {action: 'rename'; entry: Entry} |
    {action: 'create'; kind: CreateKind; folder?: Entry; revision: string}
);
type Selection = {ids: Set<string>; focus?: string; anchor?: string};
type DropTarget = {folderId?: string};
type History = {back: string[]; forward: string[]};

function selectOnly(id?: string): Selection {
    return {ids: new Set(id ? [id] : []), focus: id, anchor: id};
}

function reportFailures(result: BatchResult): string {
    if (!result.failures.length) return '';
    const remaining = result.failures.length - 2;
    return result.failures.slice(0, 2).join(' ') + (remaining > 0 ? ` And ${remaining} more.` : '');
}

function failureMessage(failure: unknown) {
    return failure instanceof Error ? failure.message : 'The action could not be completed.';
}

function isEditable(target: EventTarget | null): boolean {
    return target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
}

function canOpen(entry: Entry | undefined): entry is Entry {
    return Boolean(entry?.actionable && entry.kind !== 'other');
}

function searchable(value: string): string {
    return value.normalize('NFC').toLowerCase();
}

function App() {
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [places, setPlaces] = useState<Place[]>([]);
    const [listing, setListing] = useState<Listing>();
    const [blockedTrash, setBlockedTrash] = useState(false);
    const [address, setAddress] = useState('');
    const [editing, setEditing] = useState(false);
    const [history, setHistory] = useState<History>({back: [], forward: []});
    const [selection, setSelection] = useState<Selection>(() => selectOnly());
    const [dropTarget, setDropTarget] = useState<DropTarget>();
    const [sort, setSort] = useState<Sort>({key: 'name', direction: 'ascending'});
    const [grouped, setGrouped] = useState(() => localStorage.getItem('groupByType') !== 'false');
    const [favorites, setFavorites] = useState<string[]>([]);
    const [showHidden, setShowHidden] = useState(() => localStorage.getItem('showHidden') !== 'false');
    const [showPreview, setShowPreview] = useState(true);
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [menu, setMenu] = useState<MenuState>();
    const [nameDialog, setNameDialog] = useState<NameDialog>();
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const [columnWidths, setColumnWidths] = useState(savedColumnWidths);
    const [viewport, setViewport] = useState({top: 0, height: 370});
    const addressInput = useRef<HTMLInputElement>(null);
    const pathEditor = useRef<HTMLDivElement>(null);
    const searchInput = useRef<HTMLInputElement>(null);
    const nameInput = useRef<HTMLInputElement>(null);
    const crumbsBox = useRef<HTMLDivElement>(null);
    const contextMenu = useRef<HTMLDivElement>(null);
    const browser = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const locked = useRef(false);
    const draggingHere = useRef(false);
    useEffect(() => {
        const clearDrag = () => {draggingHere.current = false;};
        window.addEventListener('blur', clearDrag);
        window.addEventListener('pointerdown', clearDrag, true);
        return () => {
            window.removeEventListener('blur', clearDrag);
            window.removeEventListener('pointerdown', clearDrag, true);
        };
    }, []);

    const columnStyle: CSSProperties & Record<string, string> = {'--name-column-min-width': minNameWidth + 'px'};
    for (const {key} of columns) {
        const width = columnWidths[key];
        if (width !== undefined) columnStyle[`--${key}-column-width`] = width + 'px';
    }

    const trashPath = places.find(({id}) => id === 'trash')?.path;
    const path = blockedTrash ? trashPath : listing?.path;
    const inTrash = path !== undefined && trashPath !== undefined &&
        (path === trashPath || path.startsWith(trashPath + '/'));
    const activeListing = blockedTrash ? undefined : listing;
    const searchTerm = searchable(query.trim());
    const visibleEntries = useMemo(() => {
        const entries = activeListing?.entries ?? [];
        if (showHidden && !searchTerm) return entries;
        return entries.filter((entry) => (showHidden || !entry.hidden) &&
            (!searchTerm || searchable(entry.name).includes(searchTerm)));
    }, [activeListing, searchTerm, showHidden]);
    const rows = useMemo(() => fileRows(visibleEntries, sort, grouped), [visibleEntries, sort, grouped]);
    const positions = useMemo(() => {
        const indexes: number[] = [];
        const byId = new Map<string, number>();
        const entries: Entry[] = [];
        rows.forEach((row, index) => {
            if (row.kind === 'entry') {
                byId.set(row.entry.id, indexes.length);
                indexes.push(index);
                entries.push(row.entry);
            }
        });
        return {indexes, byId, entries};
    }, [rows]);
    const selectedIndex = selection.focus === undefined ? -1 : (positions.byId.get(selection.focus) ?? -1);
    const selectedPosition = positions.indexes[selectedIndex] ?? -1;
    const selectedRow = rows[selectedPosition];
    const focusedEntry = selectedRow?.kind === 'entry' ? selectedRow.entry : undefined;
    const selectedEntries = useMemo(
        () => positions.entries.filter((entry) => selection.ids.has(entry.id)), [positions, selection.ids],
    );
    const selected = focusedEntry && selection.ids.has(focusedEntry.id) ? focusedEntry : selectedEntries[0];
    const selectedFiles = useMemo(() => selectedEntries.filter((entry) => entry.size !== null), [selectedEntries]);
    const selectedBytes = useMemo(() => selectedFiles.reduce((sum, entry) => sum + entry.size!, 0), [selectedFiles]);
    const fileTotal = selectedFiles.length ? fileSize(selectedBytes) +
        (selectedFiles.length < selectedEntries.length ? ' in files' : '') : '';
    const selectionSummary = (selectedEntries.length === 1 ? selected?.name :
        `${count.format(selectedEntries.length)} selected`) + (fileTotal ? ' · ' + fileTotal : '');
    const selectionIsActionable = selectedEntries.every((entry) => entry.actionable);
    const copyPathLabel = selected ? 'Copy selected item path' : 'Copy current folder path';
    const segments = useMemo(() => pathSegments(path ?? '/'), [path]);
    const activePlace = places.find((place) => place.path === path);
    const smbVolume = activeListing?.smbVolume;
    const volumeName = smbVolume && smbVolume.path === path ? smbVolume.label : undefined;
    const currentName = activePlace?.label ?? volumeName ?? (path ? segments.at(-1)?.label : undefined) ?? 'Bobr Files';

    function applyListing(value: Listing, selectName?: string) {
        if (value.path !== path) {
            localStorage.setItem('lastOpenedFolder', value.path);
            setQuery('');
            setSearchOpen(false);
        }
        setBlockedTrash(false);
        setListing(value);
        setAddress(value.path);
        setEditing(false);
        setSelection(selectOnly(selectName ? value.entries.find((entry) => entry.name === selectName)?.id : undefined));
    }

    async function perform(action: () => Promise<void>, showBusy = true) {
        if (locked.current) return;
        locked.current = true;
        setBusy(showBusy);
        setError('');
        setStatus('');
        try {
            await action();
        } catch (failure) {
            setError(failureMessage(failure));
        } finally {
            locked.current = false;
            setBusy(false);
        }
    }

    const focusList = () => requestAnimationFrame(() => browser.current?.focus({preventScroll: true}));

    function navigate(request: () => Promise<Result<Listing | null>>, opts: {
        focus?: boolean; trash?: boolean; direction?: 'back' | 'forward';
    } = {}) {
        setMenu(undefined);
        void perform(async () => {
            const result = await request();
            const nextPath = result.ok ? result.value?.path : opts.trash ? trashPath : undefined;
            if (path && nextPath && (path !== nextPath || opts.direction)) {
                setHistory((previous) => {
                    if (opts.direction === 'back') {
                        return {back: previous.back.slice(0, -1),
                            forward: path === nextPath ? previous.forward : [...previous.forward, path]};
                    }
                    if (opts.direction === 'forward') {
                        return {back: path === nextPath ? previous.back : [...previous.back, path],
                            forward: previous.forward.slice(0, -1)};
                    }
                    return {back: [...previous.back.slice(-99), path], forward: []};
                });
            }
            if (!result.ok) {
                if (opts.trash) {
                    setBlockedTrash(true);
                    setSelection(selectOnly());
                    setEditing(false);
                    setSearchOpen(false);
                    setQuery('');
                    return;
                }
                throw new Error(result.error);
            }
            if (result.value) {
                applyListing(result.value);
                if (opts.focus) focusList();
            }
        });
    }

    function goTo(target: string) {
        if (isSmbAddress(target)) {
            navigate(() => api.connectSmb(target), {focus: true});
            return;
        }
        navigate(() => api.list(target), {focus: true, trash: target === trashPath});
    }

    function goHistory(direction: 'back' | 'forward') {
        const target = history[direction].at(-1);
        if (target) navigate(() => api.list(target), {focus: true, trash: target === trashPath, direction});
    }

    function open(entry: Entry | undefined) {
        if (canOpen(entry)) navigate(() => api.open(entry.id), {focus: true});
    }

    function copyPath() {
        if (!activeListing || !selectionIsActionable) return;
        void perform(async () => {
            const result = await api.copyPath(selectedEntries.map(({id}) => id));
            if (!result.ok) throw new Error(result.error);
            setStatus(selectedEntries.length > 1 ? `${selectedEntries.length} paths copied` :
                selectedEntries.length === 1 ? 'Path copied' : 'Folder path copied');
        }, false);
    }

    async function openTab() {
        try {
            const result = await api.newTab();
            if (!result.ok) setError(result.error);
        } catch (failure) {
            setError(failureMessage(failure));
        }
    }

    function openInTerminal(folderId?: string) {
        if (!activeListing) return;
        void perform(async () => {
            const result = await api.openTerminal(activeListing.revision, folderId);
            if (!result.ok) throw new Error(result.error);
        }, false);
    }

    function toggleFavorite(folder: string) {
        void perform(async () => {
            const result = await api.setFavorite(folder, !favorites.includes(folder));
            if (!result.ok) throw new Error(result.error);
            setFavorites(result.value);
        }, false);
    }

    function favoriteButton(folder: string | undefined) {
        const saved = folder !== undefined && favorites.includes(folder);
        const label = saved ? 'Remove folder from Favorites' : 'Add folder to Favorites';
        return <Button type="button" size="s" view="flat" className="favorite-star" title={label}
            aria-label={label} selected={saved} disabled={!folder || busy}
            onClick={() => folder && toggleFavorite(folder)}>
            <Icon data={saved ? StarFill : Star} size={15} />
        </Button>;
    }

    function toggleHidden() {
        const next = !showHidden;
        setShowHidden(next);
        localStorage.setItem('showHidden', String(next));
        if (!next) {
            const keep = selectedEntries.filter((entry) => !entry.hidden).map((entry) => entry.id);
            const ids = new Set(keep);
            setSelection({ids, focus: selection.focus && ids.has(selection.focus) ? selection.focus : keep[0],
                anchor: selection.anchor && ids.has(selection.anchor) ? selection.anchor : keep[0]});
        }
        setMenu(undefined);
        setStatus('');
    }

    function remove(mode: RemoveMode, ids = selectedEntries.map(({id}) => id)) {
        if (!activeListing || !ids.length || (inTrash && mode === 'trash')) return;
        setMenu(undefined);
        void perform(async () => {
            const result = await api.remove(ids, mode);
            if (result.ok && result.value.cancelled) {focusList(); return;}
            const refreshed = await api.list(activeListing.path);
            if (refreshed.ok) applyListing(refreshed.value);
            else if (result.ok) setSelection(selectOnly());
            if (!result.ok) throw new Error(result.error);
            if (!refreshed.ok) throw new Error(refreshed.error);
            if (result.value.completed) {
                setStatus(`${result.value.completed} ${mode === 'trash' ? 'moved to Trash' : 'permanently deleted'}`);
            }
            setError(reportFailures(result.value));
            focusList();
        });
    }

    function unmount(entry: Entry) {
        dismissMenu();
        void perform(async () => {
            const result = await api.unmount(entry.id);
            if (!result.ok) throw new Error(result.error);
            applyListing(result.value);
            setStatus('Volume unmounted');
            focusList();
        });
    }

    function beginRename(entry: Entry | undefined) {
        if (!entry?.actionable || busy) return;
        setMenu(undefined);
        setNameDialog({action: 'rename', entry, name: entry.name});
    }

    const menuFolder = menu?.ids.length === 1 && menu.entry?.kind === 'directory' ? menu.entry : undefined;
    const createInTrash = inTrash || Boolean(menuFolder && trashPath ===
        activeListing?.path.replace(/\/$/, '') + '/' + menuFolder.name);
    const dialogTitle = nameDialog?.action === 'create' ?
        nameDialog.kind === 'file' ? 'New File' : 'New Folder' : 'Rename item';

    function beginCreate(kind: CreateKind) {
        if (!activeListing || createInTrash || busy) return;
        setMenu(undefined);
        setNameDialog({action: 'create', kind, folder: menuFolder, revision: activeListing.revision,
            name: kind === 'file' ? 'Untitled.txt' : 'Untitled Folder'});
    }

    function submitName() {
        if (!nameDialog || !activeListing || !nameDialog.name.trim()) return;
        const {name} = nameDialog;
        void perform(async () => {
            const result = nameDialog.action === 'rename' ? await api.rename(nameDialog.entry.id, name) :
                await api.create(nameDialog.revision, nameDialog.kind, name, nameDialog.folder?.id);
            if (!result.ok) {
                setNameDialog({...nameDialog, error: result.error});
                return;
            }
            setNameDialog(undefined);
            const folder = nameDialog.action === 'create' ? nameDialog.folder : undefined;
            const message = nameDialog.action === 'rename' ? 'Renamed' :
                folder ? `Created ${name} in ${folder.name}` : `Created ${name}`;
            setStatus(message);
            const refreshed = await api.list(activeListing.path);
            if (!refreshed.ok) {
                setSelection(selectOnly());
                throw new Error(refreshed.error);
            }
            applyListing(refreshed.value, folder?.name ?? name);
            focusList();
        });
    }

    function editPath() {
        if (busy) return;
        if (!editing) {
            setAddress(path ?? '');
            setEditing(true);
        } else {
            addressInput.current?.focus();
            addressInput.current?.select();
        }
    }

    function dismissPathEditor() {
        setEditing(false);
        setAddress(path ?? '');
    }

    function updateSearch(value: string) {
        setQuery(value);
        setSelection(selectOnly());
        setStatus('');
        setMenu(undefined);
    }

    function openSearch() {
        if (!activeListing || busy) return;
        if (searchOpen) {
            searchInput.current?.focus();
            searchInput.current?.select();
        } else {
            setSearchOpen(true);
        }
    }

    function closeSearch() {
        setSearchOpen(false);
        updateSearch('');
        focusList();
    }

    function showMenu(entry: Entry | undefined, x: number, y: number) {
        if (!activeListing || busy || (entry ? !entry.actionable : inTrash)) return;
        const keepSelection = entry && selection.ids.has(entry.id);
        const ids = keepSelection ? selectedEntries.map(({id}) => id) : entry ? [entry.id] : [];
        if (!keepSelection) setSelection(selectOnly(entry?.id));
        setStatus('');
        setMenu({entry, ids, x, y});
    }

    function dismissMenu(restoreFocus = true) {
        setMenu(undefined);
        if (restoreFocus) focusList();
    }

    useEffect(() => {
        void perform(async () => {
            const [locations, prefs] = await Promise.all([api.places(), api.preferences()]);
            if (locations.ok) setPlaces(locations.value);
            const startup = prefs.ok ? prefs.value.startupFolder : undefined;
            const target = startup?.mode === 'custom' ? startup.path :
                startup?.mode === 'last' ? localStorage.getItem('lastOpenedFolder') ?? undefined : undefined;
            let initial = await api.list(target);
            if (target && !initial.ok) {
                initial = await api.list();
                if (initial.ok) setStatus('Startup folder unavailable. Opened Home.');
            }
            if (!initial.ok) throw new Error(initial.error);
            applyListing(initial.value);
            const saved = await api.favorites();
            if (!saved.ok) throw new Error(saved.error);
            setFavorites(saved.value);
        });
    }, []);

    useLayoutEffect(() => {
        if (editing) {
            addressInput.current?.focus();
            addressInput.current?.select();
        } else if (crumbsBox.current) {
            crumbsBox.current.scrollLeft = crumbsBox.current.scrollWidth;
        }
    }, [editing, path]);

    useEffect(() => {
        if (!editing || busy) return;
        const outsideEditor = (event: PointerEvent) => {
            if (event.target instanceof Node && !pathEditor.current?.contains(event.target)) dismissPathEditor();
        };
        document.addEventListener('pointerdown', outsideEditor, true);
        window.addEventListener('blur', dismissPathEditor);
        return () => {
            document.removeEventListener('pointerdown', outsideEditor, true);
            window.removeEventListener('blur', dismissPathEditor);
        };
    }, [busy, editing, path]);

    useLayoutEffect(() => {
        if (searchOpen) searchInput.current?.focus();
    }, [searchOpen]);

    useEffect(() => {
        if (!searchOpen || query.trim()) return;
        function collapse() {setSearchOpen(false); setQuery('');}
        window.addEventListener('blur', collapse);
        return () => window.removeEventListener('blur', collapse);
    }, [query, searchOpen]);

    useLayoutEffect(() => {
        if (!nameDialog || !nameInput.current) return;
        const input = nameInput.current;
        const isFile = nameDialog.action === 'rename' ? nameDialog.entry.kind === 'file' : nameDialog.kind === 'file';
        const dot = input.value.lastIndexOf('.');
        input.focus();
        input.setSelectionRange(0, isFile && dot > 0 ? dot : input.value.length);
    }, [nameDialog?.action]);

    useLayoutEffect(() => {
        const element = list.current;
        if (!element) return;
        const update = () => setViewport({top: element.scrollTop, height: element.clientHeight});
        const observer = new ResizeObserver(update);
        observer.observe(element);
        update();
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        if (list.current) list.current.scrollTop = 0;
    }, [path, sort, grouped, searchTerm]);

    useLayoutEffect(() => {
        const element = contextMenu.current;
        if (!menu || !element) return;
        element.style.left = Math.max(7, Math.min(menu.x, window.innerWidth - element.offsetWidth - 7)) + 'px';
        element.style.top = Math.max(7, Math.min(menu.y, window.innerHeight - element.offsetHeight - 7)) + 'px';
        element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll: true});
    }, [menu]);

    useEffect(() => {
        if (!menu) return;
        function outside(event: PointerEvent) {
            if (event.target instanceof Node && !contextMenu.current?.contains(event.target)) dismissMenu(false);
        }
        const onBlur = () => dismissMenu(false);
        document.addEventListener('pointerdown', outside);
        window.addEventListener('blur', onBlur);
        return () => {
            document.removeEventListener('pointerdown', outside);
            window.removeEventListener('blur', onBlur);
        };
    }, [menu]);

    useEffect(() => api.onFavoritesChanged(setFavorites), []);

    useLayoutEffect(() => api.onOpenSettings(() => {
        setMenu(undefined);
        setSettingsOpen(true);
    }), []);

    useEffect(() => {
        function shortcuts(event: KeyboardEvent) {
            if (settingsOpen) return;
            if (event.key === 'Backspace' && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey &&
                !event.repeat && !busy && !menu && !nameDialog && !selectedEntries.length && !isEditable(event.target)) {
                const parent = activeListing?.parent ?? (blockedTrash ? places.find((place) => place.id === 'home')?.path : undefined);
                if (parent) {event.preventDefault(); goTo(parent);}
                return;
            }
            if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || nameDialog || menu) return;
            if (event.code === 'KeyL' && !event.shiftKey) {
                event.preventDefault();
                editPath();
            } else if (event.code === 'KeyF' && !event.shiftKey) {
                event.preventDefault();
                openSearch();
            } else if (event.code === 'KeyC' && event.shiftKey) {
                event.preventDefault();
                copyPath();
            } else if (['BracketLeft', 'BracketRight'].includes(event.code) &&
                !event.shiftKey && !isEditable(event.target)) {
                event.preventDefault();
                goHistory(event.code === 'BracketLeft' ? 'back' : 'forward');
            } else if (event.code === 'KeyR' && !event.shiftKey) {
                event.preventDefault();
                if (path) goTo(path);
                else navigate(() => api.list());
            } else if (
                event.code === 'ArrowUp' && !event.shiftKey && activeListing?.parent && !isEditable(event.target)
            ) {
                event.preventDefault();
                goTo(activeListing.parent);
            }
        }
        document.addEventListener('keydown', shortcuts);
        return () => document.removeEventListener('keydown', shortcuts);
    });

    function selectPosition(index: number, range = false, toggle = false) {
        const row = rows[index];
        if (row?.kind !== 'entry') return;
        const id = row.entry.id;
        setSelection((previous) => {
            if (range) {
                const anchor = previous.anchor ?? previous.focus ?? id;
                const targetIndex = positions.byId.get(id)!;
                const anchorIndex = positions.byId.get(anchor) ?? targetIndex;
                const ids = toggle ? new Set(previous.ids) : new Set<string>();
                for (let i = Math.min(anchorIndex, targetIndex); i <= Math.max(anchorIndex, targetIndex); i++) {
                    ids.add(positions.entries[i].id);
                }
                return {ids, focus: id, anchor};
            }
            if (toggle) {
                const ids = new Set(previous.ids);
                if (ids.has(id)) ids.delete(id);
                else ids.add(id);
                return {ids, focus: id, anchor: id};
            }
            return selectOnly(id);
        });
        setStatus('');
        const element = list.current;
        if (!element) return;
        const start = index * rowHeight;
        const end = start + rowHeight;
        if (start < element.scrollTop) element.scrollTop = start;
        if (end > element.scrollTop + element.clientHeight) element.scrollTop = end - element.clientHeight;
    }

    function handleListKey(event: ReactKeyboardEvent<HTMLDivElement>) {
        if (event.target !== event.currentTarget || busy) return;
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            const row = selected && document.getElementById(`file-${selected.id}`);
            const bounds = (row || event.currentTarget).getBoundingClientRect();
            showMenu(selected, bounds.left + 32, row ? bounds.bottom : bounds.top + 32);
            return;
        }
        if (!positions.indexes.length) return;
        if (event.metaKey && event.code === 'KeyA' && !event.shiftKey && !event.altKey && !event.ctrlKey) {
            event.preventDefault();
            setSelection({
                ids: new Set(positions.entries.map(({id}) => id)),
                focus: selection.focus ?? positions.entries[0].id,
                anchor: selection.anchor ?? positions.entries[0].id,
            });
            setStatus('');
            return;
        }
        let next: number;
        switch (event.key) {
            case 'ArrowDown':
                if (event.metaKey) return;
                next = Math.min(selectedIndex + 1, positions.indexes.length - 1);
                break;
            case 'ArrowUp':
                if (event.metaKey) return;
                next = Math.max(selectedIndex - 1, 0);
                break;
            case 'Home':
                next = 0;
                break;
            case 'End':
                next = positions.indexes.length - 1;
                break;
            case 'Enter':
                event.preventDefault();
                if (selectedEntries.length === 1) open(selected);
                return;
            case 'F2':
                event.preventDefault();
                if (selectedEntries.length === 1) beginRename(selected);
                return;
            case 'Backspace':
            case 'Delete':
                if (selectionIsActionable && selectedEntries.length && !inTrash && !event.shiftKey &&
                    !event.altKey && !event.ctrlKey && !event.repeat) {
                    event.preventDefault();
                    remove('trash');
                }
                return;
            default:
                return;
        }
        event.preventDefault();
        selectPosition(positions.indexes[next], event.shiftKey);
    }

    function startDrag(event: ReactDragEvent, entry: Entry) {
        event.preventDefault();
        if (busy || !entry.actionable) return;
        const entries = selection.ids.has(entry.id) ? selectedEntries : [entry];
        if (entries.some((item) => !item.actionable)) {
            setError('The selection includes unavailable items.');
            return;
        }
        if (entries.length > 1000) {
            setError('Drag up to 1,000 items at a time.');
            return;
        }
        if (!selection.ids.has(entry.id)) setSelection(selectOnly(entry.id));
        draggingHere.current = true;
        api.startDrag(entries.map(({id}) => id));
    }

    function targetOf(event: ReactDragEvent): DropTarget | undefined {
        if (busy || inTrash || !activeListing || nameDialog ||
            !(event.target instanceof Element) || !browser.current?.contains(event.target)) return undefined;
        return {folderId: event.target.closest<HTMLElement>('[data-drop-folder]')?.dataset.dropFolder};
    }

    function handleDragOver(event: ReactDragEvent) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        const target = targetOf(event);
        const allowed = event.dataTransfer.effectAllowed;
        const canShowMove = ['all', 'uninitialized', 'move', 'copyMove', 'linkMove'].includes(allowed);
        event.dataTransfer.dropEffect = !target ? 'none' :
            draggingHere.current && !event.altKey && canShowMove ? 'move' : 'copy';
        setDropTarget((previous) => Boolean(previous) === Boolean(target) &&
            previous?.folderId === target?.folderId ? previous : target);
    }

    function handleDrop(event: ReactDragEvent) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropTarget(undefined);
        const target = targetOf(event);
        if (!activeListing || !target) return;
        draggingHere.current = false;
        const copyOnly = event.altKey;
        const files = Array.from(event.dataTransfer.files);
        if (!files.length) return;
        if (files.length > 1000) {
            setError('Drop up to 1,000 items at a time.');
            return;
        }
        setMenu(undefined);
        void perform(async () => {
            const result = await api.importFiles(files, activeListing.revision, target.folderId, copyOnly);
            if (!result.ok) throw new Error(result.error);
            const refreshed = await api.list(activeListing.path);
            if (!refreshed.ok) throw new Error(refreshed.error);
            applyListing(refreshed.value);
            if (result.value.completed) {
                const destination = target.folderId ? positions.entries.find(({id}) => id === target.folderId)?.name : undefined;
                setStatus(`${result.value.operation === 'move' ? 'Moved' : 'Copied'} ${result.value.completed} ${result.value.completed === 1 ? 'item' : 'items'}${destination ? ' to ' + destination : ''}`);
            }
            setError(reportFailures(result.value));
            focusList();
        });
    }

    function handleMenuKey(event: ReactKeyboardEvent<HTMLDivElement>) {
        if (event.key === 'Escape' || event.key === 'Tab') {
            event.preventDefault();
            dismissMenu();
        } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
            if (!items.length) return;
            const index = items.findIndex((item) => item === document.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
                (index + items.length + (event.key === 'ArrowUp' ? -1 : 1)) % items.length;
            items[next].focus();
        }
    }

    const first = Math.max(0, Math.min(rows.length - 1, Math.floor(viewport.top / rowHeight) - 8));
    const last = Math.min(rows.length, Math.ceil((viewport.top + viewport.height) / rowHeight) + 8);
    const visible = rows.slice(first, last);
    const thumbnails = useThumbnails(api, rows,
        Math.max(0, Math.floor(viewport.top / rowHeight)),
        Math.min(rows.length, Math.ceil((viewport.top + viewport.height) / rowHeight)),
    );
    const storage = activeListing?.storage;
    const usage = storage ? Math.round(storage.used / storage.total * 100) : undefined;
    const previewEntry = selectedEntries.length === 1 ? selected : undefined;
    const previewPosition = previewEntry ? positions.indexes[positions.byId.get(previewEntry.id)!] : undefined;
    const previewRow = previewPosition === undefined ? undefined : rows[previewPosition];

    return (
        <main className="app-shell" onDragOver={handleDragOver} onDrop={handleDrop} onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                setDropTarget(undefined);
            }
        }}>
            <div className="workspace">
                <nav className="places" aria-label="Places">
                    <div className="places-scroll">
                        <div className="places-label">Places</div>
                        {places.map((place) => (
                            <button className="place" type="button" key={place.id}
                                aria-current={path === place.path ? 'page' : undefined} disabled={busy}
                                onClick={() => goTo(place.path)}>
                                <span className={`place-icon accent-${placeIcons[place.id].accent}`}>
                                    <Icon data={placeIcons[place.id].icon} size={15} />
                                </span>
                                <span className="place-name">{place.label}</span>
                            </button>
                        ))}
                        {favorites.length > 0 && <div className="favorite-places" aria-label="Favorites">
                            <div className="places-label">Favorites</div>
                            {favorites.map((folder) => <div className="favorite-row" key={folder}>
                                <button type="button" className="place" title={folder} disabled={busy}
                                    aria-current={folder === path ? 'page' : undefined} onClick={() => goTo(folder)}>
                                    <span className="place-icon accent-amber"><Icon data={Folder} size={14} /></span>
                                    <span className="place-name">{folder.split('/').at(-1) || '/'}</span>
                                </button>
                                {favoriteButton(folder)}
                            </div>)}
                        </div>}
                    </div>
                    <div className="sidebar-bottom">
                        <Settings api={api} open={settingsOpen} setOpen={setSettingsOpen} />
                        {storage && usage !== undefined && (
                            <div className="storage" aria-label="Current volume usage">
                                <div className="storage-label"><Icon data={HardDrive} size={13} /><span>Volume used</span>
                                    <strong>{usage}%</strong></div>
                                <progress value={usage} max={100} aria-label="Volume used" />
                                <div className="storage-caption" title={`${fileSize(storage.used)} used of ${fileSize(storage.total)}`}>
                                    {fileSize(storage.used)} / {fileSize(storage.total)}
                                </div>
                            </div>
                        )}
                    </div>
                </nav>
                <div className="content">
                    <form className="path-bar" onSubmit={(event) => {
                        event.preventDefault();
                        if (editing && address) goTo(address);
                    }}>
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy || !history.back.length} title="Back (⌘[)" aria-label="Back"
                            onClick={() => goHistory('back')}>
                            <Icon data={ArrowLeft} size={15} />
                        </Button>
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy || !history.forward.length} title="Forward (⌘])" aria-label="Forward"
                            onClick={() => goHistory('forward')}>
                            <Icon data={ArrowRight} size={15} />
                        </Button>
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy || !activeListing?.parent} title="Go up (⌘↑)" aria-label="Go up"
                            onClick={() => activeListing?.parent && goTo(activeListing.parent)}>
                            <Icon data={ArrowUp} size={15} />
                        </Button>
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy} title="Refresh (⌘R)" aria-label="Refresh"
                            onClick={() => path ? goTo(path) : navigate(() => api.list())}>
                            <Icon data={ArrowRotateRight} size={15} />
                        </Button>
                        {editing ? <div className="path-editor" ref={pathEditor} onBlur={(event) => {
                            if (!busy && event.relatedTarget instanceof Node &&
                                !event.currentTarget.contains(event.relatedTarget)) dismissPathEditor();
                        }}>
                            <PathEditor api={api} address={address} busy={busy} showHidden={showHidden}
                                input={addressInput} onChange={setAddress} onGo={goTo}
                                onCancel={() => {dismissPathEditor(); setError(''); focusList();}} />
                        </div> : (
                            <div className="address-shell" onClick={(event) => {
                                if (!(event.target instanceof Element) || !event.target.closest('button')) editPath();
                            }}>
                                <div className="crumbs" aria-label="Current path" ref={crumbsBox}>
                                    {path && segments.map((segment, index) => (
                                        <span className="crumb-segment" key={segment.path}>
                                            {index > 0 && <Icon data={ChevronRight} size={11} className="crumb-divider" />}
                                            <button type="button" className="crumb"
                                                aria-current={index === segments.length - 1 ? 'location' : undefined}
                                                disabled={busy} title={segment.path}
                                                onClick={() => goTo(segment.path)}>
                                                {index === 0 && <Icon data={HardDrive} size={13} />}
                                                {index > 0 && (segment.path === trashPath ? 'Trash' :
                                                    segment.path === smbVolume?.path ? smbVolume.label : segment.label)}
                                                {index === 0 && <span className="visually-hidden">Root</span>}
                                            </button>
                                        </span>
                                    ))}
                                </div>
                                <button type="button" className="address-empty" disabled={busy}
                                    title="Edit path (⌘L)" aria-label="Edit path" onClick={editPath}><kbd>⌘L</kbd></button>
                            </div>
                        )}
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy || !activeListing || !selectionIsActionable || selectedEntries.length > 1}
                            title={copyPathLabel} aria-label={copyPathLabel} onClick={copyPath}>
                            <Icon data={Copy} size={15} />
                        </Button>
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            disabled={busy || !activeListing} title="Open current folder in Terminal"
                            aria-label="Open current folder in Terminal" onClick={() => openInTerminal()}>
                            <Icon data={Terminal} size={15} />
                        </Button>
                        {favoriteButton(activeListing?.path)}
                        <Button type="button" size="m" view="flat" className="toolbar-button"
                            title="New Tab (⌘T)" aria-label="New Tab" onClick={() => void openTab()}>
                            <Icon data={Plus} size={16} />
                        </Button>
                    </form>

                    <div className={'folder-heading' + (searchOpen ? ' searching' : '')}>
                        <div className="folder-name">
                            <span className="folder-badge accent-amber"><Icon data={inTrash ? TrashBin : FolderOpen} size={17} /></span>
                            <h1 title={volumeName ? path : currentName}>{currentName}</h1>
                        </div>
                        {searchOpen ? <div className="folder-search" id="folder-search" role="search" aria-label="Find in this folder"
                            onBlur={(event) => {
                                if (!query.trim() && !event.currentTarget.contains(event.relatedTarget)) {
                                    setSearchOpen(false);
                                    setQuery('');
                                }
                            }}>
                            <TextInput size="s" className="search-input" placeholder="Find by name…"
                                controlRef={searchInput} controlProps={{'aria-label': 'Find by file name', autoComplete: 'off',
                                    spellCheck: false}}
                                startContent={<Icon data={Magnifier} size={14} className="search-glyph" />}
                                value={query} readOnly={busy} hasClear onUpdate={updateSearch}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        event.preventDefault();
                                        closeSearch();
                                    } else if (event.key === 'Enter' || event.key === 'ArrowDown') {
                                        event.preventDefault();
                                        if (positions.indexes.length) {
                                            selectPosition(positions.indexes[0]);
                                            focusList();
                                        }
                                    }
                                }} />
                        </div> : <Button view="flat" size="s" className="find-button"
                            title="Find by name (⌘F)" aria-label="Find" disabled={!activeListing || busy} onClick={openSearch}>
                            <Icon data={Magnifier} size={14} />Find
                        </Button>}
                        <div className="heading-actions">
                            <Button view="flat" size="s" aria-label="Group by Type" title="Group by Type"
                                selected={grouped} disabled={!activeListing || busy}
                                onClick={() => {
                                    setMenu(undefined);
                                    setGrouped(!grouped);
                                    localStorage.setItem('groupByType', String(!grouped));
                                }}>
                                <Icon data={Layers} size={14} /><span className="toggle-label">Group by Type</span>
                            </Button>
                            <Button view="flat" size="s" aria-label="Hidden Files" title="Show hidden files and folders"
                                selected={showHidden} disabled={!activeListing || busy} onClick={toggleHidden}>
                                <Icon data={EyeDashed} size={14} /><span className="toggle-label">Hidden Files</span>
                            </Button>
                            <Button view="flat" size="s" aria-label="Preview" title="Preview"
                                selected={showPreview} aria-controls={showPreview ? 'file-preview' : undefined}
                                onClick={() => setShowPreview((value) => !value)}>
                                <Icon data={Eye} size={14} /><span className="toggle-label">Preview</span>
                            </Button>
                        </div>
                    </div>
                    {error && <div className="error-bar" role="alert">
                        <Alert theme="danger" size="s" message={error} onClose={() => setError('')} />
                    </div>}

                    <PreviewSplit preview={showPreview && <PreviewPane api={api} entry={previewEntry} selectedCount={selectedEntries.length}
                            type={previewRow?.kind === 'entry' ? previewRow.type.label : undefined}
                            size={previewEntry?.size != null ? fileSize(previewEntry.size) : undefined}
                            modified={previewEntry?.modified != null ? date.format(previewEntry.modified) : undefined}
                            thumbnail={previewEntry ? thumbnails.get(previewEntry.id) : undefined}
                            openDisabled={busy || !canOpen(previewEntry)} onOpen={() => open(previewEntry)} />}>
                        <div className={`browser${dropTarget && !dropTarget.folderId ? ' drop-active' : ''}`}
                            role="grid" aria-label="Files and folders" aria-multiselectable="true"
                            aria-rowcount={rows.length + 1} aria-colcount={4} aria-busy={busy}
                            aria-activedescendant={focusedEntry && selectedPosition >= first && selectedPosition < last
                                ? `file-${focusedEntry.id}` : undefined}
                            tabIndex={0} ref={browser} onKeyDown={handleListKey}>
                            <div className="file-table-scroll" role="presentation">
                                <div className="file-table" role="presentation" style={columnStyle}>
                                    <div className="file-head columns" role="row" aria-rowindex={1}>
                                        {columns.map((column) => {
                                            const {key, label} = column;
                                            return <div className={`header-cell column-${key}`} role="columnheader" key={key}
                                                aria-sort={sort.key === key ? sort.direction : 'none'}>
                                                <button type="button" disabled={busy} onClick={() => {
                                                    setMenu(undefined);
                                                    setSort({key, direction: sort.key === key && sort.direction === 'ascending'
                                                        ? 'descending' : 'ascending'});
                                                }}>
                                                    <span className="column-label">{label}</span>
                                                    {sort.key === key && <Icon data={sort.direction === 'ascending' ? ChevronUp : ChevronDown} size={11} />}
                                                </button>
                                                <ColumnGrip column={column} width={columnWidths[key]}
                                                    onResize={(width) => setColumnWidths((previous) => ({...previous, [key]: width}))} />
                                            </div>;
                                        })}
                                    </div>
                                    <div className="file-list" role="rowgroup" ref={list} onClick={(event) => {
                                        if (busy || !(event.target instanceof Element) || event.target.closest('.file-row, button')) return;
                                        setSelection(selectOnly());
                                        setStatus('');
                                        focusList();
                                    }} onContextMenu={(event) => {
                                        event.preventDefault();
                                        showMenu(undefined, event.clientX, event.clientY);
                                    }} onScroll={(event) => {
                                        const element = event.currentTarget;
                                        setViewport({top: element.scrollTop, height: element.clientHeight});
                                        if (menu) dismissMenu(false);
                                    }}>
                                        {rows.length ? (
                                            <div className="rows" role="presentation" style={{height: rows.length * rowHeight}}>
                                                <div role="presentation" style={{transform: `translateY(${first * rowHeight}px)`}}>
                                                    {visible.map((row, index) => {
                                                        const position = first + index;
                                                        if (row.kind === 'group') {
                                                            return <div className="group-row" role="row" key={`group-${row.type.label}`}
                                                                aria-rowindex={position + 2}>
                                                                <span role="gridcell" aria-colspan={4}>
                                                                    <span className={`type-dot accent-${row.type.accent}`} />
                                                                    {row.type.label}<span className="group-count">{count.format(row.count)}</span>
                                                                </span>
                                                            </div>;
                                                        }
                                                        const {entry, type} = row;
                                                        const thumbnail = thumbnails.get(entry.id);
                                                        return (
                                                            <div className={`file-row columns${dropTarget?.folderId === entry.id ? ' drop-folder' : ''}`}
                                                                id={`file-${entry.id}`} key={entry.id}
                                                                role="row" aria-rowindex={position + 2} aria-selected={selection.ids.has(entry.id)}
                                                                aria-disabled={!entry.actionable || busy}
                                                                data-drop-folder={entry.kind === 'directory' && entry.actionable ? entry.id : undefined}
                                                                draggable={entry.actionable && !busy}
                                                                onDragStart={(event) => startDrag(event, entry)}
                                                                onDragEnd={() => setDropTarget(undefined)}
                                                                onClick={(event) => {
                                                                    if (!busy) {
                                                                        focusList();
                                                                        selectPosition(position, event.shiftKey, event.metaKey);
                                                                    }
                                                                }}
                                                                onDoubleClick={() => open(entry)}
                                                                onContextMenu={(event) => {
                                                                    event.preventDefault();
                                                                    event.stopPropagation();
                                                                    showMenu(entry, event.clientX, event.clientY);
                                                                }}>
                                                                <span className="file-name" role="gridcell" title={entry.name}>
                                                                    <span className="file-glyph" aria-hidden="true">
                                                                        {thumbnail ? (
                                                                            <img className="file-thumbnail" src={thumbnail} alt="" draggable={false} />
                                                                        ) : (
                                                                            <Icon data={entry.kind === 'directory' ? Folder : entry.kind === 'link' ? Link : File}
                                                                                size={15} className={`accent-${type.accent}`} />
                                                                        )}
                                                                    </span>
                                                                    <bdi>{entry.name}</bdi>
                                                                </span>
                                                                <span className="file-type" role="gridcell" title={type.label}>{type.label}</span>
                                                                <span className="file-size" role="gridcell">{fileSize(entry.size)}</span>
                                                                <span className="file-modified" role="gridcell">
                                                                    {entry.modified === null ? '—' : date.format(entry.modified)}
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="empty-state">
                                                {busy ? <Spin size="m" /> : <Icon data={blockedTrash ? TrashBin : searchTerm ? Magnifier : FolderOpen} size={26} />}
                                                <strong>{busy ? 'Reading folder…' : blockedTrash ? 'Trash is protected by macOS'
                                                    : searchTerm && activeListing ? 'No matching names'
                                                    : activeListing?.entries.length ? 'No visible items'
                                                    : activeListing ? 'This folder is empty' : 'Enter a folder path'}</strong>
                                                {blockedTrash && !busy && <Button size="m" onClick={() => void perform(async () => {
                                                    const result = await api.openTrashInFinder();
                                                    if (!result.ok) throw new Error(result.error);
                                                }, false)}>Open Trash in Finder</Button>}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </PreviewSplit>

                    <footer className="footer">
                        <div className="status" role="status" title={selectedEntries.length === 1 ? selected?.name : undefined}>
                            {busy && activeListing ? <Spin size="xs" /> : null}
                            <span>{status || (selectedEntries.length ? selectionSummary : activeListing
                                ? searchTerm ? `${count.format(visibleEntries.length)} ${visibleEntries.length === 1 ? 'match' : 'matches'}`
                                : `${count.format(visibleEntries.length)} ${visibleEntries.length === 1 ? 'item' : 'items'}`
                                : '')}</span>
                        </div>
                        <div className="footer-actions">
                            {previewEntry?.kind === 'directory' && previewEntry.actionable && activeListing &&
                                favoriteButton(activeListing.path.replace(/\/$/, '') + '/' + previewEntry.name)}
                            <Button size="s" view="flat" disabled={busy || !selected || !selectionIsActionable || inTrash}
                                onClick={() => remove('trash')}>
                                <Icon data={TrashBin} size={14} />Move to Trash
                            </Button>
                            <Button size="s" view="flat" disabled={busy || !activeListing || (!selected && inTrash) || !selectionIsActionable}
                                aria-label="More file actions" aria-haspopup="menu" aria-expanded={Boolean(menu)}
                                onClick={(event) => {
                                    const bounds = event.currentTarget.getBoundingClientRect();
                                    showMenu(selected, bounds.right - 215, bounds.bottom);
                                }}>
                                <Icon data={Ellipsis} size={14} />
                            </Button>
                        </div>
                    </footer>
                </div>
            </div>

            {menu && <div className="context-menu" role="menu" aria-label="File actions" ref={contextMenu}
                style={{left: menu.x, top: menu.y}} onKeyDown={handleMenuKey}
                onContextMenu={(event) => event.preventDefault()}>
                {menu.entry && <>
                    <button role="menuitem" type="button" disabled={menu.ids.length !== 1 || !canOpen(menu.entry)}
                        onClick={() => open(menu.entry)}>
                        <Icon data={FolderOpen} size={14} />Open<kbd>↩</kbd>
                    </button>
                    <button role="menuitem" type="button" disabled={menu.ids.length !== 1}
                        onClick={() => beginRename(menu.entry)}>
                        <Icon data={Pencil} size={14} />Rename…<kbd>F2</kbd>
                    </button>
                    {menu.entry.unmountable && <button role="menuitem" type="button" disabled={menu.ids.length !== 1}
                        onClick={() => menu.entry && unmount(menu.entry)}>
                        <Icon data={ArrowUpFromLine} size={14} />Unmount
                    </button>}
                    <div className="menu-rule" role="separator" />
                </>}
                <button role="menuitem" type="button" onClick={() => {
                    dismissMenu();
                    openInTerminal(menuFolder?.id);
                }}><Icon data={Terminal} size={14} />Open in Terminal</button>
                {!createInTrash && <>
                    <button role="menuitem" type="button" onClick={() => beginCreate('directory')}>
                        <Icon data={FolderPlus} size={14} />{menuFolder ? 'New Folder Inside…' : 'New Folder…'}
                    </button>
                    <button role="menuitem" type="button" onClick={() => beginCreate('file')}>
                        <Icon data={FilePlus} size={14} />{menuFolder ? 'New File Inside…' : 'New File…'}
                    </button>
                </>}
                {menu.entry && <>
                    {!createInTrash && <div className="menu-rule" role="separator" />}
                    <button role="menuitem" type="button" disabled={inTrash || !selectionIsActionable}
                        onClick={() => remove('trash', menu.ids)}>
                        <Icon data={TrashBin} size={14} />Move to Trash<kbd>⌫</kbd>
                    </button>
                    <div className="menu-rule" role="separator" />
                    <button role="menuitem" className="delete-permanent" type="button" disabled={!selectionIsActionable}
                        onClick={() => remove('permanent', menu.ids)}>
                        <Icon data={TrashBin} size={14} />Delete Permanently…
                    </button>
                </>}
            </div>}

            <Dialog open={Boolean(nameDialog) && !settingsOpen} maxWidth="s" initialFocus={nameInput} returnFocus={browser}
                aria-label={dialogTitle} disableOutsideClick={busy} disableEscapeKeyDown={busy}
                onOpenChange={(open) => {if (!open && !busy) setNameDialog(undefined);}}>
                <Dialog.Header caption={dialogTitle} />
                <Dialog.Body>
                    <form className="rename-form" onSubmit={(event) => {event.preventDefault(); submitName();}}>
                        {nameDialog?.action === 'create' && <div className="create-location">
                            In <bdi>{nameDialog.folder ? activeListing?.path.replace(/\/$/, '') + '/' + nameDialog.folder.name : activeListing?.path}</bdi>
                        </div>}
                        <TextInput size="l" controlRef={nameInput} label="Name"
                            value={nameDialog?.name ?? ''} readOnly={busy}
                            onUpdate={(name) => setNameDialog((current) => current && {...current, name, error: undefined})}
                            validationState={nameDialog?.error ? 'invalid' : undefined} errorMessage={nameDialog?.error}
                            controlProps={{'aria-label': 'New name', autoComplete: 'off'}} />
                        <div className="rename-actions">
                            <Button type="button" disabled={busy} onClick={() => setNameDialog(undefined)}>Cancel</Button>
                            <Button type="submit" view="action" loading={busy} disabled={!nameDialog?.name.trim()}>
                                {nameDialog?.action === 'create' ? 'Create' : 'Rename'}
                            </Button>
                        </div>
                    </form>
                </Dialog.Body>
            </Dialog>
        </main>
    );
}

createRoot(document.getElementById('root')!).render(
    <Provider theme="dark" lang="en">
        <App />
    </Provider>,
);
