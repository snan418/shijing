package com.dsh.deskclock;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.text.format.DateFormat;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class CourseWidget extends AppWidgetProvider {
    private static final String KEY = "schedule";
    private static final String TRANSPARENCY = "transparency";

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("course_widget", Context.MODE_PRIVATE);
    }

    static int transparency(Context context) {
        return preferences(context).getInt(TRANSPARENCY, 50);
    }

    static void setTransparency(Context context, int percent) {
        preferences(context).edit()
                .putInt(TRANSPARENCY, Math.max(0, Math.min(100, percent))).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CourseWidget.class));
        if (ids.length > 0) { render(context, manager, ids); }
    }

    static void updateData(Context context, String data) {
        if (data == null || data.length() > 20000) { return; }
        SharedPreferences prefs = preferences(context);
        if (!data.equals(prefs.getString(KEY, ""))) {
            prefs.edit().putString(KEY, data).apply();
        }
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CourseWidget.class));
        if (ids.length > 0) { render(context, manager, ids); }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, CourseWidget.class));
            if (ids.length > 0) { render(context, manager, ids); }
        }
    }

    static boolean isCourseWidget(Context context, int id) {
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { return false; }
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        android.appwidget.AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
        return info != null && new ComponentName(context, CourseWidget.class).equals(info.provider);
    }

    static boolean setWidgetTransparency(Context context, int id, int percent) {
        if (percent < 0 || percent > 100 || !isCourseWidget(context, id)) { return false; }
        preferences(context).edit().putInt(TRANSPARENCY + id, percent).apply();
        render(context, AppWidgetManager.getInstance(context), new int[]{id});
        return true;
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor editor = preferences(context).edit();
        for (int id : ids) { editor.remove(TRANSPARENCY + id); }
        editor.apply();
    }

    private static int resource(Context context, String name, String type) {
        return context.getResources().getIdentifier(name, type, context.getPackageName());
    }

    private static RemoteViews widgetViews(Context context, int percent, String title, String course, String detail) {
        RemoteViews views = new RemoteViews(context.getPackageName(), resource(context, "course_widget", "layout"));
        int alpha = Math.round(255 * (100 - percent) / 100f);
        views.setInt(resource(context, "course_widget_backdrop", "id"), "setImageAlpha", alpha);
        views.setTextViewText(resource(context, "course_widget_title", "id"), title);
        views.setTextViewText(resource(context, "course_widget_course", "id"), course);
        views.setTextViewText(resource(context, "course_widget_detail", "id"), detail);
        return views;
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids) {
        SharedPreferences prefs = preferences(context);
        String title = "时静课表";
        String course = "暂无后续课程";
        String detail = "点按查看课表";
        try {
            String raw = prefs.getString(KEY, "{}");
            JSONObject data = new JSONObject(raw);
            String name = data.optString("name");
            if (!name.isEmpty()) { title = name; }
            JSONArray rows = data.optJSONArray("rows");
            long now = System.currentTimeMillis();
            for (int i = 0; rows != null && i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (row.getLong("end") <= now) { continue; }
                long start = row.getLong("start");
                String time = DateFormat.getTimeFormat(context).format(new Date(start));
                String date = new SimpleDateFormat("M月d日 E", Locale.SIMPLIFIED_CHINESE).format(new Date(start));
                course = row.getString("name");
                detail = (start <= now ? "正在上课" : date + " " + time);
                if (!row.optString("room").isEmpty()) { detail += " · " + row.getString("room"); }
                break;
            }
        } catch (Exception ignored) { }
        Intent open = new Intent(context, MainActivity.class).putExtra("open_courses", true);
        PendingIntent click = PendingIntent.getActivity(context, 7101, open, PendingIntent.FLAG_IMMUTABLE);
        int fallback = prefs.getInt(TRANSPARENCY, 50);
        for (int id : ids) {
            int percent = prefs.getInt(TRANSPARENCY + id, fallback);
            RemoteViews views = widgetViews(context, percent, title, course, detail);
            views.setOnClickPendingIntent(resource(context, "course_widget_root", "id"), click);
            manager.updateAppWidget(id, views);
        }
    }
}
