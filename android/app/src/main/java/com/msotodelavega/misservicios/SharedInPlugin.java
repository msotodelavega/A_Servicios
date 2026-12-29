package com.msotodelavega.misservicios;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Recibe fotos y PDF que otras aplicaciones envían con "Compartir". */
@CapacitorPlugin(name = "SharedIn")
public class SharedInPlugin extends Plugin {

    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private static final List<JSObject> pending = new ArrayList<>();
    private static SharedInPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @SuppressWarnings("deprecation")
    static void receive(Context context, Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) uris.add(uri);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        }
        for (Uri uri : uris) {
            // Solo contenido de otras aplicaciones; nunca rutas de archivos internos.
            String problem = null;
            if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                problem = "La aplicación de origen no permitió leer el archivo.";
            } else {
                try {
                    JSObject file = read(context.getContentResolver(), uri);
                    if (file == null) problem = "Solo se admiten fotos o PDF de máximo 15 MB.";
                    else add(file);
                } catch (Exception e) {
                    Log.e("SharedIn", "No se pudo leer el archivo", e);
                    problem = "No se pudo leer el archivo compartido (" + e.getClass().getSimpleName() + ").";
                }
            }
            // Los problemas también llegan a la aplicación, para mostrarlos en pantalla.
            if (problem != null) {
                Log.w("SharedIn", problem);
                JSObject error = new JSObject();
                error.put("error", problem);
                add(error);
            }
        }
        if (uris.isEmpty() && (Intent.ACTION_SEND.equals(intent.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()))) {
            JSObject error = new JSObject();
            error.put("error", "La aplicación de origen no envió ninguna imagen ni PDF.");
            add(error);
        }
        if (instance != null) instance.notifyListeners("shared", new JSObject(), true);
    }

    private static void add(JSObject item) {
        synchronized (pending) {
            pending.add(item);
        }
    }

    private static JSObject read(ContentResolver resolver, Uri uri) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = resolver.openInputStream(uri)) {
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_BYTES) return null;
            }
        }
        byte[] bytes = out.toByteArray();
        // El tipo se deduce del contenido: algunas aplicaciones no lo informan.
        String type = sniff(bytes);
        if (type == null) return null;
        String name = type.equals("application/pdf") ? "factura.pdf" : "imagen." + type.substring(6).replace("jpeg", "jpg");
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        } catch (Exception e) {
            Log.w("SharedIn", "Sin nombre de archivo", e);
        }
        JSObject file = new JSObject();
        file.put("name", name);
        file.put("type", type);
        file.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
        return file;
    }

    private static String sniff(byte[] b) {
        if (b.length < 12) return null;
        String head = new String(b, 0, 12, StandardCharsets.ISO_8859_1);
        if (head.startsWith("%PDF")) return "application/pdf";
        if (head.startsWith("\u0089PNG")) return "image/png";
        if (head.startsWith("\u00ff\u00d8\u00ff")) return "image/jpeg";
        if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
        if (head.substring(4, 8).equals("ftyp")) return "image/heic";
        return null;
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSArray files = new JSArray();
        synchronized (pending) {
            for (JSObject f : pending) files.put(f);
            pending.clear();
        }
        JSObject result = new JSObject();
        result.put("files", files);
        call.resolve(result);
    }
}
