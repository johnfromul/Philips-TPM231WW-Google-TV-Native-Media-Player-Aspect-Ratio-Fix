import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyVolume } from '../src/removable-volume.mjs';

const file = id => '/storage/' + id + '/Movies/Test clip.mkv';
const volume = (removable, emulated) => ({
    isRemovable: () => removable,
    isEmulated: () => emulated
});

test('Android can identify removable storage with an unfamiliar mount name', () => {
    const result = classifyVolume(file('other'), () => volume(true, false));
    assert.deepEqual(result, { removable: true, source: 'StorageManager' });
});

test('an explicit Android decision takes precedence over the mount name', () => {
    for (const v of [volume(false, false), volume(true, true)]) {
        assert.equal(classifyVolume(file('0123456789ABCDEF'), () => v).removable, false);
    }
});

test('fallback covers the OLED708 log and both previously supported ID formats', () => {
    for (const id of ['0123456789ABCDEF', '0123456789abcdef', 'ABCD-0123',
        '01234567-89ab-cdef-0123-456789abcdef']) {
        for (const lookup of [() => null, () => { throw new Error('unavailable'); }]) {
            assert.equal(classifyVolume(file(id), lookup).removable, true);
        }
    }
});

test('exclude internal storage, nonlocal paths and malformed fallback IDs', () => {
    for (const path of ['/storage/emulated/0/movie.mkv', file('self'), '/data/movie.mkv',
        'https://example.org/movie.mkv', file('ABCD-0123/../emulated/0')]) {
        assert.equal(classifyVolume(path, () => volume(true, false)).removable, false);
    }
    for (const id of ['unknown', '03128ED83C53D59', '03128ED83C53D59Z', '-'.repeat(36)]) {
        assert.equal(classifyVolume(file(id), () => null).removable, false);
    }
});
