package bd.runningdiary.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class AutoMsgReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        final PendingResult r = goAsync();
        new Thread(() -> { try { AutoMessages.sendDue(c.getApplicationContext()); } finally { r.finish(); } }).start();
    }
}
