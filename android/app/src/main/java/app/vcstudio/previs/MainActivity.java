package app.vcstudio.previs;

import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "VCS";
    /** recent page crashes (static: survives recreate()) */
    private static final long[] crashes = new long[3];
    private static int crashCount = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // a long render or playback must not be cut by the screen timeout (the WebView pauses when the screen turns off)
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // dark behind the page while it loads and in the cut-out / bar areas
        getBridge().getWebView().setBackgroundColor(Color.rgb(11, 13, 16));
        // The page's renderer can die (out of GPU / system memory on a heavy scene, or killed in the
        // background). Unhandled, Android kills the whole app with it; reload the page instead (it
        // reopens the last project from its last save: every 30 s and whenever the app is hidden)
        // and stop after repeated crashes.
        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                        Log.w(TAG, "page renderer gone, crashed=" + detail.didCrash());
                        recoverFromRendererLoss();
                        return true;
                    }
                }
            );
    }

    private void recoverFromRendererLoss() {
        long now = SystemClock.elapsedRealtime();
        crashes[crashCount % crashes.length] = now;
        crashCount++;
        boolean looping = crashCount >= crashes.length && now - crashes[crashCount % crashes.length] < 60_000;
        if (!looping) {
            recreate();
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("The 3D view stopped")
            .setMessage(
                "The page crashed several times in a minute, usually because the scene needs more memory than the phone has free. " +
                "Close other apps, then retry. The project reopens from its last save."
            )
            .setCancelable(false)
            .setPositiveButton("Retry", (d, w) -> {
                crashCount = 0;
                recreate();
            })
            .setNegativeButton("Close", (d, w) -> finishAndRemoveTask())
            .show();
    }
}
