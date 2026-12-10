import React, { useState, useEffect, useRef } from 'react';
import { 
  Camera, 
  X, 
  Search, 
  PlusCircle, 
  Zap, 
  ZapOff, 
  Image as ImageIcon, 
  RefreshCw, 
  FlipHorizontal, 
  AlertCircle,
  Bluetooth,
  ScanBarcode,
  CheckCircle2,
  Loader2,
  Power
} from 'lucide-react';
import { useApp, BarcodeScanMode } from '../../context/AppContext';
import { playBeep } from '../../services/barcode';
import { db } from '../../services/db';
import {
  bluetoothScannerService,
  handleBarcodeInputKeyDown,
  normalizeBarcodeText,
} from '../../services/bluetoothScanner';
import { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } from '@zxing/library';

// Setup ZXing Hints for ultrafast barcode scanning focusing on retail/product EANs
const hints = new Map();
const formats = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.CODE_128,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
];
hints.set(DecodeHintType.POSSIBLE_FORMATS, formats);
hints.set(DecodeHintType.TRY_HARDER, true); // Deep scan optimization for low-light or fuzzy images

const codeReader = new BrowserMultiFormatReader(hints);

export const BarcodeScannerModal: React.FC = () => {
  const {
    isBarcodeScannerOpen,
    setIsBarcodeScannerOpen,
    barcodeScanTarget,
    barcodeScanCallback,
    setBarcodeScanCallback,
    preferredScanMode,
    setPreferredScanMode,
    btScannerStatus,
    connectBtScanner,
    disconnectBtScanner,
    business,
    addToCart,
    setCurrentView,
    lang,
  } = useApp();

  const [activeMode, setActiveMode] = useState<BarcodeScanMode>(preferredScanMode);
  const [manualCode, setManualCode] = useState('');
  const [douchetteInput, setDouchetteInput] = useState('');
  const [btConnectLoading, setBtConnectLoading] = useState(false);
  const [btFeedback, setBtFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraSlowNotice, setCameraSlowNotice] = useState(false);
  const [currentFacing, setCurrentFacing] = useState<'environment' | 'user'>('environment');
  const [notFoundBarcode, setNotFoundBarcode] = useState<string | null>(null);
  const [isScannerPaused, setIsScannerPaused] = useState(false);
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [camerasList, setCamerasList] = useState<any[]>([]);
  const [activeCameraId, setActiveCameraId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const douchetteInputRef = useRef<HTMLInputElement | null>(null);

  const stopActiveScanner = () => {
    try {
      codeReader.reset();
    } catch (e) {
      console.warn('Error resetting ZXing reader:', e);
    } finally {
      setCameraActive(false);
      setIsTorchOn(false);
      setHasTorch(false);
    }
  };

  const handleClose = () => {
    stopActiveScanner();
    if (setBarcodeScanCallback) {
      setBarcodeScanCallback(null);
    }
    setIsBarcodeScannerOpen(false);
  };

  const handleBarcodeFound = (barcode: string) => {
    const clean = normalizeBarcodeText(barcode, { mapArabicLetters: true });
    if (!clean) return;

    playBeep();

    // If custom callback is provided (e.g. from Product form when adding/editing)
    if (barcodeScanCallback) {
      stopActiveScanner();
      barcodeScanCallback(clean);
      setBarcodeScanCallback(null);
      setIsBarcodeScannerOpen(false);
      return;
    }

    const prod = db.getProductByBarcode(clean, business.id);

    if (prod) {
      if (barcodeScanTarget === 'pos') {
        addToCart(prod);
      }
      stopActiveScanner();
      setIsBarcodeScannerOpen(false);
    } else {
      // Product not found in local inventory
      setNotFoundBarcode(clean);
      setIsScannerPaused(true);
    }
  };

  const handleBarcodeFoundRef = useRef(handleBarcodeFound);
  handleBarcodeFoundRef.current = handleBarcodeFound;

  const handleConnectDouchette = async () => {
    setBtConnectLoading(true);
    setBtFeedback(null);
    const res = await connectBtScanner();
    setBtConnectLoading(false);
    if (res.success) {
      setBtFeedback({
        ok: true,
        text: res.info || (lang === 'ar' ? 'تم ربط الدوشيت بالبلوتوث بنجاح!' : 'Douchette Bluetooth connectée !'),
      });
      setTimeout(() => douchetteInputRef.current?.focus(), 100);
    } else {
      setBtFeedback({
        ok: false,
        text: res.error || (lang === 'ar' ? 'تعذر الربط بالبلوتوث' : 'Échec de connexion Bluetooth'),
      });
    }
  };

  const handleSwitchMode = (mode: BarcodeScanMode) => {
    setActiveMode(mode);
    setPreferredScanMode(mode);
    setNotFoundBarcode(null);
    setIsScannerPaused(false);
    if (mode === 'douchette') {
      stopActiveScanner();
      bluetoothScannerService.startHidListening();
      setTimeout(() => douchetteInputRef.current?.focus(), 120);
    } else {
      setTimeout(() => startCamera(activeCameraId || 'environment'), 120);
    }
  };

  const handleIgnoreNotFound = () => {
    setNotFoundBarcode(null);
    setIsScannerPaused(false);
  };

  const toggleTorch = async () => {
    if (!videoRef.current) return;
    try {
      const stream = videoRef.current.srcObject as MediaStream;
      const track = stream?.getVideoTracks()?.[0];
      if (track) {
        const capabilities = track.getCapabilities() as any;
        if (capabilities && 'torch' in capabilities) {
          const nextTorch = !isTorchOn;
          await track.applyConstraints({
            advanced: [{ torch: nextTorch } as any]
          });
          setIsTorchOn(nextTorch);
        }
      }
    } catch (e) {
      console.warn("Torch not supported on this device/camera", e);
    }
  };

  const checkTorchSupport = (stream: MediaStream) => {
    try {
      const track = stream.getVideoTracks()?.[0];
      if (track) {
        const capabilities = track.getCapabilities() as any;
        setHasTorch(!!(capabilities && 'torch' in capabilities));
      }
    } catch {
      setHasTorch(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingImage(true);
    try {
      const imageUrl = URL.createObjectURL(file);
      const img = new Image();
      img.src = imageUrl;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const result = await codeReader.decodeFromImageElement(img);
      if (result) {
        handleBarcodeFound(result.getText());
      }
    } catch (err) {
      console.warn('Scan file result:', err);
      alert(lang === 'ar' 
        ? 'تعذر قراءة الباركود من هذه الصورة. يرجى التأكد من وضوح الصورة وتوسط خطوط الباركود، أو إدخال الرقم يدوياً.' 
        : 'Impossible de lire le code-barres depuis cette image. Veuillez réessayer ou entrer le numéro manuellement.');
    } finally {
      setIsProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const startCamera = async (deviceIdOrFacing: string) => {
    setIsStarting(true);
    setCameraError(null);
    setCameraSlowNotice(false);

    try {
      // 1. Reset any running reader sessions first
      codeReader.reset();

      // 2. Fetch lists of cameras
      const devices = await codeReader.listVideoInputDevices().catch(() => []);
      setCamerasList(devices);

      let targetDeviceId: string | null = null;

      if (deviceIdOrFacing === 'environment' || deviceIdOrFacing === 'user') {
        const isEnv = deviceIdOrFacing === 'environment';
        
        // Target back/rear camera on environment, and front/user camera on user
        const filtered = devices.filter(d => {
          const label = d.label.toLowerCase();
          if (isEnv) {
            // Find standard environment/rear cameras, avoid wide or ultra-wide lenses (0.5x, 0.6x, etc.)
            return /back|rear|environment|خلف/i.test(label) && !/ultra|wide|0\./i.test(label);
          } else {
            return /front|user|أمام|selfie/i.test(label);
          }
        });

        const bestCam = filtered.length > 0 ? filtered[0] : devices.find(d => {
          const label = d.label.toLowerCase();
          return isEnv ? /back|rear|environment|خلف/i.test(label) : /front|user|أمام|selfie/i.test(label);
        });

        if (bestCam) {
          targetDeviceId = bestCam.deviceId;
        } else if (devices.length > 0) {
          const backFallback = devices.find(d => /back|rear|environment/i.test(d.label.toLowerCase()));
          targetDeviceId = backFallback ? backFallback.deviceId : devices[0].deviceId;
        }
      } else {
        targetDeviceId = deviceIdOrFacing;
      }

      const facingMode = deviceIdOrFacing === 'user' ? 'user' : 'environment';
      setCurrentFacing(facingMode);

      if (targetDeviceId) {
        setActiveCameraId(targetDeviceId);
      }

      // Check DOM video element is ready
      if (!videoRef.current) {
        throw new Error("Video element ref not ready");
      }

      // 3. Define fallback attempts for camera constraints to handle all devices/emulators/browsers
      let started = false;
      const constraintAttempts: MediaStreamConstraints[] = [
        // Attempt 1: HD Resolution constraints
        {
          video: targetDeviceId ? {
            deviceId: { exact: targetDeviceId },
            width: { min: 640, ideal: 1280, max: 1920 },
            height: { min: 480, ideal: 720, max: 1080 },
          } : {
            facingMode: facingMode,
            width: { min: 640, ideal: 1280, max: 1920 },
            height: { min: 480, ideal: 720, max: 1080 },
          }
        },
        // Attempt 2: Simpler constraints with target device or facing, without strict width/height limits
        {
          video: targetDeviceId ? {
            deviceId: targetDeviceId,
          } : {
            facingMode: facingMode
          }
        },
        // Attempt 3: Absolute fallback - request any available video feed
        {
          video: true
        }
      ];

      for (let i = 0; i < constraintAttempts.length; i++) {
        try {
          await codeReader.decodeFromConstraints(
            constraintAttempts[i],
            videoRef.current,
            (result, error) => {
              if (result && !isScannerPaused) {
                handleBarcodeFound(result.getText());
              }
            }
          );
          started = true;
          break; // successfully started!
        } catch (attemptError) {
          console.warn(`ZXing camera start attempt ${i + 1} failed:`, attemptError);
          if (i === constraintAttempts.length - 1) {
            throw attemptError; // if last attempt fails, throw it
          }
        }
      }

      setCameraActive(true);
      setCameraError(null);

      // Check and detect flash support
      if (videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        checkTorchSupport(stream);
      }

    } catch (err: any) {
      console.error('ZXing Camera start failed:', err);
      const isDenied = err?.name === 'NotAllowedError' || /permission|denied|allowed/i.test(err?.message || '');
      if (isDenied) {
        setCameraError(
          lang === 'ar'
            ? 'تم حظر إذن الكاميرا. يرجى تفعيل إذن الكاميرا (Autoriser la caméra) في إعدادات المتصفح، أو التقاط صورة للسلعة مباشرة بالزر أسفله.'
            : 'Accès caméra refusé. Veuillez autoriser la caméra dans les paramètres de votre navigateur, ou scanner via une photo.'
        );
      } else {
        setCameraError(
          lang === 'ar'
            ? 'تعذر تشغيل كاميرا البث المباشر. يمكنك النقر على "إعادة المحاولة" أو استخدام كاميرا الهاتف لالتقاط صورة.'
            : 'Impossible de démarrer la caméra en direct. Vous pouvez réessayer ou prendre une photo du code-barres.'
        );
      }
      setCameraActive(false);
    } finally {
      setIsStarting(false);
    }
  };

  useEffect(() => {
    if (!isBarcodeScannerOpen) return;

    const initialMode = preferredScanMode;
    setActiveMode(initialMode);
    setCameraError(null);
    setCameraActive(false);
    setCameraSlowNotice(false);
    setNotFoundBarcode(null);
    setManualCode('');
    setDouchetteInput('');
    setBtFeedback(null);
    setIsScannerPaused(false);
    setIsTorchOn(false);
    setHasTorch(false);

    if (initialMode === 'douchette') {
      bluetoothScannerService.startHidListening();
      const focusTimer = setTimeout(() => douchetteInputRef.current?.focus(), 150);
      return () => {
        clearTimeout(focusTimer);
        stopActiveScanner();
      };
    }

    // Timeout alert if camera takes too long
    const slowTimer = setTimeout(() => {
      setCameraSlowNotice(true);
    }, 4500);

    const timer = setTimeout(() => {
      startCamera('environment');
    }, 150);

    return () => {
      clearTimeout(timer);
      clearTimeout(slowTimer);
      stopActiveScanner();
    };
  }, [isBarcodeScannerOpen]);

  // Listen to Bluetooth Douchette scans (BLE GATT & global HID) while modal is open
  useEffect(() => {
    if (!isBarcodeScannerOpen) return;
    const unsub = bluetoothScannerService.subscribeScans((code) => {
      if (!isScannerPaused) {
        setDouchetteInput(code);
        handleBarcodeFoundRef.current(code);
      }
    });
    return unsub;
  }, [isBarcodeScannerOpen, isScannerPaused]);

  const handleFlipCamera = async () => {
    if (camerasList.length > 1 && activeCameraId) {
      const currentIndex = camerasList.findIndex(c => c.id === activeCameraId);
      const nextIndex = (currentIndex + 1) % camerasList.length;
      const nextCam = camerasList[nextIndex];
      const isUser = /front|user|أمام/i.test(nextCam.label || '');
      setCurrentFacing(isUser ? 'user' : 'environment');
      await startCamera(nextCam.id);
    } else {
      const nextFacing = currentFacing === 'environment' ? 'user' : 'environment';
      await startCamera(nextFacing);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualCode.trim()) {
      handleBarcodeFound(manualCode.trim());
    }
  };

  if (!isBarcodeScannerOpen) return null;

  return (
    <div 
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-3 sm:p-4 animate-in fade-in duration-150"
    >
      <div className={`w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95 duration-150`}>
        
        {/* Header */}
        <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
            {activeMode === 'douchette' ? (
              <Bluetooth className="w-5 h-5 text-blue-600" />
            ) : (
              <Camera className="w-5 h-5 text-teal-600" />
            )}
            <span>
              {activeMode === 'douchette'
                ? (lang === 'ar' ? 'مسح الباركود بالدوشيت (Bluetooth)' : 'Scanner par Douchette Bluetooth')
                : (lang === 'ar' ? 'ماسح الباركود الاحترافي (EAN-13)' : 'Scanner de code-barres (EAN-13)')}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {/* Flip Camera */}
            {activeMode === 'camera' && cameraActive && (
              <button
                type="button"
                onClick={handleFlipCamera}
                title={lang === 'ar' ? 'تبديل الكاميرا' : 'Changer de caméra'}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
              >
                <FlipHorizontal className="w-4 h-4" />
              </button>
            )}

            {/* Torch */}
            {activeMode === 'camera' && hasTorch && (
              <button
                type="button"
                onClick={toggleTorch}
                title={lang === 'ar' ? 'تشغيل الفلاش' : 'Activer la torche'}
                className={`p-2 rounded-xl border transition cursor-pointer ${
                  isTorchOn 
                    ? 'bg-amber-500 text-white border-amber-600' 
                    : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600'
                }`}
              >
                {isTorchOn ? <Zap className="w-4 h-4 fill-white" /> : <ZapOff className="w-4 h-4" />}
              </button>
            )}

            {/* Close */}
            <button
              onClick={handleClose}
              className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scanner Mode Tabs: Phone Camera vs Bluetooth Douchette */}
        <div className="px-3.5 pt-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => handleSwitchMode('camera')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeMode === 'camera'
                  ? 'bg-white dark:bg-slate-900 text-teal-600 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'كاميرا الهاتف' : 'Caméra téléphone'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('douchette')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeMode === 'douchette'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'دوشيت بلوتوث' : 'Douchette Bluetooth'}</span>
              {btScannerStatus.connected && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>
          </div>
        </div>

        {/* Viewfinder / Douchette Area */}
        <div className="p-3.5 space-y-3">
          {activeMode === 'douchette' ? (
            <div className="space-y-3">
              {/* Bluetooth Douchette Connection Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-slate-50 dark:from-blue-950/30 dark:to-slate-900 border border-blue-200/80 dark:border-blue-800/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                      <ScanBarcode className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-extrabold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>{lang === 'ar' ? 'قارئ الباركود بالبلوتوث (Douchette)' : 'Douchette Code-barres Bluetooth'}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <span className={`inline-block w-2 h-2 rounded-full ${btScannerStatus.connected ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                        <span>
                          {btScannerStatus.mode === 'ble'
                            ? (lang === 'ar' ? `متصل مباشرة (BLE): ${btScannerStatus.deviceName}` : `Connecté (BLE) : ${btScannerStatus.deviceName}`)
                            : btScannerStatus.deviceName
                              ? (lang === 'ar' ? `جاهز (HID): ${btScannerStatus.deviceName}` : `Prêt (HID) : ${btScannerStatus.deviceName}`)
                              : (lang === 'ar' ? 'جاهز لاستقبال مسح البلوتوث (HID / BLE)' : 'Prêt pour réception Bluetooth (HID / BLE)')}
                        </span>
                      </div>
                    </div>
                  </div>
                  {btScannerStatus.deviceName && (
                    <button
                      type="button"
                      onClick={disconnectBtScanner}
                      title={lang === 'ar' ? 'قطع الاتصال' : 'Déconnecter'}
                      className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Power className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Connect Bluetooth Button */}
                <button
                  type="button"
                  onClick={handleConnectDouchette}
                  disabled={btConnectLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
                >
                  {btConnectLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{lang === 'ar' ? 'جاري البحث والربط بالبلوتوث...' : 'Connexion Bluetooth...'}</span>
                    </>
                  ) : (
                    <>
                      <Bluetooth className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'ربط الدوشيت بالبلوتوث (Connecter Douchette)' : 'Connecter une Douchette Bluetooth'}</span>
                    </>
                  )}
                </button>

                {btFeedback && (
                  <div className={`p-2.5 rounded-xl text-[11px] font-medium flex items-start gap-2 ${
                    btFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {btFeedback.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />}
                    <span>{btFeedback.text}</span>
                  </div>
                )}

                {/* Dedicated Live Scan Capture Box */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const code = normalizeBarcodeText(douchetteInput, { mapArabicLetters: true });
                    if (code) {
                      setDouchetteInput('');
                      handleBarcodeFound(code);
                    }
                  }}
                  className="space-y-1.5"
                >
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {lang === 'ar' ? 'منطقة استقبال المسح الفوري بالدوشيت:' : 'Zone de capture directe de la douchette :'}
                  </label>
                  <input
                    ref={douchetteInputRef}
                    type="text"
                    data-douchette-capture="true"
                    value={douchetteInput}
                    onKeyDown={(e) => handleBarcodeInputKeyDown(e, setDouchetteInput)}
                    onChange={(e) => setDouchetteInput(normalizeBarcodeText(e.target.value, { mapArabicLetters: true }))}
                    placeholder={lang === 'ar' ? 'وجّه الدوشيت نحو الباركود واضغط للماسح...' : 'Scannez le code-barres avec votre douchette...'}
                    className="w-full px-3.5 py-3 rounded-xl border-2 border-dashed border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-950 text-xs font-mono font-bold text-center text-slate-900 dark:text-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 outline-hidden"
                    autoFocus
                  />
                </form>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {lang === 'ar'
                    ? '💡 ملاحظة: يدعم التطبيق التصحيح التلقائي للوحة المفاتيح الفرنسية (AZERTY) والعربية حتى لا تظهر رموز غريبة مكان الأرقام عند المسح بالدوشيت.'
                    : '💡 Astuce : Correction automatique des claviers AZERTY / Arabe intégrée pour éviter les caractères erronés lors du scan.'}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative w-full bg-slate-950 rounded-2xl overflow-hidden flex flex-col items-center justify-center min-h-[250px] h-[260px] shadow-inner">
            
            {/* Native Video Feed */}
            <video 
              ref={videoRef}
              id="scanner-video-element"
              className={`w-full h-full object-contain bg-slate-950 ${
                currentFacing === 'user' ? 'scale-x-[-1]' : ''
              }`}
              playsInline
              muted
            />

            {/* Loading / Starting State */}
            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 text-slate-300 text-xs gap-3 p-4 text-center z-10">
                <Camera className="w-12 h-12 text-teal-400 animate-pulse" />
                <p className="font-bold">{lang === 'ar' ? 'جاري تشغيل الكاميرا وتفعيل قارئ الباركود...' : 'Démarrage de la caméra...'}</p>
                <p className="text-[11px] text-slate-400">
                  {lang === 'ar' ? 'إذا ظهر لك طلب إذن الكاميرا، اضغط "سماح" (Autoriser)' : 'Veuillez accepter l\'accès à la caméra si demandé'}
                </p>

                {cameraSlowNotice && (
                  <div className="pt-2 flex flex-col gap-2 w-full max-w-xs">
                    <button
                      type="button"
                      onClick={() => startCamera(activeCameraId || 'environment')}
                      className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isStarting ? 'animate-spin' : ''}`} />
                      <span>{lang === 'ar' ? 'إعادة محاولة تشغيل الكاميرا' : 'Réessayer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer border border-slate-700"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-teal-400" />
                      <span>{lang === 'ar' ? 'التقاط صورة للسلعة مباشرة' : 'Prendre une photo'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Camera Error State */}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 bg-slate-950/95 text-slate-200 text-xs text-center gap-3 z-10">
                <AlertCircle className="w-10 h-10 text-amber-500" />
                <p className="text-slate-300 leading-relaxed font-medium">{cameraError}</p>
                
                <div className="flex flex-wrap gap-2 justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => startCamera(activeCameraId || 'environment')}
                    className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isStarting ? 'animate-spin' : ''}`} />
                    <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Réessayer'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer border border-slate-700"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-teal-400" />
                    <span>{lang === 'ar' ? 'التقاط صورة للباركود' : 'Prendre une photo'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Visual Guide Line when Active */}
            {cameraActive && !isScannerPaused && (
              <>
                <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-gradient-to-r from-transparent via-red-500 to-transparent shadow-[0_0_8px_rgba(239,68,68,0.8)] animate-pulse pointer-events-none z-10" />

                <div className="absolute bottom-2 inset-x-2 text-center pointer-events-none z-10">
                  <span className="px-3 py-1 rounded-full bg-black/70 backdrop-blur-xs text-[11px] text-white font-medium shadow-sm">
                    {lang === 'ar' ? 'ضع خطوط الباركود داخل المربع بوضوح' : 'Placez le code-barres dans la zone'}
                  </span>
                </div>
              </>
            )}
          </div>
          )}

          {/* Pro iPhone/Android Camera Tip */}
          {activeMode === 'camera' && cameraActive && !isScannerPaused && (
            <div className="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-[11px] text-teal-800 dark:text-teal-200 flex items-start gap-1.5 leading-relaxed">
              <span className="shrink-0 text-xs">💡</span>
              <div>
                {lang === 'ar' ? (
                  <>
                    <strong>نصيحة للمسح السريع:</strong> أبعد الهاتف قليلاً عن الباركود (حوالي 25-30 سم) لتفادي الضبابية، واستخدم زر 🔄 بالأعلى للتبديل بين كاميرات الهاتف الخلفية المتعددة حتى تظهر لك كاميرا التركيز الدقيقة 1x.
                  </>
                ) : (
                  <>
                    <strong>Astuce :</strong> Éloignez le téléphone du code-barres (25-30 cm) pour faire la mise au point. Utilisez le bouton 🔄 en haut pour basculer entre vos différents objectifs arrière.
                  </>
                )}
              </div>
            </div>
          )}

          {/* Not Found Alert */}
          {notFoundBarcode && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs">
              <div className="font-bold text-amber-900 dark:text-amber-200 mb-1">
                {lang === 'ar' ? `هذا المنتج غير مسجل بعد (${notFoundBarcode})` : `Ce produit n'est pas encore enregistré (${notFoundBarcode})`}
              </div>
              <p className="text-amber-700 dark:text-amber-300 text-[11px] mb-2">
                {lang === 'ar' ? 'هل تريد إضافة هذا المنتج الجديد الآن إلى المخزون والسلع؟' : 'Voulez-vous enregistrer ce produit dans le stock maintenant ?'}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    stopActiveScanner();
                    setIsBarcodeScannerOpen(false);
                    setCurrentView('products');
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إضافة السلعة الآن' : 'Ajouter le produit'}</span>
                </button>
                <button
                  onClick={handleIgnoreNotFound}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'تجاهل' : 'Ignorer'}
                </button>
              </div>
            </div>
          )}

          {/* Manual Entry Form */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              value={manualCode}
              onKeyDown={e => handleBarcodeInputKeyDown(e, setManualCode)}
              onChange={e => setManualCode(normalizeBarcodeText(e.target.value, { mapArabicLetters: true }))}
              placeholder={lang === 'ar' ? 'أو أدخل رقم الباركود يدوياً...' : 'Ou entrez le code-barres manuellement...'}
              className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono focus:ring-2 focus:ring-teal-500 outline-hidden text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'بحث' : 'Rechercher'}</span>
            </button>
          </form>

          {/* Native Camera Capture Button (100% Reliable for Phones) */}
          {activeMode === 'camera' && (
          <div className="pt-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileUpload}
              className="hidden"
              id="barcode-image-input"
            />
            <label
              htmlFor="barcode-image-input"
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-teal-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-300 font-bold text-xs cursor-pointer transition shadow-2xs"
            >
              <ImageIcon className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>
                {isProcessingImage 
                  ? (lang === 'ar' ? 'جارٍ قراءة وفحص الصورة...' : 'Analyse en cours...') 
                  : (lang === 'ar' ? '📷 التقاط صورة للباركود بكاميرا الهاتف' : '📷 Prendre une photo du code-barres')}
              </span>
            </label>
          </div>
          )}

          {/* Fast Quick Products for testing */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 mb-1">
              {lang === 'ar' ? 'سلع مسجلة سريعة للتجربة :' : 'Articles enregistrés pour test rapide :'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {db.getProducts(business.id).slice(0, 3).map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleBarcodeFound(p.barcode)}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 text-[10px] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  {p.name.slice(0, 16)} ({p.barcode || '---'})
                </button>
              ))}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};
