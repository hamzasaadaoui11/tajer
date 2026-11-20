import React from 'react';

interface IllustrationProps {
  isAr: boolean;
}

export const FlatPrinterIllustration: React.FC<IllustrationProps> = ({ isAr }) => (
  <svg
    direction="ltr"
    viewBox="0 0 360 240"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full select-none"
    role="img"
    aria-label={isAr ? 'رسم مسطح لطابعة حرارية بلوتوث' : 'Illustration imprimante thermique Bluetooth'}
  >
    {/* Soft structural grid backdrop */}
    <rect width="360" height="240" fill="#F8FAFC" />
    <path d="M0 60H360M0 120H360M0 180H360M90 0V240M180 0V240M270 0V240" stroke="#E2E8F0" strokeWidth="1" strokeDasharray="3 3" opacity="0.7" />

    {/* Crisp Wireless Bluetooth Signal Arcs */}
    <path d="M126 112C134 102 134 88 126 78" stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" opacity="0.45" />
    <path d="M138 120C150 105 150 85 138 70" stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
    <path d="M150 128C166 108 166 82 150 62" stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" />

    {/* Minimalist Smartphone Card (Left) */}
    <rect x="44" y="54" width="74" height="134" rx="14" fill="#0F172A" />
    <rect x="49" y="61" width="64" height="120" rx="10" fill="#FFFFFF" />
    <rect x="71" y="65" width="20" height="3" rx="1.5" fill="#CBD5E1" />
    <rect x="56" y="76" width="50" height="22" rx="6" fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
    <circle cx="81" cy="120" r="14" fill="#0D9488" />
    <path d="M75 120L79.5 124.5L88 115.5" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="58" y="144" width="46" height="6" rx="3" fill="#E2E8F0" />
    <rect x="64" y="155" width="34" height="5" rx="2.5" fill="#CBD5E1" />
    <rect x="56" y="167" width="50" height="9" rx="4.5" fill="#0D9488" opacity="0.16" />

    {/* Compact 58/80mm Thermal Printer Body (Right) */}
    <rect x="176" y="96" width="142" height="98" rx="16" fill="#0F172A" />
    <rect x="184" y="104" width="126" height="44" rx="10" fill="#1E293B" />
    {/* Printer paper slot */}
    <rect x="196" y="92" width="102" height="12" rx="4" fill="#0D9488" />
    <circle cx="298" cy="166" r="6" fill="#10B981" />
    <rect x="194" y="162" width="48" height="8" rx="4" fill="#334155" />

    {/* Unrolling Crisp Paper Receipt */}
    <path
      d="M204 28H290V100H204V28Z"
      fill="#FFFFFF"
      stroke="#CBD5E1"
      strokeWidth="1.5"
    />
    {/* Receipt Header & Lines */}
    <rect x="224" y="37" width="46" height="6" rx="3" fill="#0F172A" />
    <line x1="214" y1="50" x2="280" y2="50" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 2" />
    <rect x="214" y="57" width="34" height="4.5" rx="2" fill="#64748B" />
    <rect x="258" y="57" width="22" height="4.5" rx="2" fill="#0D9488" />
    <rect x="214" y="66" width="38" height="4.5" rx="2" fill="#64748B" />
    <rect x="258" y="66" width="22" height="4.5" rx="2" fill="#0D9488" />
    <line x1="214" y1="76" x2="280" y2="76" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 2" />
    <rect x="214" y="83" width="24" height="6" rx="2.5" fill="#0F172A" />
    <rect x="250" y="83" width="30" height="6" rx="2.5" fill="#10B981" />

    {/* Size Pill Labels */}
    <rect x="176" y="206" width="66" height="20" rx="6" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="209" y="220" textAnchor="middle" fill="#0F172A" fontSize="10" fontWeight="700" fontFamily="monospace">58mm</text>
    <rect x="252" y="206" width="66" height="20" rx="6" fill="#0D9488" />
    <text x="285" y="220" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700" fontFamily="monospace">80mm</text>
  </svg>
);

