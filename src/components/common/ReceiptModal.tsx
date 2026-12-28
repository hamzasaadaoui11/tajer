import React, { useState, useRef, useEffect } from 'react';
import { 
  Printer, 
  Share2, 
  X, 
  CheckCircle2, 
  Copy,
  Receipt,
  MessageCircle,
  Bluetooth,
  Smartphone,
  HelpCircle,
  Loader2,
  Edit2
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatMAD } from '../../i18n/locales';
import {
  generateSaleWhatsAppText,
  generateSaleWhatsAppCaption,
  buildWhatsAppUrl,
  openWhatsApp
} from '../../services/whatsapp';
import { db } from '../../services/db';
import { thermalPrinterService } from '../../services/thermalPrinter';
import { ThermalPrinterGuideModal } from './ThermalPrinterGuideModal';
import { MobilePrintOptionsModal } from './MobilePrintOptionsModal';
import { ReceiptImageModal } from './ReceiptImageModal';
import { EditSaleModal } from '../sales/EditSaleModal';

// Arabic number to words converter for Moroccan Dirhams (MAD)
export function convertNumberToArabicWords(amount: number): string {
  if (amount === 0) return 'صفر درهم';
  
  const integerPart = Math.floor(amount);
  const decimalPart = Math.round((amount - integerPart) * 100);

  const units = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  
  function convertGroup(n: number): string {
    let result = '';
    const h = Math.floor(n / 100);
    const t = Math.floor((n % 100) / 10);
    const u = n % 10;

    if (h > 0) {
      result += hundreds[h];
    }

    if (t > 0 || u > 0) {
      if (result !== '') result += ' و ';
      
      if (t === 0) {
        result += units[u];
      } else if (t === 1) {
        result += units[10 + u];
      } else {
        if (u > 0) {
          result += units[u] + ' و ' + tens[t];
        } else {
          result += tens[t];
        }
      }
    }
    return result;
  }

  function convertInteger(n: number): string {
    if (n === 0) return '';
    
    let result = '';
    
    // Millions
    const millions = Math.floor(n / 1000000);
    const millionsRemainder = n % 1000000;
    if (millions > 0) {
      if (millions === 1) result += 'مليون';
      else if (millions === 2) result += 'مليونان';
      else if (millions >= 3 && millions <= 10) result += convertGroup(millions) + ' ملايين';
      else result += convertGroup(millions) + ' مليون';
    }

    // Thousands
    const thousands = Math.floor(millionsRemainder / 1000);
    const remainder = millionsRemainder % 1000;
    if (thousands > 0) {
      if (result !== '') result += ' و ';
      if (thousands === 1) result += 'ألف';
      else if (thousands === 2) result += 'ألفان';
      else if (thousands >= 3 && thousands <= 10) result += convertGroup(thousands) + ' آلاف';
      else result += convertGroup(thousands) + ' ألف';
    }

    // Hundreds, Tens, Units
    if (remainder > 0) {
      if (result !== '') result += ' و ';
      result += convertGroup(remainder);
    }

    return result;
  }

  let text = convertInteger(integerPart);
  
  // Append Currency
  if (integerPart === 1) text += ' درهم';
  else if (integerPart === 2) text += ' درهمان';
  else if (integerPart >= 3 && integerPart <= 10) text += ' دراهم';
  else text += ' درهم';

  // Append Centimes if any
  if (decimalPart > 0) {
    let centimesText = '';
    if (decimalPart === 1) centimesText = 'سنتيم واحد';
    else if (decimalPart === 2) centimesText = 'سنتيمان';
    else if (decimalPart >= 3 && decimalPart <= 10) centimesText = convertGroup(decimalPart) + ' سنتيمات';
    else centimesText = convertGroup(decimalPart) + ' سنتيم';
    
    text += ' و ' + centimesText;
  }

  return text;
}

