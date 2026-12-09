// Some Philips builds cannot resolve a public USB mount through StorageManager.
// Limit the fallback to known volume ID formats under /storage.
const publicId = /^(?:[a-f\d]{4}-[a-f\d]{4}|[a-f\d]{16}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i;

export function classifyVolume(path, lookup) {
    const match = /^\/storage\/([^/]+)\/.+/.exec(path);
    if (!match || /^(emulated|self)$/i.test(match[1]) ||
        path.split('/').some(part => part === '.' || part === '..')) {
        return { removable: false, source: 'excluded path' };
    }
    let reason = 'volume unavailable';
    try {
        const volume = lookup();
        if (volume !== null) {
            return {
                removable: volume.isRemovable() && !volume.isEmulated(),
                source: 'StorageManager'
            };
        }
    } catch (_) {
        reason = 'volume query failed';
    }
    return { removable: publicId.test(match[1]), source: 'mount ID fallback (' + reason + ')' };
}
