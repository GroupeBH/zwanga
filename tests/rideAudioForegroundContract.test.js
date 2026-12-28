const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Android kills the whole application when a service started with startForegroundService() stops without
// calling startForeground() (ForegroundServiceDidNotStartInTimeException). The production Java of the ride
// alert sound service is compiled against small Android doubles and its calls to the system are recorded.
const ANDROID = `import java.util.*;
class Uri {}
class IBinder {}
class Looper { static Looper getMainLooper() { return new Looper(); } }
class Handler {
  Handler(Looper looper) {}
  boolean post(Runnable r) { return true; } boolean postDelayed(Runnable r, long ms) { return true; }
  void removeCallbacksAndMessages(Object token) {}
}
class Build { static class VERSION { static int SDK_INT = 34; } }
class ServiceInfo { static final int FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK = 2; }
class Bundle {
  final Map<String, Object> values = new HashMap<>();
  Bundle() {} Bundle(Bundle other) { if (other != null) values.putAll(other.values); }
  Bundle getBundle(String key) { return (Bundle)values.get(key); }
  String getString(String key) { return (String)values.get(key); }
  String getString(String key, String fallback) { Object value = values.get(key); return value == null ? fallback : (String)value; }
  boolean containsKey(String key) { return values.containsKey(key); }
  void putString(String key, String value) { values.put(key, value); }
  void putBundle(String key, Bundle value) { values.put(key, value); }
  void putBoolean(String key, boolean value) { values.put(key, value); }
}
class AudioManager {
  static final int MODE_NORMAL = 0, RINGER_MODE_NORMAL = 2, STREAM_NOTIFICATION = 5;
  int getMode() { return MODE_NORMAL; } int getRingerMode() { return RINGER_MODE_NORMAL; } int getStreamVolume(int stream) { return 5; }
}
class NotificationChannelGroup { boolean isBlocked() { return false; } }
class NotificationChannel {
  final String id; final int importance; Uri sound = new Uri();
  NotificationChannel(String id, CharSequence name, int importance) { this.id = id; this.importance = importance; }
  void setSound(Uri uri, Object attributes) { sound = uri; } void enableVibration(boolean on) {} void setShowBadge(boolean on) {}
  int getImportance() { return importance; } Uri getSound() { return sound; } String getGroup() { return null; }
}
class Notification {
  static final int FLAG_INSISTENT = 4, FOREGROUND_SERVICE_IMMEDIATE = 1, FOREGROUND_SERVICE_DEFERRED = 2;
  Bundle extras = new Bundle(); int flags; String channel = "ring";
  String getChannelId() { return channel; }
  static class Builder {
    final Notification value = new Notification();
    Builder(Context context, String channel) { value.channel = channel; }
    static Builder recoverBuilder(Context context, Notification live) { Builder b = new Builder(context, live.channel); b.value.extras = new Bundle(live.extras); return b; }
    Builder setChannelId(String channel) { value.channel = channel; return this; }
    Builder setOnlyAlertOnce(boolean on) { return this; } Builder setOngoing(boolean on) { return this; }
    Builder setForegroundServiceBehavior(int behavior) { return this; } Builder setSmallIcon(int icon) { return this; }
    Builder setContentTitle(CharSequence title) { return this; } Builder setLocalOnly(boolean on) { return this; }
    Notification build() { return value; }
  }
}
class NotificationManager {
  static final int IMPORTANCE_HIGH = 4, IMPORTANCE_MIN = 1, INTERRUPTION_FILTER_ALL = 1;
  final Map<String, NotificationChannel> channels = new HashMap<>();
  boolean areNotificationsEnabled() { return true; } int getCurrentInterruptionFilter() { return INTERRUPTION_FILTER_ALL; }
  int ringReads;
  NotificationChannel getNotificationChannel(String id) { if ("ring".equals(id)) ringReads++; return channels.get(id); }
  NotificationChannelGroup getNotificationChannelGroup(String id) { return null; }
  void createNotificationChannel(NotificationChannel channel) { channels.put(channel.id, channel); } void cancel(int id) {}
}
class Resources { int getIdentifier(String name, String type, String owner) { return 7; } }
class Intent {
  final Map<String, String> extras = new HashMap<>();
  Intent() {} Intent(Context context, Class<?> target) {}
  Intent putExtra(String key, String value) { extras.put(key, value); return this; } String getStringExtra(String key) { return extras.get(key); }
}
class Context {
  static final String AUDIO_SERVICE = "audio", NOTIFICATION_SERVICE = "notification";
  static NotificationManager manager = new NotificationManager(); static final AudioManager audio = new AudioManager();
  Object getSystemService(String key) { return AUDIO_SERVICE.equals(key) ? audio : manager; }
  Resources getResources() { return new Resources(); } String getPackageName() { return "com.zwanga"; }
  Object startForegroundService(Intent intent) { return null; }
}
class Service extends Context {
  static final int START_NOT_STICKY = 2, STOP_FOREGROUND_REMOVE = 1, STOP_FOREGROUND_DETACH = 2;
  static final List<String> calls = new ArrayList<>(); static boolean refuseForeground;
  void startForeground(int id, Notification n, int type) {
    if (refuseForeground) throw new IllegalStateException("denied"); calls.add("startForeground:" + n.channel);
  }
  void startForeground(int id, Notification n) { startForeground(id, n, 0); }
  void stopForeground(int mode) { calls.add("stopForeground:" + mode); } void stopSelf() { calls.add("stopSelf"); }
  boolean stopSelfResult(int startId) { calls.add("stopSelfResult"); return true; }
  public IBinder onBind(Intent intent) { return null; } public int onStartCommand(Intent intent, int flags, int startId) { return 0; }
  public void onDestroy() {} public void onTaskRemoved(Intent intent) {}
}
class NativeRideDelivery {
  static boolean foreground, owner = true;
  static boolean foreground() { return foreground; } static boolean owns(Context c, String user) { return owner; }
  static void audio(Context c, String user, String id, String stage, String reason) { Service.calls.add("observed:" + reason); }
}
class RidePresentationExpiry {
  static Notification live; static boolean unreadable;
  static Notification find(Context c, String id) { if (unreadable) throw new SecurityException("unreadable"); return live; }
  static boolean schedulePublished(Context c, String id) { return true; }
  static void releaseNow(Context c, String id, String user, String identity, boolean releaseAudio) {}
}
class RideNotificationBundle { static boolean channel(String id) { return true; } static long date(String value) { return Long.parseLong(value); } }
class RideUnlockBanner { RideUnlockBanner(Context c) {} void check(Context c, String id, String user, String identity) {} void close() {} }
class RideAlertAudioSession {
  RideAlertAudioSession(Context c, Uri sound, long duration, java.util.function.BooleanSupplier valid, Runnable ended,
      java.util.function.BiConsumer<String, String> observed) { if (broken) throw new IllegalStateException("player"); }
  static boolean broken;
  String state() { return "playing"; } void close() {}
}
public class ContractCheck {
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError(what + " " + Service.calls); }
  static Notification card(String id, long until) {
    Bundle data = new Bundle(); data.putString("notificationId", id); data.putString("ringUntil", String.valueOf(until)); data.putString("driverId", "driver");
    Bundle payload = new Bundle(); payload.putBundle("data", data); payload.putBundle("android", new Bundle());
    Notification n = new Notification(); n.extras.putBundle("notifee.notification", payload); return n;
  }
  static Intent start(String id, long until) { return new Intent().putExtra("card", "card").putExtra("identity", id + "|" + until); }
  static void reset() {
    Service.calls.clear(); Service.refuseForeground = false; NativeRideDelivery.foreground = false; NativeRideDelivery.owner = true; RideAlertAudioSession.broken = false;
    RidePresentationExpiry.unreadable = false; RidePresentationExpiry.live = null;
    Context.manager = new NotificationManager(); Context.manager.createNotificationChannel(new NotificationChannel("ring", "ring", 4));
  }
  static final List<String> ACKNOWLEDGED = Arrays.asList("startForeground:ride-audio-idle-v1", "stopForeground:1", "stopSelfResult");
  public static void main(String[] args) {
    long soon = System.currentTimeMillis() + 30000;
    // 1. The card was removed between startForegroundService() and the delivery of the start.
    reset(); new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "card removed");
    // 2. The driver opened the application meanwhile.
    reset(); RidePresentationExpiry.live = card("event", soon); NativeRideDelivery.foreground = true;
    new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "application opened");
    // 3. The deadline passed, the card belongs to another event, or the account changed.
    reset(); RidePresentationExpiry.live = card("event", System.currentTimeMillis() - 1);
    new RideAlertAudioService().onStartCommand(start("event", System.currentTimeMillis() - 1), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "deadline passed");
    reset(); RidePresentationExpiry.live = card("other", soon); new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "another event");
    reset(); RidePresentationExpiry.live = card("event", soon); NativeRideDelivery.owner = false;
    new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "account changed");
    // 4. The notification list cannot be read: no exception escapes onStartCommand.
    reset(); RidePresentationExpiry.unreadable = true; new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "unreadable card");
    reset(); RidePresentationExpiry.live = card("event", soon);
    Context.manager.channels.get("ring").setSound(null, null);
    new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(ACKNOWLEDGED), "ring channel muted before delivery");
    // 5. A valid alert enters the foreground with its own card, never with the placeholder.
    reset(); RidePresentationExpiry.live = card("event", soon); RideAlertAudioService playing = new RideAlertAudioService();
    playing.onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.equals(Arrays.asList("startForeground:ride-audio-visible-v1")), "valid alert");
    check(Context.manager.ringReads == 1, "ring channel reads at startup: " + Context.manager.ringReads);
    // 6. While it plays, an obsolete start neither stops the session nor posts a placeholder.
    RidePresentationExpiry.live = null; playing.onStartCommand(start("gone", soon), 0, 2);
    check(Service.calls.equals(Arrays.asList("startForeground:ride-audio-visible-v1")), "obsolete start during a session");
    // 7. The player cannot be prepared after entering the foreground: stop without a second foreground call.
    reset(); RidePresentationExpiry.live = card("event", soon); RideAlertAudioSession.broken = true;
    RideAlertAudioService failing = new RideAlertAudioService();
    failing.onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.get(0).equals("startForeground:ride-audio-visible-v1") && Service.calls.contains("stopSelf") &&
      !Service.calls.contains("startForeground:ride-audio-idle-v1"), "player failure after foreground");
    // 8. The system refuses the foreground start of the card: the placeholder is still attempted, nothing is thrown.
    reset(); RidePresentationExpiry.live = card("event", soon); Service.refuseForeground = true;
    new RideAlertAudioService().onStartCommand(start("event", soon), 0, 1);
    check(Service.calls.contains("stopForeground:1") && Service.calls.contains("stopSelf"), "refused foreground start");
    // 9. A restart without intent was not requested through startForegroundService().
    reset(); new RideAlertAudioService().onStartCommand(null, 0, 1);
    check(Service.calls.equals(Arrays.asList("stopSelfResult")), "null intent");
  }
}`;

