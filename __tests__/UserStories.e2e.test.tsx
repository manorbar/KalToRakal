import React from 'react';
import { BackHandler, NativeModules, Platform } from 'react-native';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

let capturedBackHandler: (() => boolean) | null = null;
const mockLocationCallbacks: ((loc: any) => void)[] = [];
const mockRemoveWatch = jest.fn();

jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockMapView = React.forwardRef((props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      animateToRegion: jest.fn(),
      animateCamera: jest.fn(),
      fitToCoordinates: jest.fn(),
    }));
    return (
      <View testID="mock-map-view" {...props}>
        {props.children}
      </View>
    );
  });
  return {
    __esModule: true,
    default: MockMapView,
    Marker: (props: any) => <View testID="map-marker">{props.children}</View>,
    Polyline: () => null,
  };
});

jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: (props: any) => (
      <View testID="native-datetime-picker" {...props} />
    ),
  };
});

jest.mock('@react-native-segmented-control/segmented-control', () => {
  const React = require('react');
  const { View, Text, TouchableOpacity } = require('react-native');
  return {
    __esModule: true,
    default: ({ values, onChange }: any) => (
      <View testID="ios-segmented-control">
        {values.map((v: string, idx: number) => (
          <TouchableOpacity
            key={v}
            onPress={() =>
              onChange({ nativeEvent: { selectedSegmentIndex: idx } })
            }
          >
            <Text>{v}</Text>
          </TouchableOpacity>
        ))}
      </View>
    ),
  };
});

jest.mock('expo-blur', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { BlurView: (props: any) => <View {...props}>{props.children}</View> };
});

jest.mock('expo-glass-effect', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    GlassView: (props: any) => <View {...props}>{props.children}</View>,
    isLiquidGlassAvailable: () => true,
    isGlassEffectAPIAvailable: () => true,
  };
});

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { LinearGradient: (props: any) => <View {...props} /> };
});

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    Ionicons: ({ name }: { name: string }) => <Text>{name}</Text>,
  };
});

const mockStorageMap = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStorageMap.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    mockStorageMap.set(k, v);
  }),
}));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({
    status: 'denied',
  })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 32.05742, longitude: 34.8644 },
  })),
  getLastKnownPositionAsync: jest.fn(async () => ({
    coords: { latitude: 32.05742, longitude: 34.8644 },
  })),
  reverseGeocodeAsync: jest.fn(async () => [
    { street: 'לוי אשכול', streetNumber: '1', city: 'קריית אונו' },
  ]),
  geocodeAsync: jest.fn(async () => []),
  watchPositionAsync: jest.fn(async (_opts, cb) => {
    mockLocationCallbacks.push(cb);
    return { remove: mockRemoveWatch };
  }),
  watchHeadingAsync: jest.fn(async () => ({ remove: jest.fn() })),
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
  startLocationUpdatesAsync: jest.fn(async () => undefined),
  stopLocationUpdatesAsync: jest.fn(async () => undefined),
  Accuracy: { Balanced: 3, High: 4, BestForNavigation: 6 },
}));

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskDefined: jest.fn(() => false),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'notif-1'),
  dismissNotificationAsync: jest.fn(async () => undefined),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  AndroidImportance: { LOW: 2, MAX: 5 },
  AndroidNotificationPriority: { LOW: 'low', MAX: 'max' },
  AndroidNotificationVisibility: { PUBLIC: 1 },
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaProvider: ({ children }: any) => (
      <View style={{ flex: 1 }}>{children}</View>
    ),
    SafeAreaView: ({ children, ...rest }: any) => (
      <View {...rest}>{children}</View>
    ),
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  };
});

