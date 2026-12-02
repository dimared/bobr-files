# FFmpeg in Bobr Files

Bobr Files includes FFmpeg as a shared library (`libffmpeg.dylib`) distributed with Electron 45.3.0. FFmpeg is licensed under the GNU Lesser General Public License, version 2.1 or later. The license text and copyright notices are included in [LICENSES.chromium.html](./LICENSES.chromium.html) in the app bundle.

## Upstream source references

Electron 45.3.0 uses Chromium 156.0.8078.96. Chromium pins FFmpeg to revision `9db86ce5b5b454dfc96c435f9f0723012980c37f`. Electron applies its own patches to the Chromium checkout and to FFmpeg.

- [Chromium's FFmpeg source at the pinned revision](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f)
- [Electron's FFmpeg patches](https://github.com/electron/electron/tree/v45.3.0/patches/ffmpeg)
- [Electron's Chromium patches](https://github.com/electron/electron/tree/v45.3.0/patches/chromium)
- [Electron 45.3.0 source and build files](https://github.com/electron/electron/tree/v45.3.0)
- [Chromium dependency revisions](https://github.com/chromium/chromium/blob/156.0.8078.96/DEPS)
