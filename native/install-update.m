#import <AppKit/AppKit.h>
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <unistd.h>

// This unprivileged process outlives Electron. Both bundles are on the same
// volume, so even an interrupted swap leaves a complete app at the old path.
static void report(NSString *message) {
    [NSApplication sharedApplication];
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"Bobr Files update failed";
    alert.informativeText = message;
    [alert runModal];
}

static BOOL launch(NSString *path) {
    NSTask *task = [[NSTask alloc] init];
    task.executableURL = [NSURL fileURLWithPath:@"/usr/bin/open"];
    task.arguments = @[@"-n", path];
    if (![task launchAndReturnError:nil]) return NO;
    [task waitUntilExit];
    return task.terminationStatus == 0;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 4) return 1;
        pid_t parent = atoi(argv[1]);
        NSString *current = [NSString stringWithUTF8String:argv[2]];
        NSString *candidate = [NSString stringWithUTF8String:argv[3]];
        NSString *stage = candidate.stringByDeletingLastPathComponent;
        if (parent <= 1 || !current.isAbsolutePath || ![current.pathExtension isEqual:@"app"] ||
            ![candidate.lastPathComponent isEqual:@"Bobr Files.app"] ||
            ![stage.lastPathComponent hasPrefix:@".bobr-update-"] ||
            ![stage.stringByDeletingLastPathComponent isEqual:current.stringByDeletingLastPathComponent]) return 1;

        for (int i = 0; i < 600 && kill(parent, 0) == 0; ++i) usleep(100000);
        if (kill(parent, 0) == 0 || errno != ESRCH) return 1;
        const char *old = current.fileSystemRepresentation;
        const char *next = candidate.fileSystemRepresentation;
        if (renamex_np(old, next, RENAME_SWAP) != 0) {
            report(@"Could not replace the application. Check the permissions of its folder.");
            launch(current);
        } else if (!launch(current)) {
            if (renamex_np(old, next, RENAME_SWAP) != 0) {
                report([@"The previous version is still available at " stringByAppendingString:candidate]);
                return 1;
            }
            report(@"macOS could not open the update. The previous version has been restored.");
            launch(current);
        }
        [[NSFileManager defaultManager] removeItemAtPath:stage error:nil];
    }
    return 0;
}
