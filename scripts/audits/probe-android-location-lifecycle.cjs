// Run after :expo-location:compileReleaseKotlin. The service is the compiled
// Expo class. Its Android dependencies below are local recording doubles.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const classes = path.resolve('node_modules/expo-location/android/build/tmp/kotlin-classes/release');
const gradle = process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle');
const libs = path.join(gradle, 'caches/modules-2/files-2.1/org.jetbrains.kotlin/kotlin-stdlib');
const jar = fs.globSync('2.1.20/*/kotlin-stdlib-2.1.20.jar', { cwd: libs })[0];
if (!jar || !fs.existsSync(path.join(classes, 'expo/modules/location/services/LocationTaskService.class')))
  throw new Error('Compile expo-location release first');
const files = {
  'android.os.IBinder': 'public interface IBinder {}',
  'android.content.ComponentName': 'public class ComponentName {}',
  'android.os.Bundle': `public class Bundle {
    public String title;
    public String getString(String k) { return k.equals("notificationTitle") ? title : null; }
    public boolean getBoolean(String k, boolean d) { return d; }
  }`,
  'android.content.Intent': `public class Intent {
    String key; long id; android.os.Bundle options;
    public Intent(Context app, Class<?> cls) {}
    public Intent putExtra(String k, String v) { key = v; return this; }
    public Intent putExtra(String k, long v) { id = v; return this; }
    public Intent putExtra(String k, android.os.Bundle v) { options = v; return this; }
    public String getStringExtra(String k) { return key; }
    public long getLongExtra(String k, long d) { return id; }
    public android.os.Bundle getBundleExtra(String k) { return options; }
  }`,
  'android.content.Context': `public class Context {
    public static java.util.List<String> events = new java.util.ArrayList<>();
    public static java.util.Queue<Intent> commands = new java.util.ArrayDeque<>();
    public boolean deny;
    public ComponentName startForegroundService(Intent i) {
      if (deny) throw new IllegalStateException();
      commands.add(i); return new ComponentName();
    }
    public boolean stopService(Intent i) { events.add("stop"); return true; }
    public Context getApplicationContext() { return this; }
    public Object getSystemService(String s) { return null; }
    public String getPackageName() { return "test"; }
    public android.content.pm.ApplicationInfo getApplicationInfo() { return new android.content.pm.ApplicationInfo(); }
    public android.content.pm.PackageManager getPackageManager() { return new android.content.pm.PackageManager(); }
  }`,
  'android.content.pm.ApplicationInfo': 'public class ApplicationInfo { public int icon; }',
  'android.content.pm.PackageManager': `public class PackageManager {
    public android.content.Intent getLaunchIntentForPackage(String name) { return null; }
  }`,
  'android.app.NotificationManager': 'public class NotificationManager {}',
  'android.app.Notification': `public class Notification {
    String title;
    public static class Builder {
      Notification n = new Notification();
      public Builder(android.content.Context c, String id) {}
      public Builder setContentTitle(CharSequence t) { n.title=t.toString(); return this; }
      public Builder setContentText(CharSequence t) { return this; }
      public Builder setColorized(boolean v) { return this; }
      public Builder setCategory(String v) { return this; }
      public Builder setSmallIcon(int v) { return this; }
      public Notification build() { return n; }
    }
  }`,
  'android.app.Service': `public class Service extends android.content.Context {
    public boolean revoked;
    public void startForeground(int id, Notification n) {
      if (revoked) throw new SecurityException();
      events.add("promote-" + n.title);
    }
    public boolean stopSelfResult(int id) { events.add("stop-" + id); return true; }
    public void stopSelf() { events.add("stopSelf"); }
    public void stopForeground(boolean remove) { events.add("stopForeground"); }
  }`,
  'android.graphics.Color': 'public class Color { public static int parseColor(String value) { throw new IllegalArgumentException(); } }',
  'android.util.Log': 'public class Log { public static int w(String a, String b, Throwable t) { return 0; } }',
  Probe: `import android.content.*;
import android.os.Bundle;
import expo.modules.location.services.LocationTaskService;

public class Probe extends Context {
  static Probe app = new Probe();
  static LocationTaskService service = new LocationTaskService();
  static void begin(String key) {
    Bundle b = new Bundle(); b.title = key;
    LocationTaskService.Companion.request(app, key, b);
  }
  static void end(String key) { LocationTaskService.Companion.release(app, key); }
  static void deliver(int id) { service.onStartCommand(commands.remove(), 0, id); }
  static void expect(String... expected) {
    if (!events.equals(java.util.List.of(expected))) throw new AssertionError(events + " != " + java.util.List.of(expected));
    events.clear();
  }
  public static void main(String[] args) {
    begin("driver"); end("driver"); expect();
    deliver(1); expect("promote-driver", "stop-1");
    begin("nearby"); end("nearby"); begin("trip");
    deliver(2); deliver(3); end("nearby"); expect("promote-trip", "promote-trip");
    begin("passenger"); deliver(4); end("trip"); expect("promote-passenger");
    end("passenger"); end("passenger"); expect("stop");
    begin("ride"); begin("ride"); deliver(5); end("ride"); deliver(6);
    expect("promote-ride", "promote-ride", "stop-6");
    app.deny = true;
    try { begin("blocked"); throw new AssertionError(); } catch (IllegalStateException expected) {}
    end("blocked"); expect();
    app.deny = false; service.revoked = true;
    begin("ride"); deliver(7); expect("stop-7");
    end("ride"); service.revoked = false;
    if (!commands.isEmpty()) throw new AssertionError();
    System.out.println("GPS service JVM: cancellation, handoff, overlap, duplicate, denial and revocation passed.");
  }
}`,
};
const tmp = path.resolve(os.tmpdir());
const dir = fs.mkdtempSync(path.join(tmp, 'zwanga-service-jvm-'));
try {
  const cp = [dir, classes, path.join(libs, jar)].join(path.delimiter);
  const sources = Object.entries(files).map(([name, body]) => {
    const file = path.join(dir, name.replaceAll('.', path.sep) + '.java');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const pkg = name.includes('.') ? 'package ' + name.slice(0, name.lastIndexOf('.')) + ';\n' : '';
    fs.writeFileSync(file, pkg + body);
    return file;
  });
  execFileSync('javac', ['-cp', cp, '-d', dir, ...sources], { stdio: 'inherit', timeout: 60000 });
  execFileSync('java', ['-cp', cp, 'Probe'], { stdio: 'inherit', timeout: 30000 });
} finally {
  if (path.dirname(dir) === tmp && path.basename(dir).startsWith('zwanga-service-jvm-'))
    fs.rmSync(dir, { recursive: true, force: true });
}
