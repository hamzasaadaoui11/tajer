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
    const cleaned = rawCode.replace(/[\r\n\t\x00-\x1F\x7F]/g, '').trim();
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

          const decoder = new TextDecoder('utf-8');
          this.boundCharacteristicHandler = (event: any) => {
            const val = event?.target?.value;
            if (!val) return;
            const chunk = decoder.decode(val);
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
    if (!this.isHidWindowListenerBound) {
      window.addEventListener('keydown', this.handleWindowKeyDown, true);
      this.isHidWindowListenerBound = true;
    }
    this.hidListening = true;
    if (this.mode === 'none') {
      this.mode = 'hid';
    }
    this.notifyStatus();
  }

  public stopHidListening(): void {
    if (typeof window !== 'undefined' && this.isHidWindowListenerBound) {
      window.removeEventListener('keydown', this.handleWindowKeyDown, true);
      this.isHidWindowListenerBound = false;
    }
    this.hidListening = false;
    this.resetHidBuffer();
    if (this.mode === 'hid') {
      this.mode = this.connectedDevice?.gatt?.connected ? 'ble' : 'none';
    }
    this.notifyStatus();
  }

  private resetHidBuffer(): void {
    this.hidBuffer = '';
    this.hidLastKeyTime = 0;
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

    // Never hijack typing inside normal inputs/textareas/selects
    if (isInputElement) {
      this.resetHidBuffer();
      return;
    }

    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const now = Date.now();

    if (e.key === 'Enter' || e.key === 'Tab') {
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

    if (e.key.length === 1) {
      if (this.hidLastKeyTime > 0 && now - this.hidLastKeyTime > 110) {
        this.hidBuffer = '';
      }
      this.hidBuffer += e.key;
      this.hidLastKeyTime = now;

      if (this.hidResetTimer) {
        clearTimeout(this.hidResetTimer);
      }
      this.hidResetTimer = setTimeout(() => {
        this.hidBuffer = '';
        this.hidLastKeyTime = 0;
      }, 250);
    }
  };
}

export const bluetoothScannerService = new BluetoothScannerService();
