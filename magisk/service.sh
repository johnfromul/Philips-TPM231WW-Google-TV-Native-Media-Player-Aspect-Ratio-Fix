#!/system/bin/sh
MODDIR=${0%/*}
. "$MODDIR/compat.sh"

busybox=/data/adb/magisk/busybox
injector="$MODDIR/bin/frida-inject"
umask 077
exec </dev/null
[ -x "$busybox" ] && [ -x "$injector" ] || exit 1
if [ "${1:-}" != --watch ]; then
    exec "$busybox" flock -n "$MODDIR/watcher.lock" /system/bin/sh "$0" --watch
fi

enabled() {
    [ -d "$MODDIR" ] && [ ! -e "$MODDIR/disable" ] && [ ! -e "$MODDIR/remove" ]
}

while enabled && [ "$(getprop sys.boot_completed)" != 1 ]; do
    sleep 2
done
enabled || exit 0
if ! compatible_firmware; then
    log -p w -t PhilipsAspectFix "Unsupported firmware or CPU ABI"
    exit 0
fi

watch_process() {
    local package=$1 apk=$2 checksum=$3 script=$4 tag=$5
    local previous_process= attempts=0 pid start_time process command_line result
    while enabled; do
        pid=$(pidof "$package")
        pid=${pid%% *}
        if [ -n "$pid" ]; then
            start_time=$(awk '{print $22}' "/proc/$pid/stat" 2>/dev/null)
            process=$pid:$start_time
            if [ "$process" != "$previous_process" ]; then
                previous_process=$process
                attempts=0
            fi
            if [ -n "$start_time" ] && [ "$attempts" -lt 3 ]; then
                if [ "$attempts" -eq 0 ] && ! verified_apk "$package" "$apk" "$checksum"; then
                    log -p w -t "$tag" "APK path or hash does not match for $package"
                    return 0
                fi
                command_line=$(tr '\000' '\n' < "/proc/$pid/cmdline" 2>/dev/null | head -n 1)
                if [ "$command_line" = "$package" ] && enabled; then
                    if result=$("$busybox" timeout 20 "$injector" -p "$pid" -s "$MODDIR/$script" -e 2>&1) &&
                        printf '%s\n' "$result" | grep -Fq "$tag ready"; then
                        attempts=3
                        log -t "$tag" "Attached to $package (PID $pid)"
                    else
                        attempts=$((attempts + 1))
                        log -p w -t "$tag" "Attach attempt $attempts failed for PID $pid: $result"
                        sleep 3
                    fi
                fi
            fi
        fi
        sleep 1
    done
}

watch_truehd() {
    [ -r "$MODDIR/truehd.js" ] || return 1
    if ! supported_earc_module; then
        log -p w -t PhilipsTrueHDFix "Philips eARC module 0.2.2 or later is required"
        return 0
    fi
    if ! verified_apk "$EXOPLAYER" "$EXOPLAYER_APK" "$EXOPLAYER_SHA256"; then
        log -p w -t PhilipsTrueHDFix "ExoPlayerService APK path or hash does not match"
        return 0
    fi
    local attempt=0
    while enabled && [ ! -c /dev/earc_mat_bypass ] && [ "$attempt" -lt 30 ]; do
        attempt=$((attempt + 1))
        sleep 1
    done
    enabled || return 0
    if ! [ -c /dev/earc_mat_bypass ] || ! cmp -s "$EARC_MODULE/system$EARC_HAL" "$EARC_HAL"; then
        log -p w -t PhilipsTrueHDFix "Philips eARC driver or audio HAL is inactive"
        return 0
    fi
    # Start the service before the first playback can build its audio capabilities.
    if ! pidof "$EXOPLAYER" >/dev/null; then
        /system/bin/am startservice --user 0 -n "$EXOPLAYER_COMPONENT" >/dev/null 2>&1 ||
            log -p w -t PhilipsTrueHDFix "ExoPlayerService could not be started in advance"
    fi
    watch_process "$EXOPLAYER" "$EXOPLAYER_APK" "$EXOPLAYER_SHA256" truehd.js PhilipsTrueHDFix
}

if [ -r "$MODDIR/inject.js" ]; then
    watch_process "$PLAYER" "$PLAYER_APK" "$PLAYER_SHA256" inject.js PhilipsAspectFix &
fi
watch_truehd &
wait
