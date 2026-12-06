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
