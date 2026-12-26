import type React from 'react';

/**
 * Tajer Bluetooth Barcode Scanner (Douchette) Service
 * Supports:
 * 1. Bluetooth HID (Keyboard Wedge) scanners — universal compatibility (Android, iOS, Windows, macOS, tablets)
 * 2. Web Bluetooth BLE GATT Serial / UART scanners (Chrome/Edge on Android & Desktop)
 */

const SCANNER_BLE_SERVICES = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART (Eyoyo / Netum / Tera BLE)
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / CC2541 BLE Serial
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART
  '0000fff0-0000-1000-8000-00805f9b34fb', // Generic BLE Serial
  '0000ff00-0000-1000-8000-00805f9b34fb', // Generic Serial
  '0000ae00-0000-1000-8000-00805f9b34fb', // Generic Scanner BLE
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE POS
];

export type DouchetteConnectionMode = 'none' | 'ble' | 'hid';

export interface BtScannerStatus {
  connected: boolean;
  mode: DouchetteConnectionMode;
  deviceName: string;
  hidListening: boolean;
  lastScannedCode: string;
  lastScannedAt: string;
}

export interface ConnectDouchetteResult {
  success: boolean;
  mode?: 'ble' | 'hid';
  deviceName?: string;
  info?: string;
  error?: string;
}

type ScanListener = (barcode: string, source: 'ble' | 'hid') => void;
type StatusListener = (status: BtScannerStatus) => void;

const AZERTY_UNSHIFTED_DIGIT_MAP: Record<string, string> = {
  '&': '1',
  'é': '2',
  '"': '3',
  "'": '4',
  '(': '5',
  '§': '6',
  'è': '7',
  '_': '8',
  'ç': '9',
  'à': '0',
};

const SHIFTED_QWERTY_DIGIT_MAP: Record<string, string> = {
  '!': '1',
  '@': '2',
  '#': '3',
  '$': '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
};

const ARABIC_TO_QWERTY_CHAR_MAP: Record<string, string> = {
  'ض': 'q', 'ص': 'w', 'ث': 'e', 'ق': 'r', 'ف': 't', 'غ': 'y', 'ع': 'u', 'ه': 'i', 'خ': 'o', 'ح': 'p',
  'ش': 'a', 'س': 's', 'ي': 'd', 'ب': 'f', 'ل': 'g', 'ا': 'h', 'أ': 'h', 'إ': 'h', 'ت': 'j', 'ن': 'k', 'م': 'l',
  'ئ': 'z', 'ء': 'x', 'ؤ': 'c', 'ر': 'v', 'ى': 'n', 'ة': 'm', 'و': ',', 'ز': '.', 'ظ': '/',
};

/**
 * Normalize a scanned barcode string against common hardware-scanner / OS layout issues:
 * - French / Moroccan AZERTY unshifted number row (&é"'(-è_çà§ -> 1234567890)
 * - Arabic-Indic / Persian numerals (٠-٩, ۰-۹ -> 0-9)
 * - Shifted US-QWERTY symbols (!@#$%^&*() -> 1234567890)
 * - Control chars, directional marks, and GS1/AIM symbology prefixes (]E0, ]C0, etc.)
 * - Optional Arabic keyboard letter mapping (when in barcode-only context)
 */
