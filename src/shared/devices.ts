import type {
  BrowserProfile,
  DeviceCategory,
  DeviceFoldVariant,
  DevicePreset,
  TlsPresetId,
  UserAgentPreset,
} from './types';

export const MAX_USER_AGENT_LENGTH = 1024;
export const MIN_VIEWPORT_WIDTH = 240;
export const MAX_VIEWPORT_WIDTH = 3840;
export const MIN_VIEWPORT_HEIGHT = 240;
export const MAX_VIEWPORT_HEIGHT = 2160;
export const MIN_DEVICE_SCALE_FACTOR = 1;
export const MAX_DEVICE_SCALE_FACTOR = 4;
export const MAX_CUSTOM_DEVICE_PRESETS = 100;
export const MAX_DEVICE_PRESET_NAME_LENGTH = 64;

export type DeviceCategoryFilter = DeviceCategory | 'all' | 'custom';

export const DEVICE_CATEGORIES: Array<{ id: DeviceCategoryFilter; label: string }> = [
  { id: 'all', label: 'All Devices' },
  { id: 'custom', label: 'Custom' },
  { id: 'mobile', label: 'Mobile' },
  { id: 'tablet', label: 'Tablet' },
  { id: 'foldable', label: 'Foldable' },
  { id: 'desktop', label: 'Desktop' },
  { id: 'bot', label: 'Bots & CLI' },
];

