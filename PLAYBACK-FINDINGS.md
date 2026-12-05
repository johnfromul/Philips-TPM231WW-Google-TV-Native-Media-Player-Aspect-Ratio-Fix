# Philips native player findings on TPM231WW .214

## Incorrect display aspect ratio

On a Philips 65OLED909, ContentExplorer could send a full-screen output rectangle for material whose display aspect ratio did not match the panel. This was visible with some HDR10 MKVs and with 4:3 material in Widescreen. The picture could stretch even when a fit mode was selected.

The module adjusts the output rectangle passed to MediaTek RenderService in Original, Widescreen, and Fit to screen. It uses decoder dimensions and available track metadata for pixel aspect ratio, crop and rotation. Fill screen and manual adjustments remain under Philips control. A 4:3 file on a 16:9 display uses the normalized rectangle `0.125,0.0,0.875,1.0`. A 3840 × 1920 HDR10+ sample from DLNA used a centered 2:1 rectangle in the earlier aspect-ratio tests.

## Matroska extractor stall with TrueHD

A standalone Android MediaExtractor probe reproduced the stall with matching H.264 video across three fixtures. Selecting video first returned for the video-only and AC‑3 controls. On the TrueHD MKV, the same `selectTrack(0)` call exceeded a ten-second timeout. A `media.extractor` Binder thread kept using about 90–97% of one core after the probe exited. Simpleperf put the hot path in the vendor MediaTek Matroska library, including `MTK::mkvparser::Cluster::Parse` and `MTK::BlockIterator::parseCluster`.

Selecting the TrueHD audio track first allowed the probe to read both audio and video packets. Version 1.1.0 applies that order in Philips ExoPlayerService. It resolves the selected audio track to its underlying extractor index and selects it again when switching back to TrueHD.

## Native TrueHD passthrough

The stock player recognizes the `audio/true-hd` MIME type, but its passthrough format list omits Android encoding `14`. A TrueHD-only source could therefore reach the renderer and still be rejected. The stock player also assigned a video-only session ID to some TrueHD-only content, which caused AudioTrack initialization to fail. In further tests, the hardware A/V tunnel timed out on writes even after the audio session and TrueHD sample counts were corrected.

The module adds format `14` for `.mkv` and `.mka` sources when HDMI eARC is the active media route and Android reports support for direct TrueHD playback. It counts samples from the actual TrueHD access units in each block and uses direct audio output without the hardware A/V tunnel for eligible Matroska files containing TrueHD. Keeping the video mode consistent across track selections allowed AC‑3 and TrueHD to be switched in the same MKV during the prototype test. The separate Philips eARC module supplies the audio HAL and driver support.

## Verification and intermittent audio dropouts

The installed 1.1.0 package was tested after reboot on an OLED909 running firmware `TPM231WW_R.201.100.228.214`, with Philips eARC module 0.2.2 and a Denon AVC‑X4700H. The 4:3 render rectangle was correct. The receiver reported `Dolby Atmos - TrueHD` in 23 consecutive input-format reports over 13.3 seconds and `Dolby Audio - DD` in 23 consecutive reports over 14.1 seconds on the separate AC‑3 control. These are short input-format measurements, with roughly 0.6 seconds between reports.

A brief audio dropout that disappears when replaying the same timecode has an unconfirmed cause. An intermittent lack of packets from the extractor could starve the audio buffer. Audio scheduling, output-buffer underruns and eARC timing or relock events are also testable explanations. For a useful capture, record the event time, audio codec, source type and whether the picture paused. Correlate `NativeMediaPeriod` and `media.extractor` activity with `AudioTrack` and `AudioFlinger` logs and, if applicable, the eARC driver's late-window, underrun and relock counters. A short CPU profile captured during the event can establish whether the same parser path is involved.

## TrueHD Atmos over DLNA in Philips Media

Validated on the Philips OLED909 with firmware `TPM231WW_R.201.100.228.214`, the Philips eARC module v0.2.2, and a Denon AVC-X4700H. Thanks to DrecSoft for the report and the test sample.

### What caused the issue

Philips Media sends DLNA playback to ExoPlayerService in DMP mode. The wrapper initially has the Matroska URL. When the builder constructs the native media source from a `FrameworkDataSource`, the factory supplies a null URI to the resulting `NativeMediaPeriod`. The v1.1.0 track-order workaround relied on that URI to recognize Matroska, so it skipped the TrueHD-first extractor selection on DLNA. In the failing run, the player reported the selected TrueHD track and the receiver reported no valid input format.

### What changed

v1.1.1 identifies DLNA Matroska sources at the builder, where both the original URI and the DLNA data source are available. It associates the Matroska classification with the native source using a weak map. The track-selection hook looks up that source through the media period's listener when the period lacks a Matroska URI. This lets the extractor select the requested TrueHD track before the stock video selection. The player still uses Philips' native DLNA transport.

### Hardware checks

- The test used DrecSoft's 528,801,226-byte `AtmosSample-001.mkv`, which has German and English TrueHD 7.1 and E-AC3 5.1 tracks.
- In the USB comparison under v1.1.0, the German TrueHD track reached the Denon as Dolby Atmos over TrueHD. Selecting that same track over DLNA left the receiver at `Unknown` during the observation.
- After installing v1.1.1 and rebooting, Philips Media opened the sample through its NAS browser in `StreamingMode=DMP`. The new diagnostic confirmed the Matroska classification. The extractor selected English TrueHD, HAL opened TrueHD output, the player reached ready and rendered its first frame, and the receiver confirmed **Dolby Atmos – TrueHD**.
- Playback briefly rebuffered and then reacquired Atmos over TrueHD during the English-track test. A German-track follow-up logged extractor track 1 and TrueHD output opening in HAL. Receiver confirmation for that specific track was still pending at the end of testing.
