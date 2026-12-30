# Mis Servicios

Aplicación para Android que registra el pago de los servicios. Los datos se guardan únicamente en el celular.

## Qué hace

- Una carpeta por servicio: sus meses, facturas, pagos y archivos, todo editable.
- Comparativo por servicio y resumen del año.
- Aviso cuando un servicio no tiene día límite y recordatorio mensual de copia de seguridad.
- Selector de mes para revisar cualquier mes.
- Tablero del mes: lo que falta por pagar, lo que ya se pagó y lo que viene.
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

Todas las versiones se firman con `android/app/firma.keystore`, así que cada una se instala encima
de la anterior sin borrar los datos. La llave es pública porque el repositorio lo es: instala la app
solo desde las versiones de este repositorio.

## Desarrollo

    npm ci
    npm test
    npm run build && npx cap sync android