export const USER_AGENT_PRESETS: UserAgentPreset[] = [
  // Desktop Browsers
  {
    id: 'chrome-mac',
    label: 'Chrome 134 · macOS Desktop',
    shortLabel: 'Chrome 134 (macOS)',
    category: 'desktop',
    browser: 'Chrome 134',
    os: 'macOS Sequoia',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    isMobile: false,
  },
  {
    id: 'chrome-win',
    label: 'Chrome 134 · Windows 11',
    shortLabel: 'Chrome 134 (Win 11)',
    category: 'desktop',
    browser: 'Chrome 134',
    os: 'Windows 11',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Win32',
    isMobile: false,
  },
  {
    id: 'firefox-linux',
    label: 'Firefox 136 · Linux Desktop',
    shortLabel: 'Firefox 136 (Linux)',
    category: 'desktop',
    browser: 'Firefox 136',
    os: 'Linux x86_64',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0',
    platform: 'Linux x86_64',
    isMobile: false,
  },
  {
    id: 'safari-ios',
    label: 'Safari 18 · iPhone 16 Pro',
    shortLabel: 'Safari 18 (iPhone)',
    category: 'mobile',
    browser: 'Safari 18',
    os: 'iOS 18.3',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    isMobile: true,
  },
  {
    id: 'chrome-android',
    label: 'Chrome 134 · Pixel 9 Android',
    shortLabel: 'Chrome 134 (Pixel 9)',
    category: 'mobile',
    browser: 'Chrome 134',
    os: 'Android 15',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    isMobile: true,
  },
  {
    id: 'safari-mac',
    label: 'Safari 18.3 · macOS Sequoia',
    shortLabel: 'Safari 18 (macOS)',
    category: 'desktop',
    browser: 'Safari 18.3',
    os: 'macOS Sequoia',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
    platform: 'MacIntel',
    isMobile: false,
  },
  {
    id: 'edge-win',
    label: 'Edge 134 · Windows 11',
    shortLabel: 'Edge 134 (Win 11)',
    category: 'desktop',
    browser: 'Edge 134',
    os: 'Windows 11',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0',
    platform: 'Win32',
    isMobile: false,
  },
  {
    id: 'edge-mac',
    label: 'Edge 134 · macOS Desktop',
    shortLabel: 'Edge 134 (macOS)',
    category: 'desktop',
    browser: 'Edge 134',
    os: 'macOS Sequoia',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0',
    platform: 'MacIntel',
    isMobile: false,
  },
  {
    id: 'firefox-win',
    label: 'Firefox 136 · Windows 11',
    shortLabel: 'Firefox 136 (Win 11)',
    category: 'desktop',
    browser: 'Firefox 136',
    os: 'Windows 11',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0',
    platform: 'Win32',
    isMobile: false,
  },
  {
    id: 'firefox-mac',
    label: 'Firefox 136 · macOS Desktop',
    shortLabel: 'Firefox 136 (macOS)',
    category: 'desktop',
    browser: 'Firefox 136',
    os: 'macOS Sequoia',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0',
    platform: 'MacIntel',
    isMobile: false,
  },
  {
    id: 'chrome-linux',
    label: 'Chrome 134 · Linux Workstation',
    shortLabel: 'Chrome 134 (Linux)',
    category: 'desktop',
    browser: 'Chrome 134',
    os: 'Linux x86_64',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    isMobile: false,
  },
  {
    id: 'opera-win',
    label: 'Opera 117 · Windows 11',
    shortLabel: 'Opera 117 (Win 11)',
    category: 'desktop',
    browser: 'Opera 117',
    os: 'Windows 11',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 OPR/117.0.0.0',
    platform: 'Win32',
    isMobile: false,
  },
  // Mobile & Tablet Browsers
  {
    id: 'chrome-ios',
    label: 'Chrome 134 · iPhone iOS 18',
    shortLabel: 'Chrome 134 (iPhone)',
    category: 'mobile',
    browser: 'Chrome iOS',
    os: 'iOS 18.3',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/134.0.6998.33 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    isMobile: true,
  },
  {
    id: 'samsung-android',
    label: 'Samsung Internet 27 · Galaxy S25 Ultra',
    shortLabel: 'Samsung 27 (Galaxy)',
    category: 'mobile',
    browser: 'Samsung Internet',
    os: 'Android 15',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    isMobile: true,
  },
  {
    id: 'firefox-android',
    label: 'Firefox 136 · Android Mobile',
    shortLabel: 'Firefox 136 (Android)',
    category: 'mobile',
    browser: 'Firefox Mobile',
    os: 'Android 15',
    userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:136.0) Gecko/136.0 Firefox/136.0',
    platform: 'Linux armv8l',
    isMobile: true,
  },
  {
    id: 'safari-ipados',
    label: 'Safari 18 · iPad Pro (iPadOS 18)',
    shortLabel: 'Safari 18 (iPad)',
    category: 'tablet',
    browser: 'Safari 18',
    os: 'iPadOS 18.3',
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPad',
    isMobile: true,
  },
  {
    id: 'chrome-android-tablet',
    label: 'Chrome 134 · Galaxy Tab S9 Android',
    shortLabel: 'Chrome 134 (Tab S9)',
    category: 'tablet',
    browser: 'Chrome 134',
    os: 'Android 14',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Linux armv8l',
    isMobile: true,
  },
  // Crawlers & CLI
  {
    id: 'googlebot-desktop',
    label: 'Googlebot Desktop (Chromium)',
    shortLabel: 'Googlebot Desktop',
    category: 'bot',
    browser: 'Googlebot',
    os: 'Crawler',
    userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    platform: 'Linux x86_64',
    isMobile: false,
  },
  {
    id: 'googlebot-mobile',
    label: 'Googlebot Smartphone (Android)',
    shortLabel: 'Googlebot Mobile',
    category: 'bot',
    browser: 'Googlebot Mobile',
    os: 'Android Crawler',
    userAgent:
      'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.88 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    platform: 'Linux armv8l',
    isMobile: true,
  },
  {
    id: 'curl-cli',
    label: 'curl 8.11 · API CLI Client',
    shortLabel: 'curl 8.11 CLI',
    category: 'bot',
    browser: 'curl',
    os: 'CLI',
    userAgent: 'curl/8.11.1',
    platform: 'Linux x86_64',
    isMobile: false,
  },
];

