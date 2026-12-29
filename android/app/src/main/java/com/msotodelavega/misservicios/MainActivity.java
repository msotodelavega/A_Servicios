package com.msotodelavega.misservicios;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SharedInPlugin.class);
        registerPlugin(OcrPlugin.class);
        // Al reabrir desde recientes no se debe volver a procesar el archivo anterior.
        boolean fromHistory = (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (savedInstanceState != null || fromHistory) setIntent(new Intent(Intent.ACTION_MAIN));
        // BridgeActivity llama a onNewIntent con el intent inicial: allí se reciben los archivos.
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        SharedInPlugin.receive(this, intent);
    }
}
