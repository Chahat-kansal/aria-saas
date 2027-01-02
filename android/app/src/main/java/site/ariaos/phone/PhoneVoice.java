package site.ariaos.phone;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.ArrayList;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * ARIA-PHONE-8: the phone's own voice and ears, because a web page inside an app has neither. Listening happens only while the page shows that
 * it is listening: one sentence, then the microphone is off. Nothing is recorded or kept here.
 */
final class PhoneVoice {
  private final Activity a;
  private final Consumer<String> part;
  private TextToSpeech tts;
  private boolean ready = false, broken = false;
  private Runnable first;
  private Consumer<Boolean> spoken;
  private SpeechRecognizer ears;
  private Consumer<String> heard;
  private String soFar = "";
  private int n = 0;

  PhoneVoice(Activity a, Consumer<String> part) { this.a = a; this.part = part; }
  boolean canHear() { return SpeechRecognizer.isRecognitionAvailable(a); }

  /** The voice is fetched the first time she speaks, so a phone that never talks to her pays nothing for it. */
  void speak(String text, float rate, Consumer<Boolean> done) {
    hush();
    if (text.isEmpty() || broken) { done.accept(false); return; }
    spoken = done;
    Runnable go = () -> {
      tts.setSpeechRate(Math.max(.5f, Math.min(2f, rate)));
      if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "aria" + (++n)) != TextToSpeech.SUCCESS) finish(false);
    };
    if (ready) { go.run(); return; }
    first = go;
    if (tts == null) tts = new TextToSpeech(a, st -> a.runOnUiThread(() -> {
      if (st != TextToSpeech.SUCCESS) { broken = true; finish(false); return; }
      if (tts.setLanguage(new Locale("en", "AU")) < 0) tts.setLanguage(Locale.ENGLISH);
      tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
        @Override public void onStart(String id) { }
        @Override public void onDone(String id) { a.runOnUiThread(() -> { if (id.equals("aria" + n)) finish(true); }); }
        @Override @SuppressWarnings("deprecation") public void onError(String id) { a.runOnUiThread(() -> { if (id.equals("aria" + n)) finish(false); }); }
      });
      ready = true;
      if (first != null) { first.run(); first = null; }
    }));
  }
  private void finish(boolean ok) { Consumer<Boolean> s = spoken; spoken = null; if (s != null) s.accept(ok); }
  void hush() { first = null; n++; if (ready) tts.stop(); finish(true); }

  void hear(Consumer<String> done) {
    settle(null);
    heard = done; soFar = "";
    if (ears == null) {
      ears = SpeechRecognizer.createSpeechRecognizer(a);
      ears.setRecognitionListener(new RecognitionListener() {
        private String best(Bundle b) { ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0); }
        @Override public void onPartialResults(Bundle b) { String t = best(b); if (!t.isEmpty() && heard != null) { soFar = t; part.accept(t); } }
        @Override public void onResults(Bundle b) { String t = best(b); settle(t.isEmpty() ? soFar : t); }
        @Override public void onError(int e) { settle(soFar); }
        @Override public void onReadyForSpeech(Bundle b) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float v) { }
        @Override public void onBufferReceived(byte[] b) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int t, Bundle b) { }
      });
    }
    ears.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-AU").putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1));
  }
  private void settle(String t) { Consumer<String> h = heard; heard = null; if (h != null) h.accept(t == null || t.trim().isEmpty() ? null : t.trim()); }
  /** What was heard so far is the answer. */
  void hearStop() { if (heard == null) return; if (ears != null) ears.cancel(); settle(soFar); }
  void end() { hush(); hearStop(); if (ears != null) ears.destroy(); if (tts != null) tts.shutdown(); }
}
