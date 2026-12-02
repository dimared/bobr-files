import {Gear} from '@gravity-ui/icons';
import {Button, Checkbox, Dialog, Icon, TextInput} from '@gravity-ui/uikit';
import {useCallback, useEffect, useRef, useState} from 'react';

import type {BobrApi, Preferences, Result, UpdateInfo} from './api';

type Props = {api: BobrApi; open: boolean; setOpen: (open: boolean) => void};

export function Settings({api, open, setOpen}: Props) {
    const [prefs, setPrefs] = useState<Preferences>();
    const [token, setToken] = useState('');
    const [error, setError] = useState('');
    const [checking, setChecking] = useState(false);
    const [update, setUpdate] = useState<UpdateInfo>();
    const [checkError, setCheckError] = useState('');
    const request = useRef(0);

    const change = useCallback(async (action: Promise<Result<Preferences>>) => {
        const result = await action;
        setError(result.ok ? '' : result.error);
        if (result.ok) setPrefs(result.value);
        return result.ok;
    }, []);

    useEffect(() => {void change(api.preferences());}, [api, change]);
    useEffect(() => {if (!open) setToken('');}, [open]);

    const check = useCallback(async () => {
        const id = ++request.current;
        setChecking(true);
        setCheckError('');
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

    async function saveToken(value: string) {
        if (!await change(api.updateToken(value))) return;
        setToken('');
        ++request.current;
        setUpdate(undefined);
        setChecking(false);
        setCheckError('');
        if (prefs?.autoUpdates) void check();
    }

    async function viewRelease() {
        const result = await api.viewRelease();
        if (!result.ok) setError(result.error);
    }

    return <>
        <div className="settings-launch">
            {update?.state === 'available' && <Button size="s" view="action" onClick={() => setOpen(true)}>
                Update available
            </Button>}
            <Button view="flat" size="s" title="Settings (⌘,)" aria-label="Settings" onClick={() => setOpen(true)}>
                <Icon data={Gear} size={16} />
            </Button>
        </div>
        <Dialog open={open} onOpenChange={setOpen} aria-label="Settings" maxWidth="s">
            <Dialog.Header caption="Settings" />
            <Dialog.Body>
                <div className="settings-panel">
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
                        <Checkbox checked={prefs?.autoUpdates ?? false} disabled={!prefs}
                            onUpdate={(enabled) => void change(api.autoUpdates(enabled))}>Check automatically</Checkbox>
                        <div className="settings-line">
                            <span>Installed version {prefs?.version ?? '…'}</span>
                            <Button size="s" loading={checking} onClick={() => void check()}>Check Now</Button>
                        </div>
                        <div role="status">
                            {checkError || (update?.state === 'empty' ? 'No releases published yet.' :
                                update?.state === 'current' ? 'You’re up to date.' :
                                update?.state === 'available' ? <Button view="action" size="s" onClick={() => void viewRelease()}>
                                    View release {update.version}
                                </Button> : null)}
                        </div>
                        <details>
                            <summary>Private repository access</summary>
                            <p>Use a GitHub token with read access to repository contents.</p>
                            <TextInput type="password" autoComplete="off" placeholder={prefs?.hasToken ? 'Token saved' : 'GitHub token'}
                                controlProps={{'aria-label': 'GitHub token'}} value={token} onUpdate={setToken} />
                            <div className="settings-line">
                                <Button size="s" disabled={!token.trim()} onClick={() => void saveToken(token.trim())}>Save Token</Button>
                                {prefs?.hasToken && <Button size="s" view="flat" onClick={() => void saveToken('')}>Remove Token</Button>}
                            </div>
                        </details>
                    </section>
                    {error && <div role="alert">{error}</div>}
                    <div className="settings-done"><Button view="action" onClick={() => setOpen(false)}>Done</Button></div>
                </div>
            </Dialog.Body>
        </Dialog>
    </>;
}
