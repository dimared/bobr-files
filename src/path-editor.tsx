import {ArrowRight, Folder} from '@gravity-ui/icons';
import {Button, Icon, TextInput} from '@gravity-ui/uikit';
import {useEffect, useState} from 'react';
import type {RefObject} from 'react';

import type {BobrApi} from './api';

type Props = {
    api: BobrApi;
    address: string;
    busy: boolean;
    showHidden: boolean;
    input: RefObject<HTMLInputElement | null>;
    onChange: (value: string) => void;
    onGo: (value: string) => void;
    onCancel: () => void;
};

export function PathEditor({api, address, busy, showHidden, input, onChange, onGo, onCancel}: Props) {
    const [edited, setEdited] = useState(false);
    const [choices, setChoices] = useState<string[]>([]);
    const [index, setIndex] = useState(-1);

    useEffect(() => {
        if (!edited || !address || busy) return;
        let current = true;
        const timer = window.setTimeout(async () => {
            const result = await api.suggest(address, showHidden).catch(() => undefined);
            if (current && result?.ok) setChoices(result.value);
        }, 100);
        return () => {current = false; window.clearTimeout(timer);};
    }, [address, api, busy, edited, showHidden]);

    useEffect(() => {
        if (index >= 0) document.getElementById('path-option-' + index)?.scrollIntoView({block: 'nearest'});
    }, [index]);

    function change(value: string) {
        setEdited(true);
        setChoices([]);
        setIndex(-1);
        onChange(value);
    }

    return <>
        <TextInput size="m" className="path-input" placeholder="/path/to/folder or smb://server"
            controlRef={input} controlProps={{role: 'combobox', 'aria-label': 'Folder path',
                'aria-autocomplete': 'list', 'aria-expanded': choices.length > 0,
                'aria-controls': choices.length ? 'path-options' : undefined,
                'aria-activedescendant': index >= 0 ? 'path-option-' + index : undefined, autoComplete: 'off'}}
            value={address} readOnly={busy} onUpdate={change}
            onKeyDown={(event) => {
                if (busy || event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                    event.preventDefault();
                    onCancel();
                } else if (choices.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                    event.preventDefault();
                    setIndex(event.key === 'ArrowDown' ? (index + 1) % choices.length :
                        index <= 0 ? choices.length - 1 : index - 1);
                } else if (choices.length && event.key === 'Tab' && !event.shiftKey) {
                    event.preventDefault();
                    change(choices[Math.max(0, index)]);
                } else if (choices[index] && event.key === 'Enter') {
                    event.preventDefault();
                    onGo(choices[index]);
                }
            }} />
        <Button type="submit" view="action" size="m" disabled={busy || !address}
            title="Open folder" aria-label="Open folder">
            <Icon data={ArrowRight} size={16} />
        </Button>
        {choices.length > 0 && !busy && <div id="path-options" className="path-options" role="listbox" aria-label="Matching folders">
            {choices.map((choice, i) => <button key={choice} type="button" tabIndex={-1}
                role="option" id={'path-option-' + i} aria-selected={i === index} title={choice}
                onMouseDown={(event) => event.preventDefault()} onClick={() => onGo(choice)}>
                <Icon data={Folder} size={14} /><span>{choice}</span>
            </button>)}
        </div>}
    </>;
}
