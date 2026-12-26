# Mis Servicios

Aplicación para Android que registra el pago de los servicios. Los datos se guardan únicamente en el celular.

## Qué hace

- Servicios con fecha límite, frecuencia y valor aproximado.
- Recordatorios antes del vencimiento, el mismo día y si queda sin pagar.
- Facturas y comprobantes en foto o PDF, también con «Compartir» desde WhatsApp, correo o galería.
- Lectura automática de recibos y facturas en el propio celular: si reconoce el servicio y el valor, los guarda sola.
- Historial mensual y envío de comprobantes o resúmenes.
- Copia de seguridad y restauración.

## Instalar

Con [Obtainium](https://github.com/ImranR98/Obtainium): **Agregar aplicación** y pega
`https://github.com/msotodelavega/A_Servicios`.

Sin Obtainium: descarga `MisServicios.apk` desde
<https://github.com/msotodelavega/A_Servicios/releases/latest>.

Al abrir la app, permite las notificaciones.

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