export const DEVICE_PRESETS: DevicePreset[] = [
  // Mobile Phones
  {
    id: 'iphone-16-pro-max',
    name: 'iPhone 16 Pro Max',
    category: 'mobile',
    vendor: 'Apple',
    os: 'iOS 18.3',
    browser: 'Safari 18',
    width: 440,
    height: 956,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    hardwareConcurrency: 6,
    deviceMemory: 8,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (A18 Pro Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'iphone-16-pro',
    name: 'iPhone 16 Pro',
    category: 'mobile',
    vendor: 'Apple',
    os: 'iOS 18.3',
    browser: 'Safari 18',
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    hardwareConcurrency: 6,
    deviceMemory: 8,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (A18 Pro Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'iphone-14-15',
    name: 'iPhone 14 / 15',
    category: 'mobile',
    vendor: 'Apple',
    os: 'iOS 18.2',
    browser: 'Safari 18',
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    hardwareConcurrency: 6,
    deviceMemory: 6,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'iphone-se-3',
    name: 'iPhone SE (3rd Gen)',
    category: 'mobile',
    vendor: 'Apple',
    os: 'iOS 18.2',
    browser: 'Safari 18',
    width: 375,
    height: 667,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    hardwareConcurrency: 6,
    deviceMemory: 4,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (A15 Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'pixel-9-pro',
    name: 'Google Pixel 9 Pro',
    category: 'mobile',
    vendor: 'Google',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 412,
    height: 915,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 16,
    webglVendor: 'Google Inc. (ARM)',
    webglRenderer: 'ANGLE (ARM, Mali-G715, OpenGL ES 3.2)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'pixel-8',
    name: 'Google Pixel 8',
    category: 'mobile',
    vendor: 'Google',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Google Inc. (ARM)',
    webglRenderer: 'ANGLE (ARM, Immortalis-G715s, OpenGL ES 3.2)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'galaxy-s25-ultra',
    name: 'Samsung Galaxy S25 Ultra',
    category: 'mobile',
    vendor: 'Samsung',
    os: 'Android 15',
    browser: 'Samsung Internet 27',
    width: 412,
    height: 915,
    deviceScaleFactor: 3.5,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 12,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 830',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'galaxy-s24',
    name: 'Samsung Galaxy S24',
    category: 'mobile',
    vendor: 'Samsung',
    os: 'Android 14',
    browser: 'Chrome 134',
    width: 360,
    height: 780,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 750',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'oneplus-13',
    name: 'OnePlus 13',
    category: 'mobile',
    vendor: 'OnePlus',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 412,
    height: 919,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; CPH2655) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 16,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 830',
    tlsPreset: 'chrome-134',
  },

  // Tablets
  {
    id: 'ipad-pro-13',
    name: 'iPad Pro 13" (M4)',
    category: 'tablet',
    vendor: 'Apple',
    os: 'iPadOS 18.3',
    browser: 'Safari 18',
    width: 1032,
    height: 1376,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPad',
    hardwareConcurrency: 10,
    deviceMemory: 8,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (Apple M4 Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'ipad-air-11',
    name: 'iPad Air 11"',
    category: 'tablet',
    vendor: 'Apple',
    os: 'iPadOS 18.3',
    browser: 'Safari 18',
    width: 820,
    height: 1180,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPad',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (Apple M2 Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'ipad-mini',
    name: 'iPad Mini (7th Gen)',
    category: 'tablet',
    vendor: 'Apple',
    os: 'iPadOS 18.3',
    browser: 'Safari 18',
    width: 744,
    height: 1133,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    platform: 'iPad',
    hardwareConcurrency: 6,
    deviceMemory: 8,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple GPU (A17 Pro Metal)',
    tlsPreset: 'safari-18',
  },
  {
    id: 'galaxy-tab-s9',
    name: 'Samsung Galaxy Tab S9',
    category: 'tablet',
    vendor: 'Samsung',
    os: 'Android 14',
    browser: 'Chrome 134',
    width: 800,
    height: 1280,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 740',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'surface-pro-9',
    name: 'Microsoft Surface Pro 9',
    category: 'tablet',
    vendor: 'Microsoft',
    os: 'Windows 11',
    browser: 'Edge 134',
    width: 912,
    height: 1368,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0',
    platform: 'Win32',
    hardwareConcurrency: 10,
    deviceMemory: 16,
    webglVendor: 'Google Inc. (Intel)',
    webglRenderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)',
    tlsPreset: 'chrome-134',
  },

  // Foldable & Dual-Screen Devices
  {
    id: 'galaxy-z-fold-6',
    name: 'Samsung Galaxy Z Fold 6 (Unfolded)',
    category: 'foldable',
    vendor: 'Samsung',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 717,
    height: 882,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 12,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 750',
    tlsPreset: 'chrome-134',
    foldVariant: 'book',
  },
  {
    id: 'galaxy-z-fold-6-cover',
    name: 'Samsung Galaxy Z Fold 6 (Cover)',
    category: 'foldable',
    vendor: 'Samsung',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 344,
    height: 882,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 12,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 750',
    tlsPreset: 'chrome-134',
    foldVariant: 'cover',
  },
  {
    id: 'galaxy-z-flip-6',
    name: 'Samsung Galaxy Z Flip 6',
    category: 'foldable',
    vendor: 'Samsung',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 412,
    height: 1004,
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-F741B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 12,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 750',
    tlsPreset: 'chrome-134',
    foldVariant: 'clamshell',
  },
  {
    id: 'pixel-9-pro-fold',
    name: 'Google Pixel 9 Pro Fold (Unfolded)',
    category: 'foldable',
    vendor: 'Google',
    os: 'Android 15',
    browser: 'Chrome 134',
    width: 853,
    height: 905,
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 16,
    webglVendor: 'Google Inc. (ARM)',
    webglRenderer: 'ANGLE (ARM, Mali-G715, OpenGL ES 3.2)',
    tlsPreset: 'chrome-134',
    foldVariant: 'book',
  },
  {
    id: 'surface-duo-2',
    name: 'Microsoft Surface Duo 2 (Dual-Screen)',
    category: 'foldable',
    vendor: 'Microsoft',
    os: 'Android 12L',
    browser: 'Edge 134',
    width: 1114,
    height: 720,
    deviceScaleFactor: 2.5,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; Surface Duo 2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36 EdgA/134.0.0.0',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 660',
    tlsPreset: 'chrome-134',
    foldVariant: 'dual-screen',
  },
  {
    id: 'oneplus-open',
    name: 'OnePlus Open (Unfolded)',
    category: 'foldable',
    vendor: 'OnePlus',
    os: 'Android 14',
    browser: 'Chrome 134',
    width: 812,
    height: 882,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; CPH2551) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    hardwareConcurrency: 8,
    deviceMemory: 16,
    webglVendor: 'Qualcomm',
    webglRenderer: 'Adreno (TM) 740',
    tlsPreset: 'chrome-134',
    foldVariant: 'book',
  },

  // Desktop & Laptops
  {
    id: 'macbook-air-13',
    name: 'MacBook Air 13" · Chrome',
    category: 'desktop',
    vendor: 'Apple',
    os: 'macOS Sequoia',
    browser: 'Chrome 134',
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    webglVendor: 'Google Inc. (Apple)',
    webglRenderer: 'ANGLE (Apple, Apple M3, OpenGL 4.1)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'macbook-pro-14',
    name: 'MacBook Pro 14" · Safari',
    category: 'desktop',
    vendor: 'Apple',
    os: 'macOS Sequoia',
    browser: 'Safari 18.3',
    width: 1512,
    height: 982,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
    platform: 'MacIntel',
    hardwareConcurrency: 12,
    deviceMemory: 16,
    webglVendor: 'Apple Inc.',
    webglRenderer: 'Apple M3 Pro',
    tlsPreset: 'safari-18',
  },
  {
    id: 'windows-11-fhd',
    name: 'Windows 11 Desktop · 1080p',
    category: 'desktop',
    vendor: 'PC',
    os: 'Windows 11',
    browser: 'Chrome 134',
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Win32',
    hardwareConcurrency: 16,
    deviceMemory: 16,
    webglVendor: 'Google Inc. (NVIDIA)',
    webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'windows-11-edge-laptop',
    name: 'Windows 11 Laptop · Edge',
    category: 'desktop',
    vendor: 'PC',
    os: 'Windows 11',
    browser: 'Edge 134',
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0',
    platform: 'Win32',
    hardwareConcurrency: 12,
    deviceMemory: 16,
    webglVendor: 'Google Inc. (Intel)',
    webglRenderer: 'ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'linux-firefox-workstation',
    name: 'Linux Workstation · Firefox',
    category: 'desktop',
    vendor: 'Linux',
    os: 'Ubuntu 24.04',
    browser: 'Firefox 136',
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0',
    platform: 'Linux x86_64',
    hardwareConcurrency: 8,
    deviceMemory: 16,
    webglVendor: 'Mesa',
    webglRenderer: 'AMD Radeon RX 7800 XT (radeonsi, navi32, LLVM 18)',
    tlsPreset: 'firefox-136',
  },
  {
    id: 'compact-laptop-hd',
    name: 'Compact Laptop · 1366×768',
    category: 'desktop',
    vendor: 'PC',
    os: 'Windows 11',
    browser: 'Chrome 134',
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Win32',
    hardwareConcurrency: 4,
    deviceMemory: 8,
    webglVendor: 'Google Inc. (Intel)',
    webglRenderer: 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'ultrawide-desktop',
    name: 'Ultrawide Monitor · 2560×1080',
    category: 'desktop',
    vendor: 'PC',
    os: 'Windows 11',
    browser: 'Chrome 134',
    width: 2560,
    height: 1080,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    platform: 'Win32',
    hardwareConcurrency: 16,
    deviceMemory: 32,
    webglVendor: 'Google Inc. (NVIDIA)',
    webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11)',
    tlsPreset: 'chrome-134',
  },

  // Bots & Crawlers
  {
    id: 'googlebot-desktop',
    name: 'Googlebot Desktop',
    category: 'bot',
    vendor: 'Google',
    os: 'Crawler',
    browser: 'Googlebot 2.1',
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    platform: 'Linux x86_64',
    hardwareConcurrency: 4,
    deviceMemory: 4,
    webglVendor: 'Google Inc.',
    webglRenderer: 'Google SwiftShader',
    tlsPreset: 'chrome-134',
  },
  {
    id: 'googlebot-smartphone',
    name: 'Googlebot Smartphone',
    category: 'bot',
    vendor: 'Google',
    os: 'Android Crawler',
    browser: 'Googlebot Mobile',
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.88 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    platform: 'Linux armv8l',
    hardwareConcurrency: 4,
    deviceMemory: 4,
    webglVendor: 'Google Inc.',
    webglRenderer: 'Google SwiftShader',
    tlsPreset: 'chrome-134',
  },
];

