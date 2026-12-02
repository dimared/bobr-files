import {ArrowUpRightFromSquare, Eye, File, Folder, Link} from '@gravity-ui/icons';
import {Button, Icon, Spin} from '@gravity-ui/uikit';
import {useEffect, useState} from 'react';

import {canShowLargePreview, isWordDocument} from './api';
import type {Entry, BobrApi, PreviewContent} from './api';
import {fileSize} from './file-view';

type PreviewPaneProps = {
    api: BobrApi;
    entry?: Entry;
    selectedCount: number;
    type?: string;
    size?: string;
    modified?: string;
    thumbnail?: string | null;
    openDisabled: boolean;
    onOpen: () => void;
};

function FolderDetails({api, id}: {api: BobrApi; id: string}) {
    const [items, setItems] = useState<number>();
    const [countError, setCountError] = useState('');
    const [bytes, setBytes] = useState<number>();
    const [sizeError, setSizeError] = useState('');
    const [calculating, setCalculating] = useState(false);

    useEffect(() => {
        let current = true;
        void api.folderMetric(id, 'count').then((result) => {
            if (!current) return;
            if (result.ok) setItems(result.value);
            else setCountError(result.error);
        }).catch(() => {if (current) setCountError('Could not count items.');});
        return () => {current = false; api.cancelFolderSize(id);};
    }, [api, id]);

    async function calculate() {
        setCalculating(true);
        setSizeError('');
        try {
            const result = await api.folderMetric(id, 'size');
            if (result.ok) setBytes(result.value);
            else setSizeError(result.error);
        } catch {
            setSizeError('Could not calculate size.');
        } finally {
            setCalculating(false);
        }
    }

    return <>
        <dt title="Immediate files and folders, including hidden items">Items</dt>
        <dd title={countError || undefined}>{items !== undefined ? items.toLocaleString('en') : countError ? 'Unavailable' : '…'}</dd>
        <dt>Size</dt>
        <dd>{bytes !== undefined ? fileSize(bytes) :
            <Button size="xs" view="flat" disabled={calculating} onClick={calculate}
                title="Total file size, including subfolders on this volume">
                {calculating ? 'Calculating…' : sizeError ? 'Retry' : 'Calculate'}
            </Button>}
            {sizeError && <div role="status">{sizeError}</div>}
        </dd>
    </>;
}

export function PreviewPane({api, entry, selectedCount, type, size, modified, thumbnail, openDisabled, onOpen}: PreviewPaneProps) {
    const [cache, setCache] = useState(() => new Map<string, PreviewContent>());
    const previewId = entry && canShowLargePreview(entry) ? entry.id : undefined;
    const preview = previewId ? cache.get(previewId) : undefined;
    const pending = Boolean(previewId && !preview);
    const image = preview?.kind === 'image' ? preview.data : thumbnail;
    const text = preview?.kind === 'text' ? preview : undefined;

    useEffect(() => {
        if (!previewId || preview) return;
        let obsolete = false;
        const unavailable: PreviewContent = {id: previewId, kind: 'unavailable'};
        void api.preview(previewId).then(
            (result) => result.ok && result.value.id === previewId ? result.value : unavailable,
            () => unavailable,
        ).then((result) => {
            if (obsolete) return;
            setCache((previous) => {
                const next = new Map(previous).set(previewId, result);
                while (next.size > 8) next.delete(next.keys().next().value!);
                return next;
            });
        });
        return () => {obsolete = true;};
    }, [api, preview, previewId]);

    function imageFailed() {
        if (preview?.kind !== 'image') return;
        setCache((previous) => new Map(previous).set(preview.id, {id: preview.id, kind: 'unavailable'}));
    }

    const icon = entry?.kind === 'directory' ? Folder : entry?.kind === 'link' ? Link : File;
    return (
        <aside className="preview-pane" id="file-preview" aria-label="Item preview">
            <div className="preview-header"><Icon data={Eye} size={14} />Preview</div>
            {entry ? (
                <div className="preview-body">
                    {text ? (
                        <div className={isWordDocument(entry.name) ? 'text-preview document-preview' : 'text-preview'}>
                            <pre tabIndex={0} aria-label="Text preview">{text.text || 'Empty file'}</pre>
                            {text.truncated && <div className="text-preview-note">Preview limited to 60 lines or 48 KiB.</div>}
                        </div>
                    ) : <div className="preview-stage" aria-busy={pending}>
                        {image ? <>
                            <img src={image} alt={`Preview of ${entry.name}`} draggable={false} onError={imageFailed} />
                            {pending && <span className="preview-updating" title="Loading full preview"><Spin size="xs" /></span>}
                        </> : (
                            <div className="preview-placeholder">
                                {pending ? <Spin size="s" /> : <Icon data={icon} size={30} />}
                                <span>{pending ? 'Loading preview…' : entry.kind === 'directory' ? 'Folder' : 'No preview available'}</span>
                            </div>
                        )}
                    </div>}
                    <h2 className="preview-name" title={entry.name}><bdi>{entry.name}</bdi></h2>
                    <dl className="preview-details">
                        {type && <><dt>Type</dt><dd>{type}</dd></>}
                        {entry.kind === 'directory' && entry.actionable && <FolderDetails key={entry.id} api={api} id={entry.id} />}
                        {size && <><dt>Size</dt><dd>{size}</dd></>}
                        {modified && <><dt>Modified</dt><dd>{modified}</dd></>}
                    </dl>
                    <Button size="s" className="preview-open" disabled={openDisabled} onClick={onOpen}>
                        <Icon data={entry.kind === 'directory' ? Folder : ArrowUpRightFromSquare} size={13} />Open
                    </Button>
                </div>
            ) : (
                <div className="preview-empty">
                    <Icon data={Eye} size={24} />
                    <span>{selectedCount > 1 ? 'Select just one item to preview it.' : 'Select an item to preview it.'}</span>
                </div>
            )}
        </aside>
    );
}
