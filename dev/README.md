# Working on Bobr Files

Follow the [macOS setup instructions](../README.md#build-from-source). Run `npm run build` again after changing the source.

## Tests

- `npm test` runs Vitest. File operations use temporary directories. Settings and GitHub requests are isolated from your machine and account.
- `npm run coverage` prints a summary and writes the HTML report to `coverage/index.html`. The report covers the TypeScript source, including the renderer.
- The [macOS workflow](../.github/workflows/package-macos.yml) runs coverage before packaging for Apple silicon and Intel. Expand **Test and report coverage** in the job log. No coverage artifacts are uploaded.

## Packaging and releases

Run `npm run package:mac` on macOS and open the output with:

```sh
open "release/Bobr Files-darwin-$(node -p 'process.arch')"
```

Changes limited to README files, Markdown in `dev/`, `docs/` or logo studies skip automatic checks. Changes to `LICENSE` and `licenses/` trigger a build because they ship in the app.

To release from `master`, commit the version update in both npm manifests. Push the branch and its new stable tag together so only the tag run builds and tests both architectures.

```sh
tag="v$(node -p "require('./package.json').version")"
git tag "$tag"
git push --atomic origin master "refs/tags/$tag"
```

If you push the branch first, the branch build can start before the tag exists. The [release workflow](../.github/workflows/macos.yml) uploads both ZIPs directly to a draft, signs SHA256SUMS with Sigstore using GitHub OIDC and verifies the detached signature before publishing. The updater trusts only this repository’s macos.yml at the exact version tag. No signing secret is stored. The macOS app itself still uses ad-hoc signing. To retry an unpublished tag, choose **Build macOS app → Run workflow** select the matching tag as the workflow ref and enter it in `release_tag`.

In `dev/releases/vMAJOR.MINOR.PATCH.md`, include a brief summary of user-visible changes in English and Russian. Mention any changes to installation or compatibility.

## Third-party notices

The app bundle includes license texts in `Contents/Resources/Licenses`. The [Vite plugin](../vite.config.ts) collects bundled dependency notices, and the [packaging script](../scripts/package.mjs) adds the Electron and Chromium notices. Update [FFmpeg source references](../licenses/FFMPEG.md) when changing Electron.
