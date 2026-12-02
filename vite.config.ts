import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';

import {defineConfig} from 'vite';
import type {Plugin} from 'vite';

function bundledLicenses(): Plugin {
    return {
        name: 'bobr-bundled-licenses',
        apply: 'build',
        async generateBundle(_options, bundle) {
            // Vite includes its module preload polyfill and CommonJS helpers in the renderer.
            const packages = new Set([join(process.cwd(), 'node_modules/vite')]);
            for (const chunk of Object.values(bundle)) {
                if (chunk.type !== 'chunk') continue;
                for (const [id, info] of Object.entries(chunk.modules)) {
                    const path = id.replace(/^\0/, '').match(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
                    if (path && (info.renderedLength > 0 || id.endsWith('.css'))) {
                        packages.add(path[0].slice(0, -1));
                    }
                }
            }

            const notices = await Promise.all([...packages].sort().map(async (path) => {
                const {name, version, license, gitHead} = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
                const heading = name + ' ' + version + ' (' + license + ')';
                if (name === '@bem-react/classname' && license === 'MPL-2.0') {
                    // The npm package ships compiled JS and omits the license text.
                    if (!/^[a-f0-9]{40}$/.test(gitHead)) {
                        throw new Error('Missing source revision for ' + heading);
                    }
                    const mpl = await readFile('licenses/MPL-2.0.txt', 'utf8');
                    return [
                        heading,
                        'Source: https://github.com/bem/bem-react/tree/' + gitHead + '/packages/classname',
                        mpl.trimEnd(),
                    ].join('\n\n');
                }

                const filenames = (await readdir(path)).filter((file) => /^(license|licence|notice|copying|copyright)(\.|$)/i.test(file)).sort();
                if (filenames.length === 0) throw new Error('Missing license files for ' + heading);
                const contents = await Promise.all(filenames.map(async (file) =>
                    file + '\n' + (await readFile(join(path, file), 'utf8')).trimEnd(),
                ));
                return [heading, ...contents].join('\n\n');
            }));
            this.emitFile({
                type: 'asset',
                fileName: 'THIRD_PARTY_NOTICES.txt',
                source: ['Third-party notices for the Bobr Files interface', ...notices].join('\n\n' + '-'.repeat(72) + '\n\n') + '\n',
            });
        },
    };
}

export default defineConfig({
    base: './',
    build: {outDir: 'dist/ui', assetsInlineLimit: 0},
    plugins: [bundledLicenses()],
});
