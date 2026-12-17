package cn.yonglian.wenti;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;

/** A periodic check, subject to device battery controls and LAN availability. */
public final class ReminderJob extends JobService {
    private Thread worker;

    @Override public boolean onStartJob(JobParameters params) {
        if (!Reminders.enabled(this)) return false;
        worker = new Thread(() -> {
            Thread current = Thread.currentThread();
            try {
                Reminders.poll(getApplicationContext());
            } finally {
                new Handler(Looper.getMainLooper()).post(() -> {
                    if (worker == current) {
                        worker = null;
                        jobFinished(params, false);
                    }
                });
            }
        }, "work-reminders");
        worker.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        worker = null;
        return false;
    }
}
