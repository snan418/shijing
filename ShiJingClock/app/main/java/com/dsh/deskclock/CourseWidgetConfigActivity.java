package com.dsh.deskclock;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

public class CourseWidgetConfigActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID);
        Intent result = new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        setResult(RESULT_CANCELED, result);
        if (!AppWidgetManager.ACTION_APPWIDGET_CONFIGURE.equals(getIntent().getAction())
                || !CourseWidget.isCourseWidget(this, id)) {
            finish();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        fields.setPadding(padding, padding / 2, padding, padding / 2);
        TextView label = new TextView(this);
        SeekBar opacity = new SeekBar(this);
        opacity.setContentDescription("背景透明度");
        opacity.setMax(100);
        opacity.setProgress(state == null ? CourseWidget.transparency(this) : state.getInt("opacity"));
        label.setText("背景透明度 " + opacity.getProgress() + "%");
        opacity.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int value, boolean user) {
                label.setText("背景透明度 " + value + "%");
                selectedOpacity = value;
            }
            @Override public void onStartTrackingTouch(SeekBar bar) { }
            @Override public void onStopTrackingTouch(SeekBar bar) { }
        });
        selectedOpacity = opacity.getProgress();
        fields.addView(label);
        fields.addView(opacity);
        new AlertDialog.Builder(this).setTitle("时静课表小组件").setView(fields)
                .setNegativeButton("取消", (dialog, which) -> finish())
                .setPositiveButton("添加", (dialog, which) -> {
                    if (CourseWidget.setWidgetTransparency(this, id, selectedOpacity)) {
                        setResult(RESULT_OK, result);
                    }
                    finish();
                })
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private int selectedOpacity;

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putInt("opacity", selectedOpacity);
    }
}
