#!/usr/bin/env bash
# Prueba en un Android virtual: comparte un recibo con la app y muestra lo que aparece en pantalla.
set -x
APP=com.msotodelavega.misservicios
screen() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  echo "===== PANTALLA: $1"
  adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2
}
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb push test/recibo-ejemplo.png /sdcard/Pictures/recibo.png
adb shell content call --uri content://media --method scan_volume --arg external_primary
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/recibo.png
sleep 8
ID=$(adb shell content query --uri content://media/external/images/media --projection _id:_display_name | grep recibo | sed -E 's/.*_id=([0-9]+).*/\1/' | head -1)
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS
adb logcat -c
share() {
  adb shell am start -W -a android.intent.action.SEND -t image/png --grant-read-uri-permission \
    --eu android.intent.extra.STREAM content://media/external/images/media/$ID -n $APP/.MainActivity
  sleep 15
}
share; screen "compartir con la app cerrada"
adb shell input keyevent KEYCODE_HOME; sleep 3
share; screen "compartir con la app ya abierta"
echo "===== REGISTRO"
adb logcat -d | grep -E 'Capacitor|SharedIn|AndroidRuntime|chromium|mlkit|MLKit' | grep -v 'CapacitorCookies' | cut -c1-400 | tail -80
