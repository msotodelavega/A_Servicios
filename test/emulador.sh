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
adb push test/recibo-ejemplo.png /sdcard/Download/recibo.png
adb shell content call --uri content://media --method scan_volume --arg external_primary
sleep 8
adb logcat -c

# 1. Compartir desde la aplicación de Archivos.
adb shell am start -W -a android.intent.action.VIEW_DOWNLOADS
tap "recibo.png" largo
tap "Share"
adb shell input swipe 500 1700 500 300 300; sleep 3   # despliega la lista de aplicaciones
tap "Mis Servicios"
sleep 25; screen "compartido desde Archivos"

# 2. Botón "Leer recibo" dentro de la aplicación.
adb shell am force-stop $APP
adb shell am start -W -n $APP/.MainActivity
tap "Leer recibo"
screen "selector de archivos"
tap "recibo.png" texto
sleep 25; screen "despues de elegir la imagen"

echo "===== REGISTRO"
adb logcat -d -b main,system,crash | grep -E 'SharedIn|FATAL|Fatal signal|Capacitor/Console.*(leido|E )|pluginId: Ocr' | cut -c1-300 | grep -vE 'SharedIn: +at' | tail -40
