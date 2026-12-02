import {useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';

const initialShare = 0.28;
const handleWidth = 10;
const minPane = 146;
const minList = 302;

export function PreviewSplit({children, preview}: {children: ReactNode; preview: ReactNode}) {
    const box = useRef<HTMLDivElement>(null);
    const grabOffset = useRef(0);
    const [width, setWidth] = useState(0);
    const [share, setShare] = useState(() => {
        const saved = Number(localStorage.getItem('previewShare'));
        return saved > 0 && saved < 1 ? saved : initialShare;
    });
    useLayoutEffect(() => {
        const element = box.current!;
        const measure = () => setWidth(element.clientWidth);
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        measure();
        return () => observer.disconnect();
    }, []);

    const maximum = Math.max(minPane, width - handleWidth - minList);
    const clamp = (value: number) => Math.max(minPane, Math.min(maximum, value));
    const pane = Math.round(clamp(width * share));
    function resize(pixels: number) {
        if (width > 0) setShare(clamp(pixels) / width);
    }
    function save() { localStorage.setItem('previewShare', String(share)); }

    return <div className="browser-split" ref={box}
        style={{gridTemplateColumns: preview ? `minmax(0,1fr) ${handleWidth}px ${pane}px` : 'minmax(0,1fr)'}}>
        {children}
        {preview && <>
            <div role="separator" className="preview-divider" tabIndex={0} aria-label="Resize preview"
                aria-orientation="vertical" aria-controls="file-preview" aria-valuemin={minPane}
                aria-valuemax={maximum} aria-valuenow={pane} aria-valuetext={pane + ' pixels'}
                title="Drag to resize preview"
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    grabOffset.current = box.current!.getBoundingClientRect().right - event.clientX - pane;
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                        resize(box.current!.getBoundingClientRect().right - event.clientX - grabOffset.current);
                    }
                }}
                onLostPointerCapture={save}
                onKeyDown={(event) => {
                    const step = event.shiftKey ? 64 : 16;
                    if (event.key === 'ArrowLeft') resize(pane + step);
                    else if (event.key === 'ArrowRight') resize(pane - step);
                    else if (event.key === 'Home') resize(minPane);
                    else if (event.key === 'End') resize(maximum);
                    else return;
                    event.preventDefault();
                }} onKeyUp={save} />
            {preview}
        </>}
    </div>;
}
