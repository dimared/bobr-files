<p align="center"><img src="design/logos/06-lodge.png" width="96" height="96" alt=""></p>
<h1 align="center">Bobr Files</h1>
<p align="center">A macOS file manager for developers.<br>Edit paths in place, copy them and open folders in your favorite terminal.</p>

<div align="center">

[![Build](https://github.com/dimared/bobr-files/actions/workflows/macos.yml/badge.svg?branch=master)](https://github.com/dimared/bobr-files/actions/workflows/macos.yml)
[![Releases](https://img.shields.io/badge/download-releases-557c16?style=flat&labelColor=30343b)](https://github.com/dimared/bobr-files/releases/latest)
![macOS 13+](https://img.shields.io/badge/macOS-13%2B-566274?style=flat&labelColor=30343b)
[![License](https://img.shields.io/badge/license-MIT-476787?style=flat&labelColor=30343b)](LICENSE)

English · [Русский](README_ru.md)

**[Download for macOS](https://github.com/dimared/bobr-files/releases/latest)** · Apple silicon and Intel

</div>

![Project folder with a README preview](docs/assets/project.png)

## Features

- **Paths.** Press ⌘L to edit the path with folder suggestions. Copy one or more paths with ⌘⇧C.
- **Terminal.** Open the current folder from the toolbar or right-click a subfolder. Choose your terminal in Settings.
- **Navigation.** Keep projects in native macOS tabs, pin favorites and filter the current folder by name.
- **Preview.** Inspect source files, images, videos and PDFs. Check folder sizes on demand.
- **File operations.** Drag items into a subfolder to move them. Hold Option to copy. Bobr reports name conflicts.
- **Network shares.** Enter `smb://server/share` in the address bar and sign in through macOS. Find connected drives under **Volumes**.
- **Columns and drives.** Drag a column edge to resize it or double-click to reset its width. Right-click a drive in **Volumes** and choose **Unmount** to disconnect it.

![An SMB share grouped by file type with an image preview](docs/assets/network.png)

## Install

On macOS 13 or later, open the [latest release](https://github.com/dimared/bobr-files/releases/latest). Download the ZIP ending in `arm64` for Apple silicon or `x64` for Intel. Unzip it and drag **Bobr Files.app** into **Applications**.

The app is ad-hoc signed. If macOS can’t verify the developer, check that the ZIP came from this repository before following [Apple’s instructions](https://support.apple.com/en-us/102445).

## Updates

Open **Settings → Updates → Check Now** to read the release notes. Choose **Download and install**, then **Restart and update** when you’re ready. Bobr checks the Sigstore signature and the ZIP checksum before installation. **Check automatically** only checks for new versions.

Upgrading from 1.0.0 or earlier? Install 1.1.0 or later manually once using the steps above.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| ⌘L | Edit the path |
| ⌘⇧C | Copy selected paths or the current folder path |
| ⌘T / ⌘W | Open / close a tab |
| ⌘[ / ⌘] | Go back / forward |
| ⌘↑ | Go to the parent folder |
| ⌘F | Filter by name |
| ⌘R | Refresh |
| ⌘, | Open Settings |

## Build from source

Install the Xcode Command Line Tools, Git and Node.js 24.15+ (24 LTS) with npm.

```sh
git clone https://github.com/dimared/bobr-files.git
cd bobr-files
npm ci
npm run build
npm start
```

See [the developer guide](dev/README.md) for tests, coverage, packaging and third-party notices.