export function convertNumberToFrenchWords(amount: number): string {
  if (amount === 0) return 'Zéro dirham';
  
  const integerPart = Math.floor(amount);
  const decimalPart = Math.round((amount - integerPart) * 100);

  const units = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante-dix', 'quatre-vingt', 'quatre-vingt-dix'];

  function convertGroup(n: number): string {
    if (n < 20) return units[n];
    const u = n % 10;
    const t = Math.floor(n / 10);
    
    if (t === 7) {
      return 'soixante-' + (u === 1 ? 'et-onze' : units[10 + u]);
    }
    if (t === 9) {
      return 'quatre-vingt-' + units[10 + u];
    }
    
    if (u === 0) return tens[t];
    if (u === 1) return tens[t] + '-et-un';
    return tens[t] + '-' + units[u];
  }

  function convertInteger(n: number): string {
    if (n === 0) return '';
    
    let result = '';
    
    // Millions
    const millions = Math.floor(n / 1000000);
    const millionsRemainder = n % 1000000;
    if (millions > 0) {
      result += convertInteger(millions) + ' million' + (millions > 1 ? 's' : '') + ' ';
    }

    // Thousands
    const thousands = Math.floor(millionsRemainder / 1000);
    const remainder = millionsRemainder % 1000;
    if (thousands > 0) {
      if (thousands === 1) {
        result += 'mille ';
      } else {
        result += convertInteger(thousands) + ' mille ';
      }
    }

    // Hundreds, Tens, Units
    if (remainder > 0) {
      const h = Math.floor(remainder / 100);
      const tu = remainder % 100;
      
      if (h > 0) {
        if (h === 1) {
          result += 'cent ';
        } else {
          result += units[h] + ' cent' + (tu === 0 ? 's' : '') + ' ';
        }
      }
      
      if (tu > 0) {
        result += convertGroup(tu);
      }
    }

    return result.trim();
  }

  let text = convertInteger(integerPart);
  text += ' dirham' + (integerPart > 1 ? 's' : '');

  if (decimalPart > 0) {
    text += ' et ' + convertGroup(decimalPart) + ' centime' + (decimalPart > 1 ? 's' : '');
  }

  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const ReceiptModal: React.FC = () => {
  const {
    activeSaleReceipt,
    setActiveSaleReceipt,
    business,
    printSettings,
    updatePrintSettings,
    t,
    lang
  } = useApp();

  const activeInvoiceColor = business.invoiceColor || '#C02626';
  const activeLogoSize = business.logoSize || 85;

  const [paperFormat, setPaperFormat] = useState<'80mm' | '58mm' | 'A4'>(printSettings.paperSize || '80mm');
  const [thermalHeightMm, setThermalHeightMm] = useState<number>(100);
  const [copied, setCopied] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [a4Scale, setA4Scale] = useState(0.45);

  // Mobile & Bluetooth Printing State
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isMobileOptionsOpen, setIsMobileOptionsOpen] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);
  const [isBtPrinting, setIsBtPrinting] = useState(false);
  const [btSuccess, setBtSuccess] = useState(false);
  const [isEditingSale, setIsEditingSale] = useState(false);
  const [isSharingWhatsApp, setIsSharingWhatsApp] = useState(false);
  const [whatsappNotice, setWhatsappNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
    whatsappUrl?: string;
  } | null>(null);

  const isMobile = thermalPrinterService.isMobile();
  const isAndroid = thermalPrinterService.isAndroid();
  const isStandalone = thermalPrinterService.isStandalone();
  const isWebBtSupported = thermalPrinterService.isWebBluetoothSupported();

  const handleBluetoothPrint = async () => {
    const printEl = document.getElementById('printable-receipt');
    if (!printEl) return;

    if (!isWebBtSupported) {
      setIsMobileOptionsOpen(true);
      return;
    }

    setIsBtPrinting(true);
    setBtSuccess(false);
    try {
      const res = await thermalPrinterService.printReceiptViaBluetooth(
        printEl,
        paperFormat === '58mm' ? '58mm' : '80mm'
      );
      if (res.success) {
        setBtSuccess(true);
        setTimeout(() => setBtSuccess(false), 3000);
      } else {
        // If device was cancelled or connection issue, offer mobile options fallback
        setIsMobileOptionsOpen(true);
      }
    } catch (e: any) {
      setIsMobileOptionsOpen(true);
    } finally {
      setIsBtPrinting(false);
    }
  };

  const handleShareImage = async () => {
    const printEl = document.getElementById('printable-receipt');
    if (!printEl || !activeSaleReceipt) return;
    try {
      const canvas = await thermalPrinterService.renderElementToCanvas(
        printEl,
        paperFormat === '58mm' ? '58mm' : '80mm'
      );
      const dataUrl = canvas.toDataURL('image/png');
      setPreviewCanvas(canvas);
      setPreviewImageUrl(dataUrl);
    } catch (e: any) {
      alert(e?.message || (lang === 'ar' ? 'فشل توليد صورة الفاتورة' : 'Erreur de génération d\'image'));
    }
  };

  /**
   * Smart Thermal Print trigger:
   */
  const handleThermalPrint = async () => {
    if (!isWebBtSupported) {
      setIsMobileOptionsOpen(true);
      return;
    }

    await handleBluetoothPrint();
  };

  // Auto-calculate scale on mobile/desktop so the full A4 sheet fits 100% without horizontal scroll or zooming
  useEffect(() => {
    if (paperFormat !== 'A4') return;
    const calculateScale = () => {
      const el = previewContainerRef.current;
      const clientW = el ? el.clientWidth : 0;
      const availableWidth = clientW > 40 ? clientW - 24 : Math.min(window.innerWidth - 32, 794);
      if (availableWidth > 0) {
        // Standard A4 width at 96 DPI is 794px
        const scale = Math.min(1, Math.max(0.25, availableWidth / 794));
        setA4Scale(scale);
      }
    };
    calculateScale();
    const t1 = setTimeout(calculateScale, 50);
    const t2 = setTimeout(calculateScale, 200);
    window.addEventListener('resize', calculateScale);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', calculateScale);
    };
  }, [paperFormat]);

  // Dynamically measure exact thermal receipt content height in millimeters
  // so printers stop right after the last printed line with no blank trailing paper.
  useEffect(() => {
    if (paperFormat === 'A4' || !activeSaleReceipt) return;
    const measureThermalHeight = () => {
      const el = document.getElementById('printable-receipt');
      if (!el) return;
      const pxHeight = Math.max(el.scrollHeight || 0, Math.ceil(el.getBoundingClientRect().height || 0));
      if (pxHeight > 0) {
        // Convert CSS px (96 DPI) to mm + small 4mm bottom cut margin
        const mm = Math.max(40, Math.ceil((pxHeight * 25.4) / 96) + 4);
        setThermalHeightMm(mm);
      }
    };
    measureThermalHeight();
    const t1 = setTimeout(measureThermalHeight, 60);
    const t2 = setTimeout(measureThermalHeight, 300);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measureThermalHeight).catch(() => {});
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [paperFormat, activeSaleReceipt, lang, business]);

  if (!activeSaleReceipt) return null;

  const measureLiveThermalHeightMm = (el: HTMLElement | null): number => {
    if (!el) return thermalHeightMm;
    const pxHeight = Math.max(el.scrollHeight || 0, Math.ceil(el.getBoundingClientRect().height || 0));
    if (pxHeight <= 0) return thermalHeightMm;
    return Math.max(40, Math.ceil((pxHeight * 25.4) / 96) + 4);
  };

  const runDirectWindowPrint = (targetHeightMm: number) => {
    const isThermal = paperFormat !== 'A4';
    const widthVal = paperFormat === '58mm' ? '58mm' : paperFormat === '80mm' ? '80mm' : '210mm';
    const pageStyleId = 'tajer-dynamic-print-page-style';
    document.getElementById(pageStyleId)?.remove();

    const styleEl = document.createElement('style');
    styleEl.id = pageStyleId;
    styleEl.textContent = isThermal
      ? `
        @page {
          size: ${widthVal} ${targetHeightMm}mm;
          margin: 0 !important;
        }
        @media print {
          html, body, #root {
            width: ${widthVal} !important;
            height: ${targetHeightMm}mm !important;
            max-height: ${targetHeightMm}mm !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            background: #ffffff !important;
          }
          #printable-receipt {
            position: fixed !important;
            left: 0 !important;
            right: 0 !important;
            top: 0 !important;
            bottom: auto !important;
            width: ${widthVal} !important;
            max-width: ${widthVal} !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: ${paperFormat === '58mm' ? '2mm' : '3mm'} !important;
            box-shadow: none !important;
            border: none !important;
            transform: none !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
          }
        }
      `
      : `
        @page {
          size: A4 portrait;
          margin: 0 !important;
        }
      `;
    document.head.appendChild(styleEl);

    const cleanup = () => {
      document.getElementById(pageStyleId)?.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 3000);
  };

  const handlePrint = () => {
    const printContent = document.getElementById('printable-receipt');
    if (!printContent) {
      window.print();
      return;
    }

    const isThermal = paperFormat !== 'A4';
    const widthVal = paperFormat === '58mm' ? '58mm' : paperFormat === '80mm' ? '80mm' : '210mm';
    const thermalPadding = paperFormat === '80mm' ? '3mm 3.5mm' : '2.5mm';
    const measuredHeightMm = isThermal ? measureLiveThermalHeightMm(printContent) : 297;
    if (isThermal) {
      setThermalHeightMm(measuredHeightMm);
    }

    try {
      // Clone node to strip inline transform / scale from screen preview
      const cloned = printContent.cloneNode(true) as HTMLElement;
      cloned.style.transform = 'none';
      cloned.style.transformOrigin = 'unset';
      cloned.style.position = 'relative';
      cloned.style.top = '0';
      cloned.style.left = '0';
      cloned.style.right = '0';
      cloned.style.bottom = '0';
      cloned.style.boxShadow = 'none';
      cloned.style.border = 'none';
      cloned.style.margin = '0 auto';
      cloned.style.boxSizing = 'border-box';

      if (paperFormat === 'A4') {
        cloned.style.width = '210mm';
        cloned.style.maxWidth = '210mm';
        cloned.style.minHeight = '297mm';
        cloned.style.height = '297mm';
        cloned.style.padding = '14mm 16mm';
        cloned.style.display = 'flex';
        cloned.style.flexDirection = 'column';
        cloned.style.justifyContent = 'space-between';
        cloned.style.background = '#ffffff';
      } else {
        cloned.style.width = widthVal;
        cloned.style.maxWidth = widthVal;
        cloned.style.minHeight = '0';
        cloned.style.height = 'auto';
        cloned.style.padding = thermalPadding;
        cloned.style.display = 'block';
        cloned.style.background = '#ffffff';
      }

      const newWin = window.open('', '_blank');
      if (!newWin) {
        runDirectWindowPrint(measuredHeightMm);
        return;
      }

      // Extract compiled rules from document.styleSheets, skipping parent @page overrides
      let allCssRules = '';
      try {
        for (const sheet of Array.from(document.styleSheets)) {
          try {
            if (sheet.cssRules) {
              for (const rule of Array.from(sheet.cssRules)) {
                const text = rule.cssText || '';
                if (/^\s*@page\b/i.test(text)) continue;
                allCssRules += text + '\n';
              }
            }
          } catch {
            if (sheet.href) {
              allCssRules += `@import url("${sheet.href}");\n`;
            }
          }
        }
      } catch (e) {
        console.warn('Could not extract styleSheets', e);
      }

      // Copy only external font/CSS links (not inline modal <style> tags that may conflict)
      const headLinks = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .map(el => el.outerHTML)
        .join('\n');

      newWin.document.open();
      newWin.document.write(`<!DOCTYPE html>
<html dir="${lang === 'ar' ? 'rtl' : 'ltr'}" lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${lang === 'ar' ? 'طباعة فاتورة رقم' : 'Impression Facture N°'} ${activeSaleReceipt.invoice_number}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    ${headLinks}
    <style>
      ${allCssRules}
    </style>
    <style>
      * {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
      }
      html, body, #printable-receipt, #printable-receipt * {
        font-family: 'Cairo', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      @media print {
        .no-print {
          display: none !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          width: ${widthVal} !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: hidden !important;
        }
        html, body, #printable-receipt, #printable-receipt * {
          font-family: 'Cairo', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif !important;
        }
        #printable-receipt {
          position: static !important;
          width: ${widthVal} !important;
          max-width: ${widthVal} !important;
          min-height: ${isThermal ? '0' : '297mm'} !important;
          height: ${isThermal ? 'auto' : '297mm'} !important;
          padding: ${isThermal ? thermalPadding : '14mm 16mm'} !important;
          display: ${isThermal ? 'block' : 'flex'} !important;
          flex-direction: ${isThermal ? 'initial' : 'column'} !important;
          justify-content: ${isThermal ? 'initial' : 'space-between'} !important;
          box-shadow: none !important;
          border: none !important;
          margin: 0 !important;
          background: #ffffff !important;
          box-sizing: border-box !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
          page-break-after: avoid !important;
        }
      }
      @media screen {
        body {
          background: #f1f5f9 !important;
          padding: 24px 0 !important;
          display: flex;
          flex-direction: column;
          align-items: center;
          min-height: 100vh;
        }
        .print-toolbar {
          background: #0f172a;
          color: #ffffff;
          padding: 10px 20px;
          border-radius: 12px;
          margin-bottom: 20px;
          display: flex;
          align-items: center;
          gap: 14px;
          box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.2);
          font-family: 'Cairo', sans-serif;
          z-index: 100;
        }
        .print-btn {
          background: #0d9488;
          color: #ffffff;
          border: none;
          padding: 8px 18px;
          border-radius: 8px;
          font-weight: 700;
          font-size: 13px;
          cursor: pointer;
          font-family: 'Cairo', sans-serif;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .close-btn {
          background: #334155;
          color: #cbd5e1;
          border: none;
          padding: 8px 14px;
          border-radius: 8px;
          font-size: 13px;
          cursor: pointer;
          font-family: 'Cairo', sans-serif;
        }
        #printable-receipt {
          background: #ffffff !important;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.12) !important;
          border: 1px solid #cbd5e1 !important;
          border-radius: 2px;
          padding: ${isThermal ? thermalPadding : '14mm 16mm'} !important;
          width: ${widthVal} !important;
          min-height: ${isThermal ? '0' : '297mm'} !important;
          height: ${isThermal ? 'auto' : '297mm'} !important;
          display: ${isThermal ? 'block' : 'flex'} !important;
          flex-direction: ${isThermal ? 'initial' : 'column'} !important;
          justify-content: ${isThermal ? 'initial' : 'space-between'} !important;
          box-sizing: border-box !important;
        }
      }
      #printable-receipt {
        transform: none !important;
        box-sizing: border-box !important;
      }
      table {
        width: 100% !important;
        border-collapse: collapse !important;
      }
    </style>
    <style id="tajer-page-size">
      @page {
        size: ${isThermal ? `${widthVal} ${measuredHeightMm}mm` : 'A4 portrait'};
        margin: 0mm !important;
      }
    </style>
  </head>
  <body>
    <div class="print-toolbar no-print">
      <span style="font-weight: bold; font-size: 13px;">
        📄 ${lang === 'ar' ? 'معاينة الفاتورة' : 'Aperçu Facture'} (${activeSaleReceipt.invoice_number})
      </span>
      <button onclick="window.print()" class="print-btn">
        🖨️ ${lang === 'ar' ? 'طباعة الآن' : 'Imprimer maintenant'}
      </button>
      <button onclick="window.close()" class="close-btn">
        ✕ ${lang === 'ar' ? 'إغلاق' : 'Fermer'}
      </button>
    </div>
    ${cloned.outerHTML}
    <script>
      var IS_THERMAL = ${isThermal ? 'true' : 'false'};
      var WIDTH_VAL = ${JSON.stringify(widthVal)};
      function syncThermalPageSize() {
        if (!IS_THERMAL) return;
        var el = document.getElementById('printable-receipt');
        if (!el) return;
        var pxHeight = Math.max(el.scrollHeight || 0, Math.ceil(el.getBoundingClientRect().height || 0));
        if (pxHeight <= 0) return;
        var heightMm = Math.max(40, Math.ceil((pxHeight * 25.4) / 96) + 4);
        var styleTag = document.getElementById('tajer-page-size');
        if (styleTag) {
          styleTag.textContent =
            '@page { size: ' + WIDTH_VAL + ' ' + heightMm + 'mm; margin: 0mm !important; }' +
            ' @media print { html, body { width: ' + WIDTH_VAL + ' !important; height: ' + heightMm + 'mm !important; max-height: ' + heightMm + 'mm !important; min-height: 0 !important; overflow: hidden !important; } }';
        }
      }
      function triggerPrint() {
        syncThermalPageSize();
        window.print();
      }
      function waitForImagesThenPrint() {
        var imgs = Array.prototype.slice.call(document.images || []);
        var pending = imgs.filter(function(img) { return !img.complete; });
        if (pending.length === 0) {
          syncThermalPageSize();
          setTimeout(triggerPrint, 250);
          return;
        }
        var done = 0;
        function check() {
          done++;
          if (done >= pending.length) {
            syncThermalPageSize();
            setTimeout(triggerPrint, 200);
          }
        }
        pending.forEach(function(img) {
          img.addEventListener('load', check, { once: true });
          img.addEventListener('error', check, { once: true });
        });
        setTimeout(triggerPrint, 1200);
      }
      window.addEventListener('beforeprint', syncThermalPageSize);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(waitForImagesThenPrint);
      } else {
        window.onload = waitForImagesThenPrint;
      }
      window.onafterprint = function() {
        setTimeout(function() {
          try { window.close(); } catch(e) {}
        }, 1500);
      };
    </script>
  </body>
</html>`);
      newWin.document.close();
    } catch (e) {
      console.error('Window print error, falling back to direct window.print()', e);
      runDirectWindowPrint(measuredHeightMm);
    }
  };

  const handleWhatsApp = async () => {
    if (!activeSaleReceipt || isSharingWhatsApp) return;
    const printEl = document.getElementById('printable-receipt');
    if (!printEl) return;

    setIsSharingWhatsApp(true);
    setWhatsappNotice(null);

    try {
      const customer = activeSaleReceipt.customer_id
        ? db.getCustomerById(activeSaleReceipt.customer_id)
        : undefined;
      const phone = customer?.phone || '';
      const caption = generateSaleWhatsAppCaption(activeSaleReceipt, business, lang);
      const formatLabel = paperFormat === 'A4' ? 'A4' : paperFormat;
      const filename = `Facture-${activeSaleReceipt.invoice_number}-${formatLabel}`;
      const title = lang === 'ar'
        ? `فاتورة-${activeSaleReceipt.invoice_number}`
        : `Facture-${activeSaleReceipt.invoice_number}`;

      const result = await thermalPrinterService.shareReceiptAsPdf({
        element: printEl,
        filename,
        title,
        paperWidth: paperFormat
      });

      if (!result.success) {
        setWhatsappNotice({
          type: 'error',
          message: result.error || (lang === 'ar' ? 'تعذر تجهيز ملف الفاتورة PDF.' : 'Impossible de générer le PDF.')
        });
        return;
      }

      if (result.method === 'cancelled') {
        return;
      }

      if (result.method === 'native-share') {
        setWhatsappNotice({
          type: 'success',
          message: lang === 'ar'
            ? `تم تجهيز الفاتورة (${result.filename}) بنجاح للمشاركة عبر واتساب.`
            : `Facture (${result.filename}) prête pour le partage WhatsApp.`
        });
        setTimeout(() => setWhatsappNotice(null), 5000);
        return;
      }

      // Desktop / fallback: PDF was downloaded automatically; open WhatsApp with short caption
      const whatsappUrl = buildWhatsAppUrl(phone, caption);
      openWhatsApp(phone, caption);
      setWhatsappNotice({
        type: 'info',
        message: lang === 'ar'
          ? `تم تحميل الفاتورة كملف PDF (${result.filename}) — غير أرفق الملف فالمحادثة ديال واتساب وصيفطو للزبون.`
          : `PDF téléchargé (${result.filename}) — joignez simplement le fichier dans WhatsApp et envoyez-le au client.`,
        whatsappUrl
      });
    } finally {
      setIsSharingWhatsApp(false);
    }
  };

  const handleCopy = () => {
    const text = generateSaleWhatsAppText(activeSaleReceipt, business);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div 
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setActiveSaleReceipt(null);
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
    >
      {/* Injected Print Stylesheet for Thermal and Standard A4 */}
      <style>{`
        @page {
          size: ${paperFormat === '58mm' ? `58mm ${thermalHeightMm}mm` : paperFormat === '80mm' ? `80mm ${thermalHeightMm}mm` : 'A4 portrait'};
          margin: 0 !important;
        }
        @media print {
          html, body, #root {
            width: ${paperFormat === '58mm' ? '58mm' : paperFormat === '80mm' ? '80mm' : '210mm'} !important;
            height: ${paperFormat === 'A4' ? '297mm' : `${thermalHeightMm}mm`} !important;
            max-height: ${paperFormat === 'A4' ? 'none' : `${thermalHeightMm}mm`} !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            background: #ffffff !important;
          }
          body * {
            visibility: hidden !important;
          }
          #printable-receipt, #printable-receipt * {
            visibility: visible !important;
          }
          #printable-receipt {
            position: fixed !important;
            left: 0 !important;
            right: 0 !important;
            top: 0 !important;
            bottom: auto !important;
            transform: none !important;
            width: ${paperFormat === '58mm' ? '58mm' : paperFormat === '80mm' ? '80mm' : '210mm'} !important;
            max-width: ${paperFormat === '58mm' ? '58mm' : paperFormat === '80mm' ? '80mm' : '210mm'} !important;
            min-height: ${paperFormat === 'A4' ? '297mm' : '0'} !important;
            height: ${paperFormat === 'A4' ? '297mm' : 'auto'} !important;
            margin: 0 !important;
            padding: ${paperFormat === 'A4' ? '15mm' : paperFormat === '58mm' ? '2mm' : '3mm'} !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            border: none !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
            font-family: 'Cairo', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif !important;
          }
        }
      `}</style>

      <div className={`w-full ${paperFormat === 'A4' ? 'max-w-3xl' : 'max-w-md'} max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95 duration-150 my-auto transition-all`}>
        
        {/* Modal Top Header */}
        <div className="shrink-0 p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 no-print">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
            <Receipt className="w-5 h-5 text-teal-600" />
            <span>{lang === 'ar' ? 'فاتورة المبيعات' : 'Facture de Vente'} ({activeSaleReceipt.invoice_number})</span>
          </div>
          <button
            onClick={() => setActiveSaleReceipt(null)}
            className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Paper Format Selector Tabs */}
        <div className="shrink-0 p-2.5 bg-slate-100 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-center no-print">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPaperFormat('80mm')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                paperFormat === '80mm'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'حراري 80mm' : 'Thermique 80mm'}
            </button>
            <button
              onClick={() => setPaperFormat('58mm')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                paperFormat === '58mm'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'حراري 58mm (محمول)' : 'Thermique 58mm (portable)'}
            </button>
            <button
              onClick={() => setPaperFormat('A4')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                paperFormat === 'A4'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'ورق قياسي A4' : 'Standard A4'}
            </button>
          </div>
        </div>

        {/* The Printable Invoice Container */}
        <div
          ref={previewContainerRef}
          className="flex-1 p-2 sm:p-4 overflow-x-hidden overflow-y-auto min-h-0 bg-slate-100 dark:bg-slate-900/50 flex flex-col items-center"
        >
          {paperFormat === 'A4' ? (
            /* Standard A4 Scaled Preview Container */
            <div
              style={{
                width: `${Math.round(794 * a4Scale)}px`,
                height: `${Math.round(1123 * a4Scale)}px`,
              }}
              className="relative overflow-visible shrink-0 mx-auto transition-all shadow-2xl rounded-sm"
            >
              <div
                id="printable-receipt"
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                style={{
                  width: '794px',
                  minHeight: '1123px',
                  transform: `scale(${a4Scale})`,
                  transformOrigin: 'top left',
                }}
                className="bg-white p-12 text-slate-900 font-sans absolute top-0 left-0 flex flex-col justify-between box-border border border-slate-300 shadow-sm"
              >
                <div>
                  {/* Top Header: Business Name Right & FACTURE Left */}
                  <div style={{ borderColor: activeInvoiceColor }} className="flex justify-between items-start pb-6 border-b-2">
                    <div className={`${lang === 'ar' ? 'text-right' : 'text-left'} flex items-start gap-4`}>
                      {business.logo && (
                        <div className="shrink-0 flex items-center justify-center">
                          <img
                            src={business.logo}
                            alt="Company Logo"
                            style={{
                              height: `${activeLogoSize}px`,
                              maxHeight: `${activeLogoSize}px`,
                              maxWidth: `${Math.round(activeLogoSize * 2.4)}px`,
                              objectFit: 'contain'
                            }}
                            className="block"
                          />
                        </div>
                      )}
                      <div>
                        <h1 style={{ color: activeInvoiceColor }} className="text-3xl font-black tracking-tight">
                          {business.name}
                        </h1>
                        {business.activity ? (
                          <p className="text-xs font-semibold text-slate-500 mt-1">
                            {business.activity}
                          </p>
                        ) : null}
                        {(business.address?.trim() || business.city?.trim()) && (
                          <p className="text-xs text-slate-400 mt-0.5">
                            {[business.address?.trim(), business.city?.trim()].filter(Boolean).join(' - ')}
                          </p>
                        )}
                        {business.phone?.trim() && (
                          <p className="text-xs text-slate-400 font-mono flex items-center gap-1">
                            <span className="font-sans">{lang === 'ar' ? 'الهاتف :' : 'Tél :'}</span>
                            <span dir="ltr" className="inline-block tabular-nums">{business.phone.trim()}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className={lang === 'ar' ? 'text-left' : 'text-right'}>
                      <h2 style={{ color: activeInvoiceColor }} className="text-3xl font-black tracking-wider">
                        {lang === 'ar' ? 'فاتورة بيع' : 'Facture de Vente'}
                      </h2>
                      <p className="text-sm font-extrabold text-slate-800 mt-1 font-mono">
                        {lang === 'ar' ? 'رقم الفاتورة :' : 'N° Facture :'} {activeSaleReceipt.invoice_number}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono">
                        {lang === 'ar' ? 'التاريخ :' : 'Date :'} {new Date(activeSaleReceipt.created_at).toLocaleDateString(lang === 'ar' ? 'ar-MA' : 'fr-FR')}
                      </p>
                    </div>
                  </div>

                  {/* Client Box: ADRESSÉ À / موجه إلى */}
                  <div className="flex justify-start my-6">
                    <div className={`bg-slate-50 border border-slate-200 rounded-lg p-3.5 w-72 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        {lang === 'ar' ? 'فاتورة موجهة إلى :' : 'Facturé à :'}
                      </p>
                      <p className="text-base font-black text-slate-900 mt-0.5">
                        {activeSaleReceipt.customer_name || (lang === 'ar' ? 'زبون عام (Comptoir)' : 'Client Comptoir')}
                      </p>
                    </div>
                  </div>

                  {/* Items Table with Header */}
                  <div className="my-6">
                    <table className={`w-full border-collapse border border-slate-200 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                      <thead>
                        <tr style={{ backgroundColor: activeInvoiceColor }} className="text-white text-xs font-extrabold tracking-wider">
                          <th className={`py-2.5 px-4 whitespace-nowrap ${lang === 'ar' ? 'text-right' : 'text-left'}`}>{lang === 'ar' ? 'السلعة / البيان' : 'Désignation / Article'}</th>
                          <th className="py-2.5 px-4 text-center w-24 whitespace-nowrap">{lang === 'ar' ? 'الكمية' : 'Qté'}</th>
                          <th className={`py-2.5 px-4 w-32 whitespace-nowrap ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{lang === 'ar' ? 'ثمن الوحدة' : 'Prix Unitaire'}</th>
                          <th className={`py-2.5 px-4 w-32 whitespace-nowrap ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{lang === 'ar' ? 'المجموع' : 'Total'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {activeSaleReceipt.items.map((item, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className={`py-3 px-4 font-bold text-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                              <span>{item.product_name}</span>
                              {item.size && (
                                <span className="ms-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-black text-slate-700" dir="ltr">
                                  {item.size}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center font-bold text-slate-900">{item.quantity}</td>
                            <td className={`py-3 px-4 font-mono ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{formatMAD(item.unit_price, lang)}</td>
                            <td className={`py-3 px-4 font-mono font-bold text-slate-900 ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{formatMAD(item.total, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Totals & Notes Row */}
                  <div className={`flex items-start gap-8 mt-6 ${business.amountInWordsEnabled !== false ? 'justify-between' : 'justify-end'}`}>
                    {/* Arrêté la presente facture a la somme de */}
                    {business.amountInWordsEnabled !== false && (
                      <div className={`bg-slate-50 border border-slate-200 rounded-lg p-3.5 max-w-sm ${lang === 'ar' ? 'text-right' : 'text-left'} flex-1`}>
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          {lang === 'ar' ? 'صُفّيت هذه الفاتورة عند المبلغ الإجمالي التالي :' : 'Arrêtée la présente facture à la somme de :'}
                        </p>
                        <p className="text-xs font-bold text-slate-800 mt-1.5 leading-relaxed">
                          <span className="text-teal-700 font-black">
                            {lang === 'ar' ? convertNumberToArabicWords(activeSaleReceipt.total) : convertNumberToFrenchWords(activeSaleReceipt.total)}
                          </span>
                          <span className="text-slate-400 font-mono text-[11px] block mt-1">
                            {lang === 'ar' 
                              ? `أي ما يعادل: ${formatMAD(activeSaleReceipt.total, 'ar')}${business.taxEnabled ? ' (بما فيها جميع الرسوم والضرائب)' : ''}` 
                              : `Soit un montant de : ${formatMAD(activeSaleReceipt.total, 'fr')}${business.taxEnabled ? ' (Toutes Taxes Comprises)' : ''}`}
                          </span>
                        </p>
                      </div>
                    )}

                    {/* Totals Breakdown */}
                    <div className="w-80 shrink-0 space-y-2 text-xs">
                      <div className="flex justify-between items-center py-1 border-b border-slate-100">
                        <span className="text-slate-600 font-semibold whitespace-nowrap">
                          {business.taxEnabled 
                            ? (lang === 'ar' ? 'المجموع الفرعي (HT)' : 'Sous-total (HT)')
                            : (lang === 'ar' ? 'المجموع الفرعي :' : 'Sous-total :')}
                        </span>
                        <span className="font-mono font-bold text-slate-800 whitespace-nowrap">{formatMAD(activeSaleReceipt.subtotal, lang)}</span>
                      </div>
                      {activeSaleReceipt.discount > 0 && (
                        <div className="flex justify-between items-center py-1 border-b border-slate-100 text-emerald-700">
                          <span className="font-semibold whitespace-nowrap">{lang === 'ar' ? 'الخصم المطبق :' : 'Remise :'}</span>
                          <span className="font-mono font-bold whitespace-nowrap">-{formatMAD(activeSaleReceipt.discount, lang)}</span>
                        </div>
                      )}
                      {business.taxEnabled && (
                        <div className="flex justify-between items-center py-1 border-b border-slate-100">
                          <span className="text-slate-600 font-semibold whitespace-nowrap">{lang === 'ar' ? 'الضريبة' : 'TVA'} (TVA {business.defaultTaxRate ?? 20}%)</span>
                          <span className="font-mono font-bold text-slate-800 whitespace-nowrap">
                            {formatMAD(activeSaleReceipt.tax_total || 0, lang)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center py-2 text-sm font-black text-slate-900 border-t border-slate-300">
                        <span className="whitespace-nowrap">
                          {business.taxEnabled 
                            ? (lang === 'ar' ? 'الإجمالي الصافي (TTC)' : 'Total Net (TTC)')
                            : (lang === 'ar' ? 'المجموع الإجمالي الصافي :' : 'Total Net :')}
                        </span>
                        <span style={{ color: activeInvoiceColor }} className="font-mono text-base font-bold whitespace-nowrap">{formatMAD(activeSaleReceipt.total, lang)}</span>
                      </div>
                    </div>
                  </div>

                    {/* Cachet & Signature with authentic blue company stamp */}
                    {(business.stampEnabled !== false && business.stamp !== 'DISABLED') && (
                      <div className="mt-8 flex justify-start">
                        <div className={lang === 'ar' ? 'text-right' : 'text-left'}>
                          <p className="text-xs font-semibold text-slate-700 underline">{lang === 'ar' ? 'الختم والتوقيع (Cachet & Signature)' : 'Cachet & Signature'}</p>
                          <div className="relative inline-block w-48 h-28 mt-2">
                            {business.stamp && business.stamp !== 'DISABLED' ? (
                              <img
                                src={business.stamp}
                                alt="Company Stamp"
                                className={`w-full h-full object-contain ${lang === 'ar' ? 'object-right' : 'object-left'}`}
                              />
                            ) : (
                              <svg viewBox="0 0 200 120" className="w-full h-full text-blue-700/85">
                                <ellipse cx="100" cy="60" rx="80" ry="44" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="6 2" opacity="0.8" />
                                <ellipse cx="100" cy="60" rx="74" ry="38" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.8" />
                                <text x="100" y="44" textAnchor="middle" fontSize="9" fontWeight="bold" fill="currentColor">
                                  {business.name.toUpperCase()}
                                </text>
                                <text x="100" y="58" textAnchor="middle" fontSize="7.5" fill="currentColor">
                                  {business.activity || (lang === 'ar' ? 'تجارة عامة' : 'Commerce Général')}
                                </text>
                                <text x="100" y="70" textAnchor="middle" fontSize="7" fill="currentColor">
                                  {lang === 'ar' ? 'هاتف : ' : 'Tél : '}{business.phone}
                                </text>
                                {business.ice?.trim() && (
                                  <text x="100" y="81" textAnchor="middle" fontSize="6.5" fill="currentColor">
                                    ICE: {business.ice.trim()}
                                  </text>
                                )}
                                <path
                                  d="M 40 85 C 60 40, 80 90, 110 50 C 130 30, 150 70, 175 45 C 190 35, 170 85, 140 75 C 100 65, 80 85, 55 95"
                                  fill="none"
                                  stroke="#1d4ed8"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  opacity="0.9"
                                />
                              </svg>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                </div>

                {/* Legal Footer Bottom Line */}
                <div className="mt-8 pt-4 border-t border-slate-300 text-center text-[10px] text-slate-500 font-mono">
                  {business.a4Footer && (
                    <div className="font-sans font-medium text-slate-800 mb-2 text-[11px] text-center border-b border-dashed border-slate-200 pb-2 whitespace-pre-line">
                      {business.a4Footer}
                    </div>
                  )}
                  <p className="font-semibold text-slate-700">
                    {[
                      business.capital?.trim() ? `${lang === 'ar' ? 'رأس المال :' : 'Capital :'} ${business.capital.trim()}` : null,
                      business.phone?.trim() ? `${lang === 'ar' ? 'الهاتف :' : 'Tél :'} ${business.phone.trim()}` : null,
                      [business.address?.trim(), business.city?.trim()].filter(Boolean).join(' - ') || null,
                    ].filter(Boolean).join(' | ')}
                  </p>

                  {/* Legal Identifiers (ONLY display identifiers that user actually entered) */}
                  {(() => {
                    const legalItems: string[] = [];
                    if (business.ice?.trim()) legalItems.push(`ICE: ${business.ice.trim()}`);
                    if (business.rc?.trim()) legalItems.push(`RC: ${business.rc.trim()}`);
                    if (business.ifNumber?.trim()) legalItems.push(`IF: ${business.ifNumber.trim()}`);
                    if (business.patente?.trim()) legalItems.push(`TP: ${business.patente.trim()}`);
                    if (business.cnss?.trim()) legalItems.push(`CNSS: ${business.cnss.trim()}`);
                    if (business.bankInfo?.trim()) legalItems.push(`RIB: ${business.bankInfo.trim()}`);
                    if (legalItems.length === 0) return null;
                    return (
                      <p className="text-[9px] text-slate-500 mt-0.5 font-mono">
                        {legalItems.join(' | ')}
                      </p>
                    );
                  })()}

                  <div className={`flex ${lang === 'ar' ? 'justify-start' : 'justify-end'} text-[9px] text-slate-400 mt-1`}>
                    <span>{lang === 'ar' ? 'صفحة 1/1' : 'Page 1/1'}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Continuous Thermal Receipt Engine */
            <div
              id="printable-receipt"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              style={{
                width: paperFormat === '58mm' ? '58mm' : '80mm',
                maxWidth: paperFormat === '58mm' ? '58mm' : '80mm',
                fontFamily: "'Cairo', system-ui, -apple-system, sans-serif"
              }}
              className={`bg-white text-slate-950 transition-all select-text box-border mx-auto h-fit shadow-md font-sans ${
                paperFormat === '58mm'
                  ? 'p-3 text-[11px] leading-tight border border-slate-200'
                  : 'p-4 text-xs leading-normal border border-slate-200'
              }`}
            >
              {/* Header / Store details */}
              <div className="text-center pb-2 border-b border-dashed border-slate-300">
                {business.logo && (
                  <div className="flex justify-center mb-1.5">
                    <img
                      src={business.logo}
                      alt={business.name}
                      onLoad={() => {
                        const el = document.getElementById('printable-receipt');
                        if (el) {
                          const pxH = Math.max(el.scrollHeight || 0, Math.ceil(el.getBoundingClientRect().height || 0));
                          if (pxH > 0) setThermalHeightMm(Math.max(40, Math.ceil((pxH * 25.4) / 96) + 4));
                        }
                      }}
                      style={{
                        maxHeight: `${Math.min(72, Math.max(40, Math.round(activeLogoSize * 0.65)))}px`,
                        maxWidth: paperFormat === '58mm' ? '44mm' : '60mm',
                        objectFit: 'contain',
                      }}
                      className="block mx-auto"
                    />
                  </div>
                )}
                <h2 className="font-extrabold text-base sm:text-lg leading-snug" dir="auto">{business.name}</h2>
                {(business.address?.trim() || business.city?.trim()) && (
                  <div className="text-[11px] mt-0.5 leading-snug">
                    {[business.address?.trim(), business.city?.trim()].filter(Boolean).join(' - ')}
                  </div>
                )}
                {business.phone?.trim() && (
                  <div className="text-[11px] font-bold mt-0.5 flex items-center justify-center gap-1 flex-wrap">
                    <span>{lang === 'ar' ? 'الهاتف:' : 'Tél:'}</span>
                    <span dir="ltr" className="font-mono tabular-nums inline-block">
                      {business.phone.trim()}
                    </span>
                  </div>
                )}
                
                {/* Moroccan Fiscal Identification (clean without defaults) */}
                <div className="text-[10px] text-slate-500 mt-1 space-y-0.2">
                  {business.ice?.trim() && <div>ICE: {business.ice.trim()}</div>}
                  {[
                    business.ifNumber?.trim() ? `IF: ${business.ifNumber.trim()}` : null, 
                    business.rc?.trim() ? `RC: ${business.rc.trim()}` : null
                  ].filter(Boolean).length > 0 && (
                    <div>
                      {[
                        business.ifNumber?.trim() ? `IF: ${business.ifNumber.trim()}` : null, 
                        business.rc?.trim() ? `RC: ${business.rc.trim()}` : null
                      ].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {business.patente?.trim() && <div>Patente: {business.patente.trim()}</div>}
                </div>
              </div>

              {/* Receipt Meta */}
              <div className="py-2 border-b border-dashed border-slate-300 space-y-0.5 text-[11px]">
                <div className="flex justify-between">
                  <span>{lang === 'ar' ? 'رقم الفاتورة:' : 'N° Facture:'}</span>
                  <span className="font-bold">{activeSaleReceipt.invoice_number}</span>
                </div>
                <div className="flex justify-between">
                  <span>{lang === 'ar' ? 'التاريخ:' : 'Date:'}</span>
                  <span>{new Date(activeSaleReceipt.created_at).toLocaleString(lang === 'ar' ? 'ar-MA' : 'fr-FR')}</span>
                </div>
                {activeSaleReceipt.customer_name && (
                  <div className="flex justify-between font-bold">
                    <span>{lang === 'ar' ? 'العميل:' : 'Client:'}</span>
                    <span>{activeSaleReceipt.customer_name}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>{lang === 'ar' ? 'المستخدم / الكاشير:' : 'Caissier:'}</span>
                  <span>{activeSaleReceipt.user_name}</span>
                </div>
                <div className="flex justify-between">
                  <span>{lang === 'ar' ? 'طريقة الدفع:' : 'Paiement:'}</span>
                  <span className="font-bold">
                    {activeSaleReceipt.payment_method === 'CASH' 
                      ? (lang === 'ar' ? 'نقداً (كاش)' : 'Espèces') 
                      : activeSaleReceipt.payment_method === 'CREDIT' 
                      ? (lang === 'ar' ? 'دين / كريدي' : 'Crédit') 
                      : activeSaleReceipt.payment_method === 'CARD' 
                      ? (lang === 'ar' ? 'بطاقة بنكية' : 'Carte Bancaire') 
                      : activeSaleReceipt.payment_method === 'TRANSFER' 
                      ? (lang === 'ar' ? 'تحويل بنكي' : 'Virement') 
                      : activeSaleReceipt.payment_method === 'CHEQUE' 
                      ? (lang === 'ar' ? 'شيك' : 'Chèque') 
                      : activeSaleReceipt.payment_method}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div className="py-2 border-b border-dashed border-slate-300">
                <table className={`w-full ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] text-slate-600">
                      <th className={`py-1 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>{lang === 'ar' ? 'السلعة' : 'Désignation'}</th>
                      <th className="text-center py-1">{lang === 'ar' ? 'الكمية' : 'Qté'}</th>
                      <th className={`py-1 ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{lang === 'ar' ? 'المجموع' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {activeSaleReceipt.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className={`py-1 font-medium leading-tight ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                          {item.product_name}{item.size ? ` (${item.size})` : ''}
                          <div className="text-[9px] text-slate-500 font-sans">
                            {formatMAD(item.unit_price, lang)} {lang === 'ar' ? 'لقطعة' : '/pc'}
                          </div>
                        </td>
                        <td className="text-center py-1 font-bold">{item.quantity}</td>
                        <td className={`py-1 font-bold ${lang === 'ar' ? 'text-left' : 'text-right'}`}>{formatMAD(item.total, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="py-2 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between text-slate-600">
                  <span>{lang === 'ar' ? 'المجموع الفرعي:' : 'Sous-total:'}</span>
                  <span>{formatMAD(activeSaleReceipt.subtotal, lang)}</span>
                </div>
                {activeSaleReceipt.discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>{lang === 'ar' ? 'الخصم المطبق:' : 'Remise:'}</span>
                    <span>-{formatMAD(activeSaleReceipt.discount, lang)}</span>
                  </div>
                )}
                {business.taxEnabled && (
                  <div className="flex justify-between text-slate-500 text-[10px]">
                    <span>{lang === 'ar' ? 'ضريبة القيمة المضافة (TVA 20%):' : 'TVA 20% (incluse):'}</span>
                    <span>{formatMAD(activeSaleReceipt.tax_total, lang)}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-sm pt-1 border-t border-slate-200">
                  <span>{lang === 'ar' ? 'الإجمالي الصافي:' : 'Total Net:'}</span>
                  <span className="text-teal-900">{formatMAD(activeSaleReceipt.total, lang)}</span>
                </div>
                <div className="flex justify-between font-medium">
                  <span>{lang === 'ar' ? 'المدفوع:' : 'Payé:'}</span>
                  <span>{formatMAD(activeSaleReceipt.amount_paid, lang)}</span>
                </div>
                {activeSaleReceipt.amount_due > 0 && (
                  <div className="flex justify-between font-bold text-rose-600 bg-rose-50 px-1 py-0.5 rounded">
                    <span>{lang === 'ar' ? 'المتبقي في الذمة (كريدي):' : 'Reste à payer (Crédit):'}</span>
                    <span>{formatMAD(activeSaleReceipt.amount_due, lang)}</span>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="text-center pt-2 text-[10px] text-slate-500 leading-tight">
                <div>{business.receiptFooter || (lang === 'ar' ? 'شكراً لزيارتكم! نتشرف بخدمتكم دائماً' : 'Merci de votre visite !')}</div>
                <div className="mt-1 text-[9px] text-slate-400">{lang === 'ar' ? 'تطبيق تاجر لإدارة المبيعات والمتاجر بالمغرب' : 'Application Tajer pour la gestion au Maroc'}</div>
              </div>
            </div>
          )}
        </div>

        {/* Inline WhatsApp PDF Status Notice */}
        {whatsappNotice && (
          <div
            className={`shrink-0 px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 border-t no-print ${
              whatsappNotice.type === 'error'
                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900'
                : whatsappNotice.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                : 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-900'
            }`}
          >
            <span className="leading-snug">{whatsappNotice.message}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {whatsappNotice.whatsappUrl && (
                <a
                  href={whatsappNotice.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-[11px] font-extrabold whitespace-nowrap transition"
                >
                  {lang === 'ar' ? 'فتح واتساب' : 'Ouvrir WhatsApp'}
                </a>
              )}
              <button
                onClick={() => setWhatsappNotice(null)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Fermer'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Actions Bar (Print, Bluetooth, WhatsApp, Modifier) - Fixed at bottom */}
        <div className="shrink-0 p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap sm:flex-nowrap gap-2 no-print justify-center items-center shadow-[0_-4px_16px_rgba(0,0,0,0.06)] z-10">
          {/* Modify Sale Button */}
          {activeSaleReceipt && (
            <button
              onClick={() => setIsEditingSale(true)}
              className="flex-1 min-w-[110px] h-11 flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-extrabold text-xs sm:text-sm shadow-xs transition cursor-pointer active:scale-95"
              title={lang === 'ar' ? 'تعديل السلع والكميات والأسعار في هذه الفاتورة' : 'Modifier les articles et prix'}
            >
              <Edit2 className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">{lang === 'ar' ? 'تعديل الفاتورة' : 'Modifier'}</span>
            </button>
          )}

          <button
            onClick={handleWhatsApp}
            disabled={isSharingWhatsApp}
            className="flex-1 min-w-[120px] h-11 flex items-center justify-center gap-1.5 rounded-xl bg-[#00a884] hover:bg-[#008f6f] text-white font-extrabold text-xs sm:text-sm shadow-xs transition cursor-pointer active:scale-95 disabled:opacity-60"
            title={lang === 'ar' ? 'إرسال الفاتورة كملف PDF عبر واتساب' : 'Envoyer la facture en PDF via WhatsApp'}
          >
            {isSharingWhatsApp ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <MessageCircle className="w-4 h-4 fill-current shrink-0" />
            )}
            <span className="whitespace-nowrap">
              {isSharingWhatsApp
                ? (lang === 'ar' ? 'جاري التجهيز...' : 'Génération PDF...')
                : (lang === 'ar' ? 'واتساب PDF' : 'WhatsApp PDF')}
            </span>
          </button>

          {/* Thermal / Bluetooth Direct Print Button (Available for 58mm & 80mm) */}
          {paperFormat !== 'A4' && (
            <button
              onClick={handleThermalPrint}
              disabled={isBtPrinting}
              className={`flex-1 min-w-[110px] h-11 flex items-center justify-center gap-1.5 rounded-xl font-extrabold text-xs sm:text-sm shadow-xs active:scale-95 transition cursor-pointer disabled:opacity-50 ${
                btSuccess 
                  ? 'bg-emerald-600 text-white' 
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
              title={lang === 'ar' ? 'طباعة مباشرة عبر البلوتوث للهاتف المحمول أو الكمبيوتر' : 'Impression Bluetooth Directe'}
            >
              {isBtPrinting ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : btSuccess ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <Bluetooth className="w-4 h-4 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {isBtPrinting 
                  ? (lang === 'ar' ? 'جاري الاتصال...' : 'Connexion...') 
                  : btSuccess 
                  ? (lang === 'ar' ? 'تمت الطباعة!' : 'Imprimé !')
                  : (lang === 'ar' ? 'طباعة بلوتوث' : 'Bluetooth')}
              </span>
            </button>
          )}

          <button
            onClick={handlePrint}
            className="flex-1 min-w-[110px] h-11 flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-xs sm:text-sm shadow-xs active:scale-95 transition cursor-pointer"
            title={lang === 'ar' ? 'طباعة عادية عبر نافذة النظام' : 'Impression Standard'}
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">{lang === 'ar' ? 'طباعة / PDF' : 'PDF / Imprimer'}</span>
          </button>
        </div>

      </div>

      {/* Mobile Printing Options Modal */}
      <MobilePrintOptionsModal
        isOpen={isMobileOptionsOpen}
        onClose={() => setIsMobileOptionsOpen(false)}
        onDirectBluetooth={isWebBtSupported ? handleBluetoothPrint : undefined}
        onSystemPrint={handlePrint}
        onShareImage={handleShareImage}
        lang={lang}
        paperFormat={paperFormat as any}
        setPaperFormat={setPaperFormat as any}
        isBtPrinting={isBtPrinting}
      />

      {/* Mobile Thermal Printer Guide & Troubleshooter Modal */}
      <ThermalPrinterGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        lang={lang}
      />

      {/* Receipt Image Preview & Share Modal */}
      <ReceiptImageModal
        isOpen={!!previewImageUrl}
        onClose={() => {
          setPreviewImageUrl(null);
          setPreviewCanvas(null);
        }}
        imageDataUrl={previewImageUrl || ''}
        canvas={previewCanvas}
        paperFormat={paperFormat === '58mm' ? '58mm' : '80mm'}
        title={lang === 'ar' ? `فاتورة-${activeSaleReceipt?.invoice_number || ''}` : `Facture-${activeSaleReceipt?.invoice_number || ''}`}
        lang={lang}
      />

      {/* Edit Sale Modal */}
      {isEditingSale && activeSaleReceipt && (
        <EditSaleModal
          sale={activeSaleReceipt}
          onClose={() => setIsEditingSale(false)}
          onSuccess={(updated) => {
            if (updated) {
              setActiveSaleReceipt(updated);
            }
            setIsEditingSale(false);
          }}
        />
      )}
    </div>
  );
};
