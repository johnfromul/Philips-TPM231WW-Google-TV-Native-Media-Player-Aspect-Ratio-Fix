# Philips OLED909 Native Player Aspect - MKV - Fix

The module fixes stretched video in the Philips **Media** app (ContentExplorer) when playing files from USB or a DLNA server. **Original**, **Widescreen**, and **Fit to screen** center the entire picture and preserve its display aspect ratio. The module uses the dimensions reported by the decoder and accounts for pixel aspect ratio, crop, and rotation when the file provides usable metadata. **Fill screen** still fills the display, and Philips handles manual adjustments under **Advanced**.

Version 1.1.0 also enables Dolby TrueHD passthrough for MKV files with a `.mkv` or `.mka` path. The player selects TrueHD before video and uses the same video mode when switching between AC‑3 and TrueHD. It enables the format when HDMI eARC is the media output and Android reports a compatible direct playback profile.

Version 1.1.3 corrects unwanted jumps in playback position when changing audio tracks involving TrueHD over DLNA. It opens a fresh Matroska extractor at the current playback position. Changing tracks can briefly buffer while the player decodes from a preceding video keyframe.

Version 1.1.4 moves per-buffer TrueHD sample counting and DLNA buffering checks into Java inside the playback service. Frida sets up the hooks when the player is created. The continuously running playback path uses the Java helpers.

Version 1.1.9 restores playback from the first frame on USB and DLNA. For USB TrueHD it reads ahead asynchronously and extracts only enabled subtitle tracks. See [playback findings](PLAYBACK-FINDINGS.md#startup-and-usb-throughput-in-v119) for implementation details and test results.

See [Playback findings](PLAYBACK-FINDINGS.md) for the failure mechanisms, changes, and hardware results.

## Compatibility

- Tested on the Philips 65OLED909 running `TPM231WW_R.201.100.228.214` (Android 14, 32-bit ARM).
- Requires a rooted TV with Magisk. The module verifies the firmware, the installed package paths, and the SHA-256 hashes of the stock Philips APKs before attaching.
- Dolby TrueHD output requires the Philips `philips_tpm231ww_earc` module version 0.2.2 or later and a compatible eARC receiver. The aspect fix works on its own.
- The module uses one Frida injector for the running ContentExplorer and ExoPlayerService processes. Both Philips APKs retain their original signatures and permissions.

## Installation and removal

1. Copy [Philips-OLED909-Aspect-MKV-Fix-1.1.9-Magisk.zip](https://github.com/johnfromul/Philips-TPM231WW-Google-TV-Native-Media-Player-Aspect-Ratio-Fix/releases/download/v1.1.9/Philips-OLED909-Aspect-MKV-Fix-1.1.9-Magisk.zip) to the TV.
2. In Magisk, open **Modules → Install from storage**, select the ZIP, and reboot. The ZIP upgrades the existing module `philips_tpm231ww_player_aspect` in place.
3. Open **Media**. Choose **Original**, **Widescreen**, or **Fit to screen** for corrected geometry. For TrueHD, select the TrueHD track in **Audio language** while the eARC receiver is active.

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
./package.sh /path/to/frida-inject-17.30.2-android-arm
```

The script verifies the injector's SHA-256 digest and produces the ZIP for installation in Magisk. [Magisk Developer Guides](https://topjohnwu.github.io/Magisk/guides.html) · [Frida 17.30.2](https://github.com/frida/frida/releases/tag/17.30.2)
