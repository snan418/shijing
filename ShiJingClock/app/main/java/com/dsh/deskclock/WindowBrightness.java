package com.dsh.deskclock;

import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.view.Window;
import android.view.WindowManager;

/** The light sensor is registered only while this window is in the foreground. */
final class WindowBrightness {
    private final Window window;
    private final SensorManager sensors;
    private int currentBrightness = 100;
    private boolean resumed;
    private boolean autoBrightness;
    private float appliedBrightness = -1;
    private final SensorEventListener lightListener = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent event) {
            if (!autoBrightness || !resumed || event.values.length == 0) {
                return;
            }
            float lux = event.values[0];
            if (Float.isNaN(lux) || Float.isInfinite(lux) || lux < 0) {
                return;
            }

            float target = (float) Math.min(1, 0.10 + 0.90 * Math.log10(1 + lux) / 3.4);
            if (appliedBrightness < 0 || Math.abs(target - appliedBrightness) >= 0.025f) {
                applyWindowBrightness(target);
            }
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) { }
    };

    WindowBrightness(Window window, SensorManager sensors) {
        this.window = window;
        this.sensors = sensors;
    }

    void setForeground(boolean active) {
        if (resumed == active) return;
        resumed = active;
        if (active) refreshBrightness();
        else if (sensors != null) sensors.unregisterListener(lightListener);
    }

    void configure(int percent, boolean automatic) {
        int manual = Math.max(10, Math.min(100, percent));
        if (manual == currentBrightness && automatic == autoBrightness) return;
        currentBrightness = manual;
        autoBrightness = automatic;
        if (resumed) refreshBrightness();
    }

    private void applyWindowBrightness(float brightness) {
        WindowManager.LayoutParams attributes = window.getAttributes();
        attributes.screenBrightness = brightness;
        window.setAttributes(attributes);
        appliedBrightness = brightness;
    }

    private void refreshBrightness() {
        if (sensors != null) sensors.unregisterListener(lightListener);
        if (!autoBrightness) {
            applyWindowBrightness(currentBrightness / 100.0f);
            return;
        }
        applyWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        Sensor light = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_LIGHT);
        if (resumed && light != null) {
            sensors.registerListener(lightListener, light, SensorManager.SENSOR_DELAY_NORMAL);
        }
    }
}
