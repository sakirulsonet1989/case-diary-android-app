package bd.casediary.app;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

public class ChamberWorker extends Worker {
    public ChamberWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        try { ChamberWatch.check(getApplicationContext(), false); return Result.success(); }
        catch (Exception e) { return getRunAttemptCount() < 2 ? Result.retry() : Result.failure(); }
    }

}
