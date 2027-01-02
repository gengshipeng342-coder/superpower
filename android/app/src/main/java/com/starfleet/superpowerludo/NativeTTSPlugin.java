package com.starfleet.superpowerludo;

import android.speech.tts.TextToSpeech;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.LinkedList;
import java.util.Locale;
import java.util.Queue;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "NativeTTS")
public class NativeTTSPlugin extends Plugin {
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private final Queue<String> pending = new LinkedList<>();
    private final AtomicInteger seq = new AtomicInteger(0);

    @Override
    public void load() {
        initTTS();
    }

    private void initTTS() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(getContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int r = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                        r = tts.setLanguage(Locale.CHINESE);
                    }
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(Locale.getDefault());
                    }
                    tts.setSpeechRate(1.08f);
                    tts.setPitch(1.0f);
                    ttsReady = true;
                    synchronized (pending) {
                        while (!pending.isEmpty()) {
                            String next = pending.poll();
                            if (next != null && !next.isEmpty()) {
                                tts.speak(next, TextToSpeech.QUEUE_ADD, null, "sl_" + seq.incrementAndGet());
                            }
                        }
                    }
                }
            });
        } catch (Exception ignored) {
            ttsReady = false;
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String raw = call.getString("text", "");
        boolean interrupt = Boolean.TRUE.equals(call.getBoolean("interrupt", false));
        String clean = raw == null ? "" : raw.trim();
        if (clean.isEmpty()) {
            call.resolve();
            return;
        }
        if (tts == null) initTTS();
        if (!ttsReady || tts == null) {
            synchronized (pending) {
                if (interrupt) pending.clear();
                while (pending.size() >= 3) pending.poll();
                pending.offer(clean);
            }
            call.resolve();
            return;
        }
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                if (tts != null) {
                    int mode = interrupt ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    tts.speak(clean, mode, null, "sl_" + seq.incrementAndGet());
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (pending) {
            pending.clear();
        }
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                if (tts != null) tts.stop();
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }
}
