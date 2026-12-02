import {packager} from '@electron/packager';
import {execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

if (process.platform !== 'darwin') throw new Error('Building the .app requires macOS.');

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const appName = manifest.productName;
const bundleId = 'io.github.dimared.bobrfiles';
const stage = await mkdtemp(join(tmpdir(), 'bobr-files-'));
try {
    await mkdir(join(stage, 'dist'));
    await cp('dist/electron', join(stage, 'dist/electron'), {recursive: true});
    await cp('dist/ui', join(stage, 'dist/ui'), {recursive: true});
    await writeFile(join(stage, 'package.json'), JSON.stringify({
        name: manifest.name,
        productName: appName,
        version: manifest.version,
        main: manifest.main,
    }));

    const bundles = await packager({
        dir: stage,
        name: appName,
        out: resolve('release'),
        overwrite: true,
        platform: 'darwin',
        arch: process.arch,
        electronVersion: manifest.devDependencies.electron,
        electronZipDir: process.env.BOBR_ELECTRON_ZIP_DIR,
        icon: resolve('assets/BobrFiles.icns'),
        appBundleId: bundleId,
        appCategoryType: 'public.app-category.utilities',
        extendInfo: {
            NSDesktopFolderUsageDescription: 'Bobr Files shows the files in Desktop when you open it.',
            NSDocumentsFolderUsageDescription: 'Bobr Files shows the files in Documents when you open it.',
            NSDownloadsFolderUsageDescription: 'Bobr Files shows the files in Downloads when you open it.',
        },
        asar: true,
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
