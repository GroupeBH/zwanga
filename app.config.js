/**
 * Configuration Expo avec support des variables d'environnement
 * 
 * Ce fichier remplace app.json et permet de charger les variables depuis .env
 */

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

if (process.env.EXPO_NO_DOTENV !== '1') {
  ['.env.local', 'env.local', '.env'].forEach((envFile) => {
    dotenv.config({ path: path.resolve(process.cwd(), envFile) });
  });
}

// Public OAuth client IDs (safe to ship in the app).
// Keep fallbacks so cloud builds still work even when .env is not uploaded.
const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
  '754065251959-scmvdlel13lf7kpbg3tdmevl7hj0299s.apps.googleusercontent.com';
const GOOGLE_IOS_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ||
  '754065251959-chelbj9aa06c2ifbpnmcot2mt6p61rkp.apps.googleusercontent.com';
const GOOGLE_IOS_URL_SCHEME =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME ||
  'com.googleusercontent.apps.754065251959-chelbj9aa06c2ifbpnmcot2mt6p61rkp';
const GOOGLE_IOS_SERVICES_FILE = './GoogleService-Info.plist';
const HAS_IOS_GOOGLE_SERVICES_FILE = fs.existsSync(
  path.resolve(process.cwd(), GOOGLE_IOS_SERVICES_FILE),
);
const META_APP_ID = process.env.EXPO_PUBLIC_META_APP_ID || process.env.META_APP_ID || '';
const META_CLIENT_TOKEN =
  process.env.EXPO_PUBLIC_META_CLIENT_TOKEN || process.env.META_CLIENT_TOKEN || '';
const META_DISPLAY_NAME =
  process.env.EXPO_PUBLIC_META_DISPLAY_NAME || process.env.META_DISPLAY_NAME || 'Zwanga';
const HAS_META_APP_EVENTS = Boolean(META_APP_ID && META_CLIENT_TOKEN);
const CHOTTULINK_MOBILE_API_KEY =
  process.env.CHOTTULINK_MOBILE_API_KEY || '';
const CHOTTULINK_DOMAIN = process.env.CHOTTULINK_DOMAIN || '';
const HAS_CHOTTULINK = Boolean(
  CHOTTULINK_MOBILE_API_KEY && CHOTTULINK_DOMAIN,
);
const IS_EAS_PRODUCTION_BUILD = process.env.EAS_BUILD_PROFILE === 'production';

if (CHOTTULINK_DOMAIN && !/^[a-z0-9.-]+$/i.test(CHOTTULINK_DOMAIN)) {
  throw new Error('CHOTTULINK_DOMAIN doit contenir uniquement un nom de domaine.');
}
if (IS_EAS_PRODUCTION_BUILD && !HAS_CHOTTULINK) {
  throw new Error(
    'Build production refuse: CHOTTULINK_MOBILE_API_KEY et CHOTTULINK_DOMAIN doivent etre definis dans EAS Environment Variables.',
  );
}

