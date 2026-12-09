import Java from 'frida-java-bridge';
import { classifyVolume } from './removable-volume.mjs';

const TAG = 'PhilipsTrueHDFix';
const TRUEHD_MIME = 'audio/true-hd';
const USB_READ_AHEAD_US = 22000000;
const START_BUFFER_US = 6500000;
const REBUFFER_US = 5000000;

Java.perform(() => {
    const Log = Java.use('android.util.Log');
    const ActivityThread = Java.use('android.app.ActivityThread');
    const AudioManager = Java.use('android.media.AudioManager');
    const AudioDeviceInfo = Java.use('android.media.AudioDeviceInfo');
    const AudioAttributes = Java.use('android.media.AudioAttributes');
    const AudioFormat = Java.use('android.media.AudioFormat');
    const AudioTrack = Java.use('android.media.AudioTrack');
    const ByteBuffer = Java.use('java.nio.ByteBuffer');
    const configuration = Java.use('com.google.android.exoplayer2.RendererConfiguration');
    const selectionResult = Java.use('com.google.android.exoplayer2.trackselection.TrackSelectorResult');
    const defaultSelector = Java.use('com.google.android.exoplayer2.trackselection.DefaultTrackSelector');
    const player = Java.use('org.droidtv.exoplayer2.BasicExoPlayerWrapper');
    const tunneling = Java.use('org.droidtv.exoplayer2.util.TunnelingManager');
    const holder = Java.use('com.google.android.exoplayer2.MediaPeriodHolder');
    const period = Java.use('com.google.android.exoplayer2.source.NativeMediaPeriod');
    const nativeSourceBuilder = Java.use('org.droidtv.exoplayer2.source.NativeMediaSourceBuilder');
    const nativeSourceFactory = Java.use('com.google.android.exoplayer2.source.NativeMediaSource$Factory');
    const dlnaSource = Java.use('org.droidtv.exoplayer2.upstream.ExtractorInputDlnaSource');
    const mappingSelector = Java.use('com.google.android.exoplayer2.trackselection.MappingTrackSelector');
    const audioRenderer = Java.use('com.google.android.exoplayer2.audio.MediaCodecAudioRenderer');
    const MediaExtractor = Java.use('android.media.MediaExtractor');
    const frameworkDataSource = Java.use('com.google.android.exoplayer2.upstream.FrameworkDataSource$FrameworkMediaDataSource');
    const loadControl = Java.use('com.google.android.exoplayer2.LoadControl');
    const audioSink = Java.use('com.google.android.exoplayer2.audio.AudioSink');
    const renderersFactory = Java.use('com.google.android.exoplayer2.DefaultRenderersFactory');
    const dexBytes = Java.use('android.util.Base64').decode(playbackDexBase64, 0);
    const dexLoader = Java.use('dalvik.system.InMemoryDexClassLoader').$new(
        ByteBuffer.wrap(dexBytes), audioRenderer.class.getClassLoader());
    const helpers = Java.ClassFactory.get(dexLoader).use('org.philips.oled909.PlaybackHooks');
    const BooleanClass = Java.use('java.lang.Boolean');
    const IntegerClass = Java.use('java.lang.Integer');

    const encoding = AudioFormat.ENCODING_DOLBY_TRUEHD.value;
    const attributes = Java.use('android.media.AudioAttributes$Builder').$new()
        .setUsage(AudioAttributes.USAGE_MEDIA.value)
        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE.value).build();
    const format = Java.use('android.media.AudioFormat$Builder').$new()
        .setEncoding(encoding).setSampleRate(48000)
        .setChannelMask(AudioFormat.CHANNEL_OUT_7POINT1_SURROUND.value).build();
    const initializingPlayers = new Map();
    const buildingDlnaMatroska = new Set();
    const supportedSelectors = Java.use('java.util.Collections').synchronizedMap(
        Java.use('java.util.WeakHashMap').$new());
    const dlnaMatroskaSources = Java.use('java.util.Collections').synchronizedMap(
        Java.use('java.util.WeakHashMap').$new());
    const activeTrueHdTracks = Java.use('java.util.Collections').synchronizedMap(
        Java.use('java.util.WeakHashMap').$new());
    const originalUsbLimits = Java.use('java.util.Collections').synchronizedMap(
        Java.use('java.util.WeakHashMap').$new());
    const LongClass = Java.use('java.lang.Long');
    const sharedDlnaInputs = Java.use('java.util.Collections').synchronizedMap(
        Java.use('java.util.WeakHashMap').$new());
    const enabled = BooleanClass.TRUE.value;
    const initialize = player.initializePlayer.overload();
    const encodings = tunneling.getPassThroughSupportedEncodingList.overload();
    const createRenderers = renderersFactory.createRenderers.overload(
        'android.os.Handler', 'com.google.android.exoplayer2.video.VideoRendererEventListener',
        'com.google.android.exoplayer2.audio.AudioRendererEventListener', 'com.google.android.exoplayer2.text.TextOutput',
        'com.google.android.exoplayer2.metadata.MetadataOutput', 'com.google.android.exoplayer2.drm.DrmSessionManager');
    const prepared = holder.handlePrepared.overload('float', 'com.google.android.exoplayer2.Timeline');
    const buildSource = nativeSourceBuilder.buildMediaSource.overload(
        'android.os.Handler', 'com.google.android.exoplayer2.source.MediaSourceEventListener');
    const createFrameworkSource = nativeSourceFactory.createMediaSource.overload(
        'com.google.android.exoplayer2.upstream.FrameworkDataSource');
    const selectTracks = period.selectTracks.overload(
        '[Lcom.google.android.exoplayer2.trackselection.TrackSelection;',
        '[Z', '[Lcom.google.android.exoplayer2.source.SampleStream;', '[Z', 'long');
    const setExtractorInput = MediaExtractor.setDataSource.overload('android.media.MediaDataSource');
    const setExtractorFile = MediaExtractor.setDataSource.overload('android.content.Context', 'android.net.Uri', 'java.util.Map');
    const closeExtractorInput = frameworkDataSource.close.overload();
    const releasePeriod = period.onLoaderReleased.overload();
    const mapTracks = mappingSelector.selectTracks.overload(
        '[Lcom.google.android.exoplayer2.RendererCapabilities;',
        'com.google.android.exoplayer2.source.TrackGroupArray',
        'com.google.android.exoplayer2.source.MediaSource$MediaPeriodId',
        'com.google.android.exoplayer2.Timeline');
    function supportsTrueHdOverEarc() {
        const app = ActivityThread.currentApplication();
        if (app === null) return false;
        const manager = Java.cast(app.getSystemService('audio'), AudioManager);
        const devices = manager.getAudioDevicesForAttributes(attributes);
        for (let index = 0; index < devices.size(); index++) {
            const device = Java.cast(devices.get(index), AudioDeviceInfo);
            if (device.getType() === AudioDeviceInfo.TYPE_HDMI_EARC.value) {
                return AudioTrack.isDirectPlaybackSupported(format, attributes);
            }
        }
        return false;
    }

    function isMatroska(uri) {
        return uri !== null && /\.mk[va]$/i.test(String(uri.getPath()));
    }

    function mayUseTrueHd(groups, requireOnlyTrueHd) {
        let audioTracks = 0;
        let trueHdTracks = 0;
        for (let index = 0; index < groups.length.value; index++) {
            const group = groups.get(index);
            for (let track = 0; track < group.length.value; track++) {
                const mime = String(group.getFormat(track).sampleMimeType.value);
                if (mime.startsWith('audio/')) audioTracks++;
                if (mime === TRUEHD_MIME) trueHdTracks++;
            }
        }
        return trueHdTracks > 0 && (!requireOnlyTrueHd || trueHdTracks === audioTracks);
    }

    function selectAudioBeforeVideo(mediaPeriod, selections, retain, streams) {
        if (!isMatroska(mediaPeriod.uri.value) && !dlnaMatroskaSources.containsKey(mediaPeriod.listener.value)) return;
        for (let index = 0; index < selections.length; index++) {
            const selection = selections[index];
            if (selection === null || String(selection.getSelectedFormat().sampleMimeType.value) !== TRUEHD_MIME) continue;
            if (streams[index] !== null && retain[index]) continue;

            const queueIndex = mediaPeriod.tracks.value.indexOf(selection.getTrackGroup());
            const trackIds = mediaPeriod.sampleQueueTrackIds.value;
            if (queueIndex < 0 || queueIndex >= trackIds.length) continue;
            const extractor = mediaPeriod.extractor.value;
            const loader = mediaPeriod.loadable.value;
            if (extractor === null || loader === null) continue;

            const trackIndex = trackIds[queueIndex];
            Java.synchronized(loader.lock.value, () => {
                if (String(extractor.getTrackFormat(trackIndex).getString('mime')) === TRUEHD_MIME) {
                    extractor.selectTrack(trackIndex);
                    Log.i(TAG, 'Selected TrueHD extractor track=' + trackIndex);
                }
            });
        }
    }

    function findSelectedAudio(selections) {
        return Array.from(selections).find(selection => selection !== null &&
            String(selection.getSelectedFormat().sampleMimeType.value).startsWith('audio/'));
    }

    function changeAudioPrebuffer(mediaPeriod, selections, trueHdOnly) {
        if (!dlnaMatroskaSources.containsKey(mediaPeriod.listener.value) && !removableMatroska(mediaPeriod.uri.value)) return;
        const audio = findSelectedAudio(selections);
        if (audio === undefined) return;

        const isTrueHd = String(audio.getSelectedFormat().sampleMimeType.value) === TRUEHD_MIME;
        if (isTrueHd !== trueHdOnly) return;
        const previous = activeTrueHdTracks.get(mediaPeriod);
        const previousId = previous === null ? null : Java.cast(previous, IntegerClass).intValue();
        if (!isTrueHd && previousId === null) return;

        const groups = mediaPeriod.tracks.value;
        const queueIndex = groups.indexOf(audio.getTrackGroup());
        const trackIds = mediaPeriod.sampleQueueTrackIds.value;
        if (queueIndex < 0 || queueIndex >= trackIds.length) return;
        const activeId = trackIds[queueIndex];
        if (isTrueHd && (activeId === previousId || (previousId === null && !supportsTrueHdOverEarc()))) return;

        const extractor = mediaPeriod.extractor.value;
        const loader = mediaPeriod.loadable.value;
        if (extractor === null || loader === null) return;

        Java.synchronized(loader.lock.value, () => {
            if (removableMatroska(mediaPeriod.uri.value)) {
                const limit = loader.MAX_BUFFER_TIME_US_FOR_PRIMARY_TRACK;
                const saved = originalUsbLimits.get(loader);
                if (isTrueHd && saved === null) {
                    originalUsbLimits.put(loader, LongClass.valueOf.overload('long').call(LongClass, limit.value));
                    limit.value = Math.max(Number(limit.value), USB_READ_AHEAD_US);
                    Log.i(TAG, 'USB TrueHD read ahead us=' + limit.value);
                } else if (!isTrueHd && saved !== null) {
                    limit.value = Java.cast(saved, LongClass).longValue();
                    originalUsbLimits.remove(loader);
                }
            }
            if (!isTrueHd || previousId === null) {
                // Philips prebuffers every non-TrueHD audio track. Leave subtitle selection alone.
                for (let index = 0; index < trackIds.length; index++) {
                    const mime = String(groups.get(index).getFormat(0).sampleMimeType.value);
                    if (!mime.startsWith('audio/') || mime === TRUEHD_MIME) continue;
                    if (isTrueHd) extractor.unselectTrack(trackIds[index]);
                    else extractor.selectTrack(trackIds[index]);
                }
            }
            if (previousId !== null) extractor.unselectTrack(previousId);
        });

        if (isTrueHd) {
            activeTrueHdTracks.put(mediaPeriod, IntegerClass.valueOf(activeId));
            Log.i(TAG, 'Prebuffering only selected audio track=' + activeId);
        } else {
            activeTrueHdTracks.remove(mediaPeriod);
            Log.i(TAG, 'Restored Philips audio prebuffering');
        }
    }

    const volumeDecisions = new Map();
    function removableMatroska(uri) {
        if (!isMatroska(uri) || String(uri.getScheme()) !== 'file') return false;
        const path = String(uri.getPath());
        if (volumeDecisions.has(path)) return volumeDecisions.get(path);
        const result = classifyVolume(path, () => {
            const app = ActivityThread.currentApplication();
            if (app === null) return null;
            const storage = Java.cast(app.getSystemService('storage'), Java.use('android.os.storage.StorageManager'));
            return storage.getStorageVolume.overload('java.io.File').call(storage, Java.use('java.io.File').$new(path));
        });
        volumeDecisions.set(path, result.removable);
        Log.i(TAG, 'MKV removable=' + result.removable + ' via ' + result.source);
        return result.removable;
    }

    function shouldReopenForAudioSwitch(mediaPeriod, selections, position) {
        const dlna = dlnaMatroskaSources.containsKey(mediaPeriod.listener.value);
        if (Number(position) < 0 || (!dlna && !removableMatroska(mediaPeriod.uri.value))) return false;
        const next = findSelectedAudio(selections);
        if (next === undefined) return false;
        // Philips applies the preferred language after the first frame. At zero
        // the extractor can already be several seconds ahead of the playhead.
        if (Number(position) === 0) {
            const previous = activeTrueHdTracks.get(mediaPeriod);
            if (previous === null || String(next.getSelectedFormat().sampleMimeType.value) !== TRUEHD_MIME) return false;
            const index = mediaPeriod.tracks.value.indexOf(next.getTrackGroup());
            return index >= 0 && mediaPeriod.sampleQueueTrackIds.value[index] !==
                Java.cast(previous, IntegerClass).intValue();
        }

        const groups = mediaPeriod.tracks.value;
        const enabledTracks = mediaPeriod.trackEnabledStates.value;
        const nextIndex = groups.indexOf(next.getTrackGroup());
        for (let index = 0; index < enabledTracks.length; index++) {
            if (!enabledTracks[index]) continue;
            const mime = String(groups.get(index).getFormat(0).sampleMimeType.value);
            if (mime.startsWith('audio/')) {
                const nextMime = String(next.getSelectedFormat().sampleMimeType.value);
                return nextIndex >= 0 && nextIndex !== index && (activeTrueHdTracks.containsKey(mediaPeriod) ||
                    ((nextMime === TRUEHD_MIME || (!dlna && mime === TRUEHD_MIME)) && supportsTrueHdOverEarc()));
            }
        }
        return false;
    }

    function updateUsbSubtitles(period, previous) {
        const loader = period.loadable.value;
        const extractor = period.extractor.value;
        const ids = period.sampleQueueTrackIds.value;
        const groups = period.tracks.value;
        const active = period.trackEnabledStates.value;
        Java.synchronized(loader.lock.value, () => {
            for (let i = 0; i < ids.length; i++) {
                if (previous[i] === active[i]) continue;
                const mime = String(groups.get(i).getFormat(0).sampleMimeType.value);
                if (!mime.startsWith('text/')) continue;
                if (active[i]) extractor.selectTrack(ids[i]);
                else extractor.unselectTrack(ids[i]);
                Log.i(TAG, 'USB subtitle track=' + ids[i] + ' enabled=' + active[i]);
            }
        });
    }

    function reopenExtractor(mediaPeriod, position, starting) {
        const input = mediaPeriod.nativeExtractorDataSource.value;
        const uri = mediaPeriod.uri.value;
        const sharedInput = input !== null && frameworkDataSource.class.isInstance(input);
        const loader = mediaPeriod.loadable.value;
        if (loader === null || (!sharedInput && (input !== null || !removableMatroska(uri)))) return;

        const ids = mediaPeriod.sampleQueueTrackIds.value;
        const groups = mediaPeriod.tracks.value;
        const enabledTracks = mediaPeriod.trackEnabledStates.value;
        const trueHdOnly = activeTrueHdTracks.containsKey(mediaPeriod);
        let audioId = null;
        const videoIds = [];
        const otherIds = [];
        for (let index = 0; index < ids.length; index++) {
            const mime = String(groups.get(index).getFormat(0).sampleMimeType.value);
            if (mime.startsWith('video/')) {
                if (enabledTracks[index]) videoIds.push(ids[index]);
            } else if (!mime.startsWith('audio/')) {
                if (sharedInput || !trueHdOnly || !mime.startsWith('text/') || enabledTracks[index]) {
                    otherIds.push(ids[index]);
                }
            } else if (enabledTracks[index]) {
                audioId = ids[index];
            } else if (!trueHdOnly && mime !== TRUEHD_MIME) {
                otherIds.push(ids[index]);
            }
        }
        if (audioId === null) return;

        Java.synchronized(loader.lock.value, () => {
            const previous = mediaPeriod.extractor.value;
            const replacement = MediaExtractor.$new();
            // The old and new extractors share the Philips DLNA connection. The period owns it.
            if (sharedInput) sharedDlnaInputs.put(input, enabled);
            try {
                if (sharedInput) setExtractorInput.call(replacement, input);
                else {
                    let file = null;
                    try {
                        file = helpers.openUsbFile(String(uri.getPath()));
                        setExtractorInput.call(replacement, file);
                        Log.i(TAG, 'Buffered USB input attached');
                    } catch (error) {
                        if (file !== null) file.close();
                        Log.w(TAG, 'Using standard USB input: ' + error);
                        setExtractorFile.call(replacement, null, uri, mediaPeriod.headers.value);
                    }
                }
                if (replacement.getTrackCount() !== previous.getTrackCount()) {
                    throw new Error('Extractor track list changed');
                }
                // At startup the existing extractor can omit the first video sync sample.
                // Keep the established audio-first order for mid-stream switches.
                if (!starting) replacement.selectTrack(audioId);
                for (const id of videoIds) replacement.selectTrack(id);
                if (starting) replacement.selectTrack(audioId);
                for (const id of otherIds) replacement.selectTrack(id);
                mediaPeriod.extractor.value = replacement;
                // A seek on the old extractor can leave audio ahead of the requested video position.
                const firstSample = loader.seekTo(position, true);
                Log.i(TAG, 'Reopened ' + (sharedInput ? 'DLNA' : 'USB') + ' extractor at ' + position +
                    ' us, first sample ' + firstSample + ' us');
            } catch (error) {
                mediaPeriod.extractor.value = previous;
                replacement.release();
                throw error;
            }
            previous.release();
        });
    }


    // Limit the alternative reader to local files with multiple TrueHD tracks.
    // Unknown formats and explicitly signalled Dolby Vision stay on Philips' path.
    function supportsBundledReader(formats) {
        let video = 0;
        let trueHd = 0;
        for (const {mime, dolbyVision} of formats) {
            if (dolbyVision) return false;
            if (mime === 'video/hevc' || mime === 'video/avc') video++;
            else if (mime === TRUEHD_MIME) trueHd++;
            else if (!['audio/ac3', 'audio/eac3', 'audio/mp4a-latm', 'audio/vnd.dts',
                'audio/vnd.dts.hd', 'text/srt', 'text/pgs', 'application/pgs',
                'application/x-subrip', 'text/x-ssa'].includes(mime)) return false;
        }
        return video === 1 && trueHd >= 2;
    }

    const dlnaReader = Java.ClassFactory.get(dexLoader).use('org.philips.oled909.DlnaReader');
    const dataFactory = Java.use('com.google.android.exoplayer2.upstream.DataSource$Factory');
    const bundled = Java.use('com.google.android.exoplayer2.source.ExtractorMediaSource$Factory');
    const selectLocal = Java.use('com.google.android.exoplayer2.source.ExtractorMediaPeriod').selectTracks;

    try {
        selectLocal.implementation = function (selections, retain, streams, reset, position) {
            // Observe the bundled reader without changing its queue or seek decisions.
            if (!isMatroska(this.uri.value)) return selectLocal.call(this, selections, retain, streams, reset, position);
            const audio = findSelectedAudio(selections);
            if (audio !== undefined && String(audio.getSelectedFormat().sampleMimeType.value) === TRUEHD_MIME) {
                const f = audio.getSelectedFormat();
                Log.i(TAG, 'TrueHD selection id=' + f.id.value + ' language=' + f.language.value +
                    ' requestedUs=' + position + ' mime=' + f.sampleMimeType.value + ' bundled=true');
            }
            return selectLocal.call(this, selections, retain, streams, reset, position);
        };
        buildSource.implementation = function (handler, listener) {
            // Reuse the player's own data source factory, event listener and subtitle merger.
            if (this.dataSource.value === null && removableMatroska(this.uri.value) && supportsTrueHdOverEarc()) {
                const probe = MediaExtractor.$new();
                try {
                    setExtractorFile.call(probe, null, this.uri.value, null);
                    const formats = [];
                    for (let i = 0; i < probe.getTrackCount(); i++) {
                        const track = probe.getTrackFormat(i);
                        formats.push({mime: String(track.getString('mime')),
                            dolbyVision: track.containsKey('dolby-vision-profile') ||
                                track.containsKey('dv-profile') || track.containsKey('dovi-config')});
                    }
                    if (supportsBundledReader(formats)) {
                        const source = bundled.$new(this.mediaDataSourceFactory.value).createMediaSource(this.uri.value);
                        source.addEventListener(handler, listener);
                        Log.i(TAG, 'USB bundled Matroska reader');
                        return this.handleExternalSubtitle(source);
                    }
                } catch (error) { Log.w(TAG, 'USB reader fallback: ' + error); }
                finally { probe.release(); }
            }
            const thread = Process.getCurrentThreadId();
            if (!isMatroska(this.uri.value) || !dlnaSource.class.isInstance(this.dataSource.value)) {
                return buildSource.call(this, handler, listener);
            }
            if (supportsTrueHdOverEarc()) {
                try {
                    const adapter = dlnaReader.factory(this.dataSource.value, dataFactory.class);
                    if (adapter !== null) {
                        const source = bundled.$new(Java.cast(adapter, dataFactory)).createMediaSource(this.uri.value);
                        source.addEventListener(handler, listener);
                        const merged = this.handleExternalSubtitle(source);
                        Log.i(TAG, 'DLNA bundled Matroska reader using Philips DMP connection');
                        return merged;
                    }
                    Log.i(TAG, 'DLNA header outside supported layouts or probe timed out');
                } catch (error) { Log.w(TAG, 'DLNA reader fallback: ' + error); }
            }
            // The framework-data-source factory discards the URI before creating the period.
            const alreadyBuilding = buildingDlnaMatroska.has(thread);
            buildingDlnaMatroska.add(thread);
            try {
                return buildSource.call(this, handler, listener);
            } finally {
                if (!alreadyBuilding) buildingDlnaMatroska.delete(thread);
            }
        };

        createFrameworkSource.implementation = function (source) {
            const mediaSource = createFrameworkSource.call(this, source);
            if (buildingDlnaMatroska.has(Process.getCurrentThreadId())) {
                dlnaMatroskaSources.put(mediaSource, enabled);
                Log.i(TAG, 'Retained Matroska source type for DLNA track selection');
            }
            return mediaSource;
        };

        initialize.implementation = function () {
            volumeDecisions.clear();
            if (!isMatroska(this.uri.value)) return initialize.call(this);
            const thread = Process.getCurrentThreadId();
            initializingPlayers.set(thread, this);
            try {
                const initialized = initialize.call(this);
                if (supportedSelectors.containsKey(this.trackSelector.value) &&
                        (removableMatroska(this.uri.value) || dlnaSource.class.isInstance(this.mediaDataSource.value))) {
                    try {
                        const engine = this.player.value.player.value.internalPlayer.value;
                        const control = engine.loadControl.value;
                        engine.loadControl.value = Java.cast(helpers.wrapBuffering(control, loadControl.class,
                            START_BUFFER_US, REBUFFER_US, removableMatroska(this.uri.value) ? USB_READ_AHEAD_US : 0), loadControl);
                        Log.i(TAG, 'TrueHD buffer checks attached in Java');
                    } catch (error) {
                        Log.w(TAG, 'TrueHD buffer helper setup failed: ' + error);
                    }
                }
                return initialized;
            } finally {
                initializingPlayers.delete(thread);
            }
        };

        encodings.implementation = function () {
            const stock = encodings.call(this);
            const currentPlayer = initializingPlayers.get(Process.getCurrentThreadId());
            if (currentPlayer === undefined) return stock;
            try {
                if (supportsTrueHdOverEarc()) {
                    supportedSelectors.put(currentPlayer.trackSelector.value, enabled);
                    const supported = Array.from(stock);
                    if (supported.includes(encoding)) return stock;
                    supported.push(encoding);
                    Log.i(TAG, 'Enabled TrueHD passthrough for MKV over eARC (encoding ' + encoding + ')');
                    return Java.array('int', supported);
                }
            } catch (error) {
                Log.w(TAG, 'TrueHD capability query failed: ' + error);
            }
            return stock;
        };

        createRenderers.implementation = function (handler, video, audio, text, metadata, drm) {
            const renderers = createRenderers.call(this, handler, video, audio, text, metadata, drm);
            const wrapper = initializingPlayers.get(Process.getCurrentThreadId());
            if (wrapper === undefined || !supportedSelectors.containsKey(wrapper.trackSelector.value)) return renderers;

            for (const renderer of renderers) {
                if (!audioRenderer.class.isInstance(renderer)) continue;
                try {
                    if (helpers.installAudio(renderer, audioRenderer.class, audioSink.class)) {
                        Log.i(TAG, 'TrueHD access-unit handling attached in Java');
                    }
                } catch (error) {
                    Log.w(TAG, 'TrueHD audio helper setup failed: ' + error);
                }
            }
            return renderers;
        };

        prepared.implementation = function (speed, timeline) {
            try {
                const selector = this.trackSelector.value;
                if (supportedSelectors.containsKey(selector) && mayUseTrueHd(this.mediaPeriod.value.getTrackGroups(), true)) {
                    // Philips normally uses a video-only session ID for a TrueHD-only file.
                    Java.cast(selector, defaultSelector).setTunnelingAudioSessionId(0);
                }
            } catch (error) {
                Log.w(TAG, 'TrueHD session setup failed: ' + error);
            }
            return prepared.call(this, speed, timeline);
        };

        selectTracks.implementation = function (selections, retain, streams, reset, position) {
            let previousTracks = null;
            let starting = false;
            let reopen = false;
            try {
                if (removableMatroska(this.uri.value) && activeTrueHdTracks.containsKey(this)) {
                    previousTracks = Array.from(this.trackEnabledStates.value);
                }
                reopen = shouldReopenForAudioSwitch(this, selections, position);
                selectAudioBeforeVideo(this, selections, retain, streams);
                changeAudioPrebuffer(this, selections, false);
                if (Number(position) === 0 && !this.seenFirstTrackSelection.value &&
                        (removableMatroska(this.uri.value) || dlnaMatroskaSources.containsKey(this.listener.value))) {
                    const audio = findSelectedAudio(selections);
                    starting = audio !== undefined && String(audio.getSelectedFormat().sampleMimeType.value) === TRUEHD_MIME &&
                        supportsTrueHdOverEarc();
                }
            } catch (error) {
                Log.w(TAG, 'TrueHD track selection failed: ' + error);
            }
            const selectedPosition = selectTracks.call(this, selections, retain, streams, reset, position);
            try {
                const audio = findSelectedAudio(selections);
                if (audio !== undefined && String(audio.getSelectedFormat().sampleMimeType.value) === TRUEHD_MIME) {
                    const format = audio.getSelectedFormat();
                    Log.i(TAG, 'TrueHD selection id=' + format.id.value + ' language=' + format.language.value +
                        ' requestedUs=' + position + ' selectedUs=' + selectedPosition +
                        ' starting=' + starting + ' reopen=' + reopen);
                }
            } catch (error) {
                Log.w(TAG, 'TrueHD selection diagnostics unavailable: ' + error);
            }
            try {
                changeAudioPrebuffer(this, selections, true);
                if (starting || reopen) reopenExtractor(this, position, Number(position) === 0);
                else if (previousTracks !== null) updateUsbSubtitles(this, previousTracks);
            } catch (error) {
                Log.w(TAG, 'TrueHD extractor setup failed: ' + error);
            }
            return selectedPosition;
        };

        closeExtractorInput.implementation = function () {
            if (!sharedDlnaInputs.containsKey(this)) return closeExtractorInput.call(this);
        };

        releasePeriod.implementation = function () {
            const input = this.nativeExtractorDataSource.value;
            if (input !== null) sharedDlnaInputs.remove(input);
            return releasePeriod.call(this);
        };

        mapTracks.implementation = function (renderers, groups, periodId, timeline) {
            const result = mapTracks.call(this, renderers, groups, periodId, timeline);
            try {
                if (!supportedSelectors.containsKey(this) || !mayUseTrueHd(groups, false)) return result;
                // Keep the same video mode across both AC-3 and TrueHD selections in this MKV.
                const configurations = Array.from(result.rendererConfigurations.value);
                let changed = false;
                for (let index = 0; index < configurations.length; index++) {
                    const current = configurations[index];
                    if (current !== null && current.tunnelingAudioSessionId.value !== 0) {
                        configurations[index] = configuration.$new(0);
                        changed = true;
                    }
                }
                if (changed) {
                    Log.i(TAG, 'Using the direct audio path for an MKV containing TrueHD');
                    return selectionResult.$new(configurations, result.selections.value.getAll(), result.info.value);
                }
            } catch (error) {
                Log.w(TAG, 'TrueHD renderer setup failed: ' + error);
            }
            return result;
        };

        Log.i(TAG, 'TrueHD hooks installed');
        send(TAG + ' ready');
    } catch (error) {
        selectLocal.implementation = null;
        releasePeriod.implementation = null;
        closeExtractorInput.implementation = null;
        createRenderers.implementation = null;
        mapTracks.implementation = null;
        selectTracks.implementation = null;
        prepared.implementation = null;
        encodings.implementation = null;
        initialize.implementation = null;
        createFrameworkSource.implementation = null;
        buildSource.implementation = null;
        throw error;
    }
});
