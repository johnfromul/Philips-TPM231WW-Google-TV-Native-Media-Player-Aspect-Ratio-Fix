import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Exercise the actual decision with stand-ins for Android and Frida.
const src = readFileSync(new URL('../src/truehd.mjs', import.meta.url), 'utf8');
const fn = src.match(/function shouldReopenForAudioSwitch\([\s\S]*?\n    \}/)[0];
function check(previous, next, source='usb', mime='audio/true-hd', position=0) {
  const decide=vm.runInNewContext('('+fn+')', {
    dlnaMatroskaSources:{containsKey:()=>source==='dlna'}, removableMatroska:()=>source==='usb',
    activeTrueHdTracks:{get:()=>previous}, Java:{cast:id=>({intValue:()=>id})}, IntegerClass:{},
    TRUEHD_MIME:'audio/true-hd',findSelectedAudio:()=>({
      getSelectedFormat:()=>({sampleMimeType:{value:mime}}),getTrackGroup:()=>next
    })
  });
  return decide({listener:{},uri:{},tracks:{value:[1,3]},sampleQueueTrackIds:{value:[1,3]}},[],position);
}
test('reopen on a different TrueHD language at zero on USB and DLNA',()=>{
  for(const source of ['usb','dlna']) assert.equal(check(3,1,source),true);
});
test('avoid extra reopen for first selection, same track, other formats and unsupported sources',()=>{
  for(const args of [[null,3],[3,3],[3,2],[3,1,'internal'],[3,1,'usb','audio/eac3'],[3,1,'usb',undefined,-1]])
    assert.equal(check(...args),false);
});
