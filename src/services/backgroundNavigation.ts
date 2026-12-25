import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import * as KeepAwake from 'expo-keep-awake';
import {
  getAndroidLiveActivityEnabled,
  hasNativeAndroidLiveActivity,
  startOrUpdateAndroidLiveActivity,
  stopAndroidLiveActivity,
} from './androidLiveActivity';

export const KAL_NAV_LOCATION_TASK = 'KALTORAKAL_ACTIVE_NAV_LOCATION_TASK';
export const LIVE_STATUS_CHANNEL_ID = 'live-tracking-status';
const LIVE_STATUS_NOTIF_ID = 'kaltorakal-live-status';
const KEEP_AWAKE_TAG = 'kaltorakal-active-nav';

type BgLocationListener = (lat: number, lon: number) => void;

export interface LiveNotificationMeta {
  shortChipText?: string;
  progress?: number;
  maxProgress?: number;
  accentHex?: string;
}

let activeBgLocationListener: BgLocationListener | null = null;
let lastNotifKey = '';
let liveChannelConfigured = false;
let androidForegroundServiceActive = false;
let androidNativeLiveActivityActive = false;

// Top-level TaskManager definition (required by Expo for Android Foreground Service & iOS background location)
if (
  Platform.OS !== 'web' &&
  typeof TaskManager?.defineTask === 'function' &&
  !TaskManager.isTaskDefined(KAL_NAV_LOCATION_TASK)
) {
  TaskManager.defineTask(KAL_NAV_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const locations = (data as { locations?: Location.LocationObject[] })
      .locations;
    if (!Array.isArray(locations) || locations.length === 0) return;
    const latest = locations[locations.length - 1];
    if (latest?.coords && activeBgLocationListener) {
      activeBgLocationListener(latest.coords.latitude, latest.coords.longitude);
    }
  });
}

export function setBackgroundLocationListener(
  listener: BgLocationListener | null
): void {
  activeBgLocationListener = listener;
}

async function ensureLiveStatusChannel(): Promise<void> {
  if (Platform.OS !== 'android' || liveChannelConfigured) return;
  try {
    await Notifications.setNotificationChannelAsync(LIVE_STATUS_CHANNEL_ID, {
      name: 'Live Navigation & Ride Tracking',
      importance: Notifications.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      showBadge: false,
      lockscreenVisibility:
        Notifications.AndroidNotificationVisibility?.PUBLIC ?? 1,
    });
    liveChannelConfigured = true;
  } catch {
    // Ignore on unsupported platforms
  }
}

function buildLocationTaskOptions(
  notificationTitle: string,
  notificationBody: string,
  includeForegroundService: boolean
): Location.LocationTaskOptions {
  return {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 3000,
    distanceInterval: 5,
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: false,
    ...(includeForegroundService
      ? {
          foregroundService: {
            notificationTitle,
            notificationBody,
            notificationColor: '#0A84FF',
            killServiceOnDestroy: false,
          },
        }
      : {}),
  };
}

/**
 * Displays / updates a SINGLE persistent Live-Activity-like tracking notification in-place.
 * - On Android with Live Activity enabled: updates the native Android 16/17 Live Update
 *   (ProgressStyle + status bar chip + foreground service) with zero duplicate notifications!
 * - On Android fallback: updates expo-location's single foreground service notification in-place.
 * - On iOS / Expo Go: updates a single sticky notification cleanly.
 */
export async function updateLiveTrackingNotification(
  title: string,
  body: string,
  meta?: LiveNotificationMeta
): Promise<void> {
  if (Platform.OS === 'web') return;
  const key = `${title}||${body}||${meta?.shortChipText ?? ''}||${meta?.progress ?? ''}`;
  if (key === lastNotifKey) return;
  lastNotifKey = key;

  // 1. Native Android 16/17 Live Activity (ProgressStyle + status bar chip + foreground service)
  if (Platform.OS === 'android' && androidNativeLiveActivityActive) {
    await startOrUpdateAndroidLiveActivity({
      title,
      body,
      shortChipText: meta?.shortChipText,
      progress: meta?.progress,
      maxProgress: meta?.maxProgress,
      accentHex: meta?.accentHex,
    });
    return;
  }

  // 2. Fallback: On Android when expo-location's foreground service is active, update in-place
  if (Platform.OS === 'android' && androidForegroundServiceActive) {
    try {
      await Location.startLocationUpdatesAsync(
        KAL_NAV_LOCATION_TASK,
        buildLocationTaskOptions(title, body, true)
      );
    } catch {
      // Ignore if Android restricts foreground service restart while backgrounded
    }
    return;
  }

  // 3. iOS or Expo Go fallback: single sticky notification
  try {
    await ensureLiveStatusChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: LIVE_STATUS_NOTIF_ID,
      content: {
        title,
        body,
        sound: false,
        sticky: true,
        autoDismiss: false,
        priority: Notifications.AndroidNotificationPriority?.LOW,
      },
      trigger:
        Platform.OS === 'android'
          ? { channelId: LIVE_STATUS_CHANNEL_ID }
          : null,
    });
  } catch {
    // Notifications permission may not be granted
  }
}