test('the ride alert sound service always enters the foreground once before stopping an obsolete start', t => {
  if (spawnSync('javac', ['-version']).status !== 0) return t.skip('JDK required');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zwanga-audio-foreground-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const service = fs.readFileSync('native/android/notifications/RideAlertAudioService.java', 'utf8')
    .replace(/^package .*;\r?\n/m, '').replace(/^import android\..*;\r?\n/gm, '');
  fs.mkdirSync(path.join(directory, 'android', 'util'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'android', 'util', 'Log.java'), 'package android.util; public class Log { public static int w(String tag, String text) { return 0; } }');
  fs.writeFileSync(path.join(directory, 'android', 'R.java'), 'package android; public class R { public static class drawable { public static final int ic_dialog_info = 1; } }');
  fs.writeFileSync(path.join(directory, 'RideAlertAudioService.java'), service);
  fs.writeFileSync(path.join(directory, 'ContractCheck.java'), ANDROID);
  const files = ['ContractCheck.java', 'RideAlertAudioService.java', path.join('android', 'util', 'Log.java'), path.join('android', 'R.java')];
  const compile = spawnSync('javac', ['-encoding', 'UTF-8', '-d', path.join(directory, 'out'), ...files], { cwd: directory, encoding: 'utf8', timeout: 60000 });
  assert.equal(compile.status, 0, compile.stderr);
  const run = spawnSync('java', ['-cp', path.join(directory, 'out'), 'ContractCheck'], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
});

test('both checked-in copies of the service carry the foreground acknowledgement', () => {
  const source = fs.readFileSync('native/android/notifications/RideAlertAudioService.java', 'utf8');
  assert.equal(fs.readFileSync('android/app/src/main/java/com/zwanga/notifications/RideAlertAudioService.java', 'utf8'), source);
  const start = source.slice(source.indexOf('public int onStartCommand'), source.indexOf('private void acknowledgeForegroundStart'));
  assert.match(start, /if \(!foreground\) \{ acknowledgeForegroundStart\(\); stopSelfResult\(startId\); \}/);
  assert.match(start, /if \(!foreground\) acknowledgeForegroundStart\(\);\s+finishAlert\(\);/);
  const acknowledge = source.slice(source.indexOf('private void acknowledgeForegroundStart'), source.indexOf('private boolean valid()'));
  assert.ok(acknowledge.indexOf('startForeground(') < acknowledge.indexOf('stopForeground(STOP_FOREGROUND_REMOVE)'));
  assert.match(acknowledge, /IMPORTANCE_MIN/, 'the placeholder never rings nor pops up');
  assert.match(acknowledge, /setSound\(null, null\)/);
});
