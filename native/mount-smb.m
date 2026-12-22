#import <Foundation/Foundation.h>
#import <NetFS/NetFS.h>
#include <stdio.h>
#include <string.h>
#include <sys/mount.h>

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
        if (argc != 2) return 1;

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

        NSData *json = [NSJSONSerialization dataWithJSONObject:paths options:0 error:NULL];
        if (!json) return 1;
        return fwrite(json.bytes, 1, json.length, stdout) == json.length ? 0 : 1;
    }
}
