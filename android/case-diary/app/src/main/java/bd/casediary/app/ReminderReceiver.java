package bd.casediary.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        Reminders.show(c, 2, i.getStringExtra("title"), i.getStringExtra("body"));
    }
}
