const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const KAL_LIVE_ACTIVITY_SERVICE_KT = `package il.co.kaltorakal.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class KalLiveActivityService : Service() {

  companion object {
    const val CHANNEL_ID = "kaltorakal_live_activity"
    const val NOTIFICATION_ID = 41001
    const val ACTION_START_OR_UPDATE = "il.co.kaltorakal.app.LIVE_ACTIVITY_UPDATE"
    const val ACTION_STOP = "il.co.kaltorakal.app.LIVE_ACTIVITY_STOP"

    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    const val EXTRA_SHORT_CHIP = "shortChipText"
    const val EXTRA_PROGRESS = "progress"
    const val EXTRA_MAX_PROGRESS = "maxProgress"
    const val EXTRA_ACCENT_COLOR = "accentColor"
    const val EXTRA_REQUEST_PROMOTED = "requestPromoted"

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val existing = nm.getNotificationChannel(CHANNEL_ID)
        if (existing == null) {
          // Android 16+ Live Updates require importance >= IMPORTANCE_DEFAULT (not MIN)
          // while remaining silent via setSound(null, null) and enableVibration(false).
          val channel = NotificationChannel(
            CHANNEL_ID,
            "Live Activity (מעקב נסיעה חי)",
            NotificationManager.IMPORTANCE_DEFAULT
          ).apply {
            description = "Real-time transit & walking progress Live Activity"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
          }
          nm.createNotificationChannel(channel)
        }
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelfCleanly()
      return START_NOT_STICKY
    }

    ensureChannel(this)

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "KalToRakal"
    val body = intent?.getStringExtra(EXTRA_BODY) ?: ""
    val shortChip = intent?.getStringExtra(EXTRA_SHORT_CHIP) ?: ""
    val maxProgress = (intent?.getIntExtra(EXTRA_MAX_PROGRESS, 100) ?: 100).coerceAtLeast(1)
    val progress = (intent?.getIntExtra(EXTRA_PROGRESS, 0) ?: 0).coerceIn(0, maxProgress)
    val accentColor = intent?.getIntExtra(EXTRA_ACCENT_COLOR, Color.parseColor("#0A84FF"))
      ?: Color.parseColor("#0A84FF")
    val requestPromoted = intent?.getBooleanExtra(EXTRA_REQUEST_PROMOTED, true) ?: true

    val notification = buildLiveActivityNotification(
      title = title,
      body = body,
      shortChip = shortChip,
      progress = progress,
      maxProgress = maxProgress,
      accentColor = accentColor,
      requestPromoted = requestPromoted
    )

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceCompat.startForeground(
          this,
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Exception) {
      // Fallback: post as regular ongoing notification if foreground promotion is rejected
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.notify(NOTIFICATION_ID, notification)
    }

    return START_STICKY
  }

  private fun stopSelfCleanly() {
    try {
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    } catch (_: Exception) {
      // Ignore
    }
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(NOTIFICATION_ID)
    } catch (_: Exception) {
      // Ignore
    }
    stopSelf()
  }

  override fun onDestroy() {
    super.onDestroy()
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(NOTIFICATION_ID)
    } catch (_: Exception) {
      // Ignore
    }
  }

  private fun buildContentIntent(): PendingIntent {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    } ?: Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    return PendingIntent.getActivity(this, 0, launchIntent, pendingFlags)
  }

  private fun buildLiveActivityNotification(
    title: String,
    body: String,
    shortChip: String,
    progress: Int,
    maxProgress: Int,
    accentColor: Int,
    requestPromoted: Boolean
  ): Notification {
    val contentIntent = buildContentIntent()
    val smallIcon = applicationInfo.icon

    // Android 16+ (API 36+) Official Live Updates: ProgressStyle + Status Bar Chip + Promoted Ongoing
    if (Build.VERSION.SDK_INT >= 36) {
      val completedLen = progress.coerceAtLeast(1)
      val remainingLen = (maxProgress - progress).coerceAtLeast(0)

      val progressStyle = Notification.ProgressStyle()
        .setProgress(progress)
        .setStyledByProgress(true)
        .addProgressSegment(
          Notification.ProgressStyle.Segment(completedLen)
            .setColor(Color.parseColor("#30D158"))
        )

      if (remainingLen > 0) {
        progressStyle.addProgressSegment(
          Notification.ProgressStyle.Segment(remainingLen)
            .setColor(accentColor)
        )
      }

      val extras = Bundle().apply {
        putBoolean("android.requestPromotedOngoing", requestPromoted)
      }

      val builder = Notification.Builder(this, CHANNEL_ID)
        .setSmallIcon(smallIcon)
        .setContentTitle(title)
        .setContentText(body)
        .setContentIntent(contentIntent)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setColor(accentColor)
        .setCategory(Notification.CATEGORY_NAVIGATION)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setStyle(progressStyle)
        .addExtras(extras)

      if (shortChip.isNotBlank()) {
        builder.setShortCriticalText(shortChip.take(7))
      }

      return builder.build()
    }

    // Android <= 15 Fallback: Single Clean Ongoing Progress Notification
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(smallIcon)
      .setContentTitle(title)
      .setContentText(body)
      .setContentIntent(contentIntent)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setColor(accentColor)
      .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setProgress(maxProgress, progress, false)
      .build()
  }
}
`;

