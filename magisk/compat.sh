PLAYER=org.droidtv.contentexplorer
PLAYER_APK=/system_ext/priv-app/contentexplorer/contentexplorer.apk
PLAYER_SHA256=ec95068599fefe1dbf3773a46da7197e42806ec27a29ed49837b58c6cf628e1e
EXOPLAYER=org.droidtv.exoplayerservice
EXOPLAYER_COMPONENT=$EXOPLAYER/org.droidtv.exoplayer2.service.ExoPlayerService
EXOPLAYER_APK=/system_ext/priv-app/exoplayerservice2/exoplayerservice2.apk
EXOPLAYER_SHA256=f3540a13772d5557d07293d6a91b8f2e9740d5f322727db4edb0eaee5b0f3f37
FIRMWARE=TPM231WW_R.201.100.228.214
EARC_MODULE=/data/adb/modules/philips_tpm231ww_earc
EARC_HAL=/vendor/lib/hw/audio.primary.merak.so

compatible_firmware() {
    [ "$(getprop ro.odm.tpvision.product.swver)" = "$FIRMWARE" ] &&
        [ "$(getprop ro.build.version.sdk)" = 34 ] &&
        [ "$(getprop ro.product.cpu.abi)" = armeabi-v7a ]
}

verified_apk() {
    local checksum
    [ "$(/system/bin/pm path --user 0 "$1" 2>/dev/null)" = "package:$2" ] &&
        checksum=$(sha256sum "$2") && [ "${checksum%% *}" = "$3" ]
}

supported_earc_module() {
    local version
    [ ! -e "$EARC_MODULE/disable" ] && [ ! -e "$EARC_MODULE/remove" ] || return 1
    version=$(sed -n 's/^versionCode=//p' "$EARC_MODULE/module.prop" 2>/dev/null)
    case "$version" in ''|*[!0-9]*) return 1 ;; esac
    [ "$version" -ge 4 ]
}
