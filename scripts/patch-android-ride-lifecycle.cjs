// Reap removed map features and promote Expo's GPS service from its own start
// command. No dependency edits are made until every source has been verified.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function replace(source, before, after) {
  if (after && source.includes(after)) return source;
  if (source.split(before).length !== 2) throw new Error('Unexpected Android source near ' + before.slice(0, 70));
  return source.replace(before, () => after);
}

function section(source, start, end, digest, body) {
  if (source.includes(body + end)) return source;
  const a = source.indexOf(start), b = source.indexOf(end, a);
  if (a < 0 || b < 0 || createHash('sha256').update(source.slice(a, b)).digest('hex') !== digest)
    throw new Error('Review Expo GPS lifecycle near ' + start);
  return source.slice(0, a) + body + source.slice(b);
}

function patchMap(source) {
  const initial = source;
  for (const [name, collection] of [
    ['overlay', 'groundOverlayCollection'], ['polygon', 'polygonCollection'], ['polyline', 'polylineCollection'],
  ]) {
    const remove = `      feature.removeFromMap(${collection});`;
    source = replace(source, remove, `      ${name}Map.remove(feature.getFeature());\n${remove}`);
  }
  // Gradient tiles can be replaced in place. This write-only index is never
  // used for clicks and can retain the original tile long after a redraw.
  source = replace(source, '  private final Map<TileOverlay, MapGradientPolyline> gradientPolylineMap = new HashMap<>();',
    '  // Gradient overlays are owned by features only.');
  source = replace(source, `      TileOverlay tileOverlay = (TileOverlay) polylineView.getFeature();
      gradientPolylineMap.put(tileOverlay, polylineView);`, '      // MapGradientPolyline manages its own tile replacements.');
  if (source.includes('gradientPolylineMap')) throw new Error('Review gradient overlay ownership');
  for (const [type, arg, index] of [
    ['Polygon', 'polygon', 'polygonMap'], ['Polyline', 'polyline', 'polylineMap'],
    ['GroundOverlay', 'groundOverlay', 'overlayMap'],
  ]) {
    const header = `      public void on${type}Click(@NonNull ${type} ${arg}) {`;
    const missing = type === 'GroundOverlay' ? '' : 'tapLocation == null || ';
    source = replace(source, header, `${header}\n        if (${missing}!${index}.containsKey(${arg})) return;`);
  }
  if (initial.includes('// Gradient overlays are owned by features only.') && initial !== source)
    throw new Error('Incomplete Android map lifecycle guards');
  return source;
}

function patchConsumer(source) {
  source = section(source, '    // Service is already running', '  private fun deferLocations',
    'b83c3bd37e76d18b9efd13bd29b323ebad47872b9a02fdf29b6d618c7c59072d',
    `    val app = context?.applicationContext ?: return
    val key = task.appScopeKey + ":" + task.name
    if (useForegroundService) {
      LocationTaskService.request(app, key, options.getArguments(FOREGROUND_SERVICE_KEY).toBundle())
    } else {
      LocationTaskService.release(app, key)
    }
  }

  private fun stopForegroundService() {
    val task = mTask ?: return
    val app = context?.applicationContext ?: return
    LocationTaskService.release(app, task.appScopeKey + ":" + task.name)
  }

`);
  for (const name of ['android.content.ComponentName', 'android.content.ServiceConnection', 'android.os.IBinder',
    'expo.modules.location.services.LocationTaskService.ServiceBinder']) {
    source = source.replace('import ' + name + '\n', '');
  }
  source = replace(source, '  private var mService: LocationTaskService? = null',
    '  // Service ownership follows task registration, including pending starts.');
  if (source.includes('.bindService(')) throw new Error('Unexpected Expo location service binding');
  return source;
}

