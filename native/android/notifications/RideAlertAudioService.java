package com.zwanga.notifications;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import java.lang.ref.WeakReference;

/** One opt-in-notification sound session. No boot restart, network, calls or volume override. */
public final class RideAlertAudioService extends Service {
  static final String CHANNEL = "ride-audio-visible-v1";
  private static final String IDLE_CHANNEL = "ride-audio-idle-v1";
  private static final int IDLE_NOTIFICATION = 0x5a1d1e;
  private static WeakReference<RideAlertAudioService> active = new WeakReference<>(null);
  private final Handler main = new Handler(Looper.getMainLooper());
  private RideAlertAudioSession player;
  private RideUnlockBanner banner;
  private String id, user, identity, channel;
  private long deadline;
  private boolean foreground, entryReleased, discardCard;
  private volatile boolean closing;
  private int generation;
  private final Runnable tick = new Runnable() { public void run() {
    // The audio looper already checks ownership, device policy and the posted
    // card every 500 ms. Do not repeat those Binder calls on the UI looper.
    // The worker alone interprets player state and owns bounded audio retries.
    if (closing || System.currentTimeMillis() >= deadline || player == null) { finishAlert(); return; }
    if (!entryReleased && NativeRideDelivery.foreground()) {
      entryReleased = true; releaseBanner(false);
    }
    if (!entryReleased && banner != null) banner.check(RideAlertAudioService.this, id, user, identity);
    main.postDelayed(this, 500);
  }};
  static Bundle data(Notification n) {
    Bundle card = n == null || n.extras == null ? null : n.extras.getBundle("notifee.notification");
    return card == null ? null : card.getBundle("data");
  }
  static String identity(Bundle data) {
    return data.getString("notificationId", "") + "|" + data.getString("nativeSoundUntil", data.getString("ringUntil", ""));
  }
  static String originalChannel(Notification n) {
    Bundle data = data(n);
    return data == null ? n.getChannelId() : data.getString("rideAudioChannel", n.getChannelId());
  }
  static long deadline(Bundle data, long now) {
    long end = RideNotificationBundle.date(data.getString("nativeSoundUntil", data.getString("ringUntil")));
    end = Math.min(end, now + 60000);
    for (String key : new String[]{"expiresAt", "alertExpiresAt"}) {
      if (data.containsKey(key)) end = Math.min(end, RideNotificationBundle.date(data.getString(key)));
    }
    return end;
  }
  static boolean allowed(Context c, String channel) {
    return allowedSound(c, channel) != null;
  }
  // Reuse the URI checked for this start. A second Binder read could find
  // a deleted channel. The player keeps checking policy throughout playback.
  private static Uri allowedSound(Context c, String channel) {
    try {
      AudioManager audio = (AudioManager)c.getSystemService(AUDIO_SERVICE);
      NotificationManager manager = (NotificationManager)c.getSystemService(NOTIFICATION_SERVICE);
      if (audio == null || manager == null || !manager.areNotificationsEnabled() ||
          audio.getMode() != AudioManager.MODE_NORMAL || audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL ||
          audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) == 0 ||
          manager.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL ||
          !RideNotificationBundle.channel(channel)) return null;
      NotificationChannel settings = manager.getNotificationChannel(channel);
      if (settings == null || settings.getImportance() < 3 || settings.getSound() == null) return null;
      NotificationChannel visible = manager.getNotificationChannel(CHANNEL);
      if (visible != null && (visible.getImportance() < 4 || visible.getSound() != null)) return null;
      if (Build.VERSION.SDK_INT >= 28 && visible != null && visible.getGroup() != null) {
        NotificationChannelGroup presentationGroup = manager.getNotificationChannelGroup(visible.getGroup());
        if (presentationGroup != null && presentationGroup.isBlocked()) return null;
      }
      NotificationChannelGroup group = Build.VERSION.SDK_INT >= 28 && settings.getGroup() != null ?
        manager.getNotificationChannelGroup(settings.getGroup()) : null;
      return group == null || !group.isBlocked() ? settings.getSound() : null;
    } catch (Exception ignored) { return null; }
  }
  static boolean startPublished(Context c, String id) {
    Bundle report = null;
    try {
      if (Build.VERSION.SDK_INT < 26 || id == null || NativeRideDelivery.foreground()) return false;
      Notification live = RidePresentationExpiry.find(c, id); Bundle data = data(live);
      report = data;
      if (data == null || !NativeRideDelivery.owns(c, data.getString("driverId")) ||
          deadline(data, System.currentTimeMillis()) <= System.currentTimeMillis()) return false;
      if (!allowed(c, originalChannel(live))) { audioObservation(c, data, "audio_suppressed", "DEVICE_POLICY"); return false; }
      c.startForegroundService(new Intent(c, RideAlertAudioService.class).putExtra("card", id).putExtra("identity", identity(data)));
      return true;
    } catch (Exception error) {
      audioObservation(c, report, "audio_suppressed", "BACKGROUND_START_DENIED");
      // Includes ForegroundServiceStartNotAllowedException. Preserve the original OS card/sound.
      android.util.Log.w("ZwangaRideAudio", "BACKGROUND_START_UNAVAILABLE"); return false;
    }
  }
  private static void audioObservation(Context c, Bundle data, String stage, String reason) {
    if (data != null) NativeRideDelivery.audio(c, data.getString("driverId"), data.getString("notificationId"), stage, reason);
  }
  /** Invoked on the main thread only, immediately before the foreground player takes over. */
  static void handoff() {
    RideAlertAudioService current = active.get();
    if (current != null) {
      current.discardCard = current.id != null && current.id.startsWith("ride-handoff-");
      current.finishAlert();
    }
  }
  static boolean preparingForeground(String card) {
    RideAlertAudioService current = active.get();
    return current != null && card != null && card.equals(current.id) && NativeRideDelivery.foreground() && current.valid();
  }
  static void stopPublished(String card) {
    RideAlertAudioService current = active.get();
    if (current != null && card != null && card.equals(current.id)) {
      current.discardCard = true; current.finishAlert();
    }
  }
  static void clearAccount(Context context, String owner) {
    new Handler(Looper.getMainLooper()).post(() -> {
      RideAlertAudioService current = active.get();
      if (current != null && owner != null && owner.equals(current.user)) {
        String card = current.id; current.discardCard = true; current.finishAlert();
        NotificationManager manager = (NotificationManager)context.getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(card.hashCode());
      }
    });
  }
  public static String playbackState() {
    RideAlertAudioService current = active.get(); return current == null || current.player == null ? "stopped" : current.player.state();
  }
  @Override public IBinder onBind(Intent intent) { return null; }
  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent == null) { stopSelfResult(startId); return START_NOT_STICKY; }
    String nextId = intent.getStringExtra("card");
    Notification found = null; Bundle read = null; Uri sound = null;
    try {
      found = nextId == null ? null : RidePresentationExpiry.find(this, nextId);
      read = data(found);
      if (read != null && identity(read).equals(intent.getStringExtra("identity")) &&
        NativeRideDelivery.owns(this, read.getString("driverId")) && !NativeRideDelivery.foreground() &&
        deadline(read, System.currentTimeMillis()) > System.currentTimeMillis()) {
        sound = allowedSound(this, originalChannel(found));
      }
    } catch (Exception ignored) { /* An unreadable card is an obsolete alert. */ }
    final Notification live = found; final Bundle data = read;
    if (sound == null) {
      // The alert became obsolete between startForegroundService() and this delivery
      // (card removed, application opened, deadline passed, sound no longer allowed).
      if (!foreground) { acknowledgeForegroundStart(); stopSelfResult(startId); }
      return START_NOT_STICKY;
    }
    if (nextId.equals(id) && identity(data).equals(identity)) return START_NOT_STICKY;
    // Switch one session, never overlap multiple passengers' alerts.
    cleanup(); closing = false; entryReleased = false; discardCard = false;
    final int attempt = ++generation;
    id = nextId; identity = identity(data); user = data.getString("driverId"); channel = originalChannel(live);
    deadline = deadline(data, System.currentTimeMillis());
    try {
      NotificationManager manager = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
      NotificationChannel visible = new NotificationChannel(CHANNEL, "Alerte de trajet en cours", NotificationManager.IMPORTANCE_HIGH);
      visible.setSound(null, null); visible.enableVibration(false); manager.createNotificationChannel(visible);
      // Same visible card and actions. Moving to a silent rendering channel stops
      // SystemUI's sound before our independent player starts; original settings still govern audio.
      Notification.Builder builder = Notification.Builder.recoverBuilder(this, live).setChannelId(CHANNEL)
        .setOnlyAlertOnce(true).setOngoing(true);
      if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
      Notification card = builder.build(); card.extras = new Bundle(card.extras);
      Bundle payload = new Bundle(card.extras.getBundle("notifee.notification"));
      Bundle metadata = new Bundle(data); metadata.putString("rideAudioChannel", channel); payload.putBundle("data", metadata);
      Bundle options = new Bundle(payload.getBundle("android")); options.putString("channelId", CHANNEL); options.putBoolean("loopSound", false);
      options.putBoolean("ongoing", true);
      payload.putBundle("android", options); card.extras.putBundle("notifee.notification", payload);
      card.flags &= ~Notification.FLAG_INSISTENT;
      if (Build.VERSION.SDK_INT >= 29) startForeground(id.hashCode(), card, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
      else startForeground(id.hashCode(), card);
      foreground = true; active = new WeakReference<>(this);
      banner = new RideUnlockBanner(this);
      main.postDelayed(() -> { if (valid()) RidePresentationExpiry.schedulePublished(this, id); }, 150);
      player = new RideAlertAudioSession(this, sound,
        Math.max(0, deadline - System.currentTimeMillis()), this::valid,
        () -> main.post(() -> { if (generation == attempt) finishAlert(); }),
        (stage, reason) -> audioObservation(this, data, stage, reason));
      main.post(tick); main.postDelayed(this::finishAlert, Math.max(0, deadline - System.currentTimeMillis()));
    } catch (Exception error) {
      audioObservation(this, data, "audio_failed", "PLAYER_ERROR"); android.util.Log.w("ZwangaRideAudio", "BACKGROUND_PLAYER_UNAVAILABLE");
      if (!foreground) acknowledgeForegroundStart();
      finishAlert();
    }
    return START_NOT_STICKY;
  }
  /**
   * Context.startForegroundService() obliges the service to call startForeground() once, even when it has
   * nothing left to play. Stopping without doing so makes Android kill the whole application
   * (ForegroundServiceDidNotStartInTimeException). The placeholder is silent and removed in the same turn.
   */
  private void acknowledgeForegroundStart() {
    try {
      NotificationManager manager = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
      NotificationChannel quiet = new NotificationChannel(IDLE_CHANNEL, "Alerte de trajet (préparation)", NotificationManager.IMPORTANCE_MIN);
      quiet.setSound(null, null); quiet.enableVibration(false); quiet.setShowBadge(false);
      manager.createNotificationChannel(quiet);
      int icon = getResources().getIdentifier("notification_icon", "drawable", getPackageName());
      Notification.Builder builder = new Notification.Builder(this, IDLE_CHANNEL)
        .setSmallIcon(icon == 0 ? android.R.drawable.ic_dialog_info : icon).setContentTitle("Zwanga")
        .setOnlyAlertOnce(true).setLocalOnly(true);
      if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_DEFERRED);
      if (Build.VERSION.SDK_INT >= 29) startForeground(IDLE_NOTIFICATION, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
      else startForeground(IDLE_NOTIFICATION, builder.build());
    } catch (Exception error) { android.util.Log.w("ZwangaRideAudio", "FOREGROUND_ACKNOWLEDGEMENT_UNAVAILABLE"); }
    try { stopForeground(STOP_FOREGROUND_REMOVE); } catch (Exception ignored) { }
  }
  private boolean valid() {
    try {
      if (closing || System.currentTimeMillis() >= deadline || !NativeRideDelivery.owns(this, user) || !allowed(this, channel)) return false;
      Bundle current = data(RidePresentationExpiry.find(this, id));
      return current != null && user.equals(current.getString("driverId")) && identity.equals(identity(current));
    } catch (Exception ignored) { return false; }
  }
  private void releaseBanner(boolean releaseAudio) {
    if (id != null) RidePresentationExpiry.releaseNow(this, id, user, identity, releaseAudio);
  }
  private void cleanup() {
    ++generation;
    main.removeCallbacksAndMessages(null);
    if (player != null) player.close(); player = null;
    if (banner != null) banner.close(); banner = null;
    if (foreground) { stopForeground(discardCard ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH); foreground = false; }
    if (!discardCard) releaseBanner(true);
    // onDestroy runs after JS can have removed the card. Never republish it there.
    id = null; user = null; identity = null; channel = null;
    if (active.get() == this) active.clear();
  }
  private void finishAlert() { if (closing) return; closing = true; cleanup(); stopSelf(); }
  @Override public void onDestroy() { closing = true; cleanup(); super.onDestroy(); }
  @Override public void onTaskRemoved(Intent rootIntent) { finishAlert(); }
}