export function sanitizeUserAgent(raw: string): { valid: boolean; value: string; error?: string } {
  if (typeof raw !== 'string') {
    return { valid: false, value: '', error: 'User-Agent must be a string.' };
  }
  if (/[\r\n\0]/.test(raw)) {
    return { valid: false, value: '', error: 'User-Agent cannot contain newline or null characters.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: '', error: 'User-Agent cannot be empty.' };
  }
  if (trimmed.length > MAX_USER_AGENT_LENGTH) {
    return {
      valid: false,
      value: trimmed.slice(0, MAX_USER_AGENT_LENGTH),
      error: `User-Agent cannot exceed ${MAX_USER_AGENT_LENGTH} characters.`,
    };
  }
  return { valid: true, value: trimmed };
}

export function clampViewportDimension(value: unknown, min: number, max: number, fallback: number): number {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function clampDeviceScaleFactor(value: unknown, fallback = 1): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const clamped = Math.max(MIN_DEVICE_SCALE_FACTOR, Math.min(MAX_DEVICE_SCALE_FACTOR, num));
  return Math.round(clamped * 1000) / 1000;
}

export function resolveProfileDeviceMetrics(profile: BrowserProfile): {
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
} {
  const width = clampViewportDimension(profile.viewportWidth, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, 1280);
  const height = clampViewportDimension(profile.viewportHeight, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT, 800);
  const deviceScaleFactor = clampDeviceScaleFactor(profile.deviceScaleFactor, 1);
  const isMobile = typeof profile.isMobile === 'boolean' ? profile.isMobile : width <= 480;
  const hasTouch = typeof profile.hasTouch === 'boolean' ? profile.hasTouch : isMobile;
  return { width, height, deviceScaleFactor, isMobile, hasTouch };
}

const BUILTIN_DEVICE_ID_SET = new Set(DEVICE_PRESETS.map((d) => d.id));
const VALID_DEVICE_CATEGORIES = new Set<DeviceCategory>(['mobile', 'tablet', 'foldable', 'desktop', 'bot']);
const VALID_FOLD_VARIANTS = new Set<DeviceFoldVariant>(['book', 'clamshell', 'dual-screen', 'cover']);
const VALID_TLS_PRESETS = new Set<TlsPresetId>(['native', 'chrome-134', 'firefox-136', 'safari-18', 'custom']);

function sanitizeShortField(raw: unknown, fallback: string, maxLen = 64): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\0]/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export interface CustomDevicePresetInput {
  id?: string;
  name: string;
  category?: DeviceCategory;
  width: number;
  height: number;
  deviceScaleFactor: number;
  userAgent: string;
  isMobile?: boolean;
  hasTouch?: boolean;
  platform?: string;
  vendor?: string;
  os?: string;
  browser?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  webglVendor?: string;
  webglRenderer?: string;
  tlsPreset?: TlsPresetId;
  foldVariant?: DeviceFoldVariant;
}

