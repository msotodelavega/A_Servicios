#!/usr/bin/env bash
# Prueba en un Android virtual: entrega un recibo a la app como lo haría una persona
# y muestra lo que aparece en pantalla.
APP=com.msotodelavega.misservicios
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | tr '>' '\n'; }
screen() {
  echo "===== PANTALLA: $1"
  dump | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2
}
# Espera hasta que aparezca un texto y lo toca. Con "largo", lo mantiene presionado.
tap() {
  for _ in $(seq 1 15); do
    if [ "$2" = texto ]; then patron="text=\"$1\""; else patron="(text|content-desc)=\"([^\"]* )?$1\""; fi
    B=$(dump | grep -E "$patron" | head -1 | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' ')
    if [ -n "$B" ]; then
      read -r x1 y1 x2 y2 <<<"$B"
      x=$(((x1 + x2) / 2)); y=$(((y1 + y2) / 2))
      if [ "$2" = largo ]; then adb shell input swipe $x $y $x $y 1200; else adb shell input tap $x $y; fi
      sleep 4
      return 0
    fi
    sleep 3
  done
  echo "NO APARECIÓ: $1"; screen "donde se buscaba $1"
}

adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS
adb push test/recibo-ejemplo.png /sdcard/Pictures/recibo.png
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/recibo.png
adb shell content call --uri content://media --method scan_volume --arg external_primary
sleep 8
adb logcat -c

# Botón "Leer recibo" dentro de la aplicación.
adb shell am force-stop $APP
sleep 45   # deja que el dispositivo recién encendido termine sus tareas
# Los servicios de Google del emulador a veces reinician y cierran la app: se reintenta.
for intento in 1 2 3; do
  adb shell am start -W -n $APP/.MainActivity; sleep 12
  if dump | grep -q 'factura'; then break; fi
  echo "La app no quedó en pantalla (intento $intento)"
  adb logcat -d -b main,system,crash | grep -E "misservicios.*(died|Killing|crash)|Killing.*misservicios|FATAL" | tail -4 | cut -c1-200
done
tap "factura"
screen "selector de archivos"
tap "recibo.png" texto
sleep 25; screen "despues de elegir la imagen"

sleep 5
echo "===== AL FRENTE: $(adb shell dumpsys activity activities | grep -m1 topResumedActivity)"
echo "===== APLICACIONES QUE RECIBEN IMÁGENES"
adb shell cmd package query-activities --brief -a android.intent.action.SEND -t image/png | grep /
echo "===== REGISTRO"
adb logcat -d -b main,system,crash | grep -E 'SharedIn|FATAL|Fatal signal|Capacitor/Console.*(leido|E )|pluginId: Ocr' | cut -c1-200 | grep -vE 'SharedIn: +at' | tail -40
