import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';

import {sign} from 'sigstore';

const {verifiedDigest} = createRequire(import.meta.url)('../verify.cjs');
const version = process.env.TAG.slice(1);
const sums = await readFile('SHA256SUMS');
const signature = Buffer.from(JSON.stringify(await sign(sums)));
await verifiedDigest(version, sums, signature, join(process.env.RUNNER_TEMP, 'sigstore'));
await writeFile('SHA256SUMS.sigstore.json', signature);