module.exports = {
  expo: {
    name: 'zwanga',
    slug: 'zwanga-app',
    version: '1.0.21',
    // Do not lock orientation. Google Play flags portrait-only apps as less
    // compatible with tablets, foldables, Chromebooks, and large screens.
    orientation: 'default',
    icon: './assets/images/zwanga.png',
    scheme: 'zwanga',
    userInterfaceStyle: 'automatic',
    // Required by react-native-reanimated v4 on Expo SDK 54 / RN 0.81
    newArchEnabled: true,

    ios: {
      bundleIdentifier: "com.biso.zwanga",
      appStoreUrl: 'https://apps.apple.com/app/id6756211830',
      buildNumber: "122",
      supportsTablet: true,
      usesAppleSignIn: true,
      entitlements: { 'com.apple.developer.usernotifications.time-sensitive': true },
      ...(HAS_CHOTTULINK
        ? {
            associatedDomains: [`applinks:${CHOTTULINK_DOMAIN}`],
          }
        : {}),
      googleServicesFile: './GoogleService-Info.plist',
      config: {
        googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
      },
      infoPlist: {
        NSLocationWhenInUseUsageDescription: "Zwanga utilise votre position pour afficher les trajets à proximité.",
        NSLocationAlwaysAndWhenInUseUsageDescription: "Avec votre accord, Zwanga utilise votre position en arrière-plan pour le suivi des trajets et les demandes proches lorsque vous êtes conducteur.",
        NSLocationAlwaysUsageDescription: "Avec votre accord, Zwanga utilise votre position en arrière-plan pour le suivi des trajets et les demandes proches lorsque vous êtes conducteur.",
        NSCameraUsageDescription: "L'appareil photo est utilisé pour prendre des photos de profil ou des documents.",
        NSMicrophoneUsageDescription: "Le microphone peut être utilisé pendant la vérification vidéo de présence.",
        NSPhotoLibraryUsageDescription: "Zwanga nécessite l'accès à votre galerie pour permettre l'envoi d'images.",
        NSContactsUsageDescription: "Zwanga utilise vos contacts pour faciliter l'invitation d'amis.",
        // NSUserTrackingUsageDescription: "Votre identifiant peut être utilisé pour fournir une meilleure expérience publicitaire.",
        ITSAppUsesNonExemptEncryption: false,
        LSApplicationQueriesSchemes: ['whatsapp'],
        UIBackgroundModes: ['remote-notification', 'fetch', 'location', 'audio'],
      },
    },

    android: {
      googleServicesFile: './google-services.json',
      package: 'com.zwanga',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.zwanga',
      versionCode: 137,
      config: {
        googleMaps: {
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
        },
      },
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/images/zwanga-adaptative.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
      ...(HAS_CHOTTULINK
        ? {
            intentFilters: [
              {
                action: 'VIEW',
                autoVerify: true,
                category: ['BROWSABLE', 'DEFAULT'],
                data: [{ scheme: 'https', host: CHOTTULINK_DOMAIN }],
              },
            ],
          }
        : {}),
      // Explicitly block ACTIVITY_RECOGNITION permission
      // We only use Accelerometer for device stability detection, not activity recognition
      // The bounded Android ride-alert service uses mediaPlayback explicitly.
      blockedPermissions: [
        'android.permission.ACTIVITY_RECOGNITION',
      ],
      // Permissions pour la localisation (incluant arrière-plan pour la navigation)
      permissions: [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'ACCESS_BACKGROUND_LOCATION',
        'FOREGROUND_SERVICE',
        'FOREGROUND_SERVICE_LOCATION',
        'com.google.android.gms.permission.AD_ID',
        'com.android.vending.INSTALL_REFERRER',
      ],
    },

    web: {
      output: 'static',
      favicon: './assets/images/zwanga.png',
    },

    autolinking: {
      android: {
        exclude: ['@react-native-firebase/messaging', ...(HAS_META_APP_EVENTS ? [] : ['react-native-fbsdk-next'])],
      },
      ios: {
        exclude: HAS_META_APP_EVENTS ? [] : ['react-native-fbsdk-next'],
      },
    },

    // ✅ EXTRA — version fusionnée et corrigée
    extra: {
      // Coordinated rollout: enable after the v5 backend and Firebase APNs setup.
      iosFirebaseMessaging: process.env.EXPO_PUBLIC_IOS_FCM_ENABLED === 'true',
      // project ID pour EAS (obligatoire)
      eas: {
        projectId: "164a67a3-04b8-4c34-9616-576391669e76"
      },

      // variables publiques
      EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
      // En production (build EAS), forcer 'production' si NODE_ENV n'est pas défini
      // Cela force un mode env coherent pour les builds release
      EXPO_PUBLIC_ENV:
        process.env.EXPO_PUBLIC_ENV ||
        (process.env.NODE_ENV === 'production' ? 'production' : 
         process.env.NODE_ENV === 'development' ? 'development' : 
         'production'), // Par défaut, considérer comme production pour les builds
      // Les profils EAS activent l'OTP d'inscription ; le serveur choisit le fournisseur.
      // Le fallback conserve la compatibilité des builds sans activation explicite.
      EXPO_PUBLIC_ENABLE_SIGNUP_OTP:
        process.env.EXPO_PUBLIC_ENABLE_SIGNUP_OTP || 'false',
      // Vérification des comptes existants dans les nouveaux builds uniquement.
      EXPO_PUBLIC_REQUIRE_ACCOUNT_PHONE_OTP:
        process.env.EXPO_PUBLIC_REQUIRE_ACCOUNT_PHONE_OTP || 'false',
      // Google Maps API key
      EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
      // Google Sign-In OAuth IDs
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: GOOGLE_WEB_CLIENT_ID,
      EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: GOOGLE_IOS_CLIENT_ID,
      EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME: GOOGLE_IOS_URL_SCHEME,
      EXPO_PUBLIC_META_APP_ID: META_APP_ID,
      EXPO_PUBLIC_META_ENABLED: HAS_META_APP_EVENTS,
      EXPO_PUBLIC_CHOTTULINK_ENABLED: HAS_CHOTTULINK,
      EXPO_PUBLIC_CHOTTULINK_MOBILE_API_KEY: CHOTTULINK_MOBILE_API_KEY,
      EXPO_PUBLIC_CHOTTULINK_DOMAIN: CHOTTULINK_DOMAIN,

      secureStoreKeys: {
        access: process.env.EXPO_PUBLIC_SECURESTORE_ACCESS_KEY,
        refresh: process.env.EXPO_PUBLIC_SECURESTORE_REFRESH_KEY,
      }
    },

    plugins: [
      './plugins/withIosEnergyMonitor',
      ['./plugins/withIncomingRideAlerts', {
        enabled: [undefined, 'true'].includes(process.env.ZWANGA_DRIVER_FULL_SCREEN_ENABLED),
      }],
      'expo-router',
      'expo-dev-client',
      'expo-apple-authentication',
      '@react-native-firebase/app',
      '@react-native-firebase/crashlytics',
      'expo-maps',
      [
        'expo-location',
        {
          locationAlwaysAndWhenInUsePermission: 'Avec votre accord, Zwanga utilise votre position en arrière-plan pour le suivi des trajets et les demandes proches lorsque vous êtes conducteur.',
          locationAlwaysPermission: 'Avec votre accord, Zwanga utilise votre position en arrière-plan pour le suivi des trajets et les demandes proches lorsque vous êtes conducteur.',
          locationWhenInUsePermission: 'Zwanga utilise votre position pour afficher les trajets à proximité et la navigation.',
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        },
      ],
      [
        '@react-native-google-signin/google-signin',
        {
          iosUrlScheme: GOOGLE_IOS_URL_SCHEME,
        },
      ],
      [
        "expo-notifications",
        {
          "icon": "./assets/images/zwanga.png",
          "color": "#ffffff",
          "defaultChannel": "default",
          "sounds": ["./assets/sounds/driver_ring.wav"],
          "enableBackgroundRemoteNotifications": true
        }
      ],
      [
        "expo-task-manager",
        {
          "backgroundNotificationTask": "background-notification-task"
        }
      ],
      [
        'expo-contacts',
        {
          contactsPermission: 'Autorisez zwanga à accéder à vos contacts.'
        }
      ],
      [
        'expo-splash-screen',
        {
          image: './assets/images/zwanga2000.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#ffffff',
          dark: {
            backgroundColor: '#000000',
          },
        },
      ],
      [
        '@didit-protocol/sdk-react-native',
        {
          iosVariant: 'autodetection',
          androidVariant: 'autodetection',
        },
      ],
      [
        'expo-build-properties',
        {
          ios:{
            useFrameworks: 'static',
            deploymentTarget: '15.1',
          }
        }
      ],
      './app.plugin.js',
      ...(HAS_META_APP_EVENTS
        ? [
            [
              'react-native-fbsdk-next',
              {
                appID: META_APP_ID,
                clientToken: META_CLIENT_TOKEN,
                displayName: META_DISPLAY_NAME,
                scheme: `fb${META_APP_ID}`,
                advertiserIDCollectionEnabled: false,
                iosUserTrackingPermission:
                  'Autorisez Zwanga a mesurer certaines actions pour ameliorer l application.',
              },
            ],
          ]
        : []),
      'expo-secure-store',
    ],

    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    }
  },
};
