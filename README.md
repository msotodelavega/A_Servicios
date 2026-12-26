# Mis Servicios

Aplicación para Android que registra el pago de los servicios. Los datos se guardan únicamente en el celular.

## Qué hace

- Servicios con fecha límite, frecuencia y valor aproximado.
- Recordatorios antes del vencimiento, el mismo día y si queda sin pagar.
- Facturas y comprobantes en foto o PDF, también con «Compartir» desde WhatsApp, correo o galería.
- Historial mensual y envío de comprobantes o resúmenes.
- Copia de seguridad y restauración.

## Instalar

1. En GitHub, abre la pestaña **Actions** y la ejecución más reciente en verde de **APK de Android**.
2. En **Artifacts**, descarga `MisServicios-apk` y descomprime el ZIP.
3. Abre `app-debug.apk` en el celular y autoriza la instalación desde esa fuente.
4. Al abrir la app, permite las notificaciones.

## Actualizaciones

Sin una llave de firma fija, cada compilación queda firmada de forma distinta y Android no permite
instalarla encima de la anterior: hay que crear una copia de seguridad, desinstalar, instalar y restaurar.
Para evitarlo, genera una llave una sola vez y guárdala en base64 como secreto del repositorio
`ANDROID_DEBUG_KEYSTORE_B64` (Settings › Secrets and variables › Actions):

    keytool -genkeypair -keystore debug.keystore -storepass android -keypass android \
      -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Mis Servicios"
    base64 -w0 debug.keystore

No subas el archivo de la llave al repositorio.

## Desarrollo

    npm ci
    npm test
    npm run build && npx cap sync android
