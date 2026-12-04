#!/system/bin/sh
MODDIR=${0%/*}
. "$MODDIR/compat.sh"

busybox=/data/adb/magisk/busybox
injector="$MODDIR/bin/frida-inject"
umask 077
exec </dev/null
[ -x "$busybox" ] && [ -x "$injector" ] && [ -r "$MODDIR/inject.js" ] || exit 1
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
if ! compatible_player; then
    log -p w -t PhilipsAspectFix "Firmware or ContentExplorer hash does not match"
    exit 0
fi

previous_process=
attempts=0
while enabled; do
    pid=$(pidof "$PLAYER")
    pid=${pid%% *}
    if [ -n "$pid" ]; then
        start_time=$(awk '{print $22}' "/proc/$pid/stat" 2>/dev/null)
        process=$pid:$start_time
        if [ "$process" != "$previous_process" ]; then
            previous_process=$process
            attempts=0
        fi
        if [ -n "$start_time" ] && [ "$attempts" -lt 3 ]; then
            # Guard against an APK update in /data/app shadowing the verified system APK.
            if [ "$(pm path --user 0 "$PLAYER" 2>/dev/null)" != "package:$PLAYER_APK" ]; then
                log -p w -t PhilipsAspectFix "ContentExplorer is not running from the verified APK path"
                exit 0
            fi
            command_line=$(tr '\000' '\n' < "/proc/$pid/cmdline" 2>/dev/null | head -n 1)
            if [ "$command_line" = "$PLAYER" ] && enabled; then
                result=$("$busybox" timeout 20 "$injector" -p "$pid" -s "$MODDIR/inject.js" -e 2>&1)
                if [ "$?" -eq 0 ] && printf '%s\n' "$result" | grep -q 'PhilipsAspectFix ready'; then
                    attempts=3
                else
                    attempts=$((attempts + 1))
                    log -p w -t PhilipsAspectFix "Attach attempt $attempts failed for PID $pid: $result"
                    sleep 3
                fi
            fi
        fi
    fi
    sleep 1
done
