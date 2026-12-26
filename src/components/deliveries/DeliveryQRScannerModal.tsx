import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Image as ImageIcon,
  Keyboard,
  PackageCheck,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  SwitchCamera,
  Truck,
  X,
} from 'lucide-react';
import {
  BarcodeFormat,
  BrowserMultiFormatReader,
  DecodeHintType,
} from '@zxing/library';
import { useApp } from '../../context/AppContext';
import { db } from '../../services/db';
import type { DeliveryCompany, Shipment } from '../../types/delivery';
import type { Sale } from '../../types';
import {
  extractTrackingFromQrPayload,
  STATUS_LABELS,
} from '../../utils/deliveryStatus';
import {
  bluetoothScannerService,
  handleBarcodeInputKeyDown,
  normalizeBarcodeText,
} from '../../services/bluetoothScanner';
import {
  confirmPhysicalReturnScan,
  registerScannedShipment,
} from '../../services/deliveryService';

interface DeliveryQRScannerModalProps {
  isOpen: boolean;
  mode: 'register' | 'return_confirm';
  companies: DeliveryCompany[];
  existingShipments: Shipment[];
  onClose: () => void;
  onRegistered: (shipment: Shipment) => void;
  onReturnConfirmed: (shipment: Shipment) => void;
  onOpenShipmentDetail?: (shipment: Shipment) => void;
}

const playScanBeep = (success = true) => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(success ? 1180 : 420, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // ignore audio failure
  }
};

