package com.msotodelavega.misservicios;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.widget.Toast;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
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
        Log.i("SharedIn", "action=" + intent.getAction() + " archivos=" + uris.size());
        for (Uri uri : uris) {
            // Solo contenido de otras aplicaciones; nunca rutas de archivos internos.
            if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) continue;
            try {
                JSObject file = read(context.getContentResolver(), uri);
                Log.i("SharedIn", "tipo=" + context.getContentResolver().getType(uri) + " leido=" + (file != null));
                if (file != null) {
                    synchronized (pending) {
                        pending.add(file);
                    }
                } else {
                    Toast.makeText(context, "Solo se admiten fotos o PDF de máximo 15 MB", Toast.LENGTH_LONG).show();
                }
            } catch (Exception e) {
                Log.e("SharedIn", "No se pudo leer el archivo", e);
                Toast.makeText(context, "No se pudo leer el archivo compartido", Toast.LENGTH_LONG).show();
            }
        }
        if (!uris.isEmpty() && instance != null) instance.notifyListeners("shared", new JSObject(), true);
    }

    private static JSObject read(ContentResolver resolver, Uri uri) throws Exception {
        String type = resolver.getType(uri);
        if (type == null || !(type.startsWith("image/") || type.equals("application/pdf"))) return null;
        String name = type.equals("application/pdf") ? "factura.pdf" : "imagen.jpg";
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = resolver.openInputStream(uri)) {
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_BYTES) return null;
            }
        }
        JSObject file = new JSObject();
        file.put("name", name);
        file.put("type", type);
        file.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        return file;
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