export const FlatCreditIllustration: React.FC<IllustrationProps> = ({ isAr }) => (
  <svg
    direction="ltr"
    viewBox="0 0 360 200"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full select-none"
    role="img"
    aria-label={isAr ? 'رسم مسطح لدفتر الديون الرقمي' : 'Illustration carnet de crédit digital'}
  >
    <rect width="360" height="200" fill="#F8FAFC" />
    {/* Subtle Old Paper Ledger (Back Left) */}
    <rect x="34" y="34" width="112" height="134" rx="10" fill="#FEF3C7" stroke="#FDE68A" strokeWidth="1.5" transform="rotate(-5 34 34)" />
    <line x1="52" y1="62" x2="124" y2="56" stroke="#D97706" strokeWidth="2" strokeLinecap="round" opacity="0.45" />
    <line x1="54" y1="82" x2="118" y2="77" stroke="#D97706" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
    <line x1="56" y1="102" x2="128" y2="96" stroke="#D97706" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
    <line x1="58" y1="122" x2="112" y2="118" stroke="#D97706" strokeWidth="2" strokeLinecap="round" opacity="0.35" />

    {/* Modern Digital Client Account Cards (Foreground Right) */}
    <rect x="132" y="24" width="194" height="48" rx="12" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
    <circle cx="156" cy="48" r="12" fill="#0D9488" opacity="0.14" />
    <circle cx="156" cy="48" r="5" fill="#0D9488" />
    <rect x="176" y="39" width="70" height="6" rx="3" fill="#0F172A" />
    <rect x="176" y="51" width="44" height="4.5" rx="2.25" fill="#94A3B8" />
    <rect x="262" y="38" width="52" height="20" rx="6" fill="#ECFDF5" />
    <text x="288" y="51.5" textAnchor="middle" fill="#047857" fontSize="9.5" fontWeight="800" fontFamily="monospace">0.00 DH</text>

    <rect x="122" y="80" width="208" height="52" rx="12" fill="#FFFFFF" stroke="#0D9488" strokeWidth="1.5" />
    <circle cx="148" cy="106" r="13" fill="#F59E0B" opacity="0.18" />
    <circle cx="148" cy="106" r="5.5" fill="#D97706" />
    <rect x="170" y="96" width="80" height="6.5" rx="3" fill="#0F172A" />
    <rect x="170" y="109" width="50" height="4.5" rx="2.25" fill="#94A3B8" />
    <rect x="260" y="95" width="58" height="22" rx="6" fill="#FEF3C7" />
    <text x="289" y="109.5" textAnchor="middle" fill="#B45309" fontSize="10" fontWeight="800" fontFamily="monospace">420 DH</text>

    <rect x="136" y="140" width="190" height="44" rx="12" fill="#0F172A" />
    <rect x="152" y="154" width="66" height="5.5" rx="2.75" fill="#FFFFFF" opacity="0.9" />
    <rect x="152" y="165" width="42" height="4" rx="2" fill="#94A3B8" />
    <rect x="242" y="151" width="72" height="22" rx="6" fill="#10B981" />
    <text x="278" y="165.5" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight={isAr ? '700' : '800'} fontFamily={isAr ? 'Cairo, sans-serif' : undefined}>
      {isAr ? 'كشف واتساب' : 'WhatsApp ✓'}
    </text>
  </svg>
);