export const DeliveryQRScannerModal: React.FC<DeliveryQRScannerModalProps> = ({
  isOpen,
  mode,
  companies,
  existingShipments,
  onClose,
  onRegistered,
  onReturnConfirmed,
  onOpenShipmentDetail,
}) => {
  const { business, branch, user, lang, formatCurrency } = useApp();
  const isAr = lang === 'ar';

  const [inputMode, setInputMode] = useState<'camera' | 'manual'>('camera');
  const [cameraError, setCameraError] = useState<string>('');
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  // Scanned / Manual payload state
  const [trackingNumber, setTrackingNumber] = useState('');
  const [rawQrPayload, setRawQrPayload] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedSaleId, setSelectedSaleId] = useState<string>('');
  const [manualOrderNumber, setManualOrderNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [codAmount, setCodAmount] = useState<string>('');
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [notes, setNotes] = useState('');

  // Feedback states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [duplicateShipment, setDuplicateShipment] = useState<Shipment | null>(null);
  const [completedShipment, setCompletedShipment] = useState<Shipment | null>(null);
  const [completedNote, setCompletedNote] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const lastDecodedRef = useRef<{ value: string; time: number }>({ value: '', time: 0 });
  const isHandlingScanRef = useRef(false);

  const sales = useMemo<Sale[]>(() => {
    if (!isOpen) return [];
    return db.getSales(business.id);
  }, [business.id, isOpen]);

  const customersById = useMemo(() => {
    const map = new Map<string, { phone?: string; city?: string; address?: string }>();
    if (!isOpen) return map;
    for (const c of db.getCustomers(business.id)) {
      map.set(c.id, { phone: c.phone, city: c.city, address: c.address });
    }
    return map;
  }, [business.id, isOpen]);

  const filteredSales = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return sales.slice(0, 8);
    return sales
      .filter(
        (s) =>
          s.invoice_number.toLowerCase().includes(q) ||
          (s.customer_name || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [sales, orderSearch]);

  const selectedSale = useMemo(
    () => sales.find((s) => s.id === selectedSaleId) || null,
    [sales, selectedSaleId]
  );

  // Set default delivery company when modal opens
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedCompanyId && companies.length > 0) {
      const firstActive = companies.find((c) => c.is_active) || companies[0];
      if (firstActive) setSelectedCompanyId(firstActive.id);
    }
  }, [isOpen, companies, selectedCompanyId]);

  const resetFormForNextScan = useCallback(() => {
    setTrackingNumber('');
    setRawQrPayload('');
    setOrderSearch('');
    setSelectedSaleId('');
    setManualOrderNumber('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerCity('');
    setCodAmount('');
    setNotes('');
    setFeedbackError('');
    setDuplicateShipment(null);
    setCompletedShipment(null);
    setCompletedNote('');
    isHandlingScanRef.current = false;
  }, []);

  // Reset when modal opens/closes or mode changes
  useEffect(() => {
    if (isOpen) {
      resetFormForNextScan();
      setInputMode('camera');
      setCameraError('');
    }
  }, [isOpen, mode, resetFormForNextScan]);

  const applySaleSelection = useCallback(
    (sale: Sale) => {
      setSelectedSaleId(sale.id);
      setManualOrderNumber(sale.invoice_number);
      setCustomerName(sale.customer_name || '');
      const cust = sale.customer_id ? customersById.get(sale.customer_id) : undefined;
      if (cust?.phone) setCustomerPhone(cust.phone);
      if (cust?.city) setCustomerCity(cust.city);
      setCodAmount(String(Number(sale.total || 0)));
    },
    [customersById]
  );

  const handleReturnConfirm = useCallback(
    async (rawTracking: string) => {
      const extracted = extractTrackingFromQrPayload(rawTracking);
      const code = extracted.trackingNumber || normalizeBarcodeText(rawTracking);
      if (!code) {
        setFeedbackError(isAr ? 'رمز التتبع غير صالح.' : 'Numéro de suivi invalide.');
        return;
      }

      setTrackingNumber(code);
      setFeedbackError('');
      setIsSubmitting(true);
      try {
        const res = await confirmPhysicalReturnScan({
          businessId: business.id,
          trackingNumber: code,
          actorName: user.name,
        });
        if (!res.ok) {
          playScanBeep(false);
          setFeedbackError(res.error || (isAr ? 'لم يتم العثور على الطرد.' : 'Colis introuvable.'));
          return;
        }
        playScanBeep(true);
        if (res.shipment) {
          setCompletedShipment(res.shipment);
          setCompletedNote(
            res.alreadyReturned
              ? isAr
                ? 'تم تأكيد استلام هذا المرتجع مسبقاً.'
                : 'Ce colis était déjà marqué comme retourné au marchand.'
              : isAr
              ? 'تم تأكيد الاستلام الفعلي للمرتجع وإزالته من قائمة المرتجعات المعلقة.'
              : 'Retour physique confirmé et retiré de la liste « Retours à récupérer ».'
          );
          onReturnConfirmed(res.shipment);
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [business.id, isAr, onReturnConfirmed, user.name]
  );

  const handleDecodedPayload = useCallback(
    (rawText: string) => {
      const now = Date.now();
      const trimmed = (rawText || '').trim();
      if (!trimmed) return;
      if (lastDecodedRef.current.value === trimmed && now - lastDecodedRef.current.time < 2200) {
        return;
      }
      lastDecodedRef.current = { value: trimmed, time: now };

      const extracted = extractTrackingFromQrPayload(trimmed);
      const code = extracted.trackingNumber || normalizeBarcodeText(trimmed);
      if (!code || code.length < 3) return;

      if (mode === 'return_confirm') {
        handleReturnConfirm(code);
        return;
      }

      // Register mode
      playScanBeep(true);
      setRawQrPayload(trimmed);
      setTrackingNumber(code);
      setFeedbackError('');
      setCompletedShipment(null);

      // Immediate duplicate detection against existing shipments
      const existing = existingShipments.find(
        (s) => s.tracking_number.trim().toLowerCase() === code.toLowerCase()
      );
      if (existing) {
        setDuplicateShipment(existing);
        return;
      }
      setDuplicateShipment(null);

      // Try automatic order match from QR order reference or tracking number
      if (extracted.orderNumber) {
        setManualOrderNumber(extracted.orderNumber);
        setOrderSearch(extracted.orderNumber);
        const matchedSale = sales.find(
          (s) =>
            s.invoice_number.trim().toLowerCase() === extracted.orderNumber!.toLowerCase() ||
            s.id === extracted.orderNumber
        );
        if (matchedSale) {
          applySaleSelection(matchedSale);
        }
      }
    },
    [applySaleSelection, existingShipments, handleReturnConfirm, mode, sales]
  );

  const handleDecodedPayloadRef = useRef(handleDecodedPayload);
  handleDecodedPayloadRef.current = handleDecodedPayload;

  // Stop camera cleanly
  const stopCamera = useCallback(() => {
    const hadResources = Boolean(readerRef.current || streamRef.current);
    try {
      readerRef.current?.reset();
    } catch {
      // ignore
    }
    readerRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (hadResources) {
      setCameraReady(false);
      setTorchOn(false);
      setTorchSupported(false);
    }
  }, []);

  // Start camera QR / barcode stream when in camera mode
  useEffect(() => {
    if (!isOpen || inputMode !== 'camera' || completedShipment) {
      stopCamera();
      return;
    }

    let cancelled = false;
    const startScanner = async () => {
      setCameraError('');
      setCameraReady(false);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          isAr
            ? 'الكاميرا غير متوفرة في هذا المتصفح. استخدم الإدخال اليدوي أو قارئ الباركود.'
            : 'Caméra indisponible dans ce navigateur. Utilisez la saisie manuelle ou une douchette.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        const caps = (videoTrack?.getCapabilities?.() as any) || {};
        setTorchSupported(Boolean(caps.torch));

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraReady(true);

        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, 250);
        readerRef.current = reader;

        if (videoRef.current) {
          reader.decodeFromVideoElementContinuously(videoRef.current, (result) => {
            if (cancelled || !result) return;
            const text = result.getText();
            if (text) {
              handleDecodedPayloadRef.current(text);
            }
          });
        }
      } catch (err: any) {
        if (cancelled) return;
        const msg =
          err?.name === 'NotAllowedError'
            ? isAr
              ? 'يرجى السماح بالوصول إلى الكاميرا لمسح رمز QR.'
              : "Veuillez autoriser l'accès à la caméra pour scanner le QR code."
            : isAr
            ? 'تعذر تشغيل الكاميرا. يمكنك استخدام قارئ الباركود أو الإدخال اليدوي.'
            : 'Impossible de démarrer la caméra. Utilisez une douchette ou la saisie manuelle.';
        setCameraError(msg);
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, inputMode, facingMode, completedShipment, isAr, stopCamera]);

  // Listen to desktop / Bluetooth hardware QR & barcode scanner (douchette) while modal is open
  useEffect(() => {
    if (!isOpen) return;
    bluetoothScannerService.startHidListening();
    const unsub = bluetoothScannerService.subscribeScans((code) => {
      handleDecodedPayloadRef.current(code);
    });
    return unsub;
  }, [isOpen]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] as any });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch error
    }
  };

  const handleImageFileDecode = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const url = URL.createObjectURL(file);
    try {
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.QR_CODE,
        BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.CODE_128,
        BarcodeFormat.EAN_13,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new BrowserMultiFormatReader(hints);
      const res = await reader.decodeFromImageUrl(url);
      if (res?.getText()) {
        handleDecodedPayload(res.getText());
      }
    } catch {
      setFeedbackError(
        isAr
          ? 'لم يتم العثور على رمز QR واضح في الصورة.'
          : "Aucun QR code lisible détecté sur l'image sélectionnée."
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (mode === 'return_confirm') {
      await handleReturnConfirm(trackingNumber);
      return;
    }

    const cleanCode = trackingNumber.trim();
    if (!cleanCode) {
      setFeedbackError(
        isAr ? 'يرجى مسح رمز QR أو إدخال رقم التتبع.' : 'Veuillez scanner un QR code ou saisir un numéro de suivi.'
      );
      return;
    }

    setFeedbackError('');
    setDuplicateShipment(null);
    setIsSubmitting(true);
    try {
      const company = companies.find((c) => c.id === selectedCompanyId) || null;
      const sale = selectedSale;
      const cust = sale?.customer_id ? customersById.get(sale.customer_id) : undefined;

      const res = await registerScannedShipment({
        business_id: business.id,
        branch_id: branch.id,
        tracking_number: cleanCode,
        raw_qr_payload: rawQrPayload || null,
        delivery_company_id: company?.id || null,
        delivery_company_name: company?.name || null,
        sale_id: sale?.id || null,
        order_number: manualOrderNumber.trim() || sale?.invoice_number || null,
        customer_id: sale?.customer_id || null,
        customer_name: customerName.trim() || sale?.customer_name || null,
        customer_phone: customerPhone.trim() || cust?.phone || null,
        customer_city: customerCity.trim() || cust?.city || null,
        customer_address: cust?.address || null,
        cod_amount: codAmount ? Number(codAmount) : Number(sale?.total || 0),
        initial_status: 'en_attente',
        source: rawQrPayload ? 'qr_scan' : 'manual',
        scanned_by: user.name,
        notes: notes.trim() || null,
        urgent_triggers_return: company?.urgent_triggers_return,
      });

      if (res.duplicate && res.shipment) {
        playScanBeep(false);
        setDuplicateShipment(res.shipment);
        return;
      }

      if (!res.ok || !res.shipment) {
        playScanBeep(false);
        setFeedbackError(
          res.error || (isAr ? 'تعذر تسجيل الطرد.' : "Impossible d'enregistrer le colis.")
        );
        return;
      }

      playScanBeep(true);
      setCompletedShipment(res.shipment);
      setCompletedNote(
        isAr
          ? 'تم تسجيل الطرد في قاعدة البيانات وربطه بالطلبية بنجاح.'
          : 'Colis enregistré dans la base de données avec succès.'
      );
      onRegistered(res.shipment);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const isReturnMode = mode === 'return_confirm';

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isReturnMode
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                  : 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400'
              }`}
            >
              {isReturnMode ? <RotateCcw className="w-5 h-5" /> : <QrCode className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {isReturnMode
                  ? isAr
                    ? 'مسح QR لتأكيد استلام المرتجع الفعلي'
                    : 'Scanner le QR pour confirmer un retour physique'
                  : isAr
                  ? 'مسح ملصق الشحن (QR) وتسجيل الطرد'
                  : 'Scanner le QR code du colis & enregistrer'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isReturnMode
                  ? isAr
                    ? 'يمرر الطرد من "مرتجعات للاسترجاع" إلى "تم إرجاعه للتاجر"'
                    : 'Retire le colis de « Retours à récupérer » et marque « Retourné au marchand »'
                  : isAr
                  ? 'يدعم كاميرا الهاتف، قارئ QR/الباركود (دوشيت)، أو الإدخال اليدوي'
                  : 'Compatible caméra mobile, douchette QR/code-barres et saisie manuelle'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode toggle bar */}
        {!completedShipment && (
          <div className="px-5 pt-4 flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-800/70">
              <button
                type="button"
                onClick={() => setInputMode('camera')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  inputMode === 'camera'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{isAr ? 'كاميرا QR' : 'Caméra QR'}</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('manual')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  inputMode === 'manual'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>{isAr ? 'إدخال يدوي / دوشيت' : 'Saisie manuelle / Douchette'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageFileDecode}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{isAr ? 'صورة QR' : 'Image QR'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Success confirmation card */}
          {completedShipment ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="font-extrabold text-sm text-emerald-900 dark:text-emerald-200">
                    {isReturnMode
                      ? isAr
                        ? 'تم تأكيد استلام المرتجع'
                        : 'Retour physique confirmé'
                      : isAr
                      ? 'تم تسجيل الطرد بنجاح'
                      : 'Colis enregistré avec succès'}
                  </div>
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
                    {completedNote}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-400 font-semibold">
                    {isAr ? 'رقم التتبع' : 'Numéro de suivi'}
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {completedShipment.tracking_number}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">
                    {isAr ? 'الحالة الحالية' : 'Statut actuel'}
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                    {STATUS_LABELS[completedShipment.current_status]?.[isAr ? 'ar' : 'fr']}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">
                    {isAr ? 'رقم الطلبية' : 'Commande liée'}
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {completedShipment.order_number || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">
                    {isAr ? 'الزبون والمبلغ' : 'Client & Montant'}
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                    {completedShipment.customer_name || '—'}
                    {completedShipment.cod_amount > 0 && (
                      <span className="ms-2 font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                        {formatCurrency(completedShipment.cod_amount)}
                      </span>
                    )}
                  </div>
                </div>
                {completedShipment.delivery_company_name && (
                  <div className="sm:col-span-2">
                    <div className="text-slate-400 font-semibold">
                      {isAr ? 'شركة التوصيل' : 'Société de livraison'}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                      {completedShipment.delivery_company_name}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                {onOpenShipmentDetail && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = completedShipment;
                      onClose();
                      onOpenShipmentDetail(target);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {isAr ? 'عرض تفاصيل الطرد' : 'Voir le colis'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetFormForNextScan}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>{isAr ? 'مسح طرد آخر' : 'Scanner un autre colis'}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Camera Viewport */}
              {inputMode === 'camera' && (
                <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video border border-slate-800">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />

                  {/* Scanner Frame Guide */}
                  {cameraReady && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-48 h-48 sm:w-56 sm:h-56 rounded-2xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                        <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-teal-400 rounded-tl-xl" />
                        <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-teal-400 rounded-tr-xl" />
                        <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-teal-400 rounded-bl-xl" />
                        <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-teal-400 rounded-br-xl" />
                      </div>
                    </div>
                  )}

                  {/* Camera controls */}
                  <div className="absolute top-3 end-3 flex items-center gap-1.5">
                    {torchSupported && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className="p-2 rounded-xl bg-slate-900/75 text-white hover:bg-slate-800 cursor-pointer"
                        title={isAr ? 'الفلاش' : 'Lampe torche'}
                      >
                        {torchOn ? (
                          <FlashlightOff className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Flashlight className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                      }
                      className="p-2 rounded-xl bg-slate-900/75 text-white hover:bg-slate-800 cursor-pointer"
                      title={isAr ? 'تبديل الكاميرا' : 'Changer de caméra'}
                    >
                      <SwitchCamera className="w-4 h-4" />
                    </button>
                  </div>

                  {cameraError && (
                    <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-5 text-center gap-2">
                      <AlertTriangle className="w-7 h-7 text-amber-400" />
                      <p className="text-xs text-slate-200 max-w-sm leading-relaxed">
                        {cameraError}
                      </p>
                      <button
                        type="button"
                        onClick={() => setInputMode('manual')}
                        className="mt-1 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold cursor-pointer"
                      >
                        {isAr ? 'الانتقال للإدخال اليدوي' : 'Passer en saisie manuelle'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Duplicate Scan Protection Banner */}
              {duplicateShipment && (
                <div className="p-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-extrabold text-amber-900 dark:text-amber-200">
                        {isAr
                          ? 'تنبيه تكرار: هذا الطرد مسجل مسبقاً في النظام'
                          : 'Doublon détecté : ce colis est déjà enregistré'}
                      </div>
                      <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                        {isAr
                          ? `رقم التتبع ${duplicateShipment.tracking_number} مسجل مسبقاً (${
                              STATUS_LABELS[duplicateShipment.current_status]?.ar
                            }). لن يتم إنشاء سجل مكرر.`
                          : `Le numéro ${duplicateShipment.tracking_number} existe déjà (${
                              STATUS_LABELS[duplicateShipment.current_status]?.fr
                            }). Aucun doublon n'a été créé.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    {onOpenShipmentDetail && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = duplicateShipment;
                          onClose();
                          onOpenShipmentDetail(target);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                      >
                        {isAr ? 'فتح بطاقة الطرد' : 'Ouvrir la fiche du colis'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDuplicateShipment(null);
                        setTrackingNumber('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'مسح رقم آخر' : 'Scanner un autre'}
                    </button>
                  </div>
                </div>
              )}

              {/* Error banner */}
              {feedbackError && (
                <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{feedbackError}</span>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isAr ? 'رقم التتبع / رمز الشحنة *' : 'Numéro de suivi / Référence colis *'}
                  </label>
                  <div className="relative">
                    <QrCode className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                    <input
                      type="text"
                      value={trackingNumber}
                      onChange={(e) => {
                        setTrackingNumber(e.target.value);
                        setDuplicateShipment(null);
                        setFeedbackError('');
                      }}
                      onKeyDown={(e) => handleBarcodeInputKeyDown(e, setTrackingNumber)}
                      placeholder={
                        isReturnMode
                          ? isAr
                            ? 'امسح QR المرتجع أو أدخل رقم التتبع...'
                            : 'Scannez le QR du colis retourné ou saisissez le numéro...'
                          : isAr
                          ? 'مثال: OZ-2026-884120'
                          : 'Ex : OZ-2026-884120'
                      }
                      className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      required
                    />
                  </div>
                </div>

                {!isReturnMode && (
                  <>
                    {/* Delivery Company Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                          {isAr ? 'شركة التوصيل' : 'Société de livraison'}
                        </label>
                        <div className="relative">
                          <Truck className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                          <select
                            value={selectedCompanyId}
                            onChange={(e) => setSelectedCompanyId(e.target.value)}
                            className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                          >
                            <option value="">
                              {isAr ? '— بدون شركة محددة —' : '— Non assignée —'}
                            </option>
                            {companies.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                          {isAr ? 'رقم الطلبية / الفاتورة' : 'N° Commande / Facture'}
                        </label>
                        <input
                          type="text"
                          value={manualOrderNumber}
                          onChange={(e) => setManualOrderNumber(e.target.value)}
                          placeholder={isAr ? 'مثال: FAC-2026-0014' : 'Ex : FAC-2026-0014'}
                          className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>

                    {/* Link existing Sale / Order */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 bg-slate-50/70 dark:bg-slate-800/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          {isAr ? 'ربط بطلبية موجودة في المبيعات' : 'Associer à une commande existante'}
                        </span>
                        {selectedSale && (
                          <button
                            type="button"
                            onClick={() => setSelectedSaleId('')}
                            className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            {isAr ? 'إلغاء الربط' : 'Dissocier'}
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                        <input
                          type="text"
                          value={orderSearch}
                          onChange={(e) => setOrderSearch(e.target.value)}
                          placeholder={
                            isAr
                              ? 'ابحث برقم الفاتورة أو اسم الزبون...'
                              : 'Rechercher par n° facture ou client...'
                          }
                          className="w-full ps-8 pe-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>

                      {filteredSales.length > 0 && (
                        <div className="max-h-32 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-700/70 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                          {filteredSales.map((s) => {
                            const active = s.id === selectedSaleId;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => applySaleSelection(s)}
                                className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-start transition cursor-pointer ${
                                  active
                                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200 font-bold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="truncate">
                                  <span className="font-mono font-bold">{s.invoice_number}</span>
                                  <span className="mx-1.5 text-slate-400">·</span>
                                  <span>{s.customer_name || (isAr ? 'زبون عام' : 'Client')}</span>
                                </span>
                                <span className="font-mono tabular-nums font-bold shrink-0">
                                  {formatCurrency(s.total)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Customer & COD fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'اسم الزبون' : 'Nom du client'}
                        </label>
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'الهاتف' : 'Téléphone'}
                        </label>
                        <input
                          type="text"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'المبلغ عند التسليم (COD)' : 'Montant COD'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={codAmount}
                          onChange={(e) => setCodAmount(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'المدينة' : 'Ville'}
                        </label>
                        <input
                          type="text"
                          value={customerCity}
                          onChange={(e) => setCustomerCity(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'ملاحظات' : 'Notes'}
                        </label>
                        <input
                          type="text"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Annuler'}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || Boolean(duplicateShipment)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                      isReturnMode
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-teal-600 hover:bg-teal-700'
                    }`}
                  >
                    {isSubmitting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <PackageCheck className="w-4 h-4" />
                    )}
                    <span>
                      {isReturnMode
                        ? isAr
                          ? 'تأكيد استلام المرتجع'
                          : 'Confirmer le retour physique'
                        : isAr
                        ? 'تسجيل الطرد'
                        : 'Enregistrer le colis'}
                    </span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
