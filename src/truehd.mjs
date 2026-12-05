import Java from 'frida-java-bridge';

const TAG = 'PhilipsTrueHDFix';
const TRUEHD_MIME = 'audio/true-hd';

Java.perform(() => {
    const Log = Java.use('android.util.Log');
    const ActivityThread = Java.use('android.app.ActivityThread');
    const AudioManager = Java.use('android.media.AudioManager');
    const AudioDeviceInfo = Java.use('android.media.AudioDeviceInfo');
    const AudioAttributes = Java.use('android.media.AudioAttributes');
    const AudioFormat = Java.use('android.media.AudioFormat');
    const AudioTrack = Java.use('android.media.AudioTrack');
    const Buffer = Java.use('java.nio.Buffer');
    const ByteBuffer = Java.use('java.nio.ByteBuffer');
    const ByteOrder = Java.use('java.nio.ByteOrder');
    const sink = Java.use('com.google.android.exoplayer2.audio.DefaultAudioSink');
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
    const enabled = Java.use('java.lang.Boolean').TRUE.value;
    const positionOf = Buffer.position.overload();
    const limitOf = Buffer.limit.overload();
    const bigEndian = ByteOrder.BIG_ENDIAN.value;
    const littleEndian = ByteOrder.LITTLE_ENDIAN.value;

    const initialize = player.initializePlayer.overload();
    const encodings = tunneling.getPassThroughSupportedEncodingList.overload();
    const prepared = holder.handlePrepared.overload('float', 'com.google.android.exoplayer2.Timeline');
    const buildSource = nativeSourceBuilder.buildMediaSource.overload(
        'android.os.Handler', 'com.google.android.exoplayer2.source.MediaSourceEventListener');
    const createFrameworkSource = nativeSourceFactory.createMediaSource.overload(
        'com.google.android.exoplayer2.upstream.FrameworkDataSource');
    const selectTracks = period.selectTracks.overload(
        '[Lcom.google.android.exoplayer2.trackselection.TrackSelection;',
        '[Z', '[Lcom.google.android.exoplayer2.source.SampleStream;', '[Z', 'long');
    const mapTracks = mappingSelector.selectTracks.overload(
        '[Lcom.google.android.exoplayer2.RendererCapabilities;',
        'com.google.android.exoplayer2.source.TrackGroupArray',
        'com.google.android.exoplayer2.source.MediaSource$MediaPeriodId',
        'com.google.android.exoplayer2.Timeline');
    const renderAudio = audioRenderer.processOutputBuffer.overload(
        'long', 'long', 'android.media.MediaCodec', 'java.nio.ByteBuffer', 'int', 'int',
        'long', 'boolean', 'com.google.android.exoplayer2.Format');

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

    function countSamples(buffer, rate) {
        const view = Java.cast(buffer.duplicate(), ByteBuffer);
        view.order(bigEndian);
        const limit = limitOf.call(view);
        let position = positionOf.call(view);
        let units = 0;
        // Each access unit contains 40 samples at the base rate of its sample-rate family.
        while (position + 8 <= limit) {
            const size = (view.getShort(position) & 0x0fff) * 2;
            if (size < 8 || position + size > limit) return 0;
            units++;
            position += size;
        }
        const multiplier = rate % 48000 === 0 ? rate / 48000 : rate / 44100;
        return position === limit && [1, 2, 4].includes(multiplier) ? units * 40 * multiplier : 0;
    }

    try {
        buildSource.implementation = function (handler, listener) {
            const thread = Process.getCurrentThreadId();
            if (!isMatroska(this.uri.value) || !dlnaSource.class.isInstance(this.dataSource.value)) {
                return buildSource.call(this, handler, listener);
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
            if (!isMatroska(this.uri.value)) return initialize.call(this);
            const thread = Process.getCurrentThreadId();
            initializingPlayers.set(thread, this);
            try {
                return initialize.call(this);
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
            try {
                selectAudioBeforeVideo(this, selections, retain, streams);
            } catch (error) {
                Log.w(TAG, 'TrueHD track selection failed: ' + error);
            }
            return selectTracks.call(this, selections, retain, streams, reset, position);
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

        let reportedSampleError = false;
        renderAudio.implementation = function (position, realtime, codec, buffer, index, flags, pts, skip, audioFormat) {
            let originalOrder = null;
            try {
                if (buffer !== null && audioFormat !== null && String(audioFormat.sampleMimeType.value) === TRUEHD_MIME) {
                    const audioSink = Java.cast(this.audioSink.value, sink);
                    if (audioSink.inputBuffer.value === null && buffer.hasRemaining()) {
                        const samples = countSamples(buffer, audioFormat.sampleRate.value);
                        if (samples > 0) audioSink.framesPerEncodedSample.value = samples;
                        originalOrder = buffer.order();
                        // The stock fallback scans for the sync word with a little-endian getInt.
                        buffer.order(littleEndian);
                    }
                }
            } catch (error) {
                if (!reportedSampleError) {
                    reportedSampleError = true;
                    Log.w(TAG, 'TrueHD sample counting failed: ' + error);
                }
            }
            try {
                return renderAudio.call(this, position, realtime, codec, buffer, index, flags, pts, skip, audioFormat);
            } finally {
                if (originalOrder !== null) buffer.order(originalOrder);
            }
        };

        Log.i(TAG, 'TrueHD hooks installed');
        send(TAG + ' ready');
    } catch (error) {
        renderAudio.implementation = null;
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
