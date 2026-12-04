PLAYER=org.droidtv.contentexplorer
PLAYER_APK=/system_ext/priv-app/contentexplorer/contentexplorer.apk
PLAYER_SHA256=ec95068599fefe1dbf3773a46da7197e42806ec27a29ed49837b58c6cf628e1e
FIRMWARE=TPM231WW_R.201.100.228.214

compatible_player() {
    [ "$(getprop ro.odm.tpvision.product.swver)" = "$FIRMWARE" ] &&
        [ "$(getprop ro.build.version.sdk)" = 34 ] &&
        [ "$(getprop ro.product.cpu.abi)" = armeabi-v7a ] &&
        [ -f "$PLAYER_APK" ] &&
        checksum=$(sha256sum "$PLAYER_APK") &&
        [ "${checksum%% *}" = "$PLAYER_SHA256" ]
}
