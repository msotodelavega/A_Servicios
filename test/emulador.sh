#!/usr/bin/env bash
# Prueba en un Android virtual: comparte un recibo con la app y muestra lo que aparece en pantalla.
set -x
APP=com.msotodelavega.misservicios
screen() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  echo "===== PANTALLA: $1"
  adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2
}
adb root; sleep 5; adb wait-for-device   # permite prestar la imagen como lo hace la galería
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
  sleep 25
  echo "PID: $(adb shell pidof $APP)"
  adb shell dumpsys activity activities | grep -E 'ResumedActivity' | head -3
}
adb shell am start -W -n $APP/.MainActivity; sleep 15; screen "abrir la app"
echo "PID: $(adb shell pidof $APP)"
adb shell am force-stop $APP
share; screen "compartir con la app cerrada"
adb shell input keyevent KEYCODE_HOME; sleep 3
share; screen "compartir con la app ya abierta"
# Botón "Leer recibo": elegir la imagen desde el selector de archivos.
tap() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  B=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"($1|[^\"]*($1))" | head -1 | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' ')
  set -- $B
  [ -n "$4" ] && adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )) && sleep 6
}
tap_exact() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  B=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -F "text=\"$1\"" | head -1 | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' ')
  set -- $B
  [ -n "$4" ] && adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 )) && sleep 25
}
adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity; sleep 10
tap "Leer recibo"; screen "selector de archivos"
tap_exact recibo.png; screen "despues de elegir la imagen"; sleep 25; screen "despues de elegir la imagen"
echo "===== REGISTRO"
adb logcat -d -b main,system,crash | grep -E 'SharedIn|AndroidRuntime: (FATAL|java|\s+at)|FATAL|Fatal signal|DEBUG +:|misservicios.*(died|crash|kill|ANR)|Killing|Force finishing|ANR in|leido|Msg: No |Capacitor/Console.*E ' | grep -vE 'uiautomator|Line 339' | cut -c1-300 | tail -150