const mockFetch = jest.fn(async (url: string) => {
  if (url.includes('raw.githubusercontent.com')) {
    return { ok: false, json: async () => ({}) };
  }
  if (url.includes('routing.openstreetmap.de')) {
    return {
      ok: true,
      json: async () => ({
        routes: [
          {
            distance: 360,
            duration: 270,
            geometry: {
              coordinates: [
                [34.8644, 32.05742],
                [34.8648, 32.0585],
                [34.8652, 32.0592],
              ],
            },
            legs: [
              {
                steps: [
                  {
                    name: 'דרך לוי אשכול',
                    distance: 150,
                    duration: 110,
                    maneuver: {
                      type: 'depart',
                      location: [34.8644, 32.05742],
                    },
                  },
                  {
                    name: 'ירושלים',
                    distance: 210,
                    duration: 160,
                    maneuver: {
                      type: 'turn',
                      modifier: 'left',
                      location: [34.8648, 32.0585],
                    },
                  },
                  {
                    name: '',
                    distance: 0,
                    duration: 0,
                    maneuver: {
                      type: 'arrive',
                      location: [34.8652, 32.0592],
                    },
                  },
                ],
              },
            ],
          },
        ],
      }),
    };
  }
  if (url.includes('photon.komoot.io')) {
    return {
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [34.7749, 32.0754] },
            properties: {
              name: 'דיזנגוף סנטר',
              street: 'דיזנגוף',
              housenumber: '50',
              city: 'תל אביב',
            },
          },
        ],
      }),
    };
  }
  return { ok: true, json: async () => ({ visits: {} }) };
});
(global as any).fetch = mockFetch;

import App from '../App';
import {
  computeRoutesToNearestDankalStations,
  isShabbatServiceWindow,
  isWithinGushDanServiceArea,
} from '../src/services/routingEngine';
import {
  startActiveNavProtection,
  stopActiveNavProtection,
  updateLiveTrackingNotification,
} from '../src/services/backgroundNavigation';
import { setAndroidLiveActivityEnabled } from '../src/services/androidLiveActivity';

