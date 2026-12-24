package local.peoplelinks;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Holds text sent through Android's Share menu until the web page asks for it. */
@CapacitorPlugin(name = "ShareIn")
public class ShareInPlugin extends Plugin {

    private static String pending = "";

    static void take(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text != null) pending = text;
        intent.removeExtra(Intent.EXTRA_TEXT);
    }

    @PluginMethod
    public void get(PluginCall call) {
        JSObject result = new JSObject();
        result.put("text", pending);
        pending = "";
        call.resolve(result);
    }
}