export function validateAndNormalizeCustomDevicePreset(
  raw: Partial<CustomDevicePresetInput>,
): { valid: true; preset: DevicePreset } | { valid: false; error: string } {
  const nameRaw = typeof raw?.name === 'string' ? raw.name.replace(/[\r\n\0]/g, '').trim() : '';
  if (!nameRaw) {
    return { valid: false, error: 'Preset name is required.' };
  }
  if (nameRaw.length > MAX_DEVICE_PRESET_NAME_LENGTH) {
    return {
      valid: false,
      error: `Preset name cannot exceed ${MAX_DEVICE_PRESET_NAME_LENGTH} characters.`,
    };
  }

  const widthNum = Math.round(Number(raw?.width));
  if (!Number.isFinite(widthNum) || widthNum < MIN_VIEWPORT_WIDTH || widthNum > MAX_VIEWPORT_WIDTH) {
    return {
      valid: false,
      error: `Viewport width must be between ${MIN_VIEWPORT_WIDTH} and ${MAX_VIEWPORT_WIDTH} px.`,
    };
  }

  const heightNum = Math.round(Number(raw?.height));
  if (!Number.isFinite(heightNum) || heightNum < MIN_VIEWPORT_HEIGHT || heightNum > MAX_VIEWPORT_HEIGHT) {
    return {
      valid: false,
      error: `Viewport height must be between ${MIN_VIEWPORT_HEIGHT} and ${MAX_VIEWPORT_HEIGHT} px.`,
    };
  }

  const dprNum = Number(raw?.deviceScaleFactor);
  if (!Number.isFinite(dprNum) || dprNum < MIN_DEVICE_SCALE_FACTOR || dprNum > MAX_DEVICE_SCALE_FACTOR) {
    return {
      valid: false,
      error: `Device pixel ratio (DPR) must be between ${MIN_DEVICE_SCALE_FACTOR} and ${MAX_DEVICE_SCALE_FACTOR}.`,
    };
  }

  const uaCheck = sanitizeUserAgent(typeof raw?.userAgent === 'string' ? raw.userAgent : '');
  if (!uaCheck.valid) {
    return { valid: false, error: uaCheck.error || 'A valid User-Agent string is required.' };
  }

  const category: DeviceCategory =
    raw?.category && VALID_DEVICE_CATEGORIES.has(raw.category)
      ? raw.category
      : widthNum <= 480
        ? 'mobile'
        : widthNum <= 1024
          ? 'tablet'
          : 'desktop';

  let id = typeof raw?.id === 'string' ? raw.id.trim() : '';
  if (id && BUILTIN_DEVICE_ID_SET.has(id)) {
    return { valid: false, error: 'Custom device preset ID cannot overwrite a built-in preset.' };
  }
  if (id && !/^[a-zA-Z0-9_-]{3,80}$/.test(id)) {
    return { valid: false, error: 'Custom device preset ID contains invalid characters.' };
  }
  if (!id) {
    const slug = nameRaw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    id = `custom-${slug || 'device'}-${Date.now().toString(36)}`;
  }

  const defaultIsMobile = category === 'mobile' || category === 'tablet' || category === 'foldable';
  const isMobile = typeof raw?.isMobile === 'boolean' ? raw.isMobile : defaultIsMobile;
  const hasTouch = typeof raw?.hasTouch === 'boolean' ? raw.hasTouch : isMobile;
  const defaultPlatform =
    category === 'desktop' || category === 'bot'
      ? 'MacIntel'
      : /iPhone/i.test(uaCheck.value)
        ? 'iPhone'
        : /iPad/i.test(uaCheck.value)
          ? 'iPad'
          : 'Linux armv8l';

  const foldVariant: DeviceFoldVariant | undefined =
    category === 'foldable'
      ? raw?.foldVariant && VALID_FOLD_VARIANTS.has(raw.foldVariant)
        ? raw.foldVariant
        : widthNum >= 600
          ? 'book'
          : 'clamshell'
      : undefined;

  const tlsPreset: TlsPresetId =
    raw?.tlsPreset && VALID_TLS_PRESETS.has(raw.tlsPreset) ? raw.tlsPreset : 'chrome-134';
  const now = new Date().toISOString();

  const hwRaw = Math.round(Number(raw?.hardwareConcurrency));
  const memRaw = Math.round(Number(raw?.deviceMemory));

  return {
    valid: true,
    preset: {
      id,
      name: nameRaw,
      category,
      vendor: sanitizeShortField(raw?.vendor, 'Custom'),
      os: sanitizeShortField(raw?.os, isMobile ? 'Mobile OS' : 'Desktop OS'),
      browser: sanitizeShortField(raw?.browser, 'Custom Browser'),
      width: widthNum,
      height: heightNum,
      deviceScaleFactor: Math.round(dprNum * 1000) / 1000,
      isMobile,
      hasTouch,
      userAgent: uaCheck.value,
      platform: sanitizeShortField(raw?.platform, defaultPlatform),
      hardwareConcurrency: Number.isFinite(hwRaw) && hwRaw >= 1 && hwRaw <= 64 ? hwRaw : 8,
      deviceMemory: Number.isFinite(memRaw) && memRaw >= 1 && memRaw <= 64 ? memRaw : 8,
      webglVendor: sanitizeShortField(raw?.webglVendor, 'Google Inc.'),
      webglRenderer: sanitizeShortField(raw?.webglRenderer, 'ANGLE (Custom Device)', 128),
      tlsPreset,
      ...(foldVariant ? { foldVariant } : {}),
      isCustom: true,
      updatedAt: now,
    },
  };
}

