package com.msotodelavega.misservicios;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/** Lee el texto de una foto o PDF en el propio celular (ML Kit). */
@CapacitorPlugin(name = "Ocr")
public class OcrPlugin extends Plugin {

    @PluginMethod
    public void read(PluginCall call) {
        String data = call.getString("data");
        String type = call.getString("type", "");
        if (data == null) {
            call.reject("Falta el archivo");
            return;
        }
        // Capacitor llama a los plugins fuera del hilo principal: se puede esperar el resultado.
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            List<Bitmap> pages = "application/pdf".equals(type) || (bytes.length > 4 && bytes[0] == '%' && bytes[1] == 'P') ? renderPdf(bytes) : new ArrayList<>();
            if (pages.isEmpty()) {
                Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (image == null) throw new IllegalArgumentException("No es una imagen válida");
                pages.add(image);
            }
            StringBuilder text = new StringBuilder();
            for (Bitmap page : pages) {
                Text result = Tasks.await(recognizer.process(InputImage.fromBitmap(page, 0)));
                text.append(rows(result)).append('\n');
            }
            JSObject out = new JSObject();
            out.put("text", text.toString());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("No se pudo leer el archivo", e);
        } finally {
            recognizer.close();
        }
    }

    /** Une los textos que están a la misma altura, para que "Valor  $ 10.000" quede en un renglón. */
    private static String rows(Text result) {
        List<Text.Line> lines = new ArrayList<>();
        for (Text.TextBlock block : result.getTextBlocks()) lines.addAll(block.getLines());
        lines.removeIf(l -> l.getBoundingBox() == null);
        lines.sort((a, b) -> a.getBoundingBox().centerY() - b.getBoundingBox().centerY());
        StringBuilder out = new StringBuilder();
        List<Text.Line> row = new ArrayList<>();
        for (Text.Line line : lines) {
            if (!row.isEmpty() && line.getBoundingBox().centerY() - row.get(0).getBoundingBox().centerY() > row.get(0).getBoundingBox().height() / 2) {
                append(out, row);
                row.clear();
            }
            row.add(line);
        }
        append(out, row);
        return out.toString();
    }

    private static void append(StringBuilder out, List<Text.Line> row) {
        if (row.isEmpty()) return;
        row.sort((a, b) -> a.getBoundingBox().left - b.getBoundingBox().left);
        for (Text.Line line : row) out.append(line.getText()).append(' ');
        out.append('\n');
    }

    private List<Bitmap> renderPdf(byte[] bytes) throws Exception {
        File file = File.createTempFile("leer", ".pdf", getContext().getCacheDir());
        try {
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            List<Bitmap> pages = new ArrayList<>();
            try (
                ParcelFileDescriptor fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                PdfRenderer pdf = new PdfRenderer(fd)
            ) {
                for (int i = 0; i < Math.min(2, pdf.getPageCount()); i++) {
                    try (PdfRenderer.Page page = pdf.openPage(i)) {
                        int width = 1600;
                        int height = Math.min(4000, (int) ((long) width * page.getHeight() / page.getWidth()));
                        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                        bitmap.eraseColor(Color.WHITE);
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        pages.add(bitmap);
                    }
                }
            }
            return pages;
        } finally {
            file.delete();
        }
    }
}
