# Bobr Files

A compact macOS file manager built with Electron, TypeScript, React and Gravity UI.

## Install

Bobr Files runs on macOS 13 or later.

### Install a ready-made build

1. Open the [latest GitHub release](https://github.com/dimared/bobr-files/releases/latest).
2. Under **Assets**, download the ZIP for your Mac. Choose the file ending in `macOS-arm64.zip` for Apple silicon or `macOS-x64.zip` for Intel.
3. Double-click the ZIP in Finder. Drag **Bobr Files.app** into **Applications**, then open it there.

Release builds are ad-hoc signed. If macOS says it can’t verify the developer, confirm you downloaded the app from this repository, then follow Apple’s instructions for approving it under **System Settings → Privacy & Security → Open Anyway**. [Apple Support](https://support.apple.com/en-us/102445)

### Build and install from source

On a Mac, install the Xcode Command Line Tools, Git, and a current Node.js 22.x or 24.x with npm. Then run:

```sh
git clone https://github.com/dimared/bobr-files.git
cd bobr-files
npm ci
npm run package:mac
```

Open the output folder with:

```sh
open "release/Bobr Files-darwin-$(node -p 'process.arch')"
```

Drag **Bobr Files.app** from that folder into **Applications** and open it. To run directly from the checkout during development, use `npm run build` followed by `npm start`.

## Settings

Open **Settings** at the bottom of the sidebar, choose **Bobr Files → Settings…** in the macOS menu bar, or press **⌘,**.

- **Startup folder** opens Home, the last folder you visited, or a folder you choose. If the saved folder is unavailable, the app opens Home.
- **Terminal** chooses the macOS application used by **Open in Terminal** in the context menu. Click the terminal icon beside **Copy Path** to open the current directory. Right-click a folder to open it, or right-click the background or a file to open the current directory. **Reset** restores the application registered for terminal command files, with Apple Terminal as the fallback.
- **Check Now** checks the latest stable GitHub release. **Check automatically** is off by default. When enabled, it checks on opening the window and every 24 hours while the window is open. An available update links to the release for manual download.

## Release a version

The **Build macOS app** workflow builds both architectures for pull requests, pushes to master, and manual runs. To publish, update the version in package.json and package-lock.json and push a matching stable tag, for example `v0.13.0`. After both builds pass, the workflow publishes two ZIPs and SHA256SUMS on the tagged GitHub Release. Each ZIP contains the signed .app bundle with its executable permissions and framework symlinks.

To retry publication for an existing tag, choose **Run workflow** in GitHub Actions and enter that tag in `release_tag`.

## Navigation and files

- Closing the last window keeps Bobr Files running. Click the Dock icon to open a new window, or press **⌘Q** to quit.
- Click **New Tab** beside the address bar or press **⌘T** to open a new macOS tab and **⌘W** closes it. Each tab has its own folder, selection and navigation history.
- To connect to a network folder, enter `smb://server` or `smb://server/share` in the address bar. Complete any sign-in and share selection in the macOS dialog. Bobr Files opens the mounted share. All mounted drives and network shares are available under **Volumes**. Right-click a mounted volume there and choose **Unmount** to disconnect it.
- **⌘[** and **⌘]** go back and forward in folder history, **⌘↑** goes to the parent, and **⌘R** refreshes.
- Click a breadcrumb to navigate or click empty space in the path bar to edit it. **⌘L** also selects the editable path. Click outside to discard an unsubmitted edit.
- **Copy Path** beside the address bar copies the selected item’s path, or the current folder path when the selection is empty. The button is disabled for multiple selections.
- **⌘F** filters the current folder by name as you type. Press **Esc** to clear and close it.
- Click a column header to sort. Drag the right edge of any column to resize it, or double-click the edge to reset its width. **Group by Type** groups files by their displayed type.
- **⌘-click** toggles individual rows, **Shift-click** selects a range, and **⌘A** selects all rows. **⌘⇧C** copies the selection's paths or the current folder path.
- Drag selected items out to an app that accepts files. Drag files or folders from the current listing onto a subfolder to move them. Hold Option to copy. Drops from other directories are copied. Name conflicts are reported.
- Select one item to see its details and a preview of supported images, videos, PDFs, and text files. Text is limited to 60 lines or 48 KiB. The **Preview** button hides the pane. Drag the divider to adjust its width. The chosen width is restored when the window opens again.
- The footer shows the total size of selected files. Select a folder to see its direct item count in Preview. Click **Calculate** for the total file size in its subtree on the current volume.
- **Backspace** opens the parent folder when the selection is empty. With files selected, Backspace or Delete requests confirmation to move them to Trash.
- Double-click or press **Enter** to navigate into a folder or open a file in its default app. Supported images and videos also get thumbnails in the list. The sidebar shows used space for the current volume.
- Right-click for Rename, Move to Trash, and Delete Permanently. Permanent deletion requires confirmation. If macOS restricts access to Trash, Bobr Files offers to open it in Finder.

Bobr Files does not request Full Disk Access. All file operations are local and respect macOS permissions.

## Licenses

Bobr Files is distributed under the [MIT License](./LICENSE). The app bundle includes third-party license texts and notices under `Contents/Resources/Licenses`. See [FFmpeg source references](./licenses/FFMPEG.md) for the version included with Electron.