export function sanitizeCustomDevicePresets(raw: unknown): DevicePreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: DevicePreset[] = [];
  for (const item of raw) {
    if (valid.length >= MAX_CUSTOM_DEVICE_PRESETS) break;
    if (!item || typeof item !== 'object') continue;
    const res = validateAndNormalizeCustomDevicePreset(item as Partial<CustomDevicePresetInput>);
    if (!res.valid) continue;
    if (seen.has(res.preset.id)) continue;
    seen.add(res.preset.id);
    const existingCreated =
      typeof (item as DevicePreset).createdAt === 'string' ? (item as DevicePreset).createdAt : res.preset.updatedAt;
    valid.push({
      ...res.preset,
      createdAt: existingCreated,
    });
  }
  return valid;
}

export function getAllDevicePresets(customPresets: DevicePreset[] = []): DevicePreset[] {
  if (!customPresets || customPresets.length === 0) return DEVICE_PRESETS;
  return [...customPresets, ...DEVICE_PRESETS];
}

export function findDevicePresetById(
  id?: string | null,
  customPresets: DevicePreset[] = [],
): DevicePreset | undefined {
  if (!id) return undefined;
  return customPresets.find((d) => d.id === id) || DEVICE_PRESETS.find((d) => d.id === id);
}

export function findMatchingDevicePreset(
  profile: BrowserProfile,
  customPresets: DevicePreset[] = [],
): DevicePreset | undefined {
  const catalog = getAllDevicePresets(customPresets);
  if (profile.devicePresetId) {
    const exactId = findDevicePresetById(profile.devicePresetId, customPresets);
    if (
      exactId &&
      ((exactId.width === profile.viewportWidth && exactId.height === profile.viewportHeight) ||
        (exactId.height === profile.viewportWidth && exactId.width === profile.viewportHeight))
    ) {
      return exactId;
    }
  }
  return catalog.find(
    (d) =>
      d.userAgent === profile.userAgent &&
      ((d.width === profile.viewportWidth && d.height === profile.viewportHeight) ||
        (d.height === profile.viewportWidth && d.width === profile.viewportHeight)),
  );
}