export const FlatStockProfitIllustration: React.FC<IllustrationProps> = ({ isAr }) => (
  <svg
    direction="ltr"
    viewBox="0 0 360 200"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full select-none"
    role="img"
    aria-label={isAr ? 'رسم مسطح للمخزون وتحليل الأرباح' : 'Illustration stock et marge nette'}
  >
    <rect width="360" height="200" fill="#F8FAFC" />

    {/* Stacked Inventory Parcels with Clean Barcode Tags */}
    <rect x="30" y="98" width="92" height="72" rx="10" fill="#0F172A" />
    <rect x="44" y="138" width="40" height="18" rx="4" fill="#FFFFFF" />
    <path d="M50 142V152M54 142V152M59 142V152M62 142V152M67 142V152M73 142V152M77 142V152" stroke="#0F172A" strokeWidth="1.5" />

    <rect x="44" y="42" width="70" height="50" rx="10" fill="#0D9488" />
    <rect x="70" y="42" width="18" height="16" fill="#14B8A6" />
    <rect x="54" y="68" width="32" height="14" rx="3" fill="#FFFFFF" opacity="0.95" />
    <path d="M58 71V79M62 71V79M67 71V79M72 71V79M78 71V79" stroke="#0F172A" strokeWidth="1.4" />

    {/* Profit Growth Bar Chart Card (Right) */}
    <rect x="142" y="24" width="188" height="152" rx="14" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
    <text x="158" y="46" fill="#0F172A" fontSize="11" fontWeight={isAr ? '700' : '800'} fontFamily={isAr ? 'Cairo, sans-serif' : undefined}>
      {isAr ? 'صافي الأرباح بالدرهم' : 'Marge nette (DH)'}
    </text>
    <rect x="260" y="34" width="56" height="18" rx="6" fill="#ECFDF5" />
    <text x="288" y="46.5" textAnchor="middle" fill="#047857" fontSize="9.5" fontWeight="800" fontFamily="monospace">+24.7%</text>

    {/* Chart Baseline & Bars */}
    <line x1="158" y1="148" x2="314" y2="148" stroke="#E2E8F0" strokeWidth="1.5" />
    <rect x="164" y="114" width="20" height="34" rx="5" fill="#CBD5E1" />
    <rect x="192" y="98" width="20" height="50" rx="5" fill="#99F6E4" />
    <rect x="220" y="88" width="20" height="60" rx="5" fill="#2DD4BF" />
    <rect x="248" y="70" width="20" height="78" rx="5" fill="#0D9488" />
    <rect x="276" y="56" width="24" height="92" rx="6" fill="#10B981" />

    {/* Trend Stroke */}
    <path d="M174 106L202 90L230 80L258 63L288 49" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="288" cy="49" r="3.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />

    <text x="158" y="164" fill="#64748B" fontSize="9" fontWeight="600" fontFamily={isAr ? 'Cairo, sans-serif' : 'monospace'}>
      {isAr ? 'تقييم المخزون وتقرير الصندوق' : 'Capital stock + Clôture Z'}
    </text>
  </svg>
);

export const FlatDevicesSyncIllustration: React.FC<IllustrationProps> = ({ isAr }) => (
  <svg
    direction="ltr"
    viewBox="0 0 420 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full select-none"
    role="img"
    aria-label={isAr ? 'مزامنة سحابية بين الحاسوب والهاتف' : 'Synchronisation PC et Mobile'}
  >
    {/* Desktop Screen Node */}
    <rect x="16" y="18" width="114" height="74" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
    <rect x="22" y="24" width="26" height="62" rx="5" fill="#F1F5F9" />
    <rect x="54" y="24" width="70" height="24" rx="5" fill="#F0FDFA" stroke="#99F6E4" />
    <rect x="54" y="54" width="32" height="32" rx="5" fill="#F8FAFC" stroke="#E2E8F0" />
    <rect x="92" y="54" width="32" height="32" rx="5" fill="#0D9488" />
    <rect x="52" y="96" width="42" height="6" rx="3" fill="#CBD5E1" />

    {/* Connecting Sync Track */}
    <line x1="140" y1="55" x2="280" y2="55" stroke="#CBD5E1" strokeWidth="2" strokeDasharray="5 5" />
    <rect x="174" y="35" width="72" height="40" rx="12" fill="#0F172A" />
    <text x="210" y="53" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontWeight="800" fontFamily="monospace">SYNC</text>
    <text x="210" y="66" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">
      {isAr ? 'فوري' : 'Temps réel'}
    </text>

    {/* Mobile Screen Node */}
    <rect x="304" y="14" width="54" height="92" rx="12" fill="#0F172A" />
    <rect x="309" y="20" width="44" height="80" rx="8" fill="#FFFFFF" />
    <rect x="315" y="27" width="32" height="16" rx="4" fill="#0D9488" />
    <rect x="315" y="48" width="32" height="18" rx="4" fill="#F1F5F9" />
    <rect x="315" y="72" width="32" height="20" rx="4" fill="#ECFDF5" />

    {/* Offline Resilience Node */}
    <rect x="368" y="35" width="38" height="40" rx="10" fill="#ECFDF5" stroke="#A7F3D0" strokeWidth="1.5" />
    <path d="M380 55L385 60L395 49" stroke="#047857" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
