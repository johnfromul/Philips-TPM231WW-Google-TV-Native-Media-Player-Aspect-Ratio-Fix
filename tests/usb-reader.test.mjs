import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/truehd.mjs', import.meta.url), 'utf8');
const fn = source.match(/function supportsBundledReader\([\s\S]*?\n    \}/)[0];
const useReader = vm.runInNewContext('(' + fn + ')', {TRUEHD_MIME: 'audio/true-hd'});
const pair = [{mime:'audio/true-hd'}, {mime:'audio/true-hd'}];
const video = {mime:'video/hevc'};

test('dual TrueHD USB candidate with E-AC3 and subtitles', () => {
    assert.equal(useReader([video, ...pair, {mime:'audio/eac3'}, {mime:'text/srt'}, {mime:'text/pgs'}]), true);
});
test('preserve original path for unsupported or single-track layouts', () => {
    for (const formats of [[video, pair[0]], pair, [video, video, ...pair],
        [{mime:'video/dolby-vision'}, ...pair], [{...video, dolbyVision:true}, ...pair],
        [video, ...pair, {mime:'application/unknown'}]]) assert.equal(useReader(formats), false);
});