export function normalizeBarcodeText(
  raw: string,
  options: { mapArabicLetters?: boolean } = {}
): string {
  if (!raw) return '';

  // 1. Remove control characters, replacement chars, and directional/invisible unicode marks
  let text = raw
    .replace(/[\r\n\t\x00-\x1F\x7F\u200E\u200F\u202A-\u202E\uFEFF\uFFFD]/g, '')
    .trim();

  if (!text) return '';

  // 2. Strip leading AIM symbology identifiers if scanner prepends them (e.g. ]E0611..., ]C1...)
  if (/^\][A-Za-z][0-9]/.test(text) && text.length >= 7) {
    text = text.slice(3);
  }

  // 3. Normalize Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits
  text = text
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0));

  // 4. Fix French / Moroccan AZERTY unshifted number row (& é " ' ( - § è _ ç à)
  // Note: '-' is mapped to '6' ONLY when other AZERTY markers or repeated hyphens appear,
  // so valid SKUs like "PRD-100" keep their hyphen.
  const hasAzertyMarkers = /[&é"'(`§è_çà]/.test(text) || /^-{6,}$/.test(text);
  const hasShiftedMarkers = /[!@#$%^*)]/.test(text) && !/[éèçà§"']/.test(text);

  if (hasAzertyMarkers && !hasShiftedMarkers) {
    let out = '';
    for (const ch of text) {
      if (AZERTY_UNSHIFTED_DIGIT_MAP[ch]) {
        out += AZERTY_UNSHIFTED_DIGIT_MAP[ch];
      } else if (ch === '-') {
        out += '6';
      } else if (ch === ')') {
        // On French AZERTY, US-QWERTY '-' key produces ')'
        out += '-';
      } else {
        out += ch;
      }
    }
    text = out;
  } else if (hasShiftedMarkers && /^[!@#$%^&*()]+$/.test(text)) {
    let out = '';
    for (const ch of text) {
      out += SHIFTED_QWERTY_DIGIT_MAP[ch] || ch;
    }
    text = out;
  }

  // 5. Optional Arabic letter layout rescue (for barcode-only inputs when OS is in Arabic)
  if (options.mapArabicLetters && /[\u0600-\u06FF]/.test(text)) {
    text = text.replace(/لا/g, 'b');
    let out = '';
    for (const ch of text) {
      out += ARABIC_TO_QWERTY_CHAR_MAP[ch] || ch;
    }
    text = out;
  }

  return text.trim();
}

/**
 * Resolve the true hardware character from a KeyboardEvent using physical `e.code`
 * so US-QWERTY HID barcode scanners produce exact digits even when the OS keyboard
 * is set to French AZERTY or Arabic.
 */
export function resolveHardwareBarcodeKey(e: {
  code?: string;
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;

  const code = e.code || '';
  const key = e.key || '';

  // Top number row: Digit0..Digit9 always map to '0'..'9' for barcode scanning
  if (/^Digit[0-9]$/.test(code)) {
    if (/^[0-9]$/.test(key)) return key;
    return code.slice(5);
  }

  // Numpad digits & operators
  if (/^Numpad[0-9]$/.test(code)) {
    return code.slice(6);
  }
  if (code === 'NumpadSubtract' || code === 'Minus') {
    if (key === '-' || key === ')' || key === '°') return '-';
  }
  if (code === 'NumpadAdd') return '+';
  if (code === 'NumpadDecimal') return '.';
  if (code === 'NumpadDivide') return '/';
  if (code === 'NumpadMultiply') return '*';

  // If browser gave a clean ASCII single character, use it
  if (key.length === 1 && /^[\x20-\x7E]$/.test(key)) {
    return key;
  }

  // Fallback for non-ASCII keys (e.g. Arabic keyboard letters / French accents)
  if (/^Key[A-Z]$/.test(code)) {
    const ch = code.slice(3);
    return e.shiftKey ? ch : ch.toLowerCase();
  }
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  if (code === 'Equal') return e.shiftKey ? '+' : '=';

  if (key.length === 1) {
    return normalizeBarcodeText(key, { mapArabicLetters: true }) || null;
  }

  return null;
}

/**
 * Attach to `onKeyDown` on barcode-only <input> elements so US-QWERTY hardware scanners
 * insert clean ASCII digits/characters even when the OS keyboard is French AZERTY or Arabic.
 */
export function handleBarcodeInputKeyDown(
  e: React.KeyboardEvent<HTMLInputElement>,
  setValue: (next: string) => void
): void {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Backspace' || e.key === 'Delete' || e.key.startsWith('Arrow')) {
    return;
  }

  const resolved = resolveHardwareBarcodeKey(e);
  if (!resolved) return;

  // Intercept whenever OS layout produced a different/garbled character than physical hardware key
  const needsOverride =
    resolved !== e.key &&
    (/^Digit[0-9]$/.test(e.code) ||
      /^Numpad[0-9]$/.test(e.code) ||
      e.code === 'Minus' ||
      /[^\x20-\x7E]/.test(e.key) ||
      e.key === 'Unidentified' ||
      e.key === 'Process');

  if (!needsOverride) return;

  e.preventDefault();
  const input = e.currentTarget;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const next = input.value.slice(0, start) + resolved + input.value.slice(end);
  input.value = next;
  try {
    input.setSelectionRange(start + resolved.length, start + resolved.length);
  } catch {
    // ignore selection range errors on unsupported input types
  }
  setValue(next);
}

class BluetoothScannerService {
  private connectedDevice: any = null;
  private notifyCharacteristic: any = null;
  private mode: DouchetteConnectionMode = 'none';
  private deviceName: string = '';
  private hidListening: boolean = false;
  private lastScannedCode: string = '';
  private lastScannedAt: string = '';

  private scanListeners: Set<ScanListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();

  // BLE stream assembly buffer
  private bleBuffer: string = '';
  private bleFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private boundCharacteristicHandler: ((e: any) => void) | null = null;

  // HID rapid keystroke buffer
  private hidBuffer: string = '';
  private hidLastKeyTime: number = 0;
  private hidMaxGap: number = 0;
  private hidResetTimer: ReturnType<typeof setTimeout> | null = null;
  private isHidWindowListenerBound: boolean = false;

  public isWebBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  public isIOS(): boolean {
    if (typeof window === 'undefined') return false;
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  public isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://')
    );
  }

  public getStatus(): BtScannerStatus {
    return {
      connected: this.mode === 'ble' ? !!this.connectedDevice?.gatt?.connected : this.hidListening,
      mode: this.mode,
      deviceName: this.deviceName,
      hidListening: this.hidListening,
      lastScannedCode: this.lastScannedCode,
      lastScannedAt: this.lastScannedAt,
    };
  }

  public setSavedDeviceName(name: string): void {
    this.deviceName = name;
    if (name && this.mode === 'none') {
      this.mode = 'hid';
    }
    this.notifyStatus();
  }

  public subscribeScans(listener: ScanListener): () => void {
    this.scanListeners.add(listener);
    return () => {
      this.scanListeners.delete(listener);
    };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus(): void {
    const snap = this.getStatus();
    for (const listener of this.statusListeners) {
      try {
        listener(snap);
      } catch (e) {
        console.warn('Bluetooth scanner status listener notice:', e);
      }
    }
  }

  private emitScan(rawCode: string, source: 'ble' | 'hid'): void {
    const cleaned = normalizeBarcodeText(rawCode, { mapArabicLetters: true });
    if (!cleaned || cleaned.length < 3) return;

    this.lastScannedCode = cleaned;
    this.lastScannedAt = new Date().toISOString();
    if (this.mode === 'none') {
      this.mode = source;
    }
    this.notifyStatus();

    for (const listener of this.scanListeners) {
      try {
        listener(cleaned, source);
      } catch (e) {
        console.warn('Bluetooth scanner scan listener notice:', e);
      }
    }
  }

  /**
   * Pair/connect a Bluetooth douchette via Web Bluetooth BLE GATT.
   * If the scanner operates as a standard Bluetooth HID Keyboard, activates HID mode smoothly.
   */
  public async connectBluetoothDouchette(): Promise<ConnectDouchetteResult> {
    // Always ensure HID listening is active so Bluetooth Keyboard douchettes work right away
    this.startHidListening();

    if (!this.isWebBluetoothSupported()) {
      this.mode = 'hid';
      this.notifyStatus();
      if (this.isIOS()) {
        return {
          success: true,
          mode: 'hid',
          deviceName: this.deviceName || 'Douchette Bluetooth (HID)',
          info: 'تم تفعيل وضع دوشيت البلوتوث (HID). على iPhone/iPad، اربط الدوشيت من إعدادات البلوتوث للجهاز وسيشتغل المسح مباشرة.',
        };
      }
      return {
        success: true,
        mode: 'hid',
        deviceName: this.deviceName || 'Douchette Bluetooth (HID)',
        info: 'تم تفعيل وضع الدوشيت (HID). اربط الدوشيت من إعدادات البلوتوث في الهاتف أو الحاسوب، أو افتح في Google Chrome للربط المباشر BLE.',
      };
    }

    try {
      const nav: any = navigator;
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: SCANNER_BLE_SERVICES,
      });

      if (!device) {
        return { success: false, error: 'لم يتم اختيار أي دوشيت' };
      }

      const devName = device.name || 'Douchette Bluetooth';
      this.deviceName = devName;

      try {
        const server = await device.gatt.connect();

        // Try known BLE UART / Serial services first
        let notifyChar: any = null;
        for (const serviceUuid of SCANNER_BLE_SERVICES) {
          try {
            const service = await server.getPrimaryService(serviceUuid);
            const chars = await service.getCharacteristics();
            for (const c of chars) {
              if (c.properties?.notify || c.properties?.indicate) {
                notifyChar = c;
                break;
              }
            }
            if (notifyChar) break;
          } catch {
            // Try next UUID
          }
        }

        // Fallback: enumerate all accessible GATT services
        if (!notifyChar) {
          try {
            const services = await server.getPrimaryServices();
            for (const s of services) {
              const chars = await s.getCharacteristics();
              for (const c of chars) {
                if (c.properties?.notify || c.properties?.indicate) {
                  notifyChar = c;
                  break;
                }
              }
              if (notifyChar) break;
            }
          } catch {
            // Device likely exposes HID-over-GATT (blocked from raw JS access by browser security)
          }
        }

        if (notifyChar) {
          this.cleanupBleListener();
          await notifyChar.startNotifications();

          const utf8Decoder = new TextDecoder('utf-8');
          const utf16Decoder = new TextDecoder('utf-16le');
          this.boundCharacteristicHandler = (event: any) => {
            const val: DataView | undefined = event?.target?.value;
            if (!val || val.byteLength === 0) return;

            // Detect UTF-16LE packets sent by some BLE scanner firmwares (every odd byte is 0x00)
            let looksUtf16Le = val.byteLength >= 4 && val.byteLength % 2 === 0;
            if (looksUtf16Le) {
              for (let i = 1; i < val.byteLength; i += 2) {
                if (val.getUint8(i) !== 0) {
                  looksUtf16Le = false;
                  break;
                }
              }
            }

            const chunk = looksUtf16Le
              ? utf16Decoder.decode(val)
              : utf8Decoder.decode(val, { stream: true });
            this.handleBleChunk(chunk);
          };
          notifyChar.addEventListener('characteristicvaluechanged', this.boundCharacteristicHandler);

          this.connectedDevice = device;
          this.notifyCharacteristic = notifyChar;
          this.mode = 'ble';

          device.addEventListener('gattserverdisconnected', () => {
            this.cleanupBleListener();
            this.connectedDevice = null;
            this.notifyCharacteristic = null;
            this.mode = this.hidListening ? 'hid' : 'none';
            this.notifyStatus();
          });

          this.notifyStatus();
          return {
            success: true,
            mode: 'ble',
            deviceName: devName,
            info: `تم ربط الدوشيت "${devName}" بنجاح عبر البلوتوث المباشر (BLE).`,
          };
        }

        // Device connected cleanly, but uses OS-level HID Keyboard profile
        try {
          if (device.gatt?.connected) {
            device.gatt.disconnect();
          }
        } catch {
          // ignore
        }
        this.mode = 'hid';
        this.notifyStatus();
        return {
          success: true,
          mode: 'hid',
          deviceName: devName,
          info: `الدوشيت "${devName}" يعمل بوضع لوحة مفاتيح بلوتوث (HID) — تأكد من اقترانه في بلوتوث الجهاز وسيلتقط الباركود فوراً.`,
        };
      } catch {
        // Selected device paired at OS level as HID keyboard
        this.mode = 'hid';
        this.notifyStatus();
        return {
          success: true,
          mode: 'hid',
          deviceName: devName,
          info: `تم تفعيل الدوشيت "${devName}" بوضع بلوتوث HID. يمكنك المسح الآن مباشرة.`,
        };
      }
    } catch (err: any) {
      if (err?.name === 'NotFoundError' || /cancel/i.test(err?.message || '')) {
        return { success: false, error: 'تم إلغاء اختيار الدوشيت' };
      }
      return { success: false, error: err?.message || 'تعذر الاتصال بالدوشيت عبر البلوتوث' };
    }
  }

  private handleBleChunk(chunk: string): void {
    this.bleBuffer += chunk;
    if (this.bleFlushTimer) {
      clearTimeout(this.bleFlushTimer);
      this.bleFlushTimer = null;
    }

    if (/[\r\n]/.test(this.bleBuffer)) {
      const parts = this.bleBuffer.split(/[\r\n]+/);
      this.bleBuffer = parts.pop() || '';
      for (const p of parts) {
        if (p.trim().length >= 3) {
          this.emitScan(p, 'ble');
        }
      }
      return;
    }

    this.bleFlushTimer = setTimeout(() => {
      if (this.bleBuffer.trim().length >= 3) {
        const ready = this.bleBuffer;
        this.bleBuffer = '';
        this.emitScan(ready, 'ble');
      } else {
        this.bleBuffer = '';
      }
    }, 120);
  }

  private cleanupBleListener(): void {
    if (this.notifyCharacteristic && this.boundCharacteristicHandler) {
      try {
        this.notifyCharacteristic.removeEventListener('characteristicvaluechanged', this.boundCharacteristicHandler);
      } catch {
        // ignore
      }
    }
    this.boundCharacteristicHandler = null;
    if (this.bleFlushTimer) {
      clearTimeout(this.bleFlushTimer);
      this.bleFlushTimer = null;
    }
    this.bleBuffer = '';
  }

  public disconnect(): void {
    this.cleanupBleListener();
    if (this.connectedDevice?.gatt?.connected) {
      try {
        this.connectedDevice.gatt.disconnect();
      } catch {
        // ignore
      }
    }
    this.connectedDevice = null;
    this.notifyCharacteristic = null;
    this.deviceName = '';
    this.mode = this.hidListening ? 'hid' : 'none';
    this.notifyStatus();
  }

  /**
   * Global HID Keyboard-Wedge listener for Bluetooth/USB barcode douchettes
   */
  public startHidListening(): void {
    if (typeof window === 'undefined') return;
    const prevListening = this.hidListening;
    const prevMode = this.mode;
    if (!this.isHidWindowListenerBound) {
      window.addEventListener('keydown', this.handleWindowKeyDown, true);
      this.isHidWindowListenerBound = true;
    }
    this.hidListening = true;
    if (this.mode === 'none') {
      this.mode = 'hid';
    }
    if (!prevListening || prevMode !== this.mode) {
      this.notifyStatus();
    }
  }

  public stopHidListening(): void {
    const prevListening = this.hidListening;
    const prevMode = this.mode;
    if (typeof window !== 'undefined' && this.isHidWindowListenerBound) {
      window.removeEventListener('keydown', this.handleWindowKeyDown, true);
      this.isHidWindowListenerBound = false;
    }
    this.hidListening = false;
    this.resetHidBuffer();
    if (this.mode === 'hid') {
      this.mode = this.connectedDevice?.gatt?.connected ? 'ble' : 'none';
    }
    if (prevListening || prevMode !== this.mode) {
      this.notifyStatus();
    }
  }

  private resetHidBuffer(): void {
    this.hidBuffer = '';
    this.hidLastKeyTime = 0;
    this.hidMaxGap = 0;
    if (this.hidResetTimer) {
      clearTimeout(this.hidResetTimer);
      this.hidResetTimer = null;
    }
  }

  private handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (!this.hidListening) return;

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toUpperCase() || '';
    const isInputElement =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      !!target?.isContentEditable;

    // Inputs handle their own normalization/burst capture so normal typing is never blocked
    if (isInputElement) {
      this.resetHidBuffer();
      return;
    }

    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const now = Date.now();
    const isEnterOrTab =
      e.key === 'Enter' ||
      e.key === 'Tab' ||
      e.code === 'Enter' ||
      e.code === 'NumpadEnter';

    if (isEnterOrTab) {
      if (this.hidBuffer.length >= 4 && now - this.hidLastKeyTime <= 180) {
        e.preventDefault();
        e.stopPropagation();
        const code = this.hidBuffer;
        this.resetHidBuffer();
        this.emitScan(code, 'hid');
      } else {
        this.resetHidBuffer();
      }
      return;
    }

    const resolvedChar = resolveHardwareBarcodeKey(e);
    if (resolvedChar) {
      const gap = this.hidLastKeyTime > 0 ? now - this.hidLastKeyTime : 0;
      if (this.hidLastKeyTime > 0 && gap > 120) {
        this.hidBuffer = '';
        this.hidMaxGap = 0;
      } else if (gap > this.hidMaxGap) {
        this.hidMaxGap = gap;
      }
      this.hidBuffer += resolvedChar;
      this.hidLastKeyTime = now;

      if (this.hidResetTimer) {
        clearTimeout(this.hidResetTimer);
      }
      this.hidResetTimer = setTimeout(() => {
        // Auto-flush if the douchette has no Enter suffix but emitted a rapid >= 8 char barcode
        if (this.hidBuffer.length >= 8 && this.hidMaxGap <= 65) {
          const code = this.hidBuffer;
          this.resetHidBuffer();
          this.emitScan(code, 'hid');
          return;
        }
        this.hidBuffer = '';
        this.hidLastKeyTime = 0;
        this.hidMaxGap = 0;
      }, 210);
    }
  };
}

export const bluetoothScannerService = new BluetoothScannerService();
