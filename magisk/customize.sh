. "$MODPATH/compat.sh"

compatible_firmware && verified_apk "$PLAYER" "$PLAYER_APK" "$PLAYER_SHA256" ||
    abort "Expected Android 14 ARM32, $FIRMWARE and the verified ContentExplorer APK."
set_perm "$MODPATH/bin/frida-inject" 0 0 0755
set_perm "$MODPATH/service.sh" 0 0 0755
ui_print "- Philips video aspect ratio and MKV TrueHD fix for firmware .214"
if ! verified_apk "$EXOPLAYER" "$EXOPLAYER_APK" "$EXOPLAYER_SHA256"; then
    ui_print "- TrueHD requires the verified Philips ExoPlayerService APK."
fi
if ! supported_earc_module; then
    ui_print "- TrueHD requires the Philips eARC module version 0.2.2 or later."
fi
ui_print "- Reboot to activate the module."
