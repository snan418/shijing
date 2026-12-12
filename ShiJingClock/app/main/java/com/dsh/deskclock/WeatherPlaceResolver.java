package com.dsh.deskclock;

import android.content.Context;
import android.location.Address;
import android.location.Geocoder;
import android.os.Build;
import org.json.JSONObject;

import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/** Translates both Android geocoder APIs to the same district/city reply. */
final class WeatherPlaceResolver {
    interface Reply { void send(String arguments); }

    private final Context context;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile Reply reply;

    WeatherPlaceResolver(Context context, Reply reply) {
        this.context = context.getApplicationContext();
        this.reply = reply;
    }

    void close() {
        reply = null;
        executor.shutdownNow();
    }

    void resolve(int requestId, double latitude, double longitude) {
        if (!Geocoder.isPresent() || !Double.isFinite(latitude) || !Double.isFinite(longitude)
                || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            sendPlace(requestId, null);
            return;
        }
        Geocoder geocoder = new Geocoder(context, Locale.SIMPLIFIED_CHINESE);
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                geocoder.getFromLocation(latitude, longitude, 1, new Geocoder.GeocodeListener() {
                    @Override public void onGeocode(List<Address> addresses) {
                        sendPlace(requestId, addresses);
                    }

                    @Override public void onError(String message) {
                        sendPlace(requestId, null);
                    }
                });
            } catch (RuntimeException error) {
                sendPlace(requestId, null);
            }
        } else {
            try {
                executor.execute(() -> {
                    try {
                        sendPlace(requestId, geocoder.getFromLocation(latitude, longitude, 1));
                    } catch (Exception error) {
                        sendPlace(requestId, null);
                    }
                });
            } catch (RejectedExecutionException closed) {
                // The window was destroyed while the bridge call was being delivered.
            }
        }
    }

    private void sendPlace(int requestId, List<Address> addresses) {
        String district = "";
        String city = "";
        if (addresses != null && !addresses.isEmpty()) {
            Address address = addresses.get(0);
            city = firstPlace(address.getLocality(), address.getSubAdminArea(), address.getAdminArea());
            district = firstPlace(address.getSubLocality(), address.getLocality(),
                    address.getSubAdminArea(), address.getAdminArea(), address.getCountryName());
        }
        Reply callback = reply;
        if (callback != null) callback.send(requestId + "," + JSONObject.quote(district) + "," + JSONObject.quote(city));
    }

    private String firstPlace(String... names) {
        for (String name : names) {
            if (name != null && !name.trim().isEmpty()) {
                return name.trim();
            }
        }
        return "";
    }
}