export async function dismissLiveTrackingNotification(): Promise<void> {
  lastNotifKey = '';
  if (Platform.OS === 'web') return;
  try {
    await Notifications.dismissNotificationAsync(LIVE_STATUS_NOTIF_ID);
  } catch {
    // Ignore
  }
  try {
    await Notifications.cancelScheduledNotificationAsync(LIVE_STATUS_NOTIF_ID);
  } catch {
    // Ignore
  }
}

/**
 * Starts Android Foreground Service / Live Activity (prevents OS from killing the app during
 * active navigation) + keeps device awake + displays ONE Live-Activity notification.
 */
export async function startActiveNavProtection(
  notificationTitle: string,
  notificationBody: string,
  onLocation?: BgLocationListener,
  meta?: LiveNotificationMeta
): Promise<void> {
  if (onLocation) {
    activeBgLocationListener = onLocation;
  }

  // 1. Keep screen awake while active navigation is on
  try {
    if (typeof KeepAwake.activateKeepAwakeAsync === 'function') {
      await KeepAwake.activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    }
  } catch {
    // Ignore
  }

  // 2. Prefer Native Android 16/17 Live Activity (ProgressStyle + status bar chip + location FGS)
  if (Platform.OS === 'android' && hasNativeAndroidLiveActivity()) {
    const liveActivityEnabled = await getAndroidLiveActivityEnabled();
    if (liveActivityEnabled) {
      const ok = await startOrUpdateAndroidLiveActivity({
        title: notificationTitle,
        body: notificationBody,
        shortChipText: meta?.shortChipText,
        progress: meta?.progress,
        maxProgress: meta?.maxProgress,
        accentHex: meta?.accentHex,
      });
      if (ok) {
        androidNativeLiveActivityActive = true;
        androidForegroundServiceActive = false;
        lastNotifKey = `${notificationTitle}||${notificationBody}||${meta?.shortChipText ?? ''}||${meta?.progress ?? ''}`;
        // Ensure no legacy duplicate notification remains
        await dismissLiveTrackingNotification();
        lastNotifKey = `${notificationTitle}||${notificationBody}||${meta?.shortChipText ?? ''}||${meta?.progress ?? ''}`;
        // Start background location task WITHOUT a second foregroundService notification
        try {
          const started = await Location.hasStartedLocationUpdatesAsync(
            KAL_NAV_LOCATION_TASK
          );
          if (started) {
            await Location.stopLocationUpdatesAsync(KAL_NAV_LOCATION_TASK);
          }
          await Location.startLocationUpdatesAsync(
            KAL_NAV_LOCATION_TASK,
            buildLocationTaskOptions(notificationTitle, notificationBody, false)
          );
        } catch {
          // watchPositionAsync continues running under KalLiveActivityService's location FGS
        }
        return;
      }
    }
  }

  androidNativeLiveActivityActive = false;

  // 3. Fallback: Expo Location Foreground Service (Android) or Background Updates (iOS)
  let fgStarted = false;
  if (Platform.OS !== 'web') {
    try {
      const started = await Location.hasStartedLocationUpdatesAsync(
        KAL_NAV_LOCATION_TASK
      );
      if (started) {
        await Location.stopLocationUpdatesAsync(KAL_NAV_LOCATION_TASK);
      }
      await Location.startLocationUpdatesAsync(
        KAL_NAV_LOCATION_TASK,
        buildLocationTaskOptions(notificationTitle, notificationBody, true)
      );
      fgStarted = true;
    } catch {
      // Gracefully fall back to foreground watchPositionAsync + sticky notification (e.g. Expo Go)
    }
  }

  if (Platform.OS === 'android' && fgStarted) {
    androidForegroundServiceActive = true;
    lastNotifKey = `${notificationTitle}||${notificationBody}||${meta?.shortChipText ?? ''}||${meta?.progress ?? ''}`;
    try {
      await Notifications.dismissNotificationAsync(LIVE_STATUS_NOTIF_ID);
    } catch {
      // Ignore
    }
  } else {
    androidForegroundServiceActive = false;
    await updateLiveTrackingNotification(
      notificationTitle,
      notificationBody,
      meta
    );
  }
}

/**
 * Stops the Live Activity / Foreground Service, dismisses tracking notifications, and releases keep-awake.
 */
export async function stopActiveNavProtection(): Promise<void> {
  activeBgLocationListener = null;
  androidForegroundServiceActive = false;
  androidNativeLiveActivityActive = false;

  try {
    if (typeof KeepAwake.deactivateKeepAwake === 'function') {
      KeepAwake.deactivateKeepAwake(KEEP_AWAKE_TAG);
    }
  } catch {
    // Ignore
  }

  await stopAndroidLiveActivity();
  await dismissLiveTrackingNotification();

  if (Platform.OS === 'web') return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(
      KAL_NAV_LOCATION_TASK
    );
    if (started) {
      await Location.stopLocationUpdatesAsync(KAL_NAV_LOCATION_TASK);
    }
  } catch {
    // Ignore
  }
}
