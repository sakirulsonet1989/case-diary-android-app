package bd.runningdiary.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CauseAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) { CauseWatch.enqueue(c); CauseWatch.scheduleNext(c); }
}
