import type {Entry} from './api';

export type SortKey = 'name' | 'type' | 'size' | 'modified';
export type Sort = {key: SortKey; direction: 'ascending' | 'descending'};
export type FileType = {label: string; accent: string};
export type FileRow = {kind: 'entry'; entry: Entry; type: FileType};
export type ViewRow = FileRow | {kind: 'group'; type: FileType; count: number};

const fileTypes: Record<string, FileType> = {
    csv: {label: 'CSV', accent: 'mint'},
    doc: {label: 'Word Document', accent: 'plum'},
    docx: {label: 'Word Document', accent: 'plum'},
    gif: {label: 'GIF Image', accent: 'plum'},
    heic: {label: 'HEIC Image', accent: 'plum'},
    htm: {label: 'HTML', accent: 'amber'},
    html: {label: 'HTML', accent: 'amber'},
    jpeg: {label: 'JPEG Image', accent: 'plum'},
    jpg: {label: 'JPEG Image', accent: 'plum'},
    js: {label: 'JavaScript', accent: 'amber'},
    json: {label: 'JSON', accent: 'amber'},
    md: {label: 'Markdown', accent: 'mint'},
    mp3: {label: 'MP3 Audio', accent: 'rose'},
    mp4: {label: 'MP4 Video', accent: 'rose'},
    pdf: {label: 'PDF Document', accent: 'rose'},
    png: {label: 'PNG Image', accent: 'plum'},
    pptx: {label: 'PowerPoint Presentation', accent: 'amber'},
    py: {label: 'Python', accent: 'amber'},
    pyi: {label: 'Python', accent: 'amber'},
    svg: {label: 'SVG Image', accent: 'plum'},
    ts: {label: 'TypeScript', accent: 'amber'},
    tsx: {label: 'TypeScript JSX', accent: 'amber'},
    txt: {label: 'Text Document', accent: 'mint'},
    webp: {label: 'WebP Image', accent: 'plum'},
    xlsx: {label: 'Excel Workbook', accent: 'mint'},
    zip: {label: 'ZIP Archive', accent: 'amber'},
};

const measure = new Intl.NumberFormat('en', {maximumFractionDigits: 1});

export function fileSize(bytes: number | null): string {
    if (bytes === null) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let unit = 0;
    while (bytes >= 1000 && unit < units.length - 1) {
        bytes /= 1000;
        unit++;
    }
    return `${measure.format(bytes)} ${units[unit]}`;
}

const collator = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});

function describeType(entry: Entry): FileType {
    if (entry.kind === 'directory') return {label: 'Folder', accent: 'amber'};
    if (entry.kind === 'link') return {label: 'Symbolic Link', accent: 'plum'};
    const dot = entry.name.lastIndexOf('.');
    const ext = dot > 0 ? entry.name.slice(dot + 1).toLowerCase() : '';
    if (Object.hasOwn(fileTypes, ext)) return fileTypes[ext];
    return {label: /^[a-z0-9]{1,10}$/.test(ext) ? `${ext.toUpperCase()} File` : 'File', accent: 'neutral'};
}

export function fileRows(entries: Entry[], sort: Sort, grouped: boolean): ViewRow[] {
    const files: FileRow[] = entries.map((entry) => ({kind: 'entry', entry, type: describeType(entry)}));
    const multiplier = sort.direction === 'ascending' ? 1 : -1;
    const compare = (a: FileRow, b: FileRow): number => {
        if (sort.key === 'type') {
            const type = collator.compare(a.type.label, b.type.label);
            if (type) return type * multiplier;
        }
        if (sort.key === 'size' || sort.key === 'modified') {
            const left = a.entry[sort.key];
            const right = b.entry[sort.key];
            if (left === null && right !== null) return 1;
            if (left !== null && right === null) return -1;
            if (left !== null && right !== null && left !== right) return (left - right) * multiplier;
        }
        const order = collator.compare(a.entry.name, b.entry.name);
        return order * (sort.key === 'name' ? multiplier : 1);
    };
    files.sort(compare);
    if (!grouped) return files;

    const byType = new Map<string, FileRow[]>();
    for (const row of files) {
        const group = byType.get(row.type.label);
        if (group) group.push(row);
        else byType.set(row.type.label, [row]);
    }
    const types = [...byType.keys()].sort((a, b) => collator.compare(a, b) * (sort.key === 'type' ? multiplier : 1));
    return types.flatMap((label) => {
        const group = byType.get(label)!;
        return [{kind: 'group', type: group[0].type, count: group.length}, ...group];
    });
}

export function pathSegments(path: string): {label: string; path: string}[] {
    let prefix = '';
    return [{label: '/', path: '/'}, ...path.split('/').filter(Boolean).map((label) => {
        prefix += '/' + label;
        return {label, path: prefix};
    })];
}
