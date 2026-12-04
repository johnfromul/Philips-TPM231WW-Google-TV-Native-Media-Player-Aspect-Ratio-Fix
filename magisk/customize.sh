. "$MODPATH/compat.sh"

compatible_player || abort "Expected Android 14 ARM32, $FIRMWARE and the verified ContentExplorer APK."
set_perm "$MODPATH/bin/frida-inject" 0 0 0755
set_perm "$MODPATH/service.sh" 0 0 0755
ui_print "- Philips native video aspect fix for firmware .214"
ui_print "- Reboot to activate the module."
