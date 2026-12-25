import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const LIVE_ACTIVITY_PREF_KEY = 'kaltorakal_android_live_activity_v1';

export interface AndroidLiveActivityCapabilities {
  supported: boolean;
  promotedSupported: boolean;
  canPostPromoted: boolean;
  apiLevel: number;
}

export interface LiveActivityPayload {
  title: string;
  body: string;
  shortChipText?: string;
  progress?: number;
  maxProgress?: number;
  accentHex?: string;
}

interface KalLiveActivityNative {
  getCapabilities(): Promise<AndroidLiveActivityCapabilities>;
  openLiveUpdatesSettings(): Promise<boolean>;
  startOrUpdate(
    title: string,
    body: string,
    shortChipText: string,
    progress: number,
    maxProgress: number,
    accentHex: string,
    requestPromoted: boolean
  ): Promise<boolean>;
  stop(): Promise<boolean>;
}

function getNativeModule(): KalLiveActivityNative | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules?.KalLiveActivity as
    | KalLiveActivityNative
    | undefined;
  return mod && typeof mod.startOrUpdate === 'function' ? mod : null;
}

export function hasNativeAndroidLiveActivity(): boolean {
  return getNativeModule() !== null;
}

export async function getAndroidLiveActivityEnabled(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const raw = await AsyncStorage.getItem(LIVE_ACTIVITY_PREF_KEY);
    if (raw === null) return true; // Enabled by default on Android
    return raw === 'true';
  } catch {
    return true;
  }
}

export async function setAndroidLiveActivityEnabled(
  enabled: boolean
): Promise<void> {
  try {
    await AsyncStorage.setItem(LIVE_ACTIVITY_PREF_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
  if (!enabled) {
    await stopAndroidLiveActivity();
  }
}

export async function getAndroidLiveActivityCapabilities(): Promise<AndroidLiveActivityCapabilities> {
  const mod = getNativeModule();
  if (!mod) {
    return {
      supported: Platform.OS === 'android',
      promotedSupported: false,
      canPostPromoted: false,
      apiLevel: typeof Platform.Version === 'number' ? Platform.Version : 0,
    };
  }
  try {
    return await mod.getCapabilities();
  } catch {
    return {
      supported: true,
      promotedSupported: false,
      canPostPromoted: false,
      apiLevel: typeof Platform.Version === 'number' ? Platform.Version : 0,
    };
  }
}

export async function openAndroidLiveActivitySettings(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.openLiveUpdatesSettings();
  } catch {
    return false;
  }
}

export async function startOrUpdateAndroidLiveActivity(
  payload: LiveActivityPayload
): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    const maxP = Math.max(1, Math.round(payload.maxProgress ?? 100));
    const curP = Math.max(0, Math.min(maxP, Math.round(payload.progress ?? 0)));
    return await mod.startOrUpdate(
      payload.title,
      payload.body,
      (payload.shortChipText || '').slice(0, 7),
      curP,
      maxP,
      payload.accentHex || '#0A84FF',
      true
    );
  } catch {
    return false;
  }
}

export async function stopAndroidLiveActivity(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.stop();
  } catch {
    return false;
  }
}
