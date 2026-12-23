const { withAndroidManifest, withGradleProperties, withXcodeProject, AndroidConfig } = require('@expo/config-plugins');

const withAndroidLocationPermissions = (config) => {
  return withAndroidManifest(config, async (config) => {
    const androidManifest = config.modResults;
    const { manifest } = androidManifest;

    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }

    const permissions = [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_LOCATION',
    ];

    permissions.forEach((permission) => {
      const existingPermissions = manifest['uses-permission'] || [];
      const exists = existingPermissions.some(
        (p) => p.$ && p.$['android:name'] === permission,
      );

      if (!exists) {
        manifest['uses-permission'].push({
          $: { 'android:name': permission },
        });
      }
    });

    return config;
  });
};

const withAndroidLargeScreenCompatibility = (config) => {
  return withAndroidManifest(config, async (config) => {
    const androidManifest = config.modResults;
    const mainApplication = androidManifest.manifest.application?.[0];
    const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(androidManifest);

    if (mainApplication?.$) {
      mainApplication.$['android:resizeableActivity'] = 'true';
    }

    if (mainActivity?.$) {
      delete mainActivity.$['android:screenOrientation'];
    }

    return config;
  });
};

const withModernEdgeToEdgeGradleProperties = (config) => {
  return withGradleProperties(config, (config) => {
    config.modResults = config.modResults.filter((property) => {
      const value = typeof property.value === 'string' ? property.value : '';
      return property.key !== 'expo.edgeToEdgeEnabled' && !value.includes('expo.edgeToEdgeEnabled');
    });

    return config;
  });
};

const withIOSUserScriptSandboxingDisabled = (config) => {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;

    project.addBuildProperty('ENABLE_USER_SCRIPT_SANDBOXING', 'NO');

    return config;
  });
};

module.exports = (config) => {
  config = require('./plugins/withPatchedReactAndroid')(config);
  config = withAndroidLocationPermissions(config);
  config = require('./plugins/withUnusedExpoAudioServicesRemoved')(config);
  config = withAndroidLargeScreenCompatibility(config);
  config = require('./plugins/withAndroidDevLauncherResize')(config);
  config = withModernEdgeToEdgeGradleProperties(config);
  config = withIOSUserScriptSandboxingDisabled(config);
  config = require('./plugins/withIosCrashlytics')(config);
  config = require('./plugins/withIosBridgeSettings')(config);
  config = require('./plugins/withIosDeploymentTargetFloor')(config);
  return config;
};