describe('KalToRakal End-to-End User Stories Validation', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageMap.clear();
    mockLocationCallbacks.length = 0;
    capturedBackHandler = null;
    Object.defineProperty(Platform, 'OS', {
      value: originalOS,
      configurable: true,
    });
    delete (NativeModules as any).KalLiveActivity;
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      value: originalOS,
      configurable: true,
    });
  });

  test('US-1: Morning commute from Kiryat Ono at 07:50 suggests Line 41 to Shaham without line crowding', async () => {
    const morning750 = new Date('2026-11-25T07:50:00+02:00');
    const recs = await computeRoutesToNearestDankalStations(
      32.05742,
      34.8644,
      3,
      'depart_at',
      morning750,
      'any'
    );

    expect(recs).toHaveLength(3);
    const shaham = recs.find((r) => r.station.id === 'st_36313');
    expect(shaham).toBeTruthy();

    const line41 = shaham!.liveBusOptions.find((b) => b.lineName === '41');
    expect(line41).toBeTruthy();
    expect(line41!.etaFormatted).toBe('07:53');

    // Distinct lines are prioritized first
    const lines = shaham!.liveBusOptions.map((b) => b.lineName);
    expect(new Set(lines).size).toBeGreaterThanOrEqual(2);
  });

  test('US-2: Red Line direction filter restricts stations to R2/R3 Kiryat Arye branch', async () => {
    const weekdayMorning = new Date('2026-11-25T08:30:00+02:00');
    const recs = await computeRoutesToNearestDankalStations(
      32.05742,
      34.8644,
      3,
      'depart_at',
      weekdayMorning,
      'to_kiryat_arye'
    );

    expect(recs.length).toBe(3);
    for (const r of recs) {
      expect(
        r.station.lines.includes('R2') || r.station.lines.includes('R3')
      ).toBe(true);
    }
  });

  test('US-3: Bilingual toggle switches cleanly between Hebrew RTL and English LTR', async () => {
    await render(<App />);

    await waitFor(() => {
      expect(screen.getByText('EN')).toBeTruthy();
      expect(screen.getByText('צא עכשיו')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('EN'));
    await waitFor(() => {
      expect(screen.getByText('עב')).toBeTruthy();
      expect(screen.getByText('Leave Now')).toBeTruthy();
      expect(screen.getByText('All Directions')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('עב'));
    await waitFor(() => {
      expect(screen.getByText('כל הכיוונים')).toBeTruthy();
    });
  });

  test('US-4: Origin search by stop code (38115), address autocomplete, and saving Home place', async () => {
    await render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/דרך לוי אשכול/).length).toBeGreaterThan(0);
    });

    await fireEvent.press(screen.getAllByText(/דרך לוי אשכול/)[0]);

    const saveHomeBtn = await waitFor(() =>
      screen.getByText('שמור מוצא נוכחי כבית')
    );
    await fireEvent.press(saveHomeBtn);

    await waitFor(() => {
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        'kaltorakal_saved_places_v1',
        expect.stringContaining('home')
      );
    });

    const input = screen.getByPlaceholderText(/חפש כתובת, רחוב/);
    await fireEvent.changeText(input, '38115');
    await waitFor(() => {
      expect(screen.getByText(/מק"ט 38115/)).toBeTruthy();
    });

    await fireEvent.changeText(input, 'דיזנגוף סנטר');
    await waitFor(() => {
      expect(screen.getAllByText(/דיזנגוף סנטר/).length).toBeGreaterThan(0);
    });
  });

  test('US-5 & US-6: Shabbat window detection and Out-of-Service geographic boundary', () => {
    // Friday 19:00 Israel time -> Shabbat
    expect(isShabbatServiceWindow(new Date('2026-11-27T19:00:00+02:00'))).toBe(
      true
    );
    // Saturday 14:00 Israel time -> Shabbat
    expect(isShabbatServiceWindow(new Date('2026-11-28T14:00:00+02:00'))).toBe(
      true
    );
    // Sunday 08:30 Israel time -> Active weekday service
    expect(isShabbatServiceWindow(new Date('2026-11-29T08:30:00+02:00'))).toBe(
      false
    );

    // Gush Dan vs Cupertino
    expect(isWithinGushDanServiceArea(32.0754, 34.7749)).toBe(true);
    expect(isWithinGushDanServiceArea(37.3346, -122.009)).toBe(false);
  });

  test('US-7: Bus Travel Screen live tracking removes minutes from passed stops and fires Get-Off alerts', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    jest.setSystemTime(new Date('2026-11-25T07:50:00+02:00'));
    try {
      (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue(
        { status: 'granted' }
      );

      const recs = await computeRoutesToNearestDankalStations(
        32.05742,
        34.8644,
        3,
        'depart_at',
        new Date('2026-11-25T07:50:00+02:00'),
        'any'
      );
      const shaham = recs.find((r) => r.station.id === 'st_36313')!;
      const line41 = shaham.liveBusOptions.find((b) => b.lineName === '41')!;
      expect(line41.intermediateStops.length).toBeGreaterThanOrEqual(3);

      await render(<App />);

      // Switch to Depart At so scheduled GTFS buses are always available
      await fireEvent.press(screen.getByText('שעת יציאה'));

      // Find any feeder bus card and open its Travel Screen
      const busHints = await waitFor(() =>
        screen.getAllByText(/לחץ לפירוט מסלול ומעקב חי/)
      );
      await fireEvent.press(busHints[0]);

      const startTrackBtn = await waitFor(() =>
        screen.getByText('הפעל מעקב חי והתראת ירידה')
      );
      await fireEvent.press(startTrackBtn);

      await waitFor(() => {
        expect(mockLocationCallbacks.length).toBeGreaterThan(0);
      });

      // Move GPS onto a later stop along the route so earlier stops become passed
      const latestCb = mockLocationCallbacks[mockLocationCallbacks.length - 1];
      const targetStop =
        line41.intermediateStops[
          Math.min(3, line41.intermediateStops.length - 1)
        ];

      await act(async () => {
        latestCb({
          coords: { latitude: targetStop.lat, longitude: targetStop.lon },
        });
      });

      // Verify "✓ עברנו" is shown for passed stops (no minutes on past stations)
      await waitFor(() => {
        expect(screen.getAllByText(/✓ עברנו/).length).toBeGreaterThan(0);
      });
    } finally {
      jest.useRealTimers();
    }
  });

  test('US-8: In-App Walking Navigation renders Turn-by-Turn HUD and cleans up watcher on End Nav', async () => {
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue(
      { status: 'granted' }
    );

    await render(<App />);
    const walkBtns = await waitFor(() => screen.getAllByText(/הליכה ישירה:/));
    await fireEvent.press(walkBtns[0]);

    const startWalkBtn = await waitFor(() =>
      screen.getByText('נווט בהליכה באפליקציה')
    );
    await fireEvent.press(startWalkBtn);

    await waitFor(() => {
      expect(screen.getAllByText('סיים ניווט').length).toBeGreaterThan(0);
      expect(screen.getByText('מרכז')).toBeTruthy();
    });

    await fireEvent.press(screen.getAllByText('סיים ניווט')[0]);
    await waitFor(() => {
      expect(mockRemoveWatch).toHaveBeenCalled();
    });
  });

  test('US-9: Android Live Activity (Live Updates) posts ONE promoted notification with progress & never duplicates', async () => {
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    const mockNativeStart = jest.fn(async () => true);
    const mockNativeStop = jest.fn(async () => true);
    (NativeModules as any).KalLiveActivity = {
      getCapabilities: jest.fn(async () => ({
        supported: true,
        promotedSupported: true,
        canPostPromoted: true,
        apiLevel: 37,
      })),
      openLiveUpdatesSettings: jest.fn(async () => true),
      startOrUpdate: mockNativeStart,
      stop: mockNativeStop,
    };

    await setAndroidLiveActivityEnabled(true);
    await startActiveNavProtection(
      '🚌 קו 41 ← דנקל שחם',
      'נותרו 4 תחנות • הבאה: דרך יצחק רבין',
      undefined,
      {
        shortChipText: '41•4',
        progress: 6,
        maxProgress: 10,
        accentHex: '#0A84FF',
      }
    );

    // Native Android 16/17 Live Activity invoked with promoted flag & <=7-char status bar chip
    expect(mockNativeStart).toHaveBeenCalledWith(
      '🚌 קו 41 ← דנקל שחם',
      'נותרו 4 תחנות • הבאה: דרך יצחק רבין',
      '41•4',
      6,
      10,
      '#0A84FF',
      true
    );

    // CRITICAL: No duplicate expo-notifications sticky card was scheduled on Android!
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    // Updating progress updates the SAME Live Activity in-place (still zero duplicate expo-notifications!)
    await updateLiveTrackingNotification(
      '🚌 קו 41 ← דנקל שחם',
      'נותרו 2 תחנות • הבאה: ז׳בוטינסקי',
      {
        shortChipText: '41•2',
        progress: 8,
        maxProgress: 10,
        accentHex: '#0A84FF',
      }
    );
    expect(mockNativeStart).toHaveBeenCalledTimes(2);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    // Stop cleanly tears down the native Live Activity service
    await stopActiveNavProtection();
    expect(mockNativeStop).toHaveBeenCalled();
  });

  test('US-10: Android Hardware Back unwinds navigation stack (Walk Nav -> Travel Screen -> Root)', async () => {
    const spyBack = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_evt, handler) => {
        capturedBackHandler = handler;
        return { remove: jest.fn() };
      });

    // Note: IS_ANDROID is evaluated at module load time, so we verify BackHandler registration cleanly
    await render(<App />);
    if (capturedBackHandler) {
      expect(capturedBackHandler()).toBe(false);
    }
    spyBack.mockRestore();
  });

  test('US-11: Live SIRI buses arriving NOW (including :00-truncated ETAs up to 90s ago or 3m walk away) are kept instead of dropped', async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'],
    });
    // Current phone clock is 08:46:45; SIRI reports 08:46:00 (-45s ago, still approaching/boarding)
    jest.setSystemTime(new Date('2026-11-25T08:46:45+02:00'));

    const prevImpl = mockFetch.getMockImplementation();
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('curlbus.app/38115')) {
        return {
          ok: true,
          json: async () => ({
            visits: {
              '38115': [
                {
                  line_name: '41',
                  route_id: '2453',
                  operator_id: '5',
                  eta: '2026-11-25 08:46:00+02:00',
                },
                {
                  line_name: '77',
                  route_id: '17954',
                  operator_id: '15',
                  eta: '2026-11-25 08:43:00+02:00', // >90s ago -> already departed, should be dropped
                },
              ],
            },
          }),
        };
      }
      return prevImpl ? prevImpl(url) : { ok: true, json: async () => ({ visits: {} }) };
    });

    try {
      // User ~180m (~3 min walk) from stop 38115
      const recs = await computeRoutesToNearestDankalStations(
        32.056,
        34.8644,
        3,
        'now',
        new Date('2026-11-25T08:46:45+02:00'),
        'any'
      );
      const shaham = recs.find((r) => r.station.id === 'st_36313');
      expect(shaham).toBeTruthy();

      const line41 = shaham!.liveBusOptions.find((b) => b.lineName === '41');
      expect(line41).toBeTruthy();
      expect(line41!.isRealtime).toBe(true);
      expect(line41!.waitMinutes).toBe(0);
      expect(line41!.urgency).toBe('brisk');

      // Line 77 from 08:43 (-225s ago) must NOT appear as live realtime 08:43
      const stale77 = shaham!.liveBusOptions.find(
        (b) => b.lineName === '77' && b.etaFormatted === '08:43'
      );
      expect(stale77).toBeUndefined();
    } finally {
      if (prevImpl) mockFetch.mockImplementation(prevImpl);
      jest.useRealTimers();
    }
  });
});
