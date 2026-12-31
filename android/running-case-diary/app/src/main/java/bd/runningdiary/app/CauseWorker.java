package bd.runningdiary.app;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

public class CauseWorker extends Worker {
    public CauseWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        boolean manual = getInputData().getBoolean("manual", false);
        CauseWatch.prefs(getApplicationContext()).edit().putBoolean("busy", true).apply();
        try { CauseWatch.check(getApplicationContext(), manual); return Result.success(); }
        catch (Exception e) { return getRunAttemptCount() < 2 ? Result.retry() : Result.failure(); }
        finally { CauseWatch.prefs(getApplicationContext()).edit().putBoolean("busy", false).apply(); }
    }
}
