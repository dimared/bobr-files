import {Gear} from '@gravity-ui/icons';
import {Button, Checkbox, Dialog, Icon, SegmentedRadioGroup} from '@gravity-ui/uikit';
import {useCallback, useEffect, useRef, useState} from 'react';

import type {BobrApi, Preferences, Result, StartupFolder, UpdateInfo, UpdateProgress} from './api';

type Props = {api: BobrApi; open: boolean; setOpen: (open: boolean) => void};

export function Settings({api, open, setOpen}: Props) {
    const [prefs, setPrefs] = useState<Preferences>();
    const [error, setError] = useState('');
    const [checking, setChecking] = useState(false);
    const [update, setUpdate] = useState<UpdateInfo>();
    const [progress, setProgress] = useState<UpdateProgress>({state: 'idle'});
    const [checkError, setCheckError] = useState('');
    const request = useRef(0);

    const change = useCallback(async (action: Promise<Result<Preferences>>) => {
        const result = await action;
        setError(result.ok ? '' : result.error);
        if (result.ok) setPrefs(result.value);
    }, []);

    useEffect(() => {void change(api.preferences());}, [api, change]);
    useEffect(() => api.onPreferencesChanged(setPrefs), [api]);

    useEffect(() => {
        let changed = false;
        const stop = api.onUpdateProgress(value => {changed = true; setProgress(value);});
        void api.updateProgress().then(result => {
            if (!changed && result.ok) setProgress(result.value);
        });
        return stop;
    }, [api]);

    const check = useCallback(async () => {
        const id = ++request.current;
        setChecking(true);
        setCheckError('');
        setError('');
        const result = await api.checkUpdates();
        if (id !== request.current) return;
        setChecking(false);
        if (result.ok) setUpdate(result.value);
        else setCheckError(result.error);
    }, [api]);

    useEffect(() => {
        if (!prefs?.autoUpdates) return;
        void check();
        const timer = window.setInterval(check, 24 * 60 * 60 * 1000);
        return () => window.clearInterval(timer);
    }, [check, prefs?.autoUpdates]);

    async function applyUpdate(action: Promise<Result<void>>) {
        setError('');
        const result = await action;
        if (!result.ok) setError(result.error);
    }

    async function viewRelease() {
        const result = await api.viewRelease();
        if (!result.ok) setError(result.error);
    }

    const active = progress.state !== 'idle';
    const startupFolder = prefs?.startupFolder;

    return <>
        <button type="button" className="place settings-launch" aria-haspopup="dialog"
            aria-expanded={open} title="Settings (⌘,)" onClick={() => setOpen(true)}>
            <span className="place-icon accent-lime"><Icon data={Gear} size={15} /></span>
            <span>Settings</span>
            {(active || update?.state === 'available') && <span className="settings-update-dot">
                <span className="visually-hidden">Update available</span>
            </span>}
        </button>
        <Dialog open={open} onOpenChange={setOpen} aria-label="Settings" maxWidth="s"
            modalClassName="settings-modal" className="settings-dialog" contentOverflow="auto">
            <Dialog.Header caption="Settings" />
            <Dialog.Body>
                <div className="settings-panel">
                    <section>
                        <h3 id="startup-folder-label">Startup folder</h3>
                        <SegmentedRadioGroup<StartupFolder['mode']> size="m" width="max"
                            aria-labelledby="startup-folder-label" value={startupFolder?.mode ?? 'home'}
                            disabled={!prefs} onUpdate={(mode) => void change(api.startupFolder(mode))}>
                            <SegmentedRadioGroup.Option value="home">Home</SegmentedRadioGroup.Option>
                            <SegmentedRadioGroup.Option value="last">Last opened</SegmentedRadioGroup.Option>
                            <SegmentedRadioGroup.Option value="custom">Custom folder</SegmentedRadioGroup.Option>
                        </SegmentedRadioGroup>
                        {startupFolder?.mode === 'custom' && <div className="settings-line">
                            <span className="settings-folder-path" title={startupFolder.path}>{startupFolder.path}</span>
                            <Button size="s" onClick={() => void change(api.startupFolder('custom'))}>Change…</Button>
                        </div>}
                    </section>
                    <section>
                        <h3>Terminal</h3>
                        <div className="settings-line">
                            <span title={prefs?.terminal ?? undefined}>{prefs?.terminal?.split('/').pop() ?? 'System default'}</span>
                            <Button size="s" onClick={() => void change(api.terminalPreference(true))}>Choose…</Button>
                            {prefs?.terminal && <Button size="s" view="flat" onClick={() => void change(api.terminalPreference(false))}>Reset</Button>}
                        </div>
                    </section>
                    <section>
                        <h3>Updates</h3>
                        <div className="settings-line settings-update-controls">
                            <Checkbox checked={prefs?.autoUpdates ?? false} disabled={!prefs}
                                onUpdate={(enabled) => void change(api.autoUpdates(enabled))}>Check automatically</Checkbox>
                            <Button size="s" disabled={active} loading={checking} onClick={() => void check()}>Check Now</Button>
                        </div>
                        {update?.state === 'available' && !checkError && <div className="update-notes">
                            <strong>What’s new in {update.version}</strong>
                            {update.notes && <div>{update.notes.replace(/^#{1,6} +/gm, '').replace(/\*\*|`/g, '')
                                .replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, '$1')}</div>}
                            <Button view="flat" size="s" onClick={() => void viewRelease()}>View on GitHub ↗</Button>
                        </div>}
                        <div role="status">
                            {progress.state === 'downloading' ? <>
                                Downloading {progress.version} {progress.percent >= 0 && progress.percent + '%'}
                                <progress max={100} value={progress.percent >= 0 ? progress.percent : undefined} />
                            </> : progress.state === 'verifying' ? 'Verifying update…' :
                                progress.state === 'installing' ? 'Installing update…' :
                                progress.state === 'ready' ?
                                    <Button view="action" size="m" onClick={() => void applyUpdate(api.installUpdate(progress.version))}>
                                        Restart and update to {progress.version}
                                    </Button> :
                                checkError || (update?.state === 'empty' ? 'No releases published yet.' :
                                update?.state === 'current' ? 'You’re up to date.' :
                                update?.state === 'available' ? update.signed ?
                                    <Button view="action" size="m" onClick={() => void applyUpdate(api.downloadUpdate(update.version))}>
                                        Download and install
                                    </Button> : 'No signed update is available for this Mac.' : null)}
                        </div>
                    </section>
                    {error && <div role="alert">{error}</div>}
                    <footer className="settings-footer">
                        {prefs?.version && <span className="settings-version">Version <strong>{prefs.version}</strong></span>}
                        <Button view="normal" onClick={() => setOpen(false)}>Close</Button>
                    </footer>
                </div>
            </Dialog.Body>
        </Dialog>
    </>;
}