const KAL_LIVE_ACTIVITY_MODULE_KT = `package il.co.kaltorakal.app

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class KalLiveActivityModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "KalLiveActivity"

  @ReactMethod
  fun getCapabilities(promise: Promise) {
    try {
      val map = Arguments.createMap()
      val apiLevel = Build.VERSION.SDK_INT
      val promotedSupported = apiLevel >= 36
      var canPostPromoted = false

      if (promotedSupported) {
        val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
          val method = NotificationManager::class.java.getMethod("canPostPromotedNotifications")
          canPostPromoted = (method.invoke(nm) as? Boolean) ?: false
        } catch (_: Exception) {
          canPostPromoted = true
        }
      }

      map.putBoolean("supported", true)
      map.putBoolean("promotedSupported", promotedSupported)
      map.putBoolean("canPostPromoted", canPostPromoted)
      map.putInt("apiLevel", apiLevel)
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("LIVE_ACTIVITY_CAP_ERR", e)
    }
  }

  @ReactMethod
  fun openLiveUpdatesSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= 36) {
        Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS").apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      } else {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }

      if (intent.resolveActivity(reactContext.packageManager) != null) {
        reactContext.startActivity(intent)
      } else {
        val fallback = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun startOrUpdate(
    title: String,
    body: String,
    shortChipText: String,
    progress: Int,
    maxProgress: Int,
    accentHex: String,
    requestPromoted: Boolean,
    promise: Promise
  ) {
    try {
      val parsedColor = try {
        Color.parseColor(accentHex)
      } catch (_: Exception) {
        Color.parseColor("#0A84FF")
      }

      val intent = Intent(reactContext, KalLiveActivityService::class.java).apply {
        action = KalLiveActivityService.ACTION_START_OR_UPDATE
        putExtra(KalLiveActivityService.EXTRA_TITLE, title)
        putExtra(KalLiveActivityService.EXTRA_BODY, body)
        putExtra(KalLiveActivityService.EXTRA_SHORT_CHIP, shortChipText)
        putExtra(KalLiveActivityService.EXTRA_PROGRESS, progress)
        putExtra(KalLiveActivityService.EXTRA_MAX_PROGRESS, maxProgress)
        putExtra(KalLiveActivityService.EXTRA_ACCENT_COLOR, parsedColor)
        putExtra(KalLiveActivityService.EXTRA_REQUEST_PROMOTED, requestPromoted)
      }

      ContextCompat.startForegroundService(reactContext, intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      val intent = Intent(reactContext, KalLiveActivityService::class.java).apply {
        action = KalLiveActivityService.ACTION_STOP
      }
      reactContext.stopService(intent)
      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(KalLiveActivityService.NOTIFICATION_ID)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
`;

const KAL_LIVE_ACTIVITY_PACKAGE_KT = `package il.co.kaltorakal.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class KalLiveActivityPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(KalLiveActivityModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

module.exports = function withAndroidLiveActivity(config) {
  // 1. Add POST_PROMOTED_NOTIFICATIONS permission + KalLiveActivityService to AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }
    const permName = 'android.permission.POST_PROMOTED_NOTIFICATIONS';
    const hasPerm = manifest['uses-permission'].some(
      (p) => p.$ && p.$['android:name'] === permName
    );
    if (!hasPerm) {
      manifest['uses-permission'].push({
        $: { 'android:name': permName },
      });
    }

    const app = manifest.application && manifest.application[0];
    if (app) {
      if (!app.service) {
        app.service = [];
      }
      const serviceName = '.KalLiveActivityService';
      const hasService = app.service.some(
        (s) => s.$ && s.$['android:name'] === serviceName
      );
      if (!hasService) {
        app.service.push({
          $: {
            'android:name': serviceName,
            'android:exported': 'false',
            'android:foregroundServiceType': 'location',
          },
        });
      }
    }

    return modConfig;
  });

  // 2. Write Kotlin native module + foreground service files
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const pkgDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'il',
        'co',
        'kaltorakal',
        'app'
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(pkgDir, 'KalLiveActivityService.kt'),
        KAL_LIVE_ACTIVITY_SERVICE_KT,
        'utf8'
      );
      fs.writeFileSync(
        path.join(pkgDir, 'KalLiveActivityModule.kt'),
        KAL_LIVE_ACTIVITY_MODULE_KT,
        'utf8'
      );
      fs.writeFileSync(
        path.join(pkgDir, 'KalLiveActivityPackage.kt'),
        KAL_LIVE_ACTIVITY_PACKAGE_KT,
        'utf8'
      );
      return modConfig;
    },
  ]);

  // 3. Register KalLiveActivityPackage() in MainApplication.kt
  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('KalLiveActivityPackage')) {
      contents = contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n          add(KalLiveActivityPackage())'
      );
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  return config;
};
