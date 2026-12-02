import {execFile} from 'node:child_process';
import {stat} from 'node:fs/promises';
import {basename} from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);

// Launch Services resolves the user's handler for executable terminal documents.
const defaultTerminal = `ObjC.import('AppKit'); ObjC.import('UniformTypeIdentifiers');
const type = $.UTType.typeWithFilenameExtension('command');
const url = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenContentType(type);
ObjC.unwrap(url.path);`;

export async function openTerminal(directory: string, preferred: string | null) {
    const detected = preferred ?? (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', defaultTerminal])
        .then(({stdout}) => stdout.trim()).catch(() => ''));
    const terminal = detected || '/System/Applications/Utilities/Terminal.app';
    if (!terminal.endsWith('.app') || !(await stat(terminal).catch(() => null))?.isDirectory()) {
        throw new Error('Terminal application is unavailable. Choose another in Settings.');
    }
    const name = basename(terminal).toLowerCase();
    let args = ['-a', terminal, directory];
    if (name === 'kitty.app' || name === 'alacritty.app') {
        args = ['-na', terminal, '--args', name === 'kitty.app' ? '--directory' : '--working-directory', directory];
    } else if (name === 'ghostty.app') {
        args = ['-na', terminal, '--args', '--working-directory=' + directory];
    }
    await run('/usr/bin/open', args);
}
