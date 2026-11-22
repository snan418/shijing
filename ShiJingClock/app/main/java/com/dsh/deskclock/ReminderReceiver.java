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
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import org.json.JSONObject;

public class ReminderReceiver extends BroadcastReceiver {
    private static final String FIRE = "com.dsh.deskclock.FIRE";
    private static final String DISMISS = "com.dsh.deskclock.DISMISS";
    private static final String NOTIFY = "schedule_notice";
    private static final String ALARM = "schedule_alarm";

    static String check(Context context, String mode) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if ((Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                || !manager.areNotificationsEnabled()) {
            return "notifications";
        }
        if (Build.VERSION.SDK_INT >= 26) {
            createChannels(manager);
            NotificationChannel channel = manager.getNotificationChannel(
                    "alarm".equals(mode) ? ALARM : NOTIFY);
            if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE
                    || ("alarm".equals(mode) && channel.getSound() == null)) {
                return "channel";
            }
        }
        if ("alarm".equals(mode) && Build.VERSION.SDK_INT >= 31
                && !context.getSystemService(AlarmManager.class).canScheduleExactAlarms()) {
            return "exact";
        }
        return "";
    }

    static String update(Context context, String id, String title, long due, String mode) {
        if (!id.matches("[A-Za-z0-9_-]{1,64}")) {
            return "invalid";
        }
        try {
            if ("none".equals(mode)) {
                cancel(context, id);
                return "";
            }
            if (due <= System.currentTimeMillis() || title.isEmpty()
                    || !("notification".equals(mode) || "alarm".equals(mode))) {
                return "invalid";
            }
            String error = check(context, mode);
            if (!error.isEmpty()) {
                return error;
            }
            JSONObject entry = new JSONObject().put("title", title).put("due", due).put("mode", mode);
            if (!store(context).edit().putString(id, entry.toString()).commit()) {
                return "failed";
            }
            try {
                schedule(context, id, due, mode);
            } catch (RuntimeException errorScheduling) {
                store(context).edit().remove(id).commit();
                return "failed";
            }
            context.getSystemService(NotificationManager.class).cancel(id, 1);
            return "";
        } catch (Exception failure) {
            return "failed";
        }
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("schedule_reminders", Context.MODE_PRIVATE);
    }

    private static PendingIntent broadcast(Context context, String action, String id) {
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(action)
                .setData(Uri.fromParts("shijing-reminder", id, null));
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent open(Context context) {
        return PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
    }

    private static void schedule(Context context, String id, long due, String mode) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent pending = broadcast(context, FIRE, id);
        if ("alarm".equals(mode)) {
            manager.setAlarmClock(new AlarmManager.AlarmClockInfo(due, open(context)), pending);
        } else {
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due, pending);
        }
    }

    private static void cancel(Context context, String id) {
        store(context).edit().remove(id).commit();
        context.getSystemService(AlarmManager.class).cancel(broadcast(context, FIRE, id));
        context.getSystemService(NotificationManager.class).cancel(id, 1);
    }

    private static void createChannels(NotificationManager manager) {
        manager.createNotificationChannel(new NotificationChannel(
                NOTIFY, "日程通知", NotificationManager.IMPORTANCE_DEFAULT));
        NotificationChannel alarm = new NotificationChannel(ALARM, "日程闹钟",
                NotificationManager.IMPORTANCE_HIGH);
        alarm.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        alarm.enableVibration(true);
        manager.createNotificationChannel(alarm);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())
                || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(intent.getAction())) {
            CourseReminders.restore(context);
            for (String id : store(context).getAll().keySet()) {
                try {
                    JSONObject entry = new JSONObject(store(context).getString(id, ""));
                    long due = entry.getLong("due");
                    if (due > System.currentTimeMillis()) {
                        schedule(context, id, due, entry.getString("mode"));
                    } else {
                        store(context).edit().remove(id).apply();
                    }
                } catch (Exception ignored) {
                    // Exact alarms remain stored until Android grants scheduling access.
                }
            }
            return;
        }
        if (intent.getData() == null) {
            return;
        }
        String id = intent.getData().getSchemeSpecificPart();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (DISMISS.equals(intent.getAction())) {
            manager.cancel(id, 1);
            return;
        }
        if (!FIRE.equals(intent.getAction())) {
            return;
        }
        try {
            JSONObject entry = new JSONObject(store(context).getString(id, ""));
            if (entry.getLong("due") > System.currentTimeMillis()) {
                return;
            }
            store(context).edit().remove(id).commit();
            boolean alarm = "alarm".equals(entry.getString("mode"));
            Notification.Builder builder;
            if (Build.VERSION.SDK_INT >= 26) {
                createChannels(manager);
                builder = new Notification.Builder(context, alarm ? ALARM : NOTIFY);
            } else {
                builder = new Notification.Builder(context);
                builder.setPriority(alarm ? Notification.PRIORITY_HIGH : Notification.PRIORITY_DEFAULT);
                builder.setSound(RingtoneManager.getDefaultUri(alarm
                        ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION),
                        new AudioAttributes.Builder().setUsage(alarm
                                ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION).build());
            }
            builder.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle(alarm ? "时静闹钟" : "时静日程")
                    .setContentText(entry.getString("title"))
                    .setStyle(new Notification.BigTextStyle().bigText(entry.getString("title")))
                    .setCategory(alarm ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER)
                    .setContentIntent(open(context)).setAutoCancel(true);
            if (alarm) {
                builder.addAction(new Notification.Action.Builder(
                        null, "停止响铃", broadcast(context, DISMISS, id)).build());
                if (Build.VERSION.SDK_INT >= 26) {
                    builder.setTimeoutAfter(5 * 60 * 1000L);
                }
            }
            Notification notification = builder.build();
            if (alarm) {
                notification.flags |= Notification.FLAG_INSISTENT;
            }
            manager.notify(id, 1, notification);
        } catch (Exception ignored) {
            // A deleted or superseded reminder must not ring.
        }
    }
}
