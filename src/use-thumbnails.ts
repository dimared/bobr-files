import {useEffect, useRef, useState} from 'react';

import {isPreviewableName} from './api';
import type {Entry, BobrApi} from './api';
import type {ViewRow} from './file-view';

function canPreview(entry: Entry): boolean {
    return entry.actionable && entry.kind === 'file' && isPreviewableName(entry.name);
}

export function useThumbnails(api: BobrApi, rows: ViewRow[], visibleFirst: number, visibleLast: number) {
    const [cache, setCache] = useState(() => new Map<string, string | null>());
    const pending = useRef(false);
    useEffect(() => {
        if (pending.current) return;
        const ids: string[] = [];
        for (let i = visibleFirst; i < visibleLast && ids.length < 6; i++) {
            const row = rows[i];
            if (row?.kind === 'entry' && canPreview(row.entry) && !cache.has(row.entry.id)) ids.push(row.entry.id);
        }
        if (!ids.length) return;
        pending.current = true;
        void api.thumbnails(ids).then(
            (result) => result.ok ? result.value : [],
            () => [],
        ).then((items) => {
            pending.current = false;
            const data = new Map(items.map((item) => [item.id, item.data]));
            setCache((previous) => {
                const next = new Map(previous);
                for (const id of ids) next.set(id, data.get(id) ?? null);
                // Never evict a visible thumbnail while visiting a folder.
                for (const row of rows.slice(visibleFirst, visibleLast)) {
                    if (row.kind === 'entry' && next.has(row.entry.id)) {
                        const value = next.get(row.entry.id)!;
                        next.delete(row.entry.id);
                        next.set(row.entry.id, value);
                    }
                }
                while (next.size > 256) next.delete(next.keys().next().value!);
                return next;
            });
        });
    }, [api, cache, rows, visibleFirst, visibleLast]);
    return cache;
}
