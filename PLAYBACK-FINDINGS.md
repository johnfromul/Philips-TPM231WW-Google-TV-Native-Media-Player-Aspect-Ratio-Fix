# Philips native player findings on TPM231WW .214

## Mixed Dolby audio tracks over DLNA in v1.1.11

On the full *Deadpool 2* MKV from a DLNA server, the owner could play the default Czech AC‑3 track with the companion eARC module disabled. Selecting English TrueHD stalled the player. Switching back to Czech restored playback. With the eARC module enabled, even the Czech track could repeatedly buffer and stop. In the failing session the player reported completion around 1:24 of a 2:13:59 film.

### Why the selected reader mattered

The AR/MKV module enables its TrueHD playback hooks when the companion eARC module is active. The DLNA header probe previously required two TrueHD tracks before selecting the ExoPlayer Matroska reader bundled with the Philips playback service. This file has one HEVC video track, Czech AC‑3, English TrueHD/Atmos, English AC‑3 and subtitles. The old probe rejected its header and left the file on the MediaTek extractor. The failing trace showed repeated reads near the end of the file during early playback. The trace did not identify which track requested those reads.

Version 1.1.11 checks the codec IDs in the Matroska Tracks element at open time. The existing checks for one AVC or HEVC video track and supported track features still apply. The audio rule accepts either two or more TrueHD tracks, or exactly one TrueHD track with at least one AC‑3 or E‑AC‑3 track. A single TrueHD track alone and a file containing only DD+/Atmos both stay on the previous path. Atmos metadata is not used to select the reader. The new rule applies to DLNA. The USB reader keeps its existing eligibility rules.

When the probe succeeds, the bundled reader reads through the Philips DMP connection and handles both audio formats in the same playback session. The old and new probes were checked against the first 64 KiB of the same file. Only the new probe accepted it. The on-device log then confirmed both DMP mode and the bundled reader. The companion eARC module ran the same version throughout verification.

This release also carries forward the tested TrueHD startup clock adjustment. During the first four seconds after poller initialization, the playback hook shortens a ten-second audio timestamp polling interval to 50 ms in the supported polling states and then restores the normal cadence. ExoPlayer still validates each timestamp.

### Verification on OLED909 and Denon AVC-X4700H

The full film was served over DLNA to Philips Media on firmware .214 with eARC module 0.2.2-214-test9. The on-device candidate was AR/MKV 1.1.11-214-test2. All 14 payload files in the release ZIP match that candidate byte for byte. Only Magisk release metadata changed.

| Film position | Philips Media | Denon input status |
| --- | --- | --- |
| Start through the previous failure near 1:24 | Czech AC‑3 5.1. The owner confirmed smooth video and audible sound. | Dolby Digital |
| About 1:34 | Switched to English TrueHD 7.1. The owner confirmed smooth video. | Dolby Atmos over TrueHD in 27 consecutive readings |
| About 2:03 through 3:23 | Switched back to Czech AC‑3 5.1. Playback continued. | Dolby Digital in 78 consecutive readings after reacquisition |

The player logged no further buffering after startup during the 3:23 observation. At the end of the English segment the eARC driver reported 1,472 MAT frames, zero underruns and zero relocks. The owner heard one brief interruption, probably during the switch back to Czech. The first explicit Dolby Digital reading came about 4.5 seconds after track selection. Receiver polling cannot measure the audible gap itself.

The owner subsequently tried approximately 15 films over DLNA and reported successful playback for all of them. In *Ad Astra* the owner cycled through every audio track and reported smooth video and successful audio changes. Per-title parser selection and receiver formats were measured only for *Deadpool 2* in this release test.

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

## Buffering and a sustained stall during DLNA playback

The changes below are included in v1.1.5. The test setup used an OLED909 on firmware .214, Philips eARC module 0.2.2, a Denon AVC-X4700H, and `AtmosSample-001.mkv` from DreckSoft.

### Buffer starvation

In one DLNA run, Philips reached READY and reapplied saved track choices. The reset moved the renderer to 5.839 seconds and consumed much of the queued media. At 7.502 seconds, the player had only 131 ms of video queued and returned to buffering. The audio HAL closed its MAT writer 28 ms later. The receiver reacquired TrueHD Atmos after the player refilled its queues.

