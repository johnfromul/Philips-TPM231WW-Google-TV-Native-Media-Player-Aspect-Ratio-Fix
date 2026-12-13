# Philips OLED909 Native Player Aspect - MKV - Fix

The module fixes stretched video in the Philips **Media** app (ContentExplorer) when playing files from USB or a DLNA server. **Original**, **Widescreen**, and **Fit to screen** center the entire picture and preserve its display aspect ratio. The module uses the dimensions reported by the decoder and accounts for pixel aspect ratio, crop, and rotation when the file provides usable metadata. **Fill screen** still fills the display, and Philips handles manual adjustments under **Advanced**.

Version **1.1.11** fixes a DLNA playback regression on firmware **.214**. In *Deadpool 2*, Philips Media could repeatedly buffer, show only occasional video frames and exit while the default Czech Dolby Digital track was selected. The file also contained one English TrueHD/Atmos track. With the eARC module enabled, the previous reader-selection rule missed this layout.

Philips Media now uses its bundled Matroska reader for compatible DLNA files containing one TrueHD track alongside AC‑3 or E‑AC‑3. The existing multiple-TrueHD rule still applies. On an OLED909 with a Denon AVC-X4700H, *Deadpool 2* passed its previous stopping point and switched from Czech Dolby Digital to English TrueHD/Atmos and back in one session. The owner also reported successful DLNA playback across approximately 15 films.

