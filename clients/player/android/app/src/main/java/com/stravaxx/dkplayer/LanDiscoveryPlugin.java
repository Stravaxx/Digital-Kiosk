package com.stravaxx.dkplayer;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.InetAddress;
import java.util.HashMap;
import java.util.Map;

@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    private static final String SERVICE_TYPE = "_digital-kiosk._tcp.";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<String, JSObject> services = new HashMap<>();
    private NsdManager manager;
    private NsdManager.DiscoveryListener listener;
    private PluginCall pendingCall;
    private boolean scanning;

    @PluginMethod
    public void discover(PluginCall call) {
        if (scanning) {
            call.reject("A LAN discovery scan is already running.");
            return;
        }
        manager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        if (manager == null) {
            call.resolve(emptyResult());
            return;
        }
        pendingCall = call;
        services.clear();
        scanning = true;
        listener = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String serviceType) {}

            @Override
            public void onServiceFound(NsdServiceInfo service) {
                if (!SERVICE_TYPE.equals(service.getServiceType())) return;
                manager.resolveService(service, new NsdManager.ResolveListener() {
                    @Override
                    public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {}

                    @Override
                    public void onServiceResolved(NsdServiceInfo serviceInfo) {
                        addService(serviceInfo);
                    }
                });
            }

            @Override
            public void onServiceLost(NsdServiceInfo service) {
                String instanceId = attribute(service.getAttributes(), "id");
                if (instanceId != null) services.remove(instanceId);
            }

            @Override
            public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                finishScan();
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                finishScan();
            }
        };
        try {
            manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener);
            handler.postDelayed(this::finishScan, 3500);
        } catch (RuntimeException error) {
            finishScan();
        }
    }

    private void addService(NsdServiceInfo service) {
        Map<String, byte[]> attributes = service.getAttributes();
        String instanceId = attribute(attributes, "id");
        String protocol = attribute(attributes, "protocol");
        String scheme = attribute(attributes, "scheme");
        String secureOrigin = attribute(attributes, "secureOrigin");
        if (instanceId == null || !instanceId.matches(
                "(?i)[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
            ) || !"digital-kiosk-central-v1".equals(protocol)
            || !"http".equals(scheme)) return;
        InetAddress address = service.getHost();
        if (address == null || service.getPort() < 1) return;
        String host = address.getHostName();
        if (host == null || host.isEmpty()) host = address.getHostAddress();
        if (host.contains(":") && !host.startsWith("[")) host = "[" + host + "]";
        JSObject discovered = new JSObject();
        discovered.put("instanceId", instanceId);
        discovered.put("url", scheme + "://" + host + ":" + service.getPort());
        if (secureOrigin != null) discovered.put("secureOrigin", secureOrigin);
        services.put(instanceId, discovered);
    }

    private String attribute(Map<String, byte[]> attributes, String key) {
        byte[] value = attributes.get(key);
        return value == null ? null : new String(value, java.nio.charset.StandardCharsets.UTF_8);
    }

    private JSObject emptyResult() {
        JSObject result = new JSObject();
        result.put("services", new JSArray());
        return result;
    }

    private void finishScan() {
        if (!scanning) return;
        scanning = false;
        handler.removeCallbacksAndMessages(null);
        if (manager != null && listener != null) {
            try {
                manager.stopServiceDiscovery(listener);
            } catch (RuntimeException ignored) {}
        }
        JSObject result = new JSObject();
        result.put("services", new JSArray(services.values()));
        if (pendingCall != null) pendingCall.resolve(result);
        pendingCall = null;
        listener = null;
    }
}
