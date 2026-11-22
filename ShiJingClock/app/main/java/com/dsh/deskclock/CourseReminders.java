package com.dsh.deskclock;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public class CourseReminders extends BroadcastReceiver {
    static final String CHANNEL = "course_notice";
    private static final String ACTION = "com.dsh.deskclock.COURSE_NOTICE";
    private static final String QUEUE = "queue";
    private static final int REQUEST = 7001;

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("course_reminders", Context.MODE_PRIVATE);
    }

    private static PendingIntent pending(Context context) {
        return PendingIntent.getBroadcast(context, REQUEST,
                new Intent(context, CourseReminders.class).setAction(ACTION), PendingIntent.FLAG_IMMUTABLE);
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            context.getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "课前提醒", NotificationManager.IMPORTANCE_DEFAULT));
        }
    }

    static boolean canNotify(Context context) {
        if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) { return false; }
        if (Build.VERSION.SDK_INT >= 26) {
            createChannel(context);
            return manager.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        return true;
    }

    static synchronized String replace(Context context, String raw) {
        if (raw == null || raw.length() > 1000000) { return "failed"; }
        try {
            JSONArray entries = new JSONArray(raw);
            if (entries.length() > 3200) { return "failed"; }
            long previous = 0;
            for (int i = 0; i < entries.length(); i++) {
                JSONObject item = entries.getJSONObject(i);
                long at = item.getLong("at");
                long start = item.getLong("start");
                String text = item.getString("text");
                if (at < previous || at <= 0 || start < at || text.isEmpty() || text.length() > 180) {
                    return "failed";
                }
                previous = at;
            }
            SharedPreferences prefs = store(context);
            if (!raw.equals(prefs.getString(QUEUE, "")) &&
                    !prefs.edit().putString(QUEUE, raw).commit()) {
                return "failed";
            }
            armNext(context, entries);
            return entries.length() > 0 && !canNotify(context) ? "notifications" : "";
        } catch (Exception error) {
            return "failed";
        }
    }

    private static void armNext(Context context, JSONArray entries) throws Exception {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent action = pending(context);
        if (entries.length() == 0 || !canNotify(context)) {
            alarms.cancel(action);
            return;
        }
        long at = Math.max(System.currentTimeMillis() + 100, entries.getJSONObject(0).getLong("at"));
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, action);
                return;
            } catch (SecurityException ignored) { }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, action);
    }

    static synchronized void restore(Context context) {
        process(context, false);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION.equals(intent.getAction())) {
            synchronized (CourseReminders.class) {
                process(context, true);
            }
        }
    }

    private static void process(Context context, boolean alert) {
        try {
            SharedPreferences prefs = store(context);
            JSONArray entries = new JSONArray(prefs.getString(QUEUE, "[]"));
            JSONArray future = new JSONArray();
            StringBuilder body = new StringBuilder();
            long now = System.currentTimeMillis();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject item = entries.getJSONObject(i);
                if (item.getLong("at") > now) {
                    future.put(item);
                } else if (alert && now < item.getLong("start") + 120000 && body.length() < 400) {
                    if (body.length() > 0) { body.append('\n'); }
                    body.append(item.getString("text"));
                }
            }
            if (future.length() != entries.length()) {
                prefs.edit().putString(QUEUE, future.toString()).commit();
            }
            armNext(context, future);
            if (body.length() == 0 || !canNotify(context)) { return; }
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            Notification.Builder notification = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
            notification.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle("时静课前提醒").setContentText(body.toString())
                    .setStyle(new Notification.BigTextStyle().bigText(body.toString()))
                    .setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER)
                    .setContentIntent(PendingIntent.getActivity(context, REQUEST,
                            new Intent(context, MainActivity.class).putExtra("open_courses", true),
                            PendingIntent.FLAG_IMMUTABLE));
            if (Build.VERSION.SDK_INT < 26) { notification.setDefaults(Notification.DEFAULT_ALL); }
            manager.notify("course", REQUEST, notification.build());
        } catch (Exception ignored) {
            // A removed or malformed queue must not generate a notification.
        }
    }
}