export function findMatchingUserAgentPreset(userAgent: string): UserAgentPreset | undefined {
  return USER_AGENT_PRESETS.find((p) => p.userAgent === userAgent);
}

export function summarizeUserAgent(userAgent: string, customPresets: DevicePreset[] = []): string {
  const match = findMatchingUserAgentPreset(userAgent);
  if (match) return match.shortLabel;
  const device = getAllDevicePresets(customPresets).find((d) => d.userAgent === userAgent);
  if (device) return `${device.browser} (${device.name})`;
  const trimmed = (userAgent || '').trim();
  if (!trimmed) return 'Custom UA';
  return trimmed.length > 26 ? `${trimmed.slice(0, 24)}…` : trimmed;
}

export function filterDevicePresets(
  query: string,
  category: DeviceCategoryFilter = 'all',
  customPresets: DevicePreset[] = [],
): DevicePreset[] {
  const q = (query || '').trim().toLowerCase();
  const catalog = getAllDevicePresets(customPresets);
  return catalog.filter((d) => {
    if (category === 'custom') {
      if (!d.isCustom) return false;
    } else if (category !== 'all' && d.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.vendor.toLowerCase().includes(q) ||
      d.os.toLowerCase().includes(q) ||
      d.browser.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      `${d.width}x${d.height}`.includes(q) ||
      `@${d.deviceScaleFactor}x`.includes(q)
    );
  });
}

