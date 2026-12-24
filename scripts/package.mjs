import {packager} from '@electron/packager';
import {execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';

if (process.platform !== 'darwin') throw new Error('Building the .app requires macOS.');

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const appName = manifest.productName;
const electronVersion = manifest.devDependencies.electron;
const ffmpegNotice = await readFile('licenses/FFMPEG.md', 'utf8');
if (!ffmpegNotice.includes('Electron ' + electronVersion + ' uses Chromium')) {
    throw new Error('Update the FFmpeg source references for Electron ' + electronVersion + ' in licenses/FFMPEG.md.');
}
const bundleId = 'io.github.dimared.bobrfiles';
const stage = await mkdtemp(join(tmpdir(), 'bobr-files-'));
const appDir = join(stage, 'app');
const licenseDir = join(stage, 'Licenses');
const uiNotices = 'THIRD_PARTY_NOTICES.txt';
try {
    await mkdir(join(appDir, 'dist'), {recursive: true});
    await mkdir(licenseDir);
    // esbuild bundles the update verifier and its dependencies into main.cjs.
    const {inputs} = JSON.parse(await readFile('dist/electron-meta.json', 'utf8'));
    const packages = new Set(Object.keys(inputs).map(id =>
        id.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
    const notices = [];
    for (const dir of [...packages].sort()) {
        const {name, version, license, author} = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
        const files = (await readdir(dir)).filter(file => /^(license|licence|notice|copyright)(\.|$)/i.test(file));
        notices.push(name + ' ' + version + ' (' + license + ')');
        // These packages declare a license but omit the text from their npm tarballs.
        if (!files.length) {
            if (name === '@sigstore/verify' && license === 'Apache-2.0') {
                notices.push('Copyright The Sigstore Authors', await readFile('node_modules/sigstore/LICENSE', 'utf8'));
            } else if (name === 'proxy-agent-negotiate' && license === 'MIT' ||
                       name === '@npmcli/agent' && license === 'ISC') {
                const template = license === 'MIT' ? 'agent-base' : 'semver';
                const text = await readFile(join('node_modules', template, 'LICENSE'), 'utf8');
                notices.push(text.replace(/^Copyright.*$/m, 'Copyright (c) ' + author));
            } else throw new Error('Missing license for ' + name);
        }
        for (const file of files) notices.push(await readFile(join(dir, file), 'utf8'));
    }
    await writeFile(join(licenseDir, 'Updater-NOTICES.txt'), notices.join('\n\n'));
    await cp('LICENSE', join(licenseDir, 'Bobr-Files-LICENSE.txt'));
    await cp(join('dist/ui', uiNotices), join(licenseDir, uiNotices));
    await writeFile(join(licenseDir, 'FFMPEG.md'), ffmpegNotice);
    await cp('dist/electron', join(appDir, 'dist/electron'), {recursive: true});
    await cp('dist/ui', join(appDir, 'dist/ui'), {
        recursive: true,
        filter: (path) => basename(path) !== uiNotices,
    });
    await writeFile(join(appDir, 'package.json'), JSON.stringify({
        name: manifest.name,
        productName: appName,
        version: manifest.version,
        main: manifest.main,
    }));

    const bundles = await packager({
        dir: appDir,
        name: appName,
        out: resolve('release'),
        overwrite: true,
        platform: 'darwin',
        arch: process.arch,
        electronVersion,
        electronZipDir: process.env.BOBR_ELECTRON_ZIP_DIR,
        icon: resolve('assets/BobrFiles.icns'),
        appBundleId: bundleId,
        appCategoryType: 'public.app-category.utilities',
        extendInfo: {
            NSDesktopFolderUsageDescription: 'Bobr Files shows the files in Desktop when you open it.',
            NSDocumentsFolderUsageDescription: 'Bobr Files shows the files in Documents when you open it.',
            NSDownloadsFolderUsageDescription: 'Bobr Files shows the files in Downloads when you open it.',
            NSLocalNetworkUsageDescription: 'Bobr Files connects to SMB servers when you open a network address.',
        },
        asar: {unpack: '**/{mount-smb,install-update}'},
        extraResource: [licenseDir],
        afterCopyExtraResources: [async ({buildPath}) => {
            const resources = join(buildPath, appName + '.app', 'Contents', 'Resources', 'Licenses');
            await cp(join(buildPath, 'LICENSE'), join(resources, 'Electron-LICENSE.txt'));
            await cp(join(buildPath, 'LICENSES.chromium.html'), join(resources, 'LICENSES.chromium.html'));
        }],
        osxSign: {
            identity: '-',
            identityValidation: false,
            preAutoEntitlements: false,
            continueOnError: false,
            optionsForFile: (path) => ({
                // An ad-hoc signature has no Team ID, so Electron's processes need
                // a local exception to load their bundled framework.
                entitlements: path.endsWith('.app') || path.includes('/Contents/MacOS/')
                    ? ['com.apple.security.cs.allow-jit', 'com.apple.security.cs.disable-library-validation']
                    : [],
            }),
        },
    });
    for (const bundle of bundles) {
        const app = join(bundle, appName + '.app');
        execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], {stdio: 'inherit'});
        console.log(app);
    }
} finally {
    await rm(stage, {recursive: true, force: true});
}