The module now requires 6.5 seconds of queued media at startup and 5 seconds when resuming from buffering on the native DLNA TrueHD path, while honoring the player's end-of-stream handling. During TrueHD playback the extractor queues only the selected audio track, reducing work spent on unused background audio tracks. A change to another codec restores Philips' standard audio prebuffering.

### Sustained freeze and playback-thread changes

A separate v1.1.2 run remained at 115.055 seconds for at least 70 seconds. NAS downloads continued. The extractor stopped reading with approximately 19 MB between the HTTP and extractor cursors, and the loader was parked on its semaphore. The ExoPlayer playback thread used about 83% of one CPU core. The closed MAT session reported zero late events, underruns, and relocks.

The captured program counter mapped to a GLib hash-table probing loop in the bundled Frida agent. The specific table and the trigger for the stuck lookup remain unconfirmed. Since v1.1.4, the module installs Java helpers during player setup for per-buffer TrueHD access-unit counting and per-cycle DLNA buffer checks. This removes the recurring JavaScript calls for those operations. Short steady-state profiles on the English TrueHD track measured approximately 24.7% of one core on v1.1.2 and 5.7% with the installed v1.1.4 module.

The combined candidate finished the 142.88-second sample without returning to buffering after startup. The installed v1.1.4 build had one 4.45-second startup pause and then completed the sample without another pause, with 217 consecutive Denon TrueHD Atmos readings over 132 seconds. An uninterrupted full-length test was performed on v1.1.4, and the installed v1.1.5 verification focused on track changes. The sustained stall was intermittent in the older build.

## Playback position jumps during TrueHD track changes

On DLNA, a change requested at 30.110 seconds produced a first audio packet at 45.345 seconds. A repeat seek on the same extractor returned the correct earlier video keyframe while audio remained ahead. On USB, a switch from DD+ to German TrueHD requested at approximately 31.44 seconds produced a first audio packet at 40.449 seconds and the reported playback position jumped forward.

Since v1.1.3 for DLNA and v1.1.5 for USB, an applicable track change involving TrueHD opens a fresh MediaTek Matroska extractor. It selects the new audio track before video and seeks from the current playback position. The DLNA path preserves the existing data source while replacing the extractor. The USB path reopens the original file URI. The first audio packet can precede the requested position as part of decoder pre-roll.

### Installed v1.1.5 verification after reboot

| Source | Track change | Requested position | First audio packet |
| --- | --- | ---: | ---: |
| USB | English TrueHD to German DD+ | 16.413 s | 16.256 s |
| USB | German DD+ to German TrueHD | 30.829 s | 30.438 s |
| USB | German TrueHD to English TrueHD | 46.947 s | 46.558 s |
| DLNA | English TrueHD to German DD+ | 12.872 s | 12.512 s |
| DLNA | German DD+ to German TrueHD | 23.311 s | 22.929 s |
| DLNA | German TrueHD to English TrueHD | 33.238 s | 32.840 s |

The Denon confirmed DD+ Atmos and TrueHD Atmos from both sources. All six switches started audio within 400 ms before the requested position. Switching can still buffer while the player decodes from a preceding video keyframe. A separate full USB replay on v1.1.4 finished with seven short buffering pauses of approximately 1.2 to 1.8 seconds and no sustained stall.

## Startup and USB throughput in v1.1.9

On the HEVC/TrueHD Matroska sample, the previous extractor initially supplied a video packet at 209 ms. The first keyframe at zero was missing from the period output and the decoder started at the next keyframe, 5.839 s. A seek to zero on the same extractor did not recover the frame. After first track selection, the module now opens a fresh extractor for playback from zero, selects video before audio on the replacement and resets the loader. Midstream audio switches retain their existing track order.

The USB logs showed queued audio lead shrinking before the stalls. Version 1.1.9 keeps the 6.5 s startup and 5 s rebuffer media targets. It allows additional USB TrueHD loading below a 22 s target while allocator usage is below 88 MiB. The native primary-track limit is restored when switching away from TrueHD. The removable-file reader keeps two 1 MiB blocks and loads the next block on a worker thread while the parser consumes the current block. A seek changes the next requested block and the standard file input is available if the buffered input cannot be opened.

While USB TrueHD is selected, the replacement extractor reads enabled subtitle tracks. Changes to subtitle selection are applied under the loader lock. The earlier 18 s startup reserve and experimental semaphore modification were dropped. DLNA uses its established buffer policy and shared connection.

### Verification on OLED909 firmware .214

