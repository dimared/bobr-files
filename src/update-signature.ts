import {verify} from 'sigstore';
import type {Bundle} from 'sigstore';

export const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function archiveName(version: string, arch = process.arch): string {
    if (!stableTag.test('v' + version) || (arch !== 'arm64' && arch !== 'x64')) {
        throw new Error('Unsupported release or architecture.');
    }
    return 'Bobr-Files-' + version + '-macOS-' + arch + '.zip';
}

// Only a detached signature over these exact bytes is acceptable. A DSSE
// envelope would instead authenticate its own embedded payload.
export async function verifiedDigest(version: string, sums: Buffer, signature: Buffer, cachePath: string) {
    const name = archiveName(version);
    const bundle: Bundle = JSON.parse(signature.toString('utf8'));
    if (!bundle?.messageSignature || 'dsseEnvelope' in bundle) throw new Error('Invalid detached signature.');
    const workflow = 'https://github.com/dimared/bobr-files/.github/workflows/macos.yml@';
    const identity = workflow + 'refs/tags/v' + version;
    const signer = await verify(bundle, sums, {
        certificateIssuer: 'https://token.actions.githubusercontent.com',
        certificateIdentityURI: '^' + identity.replaceAll('.', '\\.') + '$',
        tlogThreshold: 1, ctLogThreshold: 1, tufCachePath: cachePath,
    });
    if (signer.identity?.subjectAlternativeName !== identity) throw new Error('Unexpected release signer.');
    const lines = sums.toString('utf8').trimEnd().split('\n');
    const matches = lines.filter(line => line.slice(64) === '  ' + name);
    if (matches.length !== 1 || !/^[0-9a-f]{64}$/.test(matches[0].slice(0, 64))) {
        throw new Error('Missing or ambiguous archive checksum.');
    }
    return matches[0].slice(0, 64);
}
