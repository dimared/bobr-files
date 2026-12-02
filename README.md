# Bobr Files

A compact macOS file manager built with Electron, TypeScript, React and Gravity UI.

## Install

Download the ZIP for your Mac from [GitHub Releases](https://github.com/dimared/bobr-files/releases). Choose arm64 for Apple silicon or x64 for Intel. Expand the ZIP and move **Bobr Files.app** to Applications. These builds use an ad-hoc signature. Gatekeeper can require approval for an app downloaded from the internet.

## Settings

Open the gear in the title bar or press **⌘,**.

- **Terminal** chooses the macOS application used by **Open in Terminal** in the context menu. Right-click a folder to open it, or right-click the background or a file to open the current directory. **Reset** restores the application registered for terminal command files, with Apple Terminal as the fallback.
- **Check Now** checks the latest stable GitHub release. **Check automatically** is off by default. When enabled, it checks on opening the window and every 24 hours while the window is open. An available update links to the release for manual download.
- While the repository is private, use **Private repository access** to save a fine-grained GitHub token restricted to this repository with **Contents: Read-only**. The app encrypts the token via macOS Keychain and uses it only for GitHub API requests. Open the release in a browser signed into a GitHub account with access.

## Build on macOS

Use Node.js 22.12+ (22.x) or 24+ and npm.

```sh
npm ci
npm run package:mac
```

Open the app under `release/Bobr Files-darwin-<arch>/`. For development, run `npm run build` then `npm start`.

## Release a version

The **Build macOS app** workflow builds both architectures for pull requests, pushes to master, and manual runs. To publish, update the version in package.json and package-lock.json and push a matching stable tag, for example `v0.12.0`. After both builds pass, the workflow publishes two ZIPs and SHA256SUMS on the tagged GitHub Release. Each ZIP contains the signed .app bundle with its executable permissions and framework symlinks.

## Navigation and files

- **⌘[** and **⌘]** go back and forward in folder history, **⌘↑** goes to the parent, and **⌘R** refreshes.
- Click a breadcrumb to navigate or click empty space in the path bar to edit it. **⌘L** also selects the editable path. Click outside to discard an unsubmitted edit.
- **Copy Path** beside the address bar copies the current folder path. **Copy Path / Copy Paths** in the footer copies the selected items.
- **⌘F** filters the current folder by name as you type. Press **Esc** to clear and close it.
- Click the full column header to sort. **Group by Type** groups files by their displayed type.
- **⌘-click** toggles individual rows, **Shift-click** selects a range, and **⌘A** selects all rows. **⌘⇧C** copies the selection's paths or the current folder path.
- Drag selected items out to an app that accepts files. Drag files or folders from the current listing onto a subfolder to move them. Hold Option to copy. Drops from other directories are copied. Name conflicts are reported.
- Select one item to see its details and a preview of supported images, videos, PDFs, and text files. Text is limited to 60 lines or 48 KiB. The **Preview** button hides the pane.
- The footer shows the total size of selected files. Select a folder to see its direct item count in Preview. Click **Calculate** for the total file size in its subtree on the current volume.
- **Backspace** opens the parent folder when the selection is empty. With files selected, Backspace or Delete requests confirmation to move them to Trash.
- Double-click or press **Enter** to navigate into a folder or open a file in its default app. Supported images and videos also get thumbnails in the list. The sidebar shows used space for the current volume.
- Right-click for Rename, Move to Trash, and Delete Permanently. Permanent deletion requires confirmation. If macOS restricts access to Trash, Bobr Files offers to open it in Finder.

Bobr Files does not request Full Disk Access. All file operations are local and respect macOS permissions.