With the installed module, the English TrueHD track in AtmosSample-001.mkv completed from USB and native DLNA (DMP) after reboot. Both decoded their first video frame at PTS zero. Initial buffering took 5.862 s on USB and 6.340 s on DLNA. Both reached ENDED with zero returns to BUFFERING. Denon reported Dolby Atmos over TrueHD in 286 consecutive USB polls and 302 consecutive DLNA polls. Receiver polling indicates format lock at the sampling times.

An earlier cold USB run showed a 4.136 s interruption around media time 116 s while an ADB file transfer overlapped the run. The contribution of the transfer is unknown. The same installed build completed a repeat without the transfer or extra tracing and without rebuffering. The test exercised automatic subtitle track activation. Visible subtitle rendering and manual switching were outside that test.

## Faster TrueHD switching in v1.1.10

### Why language changes took several seconds

Earlier versions reopened the MediaTek Matroska extractor to avoid large position jumps when switching TrueHD tracks. The new extractor could start well before the requested position. On DLNA, the network log showed repeated reads near the end of the file followed by a return to the playback region. In one switch at 100.68 seconds, the first sample came from 91.22 seconds. Rebuilding the queues took much longer than changing the audio output itself.

On the reference file the previous DLNA path issued 14 HTTP Range requests, including eight during the two changes. The player also entered BUFFERING again near 2:08 for 5.007 seconds. The exact internal trigger of that later pause remains uncertain. The eARC driver reported no underruns in that interval.

### What changed in the player

Philips already ships a second Matroska reader inside its ExoPlayer service. For eligible files the module now selects that reader when building the media source. It keeps the player, track menu, renderers, event listener and external subtitle handling in Philips Media. The reader can switch languages without the forced MediaTek reopen. No remux, extra player installation or media copy is needed.

* **USB detection.** Android StorageManager has priority. If it cannot resolve the volume, a restricted fallback accepts common public volume identifiers under `/storage`, including 16-digit hexadecimal IDs. Internal emulated storage, traversal components and explicitly non-removable volumes are excluded.
* **USB read-ahead.** On the original buffered path, interleaved reads across a 1 MiB boundary could evict the previous block and disrupt forward read-ahead. Keeping one extra block costs 1 MiB per open buffered file. In a development comparison, backward misses fell from 488 to 81 and cumulative read waits from 11.784 to 1.838 seconds over roughly 448 MB. Those are totals across reads. Wall-clock startup and switch times are measured separately.
* **DLNA reads.** A Java adapter exposes the existing Philips DMP connection to the bundled reader. Each cursor uses a 64 KiB window and supports seeks, short reads and end-of-file handling. Philips retains ownership of the connection when ExoPlayer closes a cursor to read the index. The module leaves the NAS configuration and eARC driver unchanged.
* **Original extractor.** The module retains the earlier position recovery path for other layouts. It also handles a different TrueHD language selected at position zero without forcing an extra reopen for an unchanged initial selection.

### Selection criteria and limitations

The fast path requires direct TrueHD playback, one recognized AVC or HEVC video track, at least two TrueHD tracks and recognized additional tracks. Single-TrueHD files can still use the previous playback fixes. The aspect correction remains independent.

USB uses the formats reported by Android and skips explicitly signalled Dolby Vision. DLNA requires a known file length and a readable Tracks element in the initial probe of up to 64 KiB. The caller waits up to 1.5 seconds. The probe recognizes the sample's HDR10-compatible Dolby Vision profile 8.1 mapping and default zlib PGS layout. An unsupported or inconclusive probe leaves the original path selected. A later playback failure does not automatically switch readers.

Check logcat for `USB bundled Matroska reader` or `DLNA bundled Matroska reader using Philips DMP connection` and `bundled=true` on selection. If a particular file regresses, record the source, track layout, selected language and playback position. Reinstall v1.1.9 and reboot for comparison.

### Post-reboot verification

The release ZIP was installed through Magisk on a Philips 65OLED909 running firmware .214. After reboot, all 14 installed runtime files matched the archive. Philips Media played the same MKV from USB and DLNA with eARC module 0.2.2 and a Denon AVC-X4700H. Both runs in the table reached the end without returning to buffering, including the previous pause near 2:08. The driver recorded zero underruns, late frames, relocks and header changes across 7,070 USB and 7,073 DLNA MAT frames in these two runs. The Denon identified Dolby Atmos over TrueHD on both languages. The TV logged HDR10+ and the corrected 3840 × 1608 picture geometry.

