# Philips TPM231WW Google TV Native Media Player Aspect Ratio Fix

Version 1.0.0 fixes stretched video in the Philips **Media** app (ContentExplorer) when playing files from USB or a DLNA server. **Original**, **Widescreen**, and **Fit to screen** center the entire picture and preserve its display aspect ratio. The module uses the dimensions reported by the decoder and accounts for pixel aspect ratio, crop, and rotation when the file provides usable metadata. **Fill screen** still fills the display, and Philips handles manual adjustments under **Advanced**.

## What the module changes

The stock player can send a full 16:9 output rectangle for a video with a different display aspect ratio. For example, the tested 3840 × 1920 HDR10+ clip was sent to the renderer as full screen in Original, Widescreen, and Fit to screen. The module calculates a centered rectangle that fits the entire picture and updates the request before ContentExplorer sends it to MediaTek RenderService. Wider material receives bars above and below. Narrower material receives bars on the sides.

## Compatibility

- Tested on the Philips 65OLED909 running `TPM231WW_R.201.100.228.214` (Android 14, 32-bit ARM).
- Requires a rooted TV with Magisk. The module checks the firmware version and the SHA-256 hash of the stock ContentExplorer APK. Version 1.0.0 accepts firmware `.214` only. The compatibility check rejects `.212`, other firmware versions, and different ContentExplorer APK hashes.
- The module uses Frida to adjust the output rectangle in the running ContentExplorer process. The installed Philips APK retains its original signature and permissions.

## Installation and removal

1. Copy [Philips-OLED909-Aspect-Fix-1.0.0-Magisk.zip](https://github.com/johnfromul/Philips-TPM231WW-Google-TV-Native-Media-Player-Aspect-Ratio-Fix/releases/download/v1.0.0/Philips-OLED909-Aspect-Fix-1.0.0-Magisk.zip) to the TV.
2. In the Magisk app, open **Modules → Install from storage**, select the ZIP, and reboot the TV.
3. Open **Media**, play a video, and choose **Original**, **Widescreen**, or **Fit to screen**.

To restore stock behavior, disable or remove the module in Magisk and reboot the TV.

The following command displays the module's playback diagnostics.

```sh
adb shell logcat -d -s PhilipsAspectFix
```

## Verification on OLED909

After installing the module and rebooting the TV, the built-in player sent a corrected 2:1 output rectangle to MediaTek RenderService for `Sample.mkv` from a DLNA server. USB tests also covered standard and anamorphic video.

| Test input | Output rectangle on a 16:9 display |
| --- | --- |
| DLNA `Sample.mkv`, 3840 × 1920, HDR10+ Adaptive | Centered 2:1 picture, equivalent to 120 px bars above and below on a 3840 × 2160 panel |
| USB 4:3 clip, 640 × 480 | Side bars in Widescreen. Fill screen used the entire display. |
| USB 2.40:1 clip, 1920 × 800 | Centered picture with bars above and below |
| USB 16:9 clip, 640 × 360 | Full display |
| USB anamorphic MP4, 720 × 576, pixel aspect ratio 64:45 | Full display at 16:9 after reading the track metadata |

Verification used the geometry passed to RenderService. ADB screenshots of the built-in player on this TV captured the controls and a black video area.

## Troubleshooting

- If the installation reports an incompatible firmware or APK, check the full firmware build under the TV's system information.
- If a picture still stretches, confirm the module is enabled, reboot the TV if needed, and check that the built-in Media app is using one of the three corrected picture modes. The log can show the source dimensions, display aspect ratio, mode, and output rectangle before and after correction.
- For a playback issue, include the full firmware version, the selected picture mode, whether playback used USB or DLNA, the file's reported video dimensions and aspect ratio, and the relevant `PhilipsAspectFix` log lines.

## Release integrity

The Magisk ZIP for v1.0.0 has this SHA-256 digest.

```text
e9e1ae406c5e893496fd4c63aac9c10c5ad556a58359e5885ca4317aa0ef3c13
```

## Building from source

Build with a JDK, Python 3, Android SDK Platform 34, and Build Tools 34.0.0. Set `ANDROID_SDK_ROOT` or `ANDROID_HOME` if the SDK is outside the default macOS location. Pass the extracted official Frida injector to the packaging script.

```sh
./package.sh /path/to/frida-inject-16.7.19-android-arm
```

The script verifies the injector's SHA-256 digest and produces the ZIP for installation in Magisk. [Magisk Developer Guides](https://topjohnwu.github.io/Magisk/guides.html) · [Frida 16.7.19](https://github.com/frida/frida/releases/tag/16.7.19)

The bundled injector is the official unmodified Frida ARM build. [Third-party notices and upstream source links](third-party/README.md)