[Reader selection, test results and audio-switch timing](PLAYBACK-FINDINGS.md#mixed-dolby-audio-tracks-over-dlna-in-v1111)

## Previous release v1.1.10

Version **1.1.10** speeds up TrueHD language changes in Philips Media on USB and DLNA. On compatible multi-TrueHD MKVs, the player uses the Matroska reader already included in the Philips playback service. This avoids reopening the MediaTek extractor and reading earlier parts of the movie on each switch.

The update also recognizes more removable volume IDs, keeps the previous USB read-ahead block available for backward reads, and handles a language change at the start of playback on the original extractor path.

### Verification after a full TV restart

The release ZIP was installed through Magisk on a Philips 65OLED909 running firmware .214. After reboot, all 14 installed runtime files matched the archive. Philips Media played the same MKV from USB and DLNA with eARC module 0.2.2 and a Denon AVC-X4700H. Both runs in the table reached the end without returning to buffering, including the previous pause near 2:08. The driver recorded zero underruns, late frames, relocks and header changes across 7,070 USB and 7,073 DLNA MAT frames in these two runs. The Denon identified Dolby Atmos over TrueHD on both languages. The TV logged HDR10+ and the corrected 3840 × 1608 picture geometry.

**USB startup caveat.** An additional run after an interrupted playback session recorded 14 empty MAT output slots during startup, before the first explicit TrueHD reading. Both switches in that run worked. The normal repeat below had no such event. The cause of the transient remains open. The test drive also needed a USB power cycle to mount after the TV reboot.

| Source | TrueHD change | Earlier UI to MAT | v1.1.10 UI to MAT | v1.1.10 Denon indication |
|---|---|---:|---:|---:|
| USB | English → German | 4.802 s | **0.608 s** | ~4.4 s |
| USB | German → English | 10.595 s | **0.548 s** | ~2.4 s |
| DLNA | English → German | 6.534 s | **0.617 s** | ~2.2 s |
| DLNA | German → English | 16.335 s | **0.574 s** | ~2.3 s |

The earlier measurements used development builds with the MediaTek reader (USB test1 and DLNA test2). All switch times start at the Philips UI selection callback. MAT measures when the TV resumed writing to the eARC output. The last column measures the first subsequent Denon status sample explicitly reporting Dolby Atmos over TrueHD. The receiver was muted, so these are format and timing checks. Audible continuity remains unverified.

Version 1.1.10 targets **TPM231WW_R.201.100.228.214**. TrueHD requires the separate Philips eARC module 0.2.2 or later and compatible equipment. The aspect correction works independently. In v1.1.10, other layouts, including single-TrueHD files, retained the earlier playback path when the new reader is ineligible. Firmware .212, Dolby Vision output, subtitle rendering and the reported Yamaha RX-A3080 audio issue are outside this verification.

[Detailed implementation, selection rules and measurements](PLAYBACK-FINDINGS.md#faster-truehd-switching-in-v1110)

## Compatibility

- Tested on the Philips 65OLED909 running `TPM231WW_R.201.100.228.214` (Android 14, 32-bit ARM).
- Requires a rooted TV with Magisk. The module verifies the firmware, the installed package paths, and the SHA-256 hashes of the stock Philips APKs before attaching.
- Dolby TrueHD output requires the Philips `philips_tpm231ww_earc` module version 0.2.2 or later and a compatible eARC receiver. The aspect fix works on its own.
- The module uses one Frida injector for the running ContentExplorer and ExoPlayerService processes. Both Philips APKs retain their original signatures and permissions.

## Installation and removal

1. Copy [Philips-OLED909-Aspect-MKV-Fix-1.1.11-Magisk.zip](https://github.com/johnfromul/Philips-TPM231WW-Google-TV-Native-Media-Player-Aspect-Ratio-Fix/releases/download/v1.1.11/Philips-OLED909-Aspect-MKV-Fix-1.1.11-Magisk.zip) to the TV.
2. In Magisk, open **Modules → Install from storage**, select the ZIP, and reboot. The ZIP upgrades the existing module `philips_tpm231ww_player_aspect` in place.
3. Open **Media**. Choose **Original**, **Widescreen**, or **Fit to screen** for corrected geometry. For TrueHD, select the TrueHD track in **Audio language** while the eARC receiver is active.

ZIP SHA-256 is `5175222f356378b446836508323c69b2e4ed32199bbcd412c8132cc9bab4a7ce`.

To restore stock behavior, disable or remove the module in Magisk and reboot the TV.

The following command displays the module's playback diagnostics.

```sh
adb shell logcat -d -s PhilipsAspectFix PhilipsTrueHDFix
```

## Verification on OLED909

The aspect fix sent a corrected 2:1 output rectangle to MediaTek RenderService for `Sample.mkv` from a DLNA server. USB tests also covered standard and anamorphic video.

| Test input | Output rectangle on a 16:9 display |
| --- | --- |
| DLNA `Sample.mkv`, 3840 × 1920, HDR10+ Adaptive | Centered 2:1 picture, equivalent to 120 px bars above and below on a 3840 × 2160 panel |
| USB 4:3 clip, 640 × 480 | Side bars in Widescreen. Fill screen used the entire display. |
| USB 2.40:1 clip, 1920 × 800 | Centered picture with bars above and below |
| USB 16:9 clip, 640 × 360 | Full display |
| USB anamorphic MP4, 720 × 576, pixel aspect ratio 64:45 | Full display at 16:9 after reading the track metadata |

Verification used the geometry passed to RenderService. ADB screenshots of the built-in player on this TV captured the controls and a black video area.

Version 1.1.0 was verified after a TV reboot with a local 4:3 clip and two MKV audio clips. RenderService received a centered 4:3 rectangle. A Denon AVC‑X4700H reported `Dolby Atmos - TrueHD` for the TrueHD clip and `Dolby Audio - DD` for the AC‑3 clip.

## Building from source

Build with a JDK, Python 3, Node.js with npm, Android SDK Platform 34, and Build Tools 34.0.0. Set `ANDROID_SDK_ROOT` or `ANDROID_HOME` if the SDK is outside the default macOS location. Install the locked JavaScript dependencies and pass the extracted official Frida injector to the packaging script.

```sh
npm ci
node --test tests/*.test.mjs
sh tests/usb-cache.sh
sh tests/dlna-reader.sh
./package.sh /path/to/frida-inject-17.30.2-android-arm
```

The script verifies the injector's SHA-256 digest and produces the ZIP for installation in Magisk. [Magisk Developer Guides](https://topjohnwu.github.io/Magisk/guides.html) · [Frida 17.30.2](https://github.com/frida/frida/releases/tag/17.30.2)