export interface ApplyDevicePresetOptions {
  syncUserAgent?: boolean;
  syncFingerprint?: boolean;
  orientation?: 'portrait' | 'landscape';
}

export function applyDevicePresetToProfile(
  profile: BrowserProfile,
  preset: DevicePreset,
  options: ApplyDevicePresetOptions = {},
): BrowserProfile {
  const { syncUserAgent = true, syncFingerprint = true, orientation } = options;
  let width = preset.width;
  let height = preset.height;
  if (orientation === 'landscape' && height > width) {
    [width, height] = [height, width];
  } else if (orientation === 'portrait' && width > height) {
    [width, height] = [height, width];
  }

  const nextFingerprint = syncFingerprint
    ? {
        ...profile.fingerprint,
        platform: preset.platform,
        hardwareConcurrency: preset.hardwareConcurrency,
        deviceMemory: preset.deviceMemory,
        webglVendor: preset.webglVendor,
        webglRenderer: preset.webglRenderer,
        screenWidth: width,
        screenHeight: height,
      }
    : {
        ...profile.fingerprint,
        platform: syncUserAgent ? preset.platform : profile.fingerprint.platform,
        screenWidth: width,
        screenHeight: height,
      };

  const nextTlsPreset: TlsPresetId = preset.tlsPreset;
  const nextTls =
    syncFingerprint && profile.tlsFingerprint
      ? {
          ...profile.tlsFingerprint,
          preset: nextTlsPreset,
        }
      : profile.tlsFingerprint;

  return {
    ...profile,
    devicePresetId: preset.id,
    viewportWidth: width,
    viewportHeight: height,
    deviceScaleFactor: preset.deviceScaleFactor,
    isMobile: preset.isMobile,
    hasTouch: preset.hasTouch,
    userAgent: syncUserAgent ? preset.userAgent : profile.userAgent,
    fingerprint: nextFingerprint,
    tlsFingerprint: nextTls,
  };
}

export function rotateDeviceViewport(profile: BrowserProfile): BrowserProfile {
  const nextWidth = clampViewportDimension(profile.viewportHeight, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, 800);
  const nextHeight = clampViewportDimension(profile.viewportWidth, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT, 1280);
  return {
    ...profile,
    viewportWidth: nextWidth,
    viewportHeight: nextHeight,
    fingerprint: {
      ...profile.fingerprint,
      screenWidth: nextWidth,
      screenHeight: nextHeight,
    },
  };
}
