import {useRef} from 'react';

import type {SortKey} from './file-view';

export const minNameWidth = 100;
const maxWidth = 4096;

export const columns = [
    {key: 'name', label: 'Name', minWidth: minNameWidth},
    {key: 'type', label: 'Type', minWidth: 48},
    {key: 'size', label: 'Size', minWidth: 48},
    {key: 'modified', label: 'Date Modified', minWidth: 64},
] as const satisfies readonly {key: SortKey; label: string; minWidth: number}[];

type Column = typeof columns[number];
type ColumnWidths = Partial<Record<SortKey, number>>;

function widthKey(key: SortKey): string {
    return key + 'ColumnWidth';
}

function clamp(width: number, minWidth: number): number {
    return Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
}

export function savedColumnWidths(): ColumnWidths {
    const widths: ColumnWidths = {};
    for (const {key, minWidth} of columns) {
        const saved = Number(localStorage.getItem(widthKey(key)));
        if (Number.isFinite(saved) && saved >= minWidth) widths[key] = clamp(saved, minWidth);
    }
    return widths;
}

export function ColumnGrip({column, width, onResize}: {column: Column; width?: number; onResize: (width?: number) => void}) {
    const {key, label, minWidth} = column;
    const storageKey = widthKey(key);
    const drag = useRef<{startX: number; startWidth: number; width?: number} | null>(null);

    function save(value: number) {
        localStorage.setItem(storageKey, String(value));
        onResize(value);
    }

    return <span className="column-grip" role="separator" aria-label={`Resize ${label} column`}
        aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth}
        aria-valuenow={width} title={`Drag to resize ${label}. Double-click to reset.`} tabIndex={0}
        onPointerDown={(event) => {
            if (event.button !== 0 || !event.currentTarget.parentElement) return;
            event.preventDefault();
            drag.current = {startX: event.clientX, startWidth: event.currentTarget.parentElement.clientWidth};
            event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
            if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const distance = event.clientX - drag.current.startX;
            if (!distance && drag.current.width === undefined) return;
            drag.current.width = clamp(drag.current.startWidth + distance, minWidth);
            onResize(drag.current.width);
        }}
        onLostPointerCapture={() => {
            if (drag.current?.width !== undefined) save(drag.current.width);
            drag.current = null;
        }}
        onDoubleClick={() => {
            localStorage.removeItem(storageKey);
            onResize();
        }}
        onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const current = event.currentTarget.parentElement?.clientWidth ?? minWidth;
            const step = event.shiftKey ? 64 : 16;
            save(clamp(current + (event.key === 'ArrowLeft' ? -step : step), minWidth));
        }} />;
}