**USB startup caveat.** An additional run after an interrupted playback session recorded 14 empty MAT output slots during startup, before the first explicit TrueHD reading. Both switches in that run worked. The normal repeat below had no such event. The cause of the transient remains open. The test drive also needed a USB power cycle to mount after the TV reboot.

| Source | TrueHD change | Earlier UI to MAT | v1.1.10 UI to MAT | v1.1.10 Denon indication |
|---|---|---:|---:|---:|
| USB | English → German | 4.802 s | **0.608 s** | ~4.4 s |
| USB | German → English | 10.595 s | **0.548 s** | ~2.4 s |
| DLNA | English → German | 6.534 s | **0.617 s** | ~2.2 s |
| DLNA | German → English | 16.335 s | **0.574 s** | ~2.3 s |

The earlier measurements used development builds with the MediaTek reader (USB test1 and DLNA test2). All switch times start at the Philips UI selection callback. MAT measures when the TV resumed writing to the eARC output. The last column measures the first subsequent Denon status sample explicitly reporting Dolby Atmos over TrueHD. The receiver was muted, so these are format and timing checks. Audible continuity remains unverified.

The DLNA run reached READY 3.396 seconds after the first logged HTTP Range request, compared with 6.507 seconds in the earlier run. All three new Range requests occurred during startup. Neither language change generated another Range request. The first new audio timestamps were about 10 and 7 ms before the requested positions. These offsets describe the selected samples only.

The driver counters cover late frames, underruns, relocks and header changes. The HAL also logs a separate nonzero `parser_skips` value. It counts bytes skipped while finding TrueHD synchronization and cannot be interpreted as a count of audible dropouts.

### Repeating the test

1. Install the release ZIP in Magisk, reboot and confirm version 1.1.10. Enable eARC and select TV Audio on the receiver.
2. Use the same MKV on a mounted USB drive and a DLNA server serving the original file. The reference clip is 3840 × 1608 HEVC with German and English TrueHD and E-AC3 tracks. It is not distributed here.
3. In Philips Media start from the beginning on English TrueHD. Select German near 45 seconds and English again near 101 seconds. Let the clip finish, watching especially around 2:08.
4. Capture `adb logcat -v epoch -b main -b system` from before opening the file. Compare the UI selection, TrueHD selection, first audio timestamp, MAT attachment and player states with the receiver indication. State 2 means buffering, 3 means ready and 4 means ended. Record any audible interruption separately.
5. For the source checks run `node --test tests/*.test.mjs`, `sh tests/usb-cache.sh` and `sh tests/dlna-reader.sh`. They exercise selection, volume recognition, cache boundaries, seeks, header rejection and end-of-file handling.

The filtered [USB repeat timeline](verification/v1.1.10/usb-repeat.csv), [USB restart timeline](verification/v1.1.10/usb.csv) and [DLNA timeline](verification/v1.1.10/dlna.csv) use seconds relative to the first listed TV event in each run. Negative times cover the receiver before playback. Only changes in sampled receiver responses are shown. The TV clock was aligned to the recording computer using the midpoint of the shortest of five ADB clock queries. Receiver timing is approximate and includes polling latency.

### USB startup observation

The first USB recording lost its ADB connection. Playback continued on the TV, and that incomplete recording was excluded. After force-stopping the app and starting the clip again, the MAT queue ran empty on 14 output slots during initial acquisition. The counter reached 14 about 1.4 seconds after the writer attached, before the receiver first explicitly identified TrueHD in that run. Audio HAL write timeouts overlapped the event. The timing alone does not identify the cause or establish whether anything was audible.

Both language changes in that run completed in 0.591 and 0.634 seconds respectively. The player did not return to BUFFERING. The separate USB repeat in the table started after normal playback completion. Keep the startup observation in mind when comparing results, especially after interrupting playback.

The 16 GB test drive also needed a USB port power cycle before Android mounted it after reboot. The new mount ID fallback only classifies volumes already visible to Android. It cannot recover an undetected device. No controller reset or power cycle is included in the module.

This release targets **TPM231WW_R.201.100.228.214**. TrueHD requires the separate Philips eARC module 0.2.2 or later and compatible equipment. The aspect correction works independently. Other layouts, including single-TrueHD files, retain the earlier playback path when the new reader is ineligible. Firmware .212, Dolby Vision output, subtitle rendering and the reported Yamaha RX-A3080 audio issue are outside this verification.