function patchService(source) {
  source = replace(source, 'import android.os.Binder', 'import android.util.Log');
  source = section(source, '  private val mBinder', '  fun setParentContext',
    '1b4ae1453ead197f01618b89421e1cb4ffb486fb5e5e08632dc4fa379f939549',
    `  override fun onBind(intent: Intent): IBinder? = null

  @TargetApi(26)
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = synchronized(owners) {
    val key = intent?.getStringExtra("taskKey")
    val options = intent?.getBundleExtra("serviceOptions")
    if (intent == null || key == null || options == null) {
      stopSelfResult(startId)
      return@synchronized START_NOT_STICKY
    }
    if (intent.getLongExtra("requestId", 0L) == pending) pending = 0L
    // Android can redeliver the command in a fresh process.
    if (sequence == 0L && (flags and (START_FLAG_REDELIVERY or START_FLAG_RETRY)) != 0) {
      owners[key] = options
    }
    val current = owners.entries.lastOrNull()
    val activeOptions = current?.value ?: options
    mChannelId = current?.key ?: key
    mKillService = activeOptions.getBoolean("killServiceOnDestroy", false)
    setParentContext(applicationContext)
    try {
      // Even an immediately cancelled start must first satisfy Android's
      // foreground deadline. Never wait for a binder callback or JS.
      startForeground(activeOptions)
    } catch (error: SecurityException) {
      Log.w("LocationTaskService", "Location permission changed during start", error)
      stopSelfResult(startId)
      return@synchronized START_NOT_STICKY
    } catch (error: IllegalStateException) {
      Log.w("LocationTaskService", "Foreground promotion denied", error)
      stopSelfResult(startId)
      return@synchronized START_NOT_STICKY
    }
    if (current == null) {
      stopSelfResult(startId)
      START_NOT_STICKY
    } else START_REDELIVER_INTENT
  }

`);
  return replace(source, '    private var sServiceId = 481756', `    private var sServiceId = 481756
    // A single Android service is shared by presence, driver and passenger tasks.
    private val owners = linkedMapOf<String, Bundle>()
    private var sequence = 0L
    private var pending = 0L

    @TargetApi(26)
    fun request(app: Context, key: String, options: Bundle) = synchronized(owners) {
      val id = ++sequence
      val intent = Intent(app, LocationTaskService::class.java)
        .putExtra("requestId", id)
        .putExtra("taskKey", key)
        .putExtra("serviceOptions", options)
      // Preserve Expo's registration error if Android rejects the start.
      checkNotNull(app.startForegroundService(intent))
      pending = id
      owners.remove(key)
      owners[key] = options
    }

    fun release(app: Context, key: String) = synchronized(owners) {
      if (owners.remove(key) != null && owners.isEmpty() && pending == 0L) {
        app.stopService(Intent(app, LocationTaskService::class.java))
      }
    }`);
}

function apply(root = process.cwd(), check = false) {
  const modules = path.join(root, 'node_modules');
  const expo = 'expo-location/android/src/main/java/expo/modules/location';
  for (const [name, version] of [['react-native-maps', '1.20.1'], ['expo-location', '19.0.8']]) {
    if (JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).version !== version)
      throw new Error('Review Android lifecycle patch for ' + name);
  }
  const changes = [
    ['react-native-maps/android/src/main/java/com/rnmaps/maps/MapView.java', patchMap],
    [expo + '/taskConsumers/LocationTaskConsumer.kt', patchConsumer],
    [expo + '/services/LocationTaskService.kt', patchService],
  ].map(([file, patch]) => {
    const target = path.join(modules, file);
    const before = fs.readFileSync(target, 'utf8');
    const result = patch(before.replaceAll('\r\n', '\n'));
    const after = before.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result;
    return { target, before, after };
  });
  for (const { target, before, after } of changes) {
    if (before === after) continue;
    if (check) throw new Error('Android lifecycle guards missing in ' + path.basename(target));
    fs.writeFileSync(target, after);
  }
}

if (require.main === module) {
  apply(process.cwd(), process.argv.includes('--check'));
  console.log('[android-lifecycle] Map cleanup and foreground location ownership verified.');
}
module.exports = { apply, patchMap, patchConsumer, patchService };
