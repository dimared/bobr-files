#import <Foundation/Foundation.h>
#import <NetFS/NetFS.h>
#include <dispatch/dispatch.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>

static int printJSON(id value) {
    NSData *json = [NSJSONSerialization dataWithJSONObject:value options:0 error:NULL];
    if (!json) return 1;
    return fwrite(json.bytes, 1, json.length, stdout) == json.length ? 0 : 1;
}

static BOOL isBrowsableVolume(const struct statfs *mount) {
    const char *path = mount->f_mntonname;
    const char *prefix = "/Volumes/";
    size_t length = strlen(prefix);
    return strncmp(path, prefix, length) == 0 && path[length] != '\0' &&
        strchr(path + length, '/') == NULL && !(mount->f_flags & (MNT_ROOTFS | MNT_DONTBROWSE));
}

static int printMountedVolumes(void) {
    struct statfs *mounts;
    int count = getmntinfo(&mounts, MNT_NOWAIT);
    NSMutableArray *paths = [NSMutableArray array];
    for (int i = 0; i < count; i++) {
        if (!isBrowsableVolume(&mounts[i])) continue;
        NSString *path = [NSString stringWithUTF8String:mounts[i].f_mntonname];
        if (path) [paths addObject:path];
    }
    return printJSON(paths);
}

static int unmountVolume(const char *mountPath) {
    struct statfs *mounts;
    int count = getmntinfo(&mounts, MNT_NOWAIT);
    for (int i = 0; i < count; i++) {
        const struct statfs *mount = &mounts[i];
        if (!isBrowsableVolume(mount) || strcmp(mount->f_mntonname, mountPath) != 0) continue;

        if (!(mount->f_flags & MNT_LOCAL)) return unmount(mountPath, 0) == 0 ? 0 : 1;

        NSString *path = [NSString stringWithUTF8String:mountPath];
        if (!path) return 1;
        NSURL *url = [NSURL fileURLWithPath:path isDirectory:YES];
        [NSFileManager.defaultManager unmountVolumeAtURL:url options:NSFileManagerUnmountWithoutUI
                                      completionHandler:^(NSError *error) {
            exit(error ? 1 : 0);
        }];
        dispatch_main();
    }
    return 1;
}

static int printSmbHost(const char *mountPath) {
    struct statfs *mounts;
    int count = getmntinfo(&mounts, MNT_NOWAIT);
    for (int i = 0; i < count; i++) {
        const struct statfs *mount = &mounts[i];
        if (strcmp(mount->f_fstypename, "smbfs") != 0 || strcmp(mount->f_mntonname, mountPath) != 0) continue;

        NSString *source = [NSString stringWithUTF8String:mount->f_mntfromname];
        if (![source hasPrefix:@"//"]) return 1;
        NSURLComponents *url = [NSURLComponents componentsWithString:[@"smb:" stringByAppendingString:source]];
        return url.host.length && puts(url.host.UTF8String) != EOF ? 0 : 1;
    }
    return 1;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc == 3 && strcmp(argv[1], "--host") == 0) return printSmbHost(argv[2]);
        if (argc == 3 && strcmp(argv[1], "--unmount") == 0) return unmountVolume(argv[2]);
        if (argc != 2) return 1;
        if (strcmp(argv[1], "--volumes") == 0) return printMountedVolumes();

        NSString *address = [NSString stringWithUTF8String:argv[1]];
        NSURL *url = [NSURL URLWithString:address];
        if (![url.scheme.lowercaseString isEqualToString:@"smb"] || !url.host.length ||
            url.user != nil || url.password != nil || url.query != nil || url.fragment != nil) {
            return 1;
        }

        NSMutableDictionary *options = [@{
            (__bridge NSString *)kNAUIOptionKey: (__bridge NSString *)kNAUIOptionAllowUI,
        } mutableCopy];
        NSMutableDictionary *mountOptions = [@{
            (__bridge NSString *)kNetFSAllowSubMountsKey: @YES,
            (__bridge NSString *)kNetFSOpenURLMountKey: @YES,
        } mutableCopy];
        CFArrayRef mounted = NULL;
        int status = NetFSMountURLSync((__bridge CFURLRef)url, NULL, NULL, NULL,
                                      (__bridge CFMutableDictionaryRef)options,
                                      (__bridge CFMutableDictionaryRef)mountOptions, &mounted);
        NSArray *paths = CFBridgingRelease(mounted);
        if (status == -128) return puts("null") == EOF ? 1 : 0;
        if (status != 0 || !paths.count) {
            fprintf(stderr, "%d\n", status);
            return 1;
        }

        return printJSON(paths);
    }
}
