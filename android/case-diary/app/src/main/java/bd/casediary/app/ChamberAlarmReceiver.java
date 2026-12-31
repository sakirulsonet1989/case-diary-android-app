package bd.casediary.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires at each check time: queues the check (it waits for internet) and sets the next alarm. */
public class ChamberAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        ChamberWatch.enqueue(c);
        ChamberWatch.scheduleNext(c);
    }
}
