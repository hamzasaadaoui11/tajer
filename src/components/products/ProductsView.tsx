import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Package, 
  Plus, 
  Search, 
  Barcode, 
  Edit2, 
  Trash2, 
  Sparkles, 
  X, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowUpDown,
  SlidersHorizontal,
  History,
  RotateCcw,
  LayoutGrid,
  List,
  Camera,
  ChevronLeft,
  ChevronRight,
  Wallet,
  TrendingUp,
  Eye,
  EyeOff,
  Coins,
  Ruler,
  Bluetooth
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../services/db';
import { Product, ProductSize, StockAdjustment } from '../../types';
import { generateRandomBarcode } from '../../services/barcode';
import {
  handleBarcodeInputKeyDown,
  normalizeBarcodeText,
  resolveHardwareBarcodeKey,
} from '../../services/bluetoothScanner';
import { formatMAD, formatUnit } from '../../i18n/locales';
import { generateSeedData } from '../../services/seed';
import { syncEngine } from '../../services/sync';
import { getSupabase } from '../../services/supabase';
import { ProductImageModal } from '../common/ProductImageModal';
import { ProductImage } from '../common/ProductImage';
import { imageService } from '../../services/imageService';
import {
  CLOTHING_SIZE_PRESETS,
  SHOE_SIZE_PRESETS,
  encodeSizesToDescription,
  normalizeSizes,
  sumSizesStock,
} from '../../utils/productSizes';

const formatCategoryName = (catName: string, lang: string) => {
  if (lang === 'ar' || !catName) return catName;
  const map: Record<string, string> = {
    'حليب ومشتقاته': 'Lait & Produits laitiers',
    'مشروبات ومياه': 'Boissons & Eaux',
    'بقالة ومواد غذائية': 'Épicerie & Alimentation',
    'منظفات وعناية': 'Entretien & Hygiène',
    'بسكويت وحلويات': 'Biscuits & Confiseries',
    'معلبات وتوابل': 'Conserves & Épices',
  };
  return map[catName] || catName;
};

export const ProductsView: React.FC = () => {
  const { business, branch, user, formatCurrency, refreshData, dataVersion, lang, openBarcodeScanner } = useApp();

  const [search, setSearch] = useState('');
  const searchBurstRef = useRef<{ buffer: string; lastTime: number; maxGap: number }>({
    buffer: '',
    lastTime: 0,
    maxGap: 0,
  });
  const [selectedCat, setSelectedCat] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [viewMode, setViewMode] = useState<'auto' | 'cards' | 'table'>('auto');

  // Product Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [currentStock, setCurrentStock] = useState('0');
  const [minStock, setMinStock] = useState('5');
  const [imageUrl, setImageUrl] = useState('');
  const [taxRate, setTaxRate] = useState('20');
  const [originalSize, setOriginalSize] = useState('');
  const [compressedSize, setCompressedSize] = useState('');

  // Sizes (Tailles) State
  const [hasSizes, setHasSizes] = useState(false);
  const [productSizes, setProductSizes] = useState<ProductSize[]>([]);
  const [sizePresetGroup, setSizePresetGroup] = useState<'clothing' | 'shoes'>('clothing');
  const [customSizeInput, setCustomSizeInput] = useState('');

  // Inline Quick Add Category State
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');

  // Physical Inventory Adjustment Modal
  const [adjustModalProduct, setAdjustModalProduct] = useState<Product | null>(null);
  const [countedQty, setCountedQty] = useState('');
  const [adjustSizes, setAdjustSizes] = useState<ProductSize[]>([]);
  const [adjustReason, setAdjustReason] = useState(lang === 'ar' ? 'جرد دوري بالمحل' : 'Inventaire périodique');

  // Product Delete Confirmation Modal
  const [deleteConfirmProduct, setDeleteConfirmProduct] = useState<Product | null>(null);

  // Product Image Zoom Modal State
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [isPullingCloud, setIsPullingCloud] = useState(false);

  const products = useMemo(() => {
    const list = db.getProducts(business.id, branch.id);
    return [...list].sort((a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime());
  }, [business.id, branch.id, dataVersion]);
  const categories = useMemo(() => db.getCategories(business.id), [business.id, dataVersion]);

  // Immediate IndexedDB cache warming so all product photos display in 0ms without waiting for network
  useEffect(() => {
    db.loadFromIndexedDB().then(() => {
      refreshData();
    });
    const currentProds = db.getProducts(business.id);
    if (currentProds.length === 0) {
      syncEngine.pullProductsDirectly(business.id).then(res => {
        if (res.count > 0) {
          refreshData();
        }
      });
    }
  }, [refreshData, business.id]);



  // Filtered List
  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase();
    const normalizedBarcodeQ = normalizeBarcodeText(search, { mapArabicLetters: false }).toLowerCase();
    return products.filter(p => {
      const matchSearch =
        !search ||
        p.name.toLowerCase().includes(q) ||
        p.barcode.includes(search) ||
        (normalizedBarcodeQ && p.barcode.toLowerCase().includes(normalizedBarcodeQ));
      const matchCat = selectedCat === 'all' || p.category_id === selectedCat;
      const matchStock = 
        stockFilter === 'all' ||
        (stockFilter === 'low' && p.current_stock <= p.min_stock && p.current_stock > 0) ||
        (stockFilter === 'out' && p.current_stock <= 0);
      return matchSearch && matchCat && matchStock;
    });
  }, [products, search, selectedCat, stockFilter]);

  // Privacy Toggle: Mask/Unmask Stock Valuation
  const [showValuation, setShowValuation] = useState(true);

  const toggleValuation = () => {
    setShowValuation(prev => !prev);
  };

  // Stock Valuation Metrics (Overall Store & Invested Capital)
  const stockValuation = useMemo(() => {
    let totalPurchaseValue = 0;
    let totalStockSaleValue = 0;
    let totalUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    for (const p of products) {
      const qty = Math.max(0, p.current_stock || 0);
      const buyPrice = Number(p.purchase_price) || 0;
      const sellPrice = Number(p.sale_price) || 0;

      totalPurchaseValue += qty * buyPrice;
      totalStockSaleValue += qty * sellPrice;
      totalUnits += qty;

      if (qty <= 0) {
        outOfStockCount++;
      } else if (qty <= (p.min_stock || 5)) {
        lowStockCount++;
      }
    }

    const expectedProfit = totalStockSaleValue - totalPurchaseValue;
    const profitMargin = totalStockSaleValue > 0 ? (expectedProfit / totalStockSaleValue) * 100 : 0;

    return {
      totalPurchaseValue,
      totalStockSaleValue,
      expectedProfit,
      profitMargin,
      totalUnits,
      lowStockCount,
      outOfStockCount,
    };
  }, [products]);

  // Filtered Stock Valuation Metrics
  const filteredStockValuation = useMemo(() => {
    let filteredPurchaseValue = 0;
    let filteredSaleValue = 0;
    let filteredUnits = 0;

    for (const p of filteredProducts) {
      const qty = Math.max(0, p.current_stock || 0);
      const buyPrice = Number(p.purchase_price) || 0;
      const sellPrice = Number(p.sale_price) || 0;

      filteredPurchaseValue += qty * buyPrice;
      filteredSaleValue += qty * sellPrice;
      filteredUnits += qty;
    }

    return {
      filteredPurchaseValue,
      filteredSaleValue,
      filteredUnits,
      isFiltered: selectedCat !== 'all' || stockFilter !== 'all' || search.trim().length > 0,
    };
  }, [filteredProducts, selectedCat, stockFilter, search]);

  // Pagination State (10 products per page)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Reset page to 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedCat, stockFilter]);

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage) || 1;

  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  useEffect(() => {
    imageService.loadImagesForProducts(paginatedProducts);
  }, [paginatedProducts]);

  // Open modal for new product
  const handleOpenNew = () => {
    setEditingProduct(null);
    setName('');
    setBarcode(generateRandomBarcode());
    setCategoryId(categories[0]?.id || '');
    setUnit('قطعة');
    setPurchasePrice('0');
    setSalePrice('0');
    setCurrentStock('10');
    setMinStock('5');
    setImageUrl('');
    setTaxRate((business.defaultTaxRate ?? 20).toString());
    setOriginalSize('');
    setCompressedSize('');
    setHasSizes(false);
    setProductSizes([]);
    setCustomSizeInput('');
    setIsModalOpen(true);
  };

  // Open modal for editing
  const handleOpenEdit = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    setBarcode(p.barcode);
    setCategoryId(p.category_id || '');
    setUnit(p.unit);
    setPurchasePrice(p.purchase_price.toString());
    setSalePrice(p.sale_price.toString());
    setCurrentStock(p.current_stock.toString());
    setMinStock(p.min_stock.toString());
    const currentImg = imageService.getImage(p.id, p.image_url);
    setImageUrl(currentImg);
    setTaxRate((p.tax_rate ?? business.defaultTaxRate ?? 20).toString());

    if (Array.isArray(p.sizes) && p.sizes.length > 0) {
      setHasSizes(true);
      setProductSizes(p.sizes.map(s => ({ ...s })));
    } else {
      setHasSizes(false);
      setProductSizes([]);
    }
    setCustomSizeInput('');
    
    if (currentImg && currentImg.startsWith('data:image')) {
      try {
        const parts = currentImg.split(',');
        if (parts[1]) {
          const base64Length = parts[1].length;
          const compSizeKB = ((base64Length * 3) / 4 / 1024).toFixed(0);
          setCompressedSize(compSizeKB + ' KB');
        } else {
          setCompressedSize('');
        }
      } catch {
        setCompressedSize('');
      }
      setOriginalSize('غير متوفر');
    } else {
      setCompressedSize('');
      setOriginalSize('');
    }
    
    setIsModalOpen(true);
  };

  const handleAddSizeEntry = (rawLabel: string) => {
    const label = rawLabel.trim();
    if (!label) return;
    setProductSizes(prev => {
      if (prev.some(s => s.size.trim().toUpperCase() === label.toUpperCase())) {
        return prev;
      }
      return [...prev, { size: label, stock: 0 }];
    });
    setCustomSizeInput('');
  };

  const handleToggleSizePreset = (preset: string) => {
    setProductSizes(prev => {
      const exists = prev.some(s => s.size.trim().toUpperCase() === preset.toUpperCase());
      if (exists) {
        return prev.filter(s => s.size.trim().toUpperCase() !== preset.toUpperCase());
      }
      return [...prev, { size: preset, stock: 0 }];
    });
  };

  const handleSizeStockChange = (idx: number, rawVal: string) => {
    const parsed = parseFloat(rawVal.replace(',', '.'));
    const cleanVal = isNaN(parsed) ? 0 : Math.max(0, Math.round(parsed * 1000) / 1000);
    setProductSizes(prev => prev.map((s, i) => (i === idx ? { ...s, stock: cleanVal } : s)));
  };

  const handleRemoveSizeEntry = (idx: number) => {
    setProductSizes(prev => prev.filter((_, i) => i !== idx));
  };

  // Image Upload and Canvas-based compressor
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Show original file size
      const origSize = file.size >= 1024 * 1024
        ? (file.size / (1024 * 1024)).toFixed(2) + ' MB'
        : (file.size / 1024).toFixed(0) + ' KB';
      setOriginalSize(origSize);

      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 200;
          const MAX_HEIGHT = 200;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }
          canvas.width = Math.round(width);
          canvas.height = Math.round(height);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.48);
            setImageUrl(dataUrl);

            // Compute compressed size
            try {
              const base64Str = dataUrl.split(',')[1];
              if (base64Str) {
                const base64Length = base64Str.length;
                const compSize = ((base64Length * 3) / 4 / 1024).toFixed(0) + ' KB';
                setCompressedSize(compSize);
              }
            } catch {
              setCompressedSize('حجم منخفض جداً');
            }
          }
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    }
  };

  // Margin calculation helper
  const pCost = parseFloat(purchasePrice) || 0;
  const pSale = parseFloat(salePrice) || 0;
  const profitMargin = pSale - pCost;
  const marginPercent = pCost > 0 ? ((profitMargin / pCost) * 100).toFixed(1) : '100';

  // Save inline category creation
  const handleSaveQuickCategory = () => {
    if (!quickCatName.trim()) return;

    const trimmedName = quickCatName.trim();

    // Check if category name already exists
    const exists = categories.some(c => c.name.toLowerCase() === trimmedName.toLowerCase());
    if (exists) {
      alert(lang === 'ar' ? 'هذه الفئة موجودة بالفعل!' : 'Cette catégorie existe déjà !');
      const existingCat = categories.find(c => c.name.toLowerCase() === trimmedName.toLowerCase());
      if (existingCat) {
        setCategoryId(existingCat.id);
      }
      setShowQuickAdd(false);
      setQuickCatName('');
      return;
    }

    // Default colors to pick randomly
    const colors = ['#0284c7', '#ea580c', '#d97706', '#8b5cf6', '#10b981', '#f43f5e', '#ec4899'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    const newCategory = {
      id: 'cat-' + Math.random().toString(36).substring(2, 9),
      business_id: business.id,
      name: trimmedName,
      icon: 'tag',
      color: randomColor,
      created_at: new Date().toISOString(),
    };

    db.saveCategory(newCategory);
    setCategoryId(newCategory.id);
    refreshData();
    syncEngine.saveCategoryEverywhere(newCategory).catch(() => {});
    setShowQuickAdd(false);
    setQuickCatName('');
    alert(lang === 'ar' ? 'تمت إضافة الفئة وتعيينها للمنتج بنجاح!' : 'Catégorie ajoutée et sélectionnée avec succès !');
  };

  // Save product
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      alert(lang === 'ar' ? 'يرجى كتابة اسم المنتج' : 'Veuillez saisir le nom du produit');
      return;
    }

    const normalizedSizes = hasSizes ? normalizeSizes(productSizes) : undefined;
    if (hasSizes && (!normalizedSizes || normalizedSizes.length === 0)) {
      alert(lang === 'ar' ? 'يرجى إضافة مقاس واحد على الأقل أو إيقاف خيار المقاسات' : 'Veuillez ajouter au moins une taille ou désactiver l\'option tailles');
      return;
    }

    const totalStockFromSizes = normalizedSizes ? sumSizesStock(normalizedSizes) : (parseFloat(currentStock) || 0);

    const prodData: Product = {
      id: editingProduct ? editingProduct.id : 'prod-' + Date.now(),
      business_id: business.id,
      branch_id: branch.id,
      name: name.trim(),
      sku: editingProduct ? editingProduct.sku : 'SKU-' + Date.now().toString().slice(-6),
      barcode: barcode.trim() || generateRandomBarcode(),
      category_id: categoryId || (categories[0]?.id || 'cat-general'),
      unit,
      purchase_price: pCost,
      sale_price: pSale,
      current_stock: totalStockFromSizes,
      min_stock: parseFloat(minStock) || 5,
      sizes: normalizedSizes,
      description: encodeSizesToDescription(editingProduct?.description, normalizedSizes) || undefined,
      tax_rate: business.taxEnabled ? (parseFloat(taxRate) || 0) : 0,
      image_url: imageUrl || '',
      is_active: true,
      created_at: editingProduct ? editingProduct.created_at : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setIsModalOpen(false);
    
    // Save locally and refresh UI instantly (0ms delay)
    if (imageUrl) {
      imageService.setImage(prodData.id, imageUrl);
    } else if (editingProduct) {
      imageService.setImage(prodData.id, '');
    }
    db.saveProduct(prodData, user.name);
    refreshData();

    // Sync to Supabase in the background
    syncEngine.saveProductEverywhere(prodData, user.name).catch(() => {});
  };

  // Delete product
  const handleDeleteProduct = (p: Product) => {
    setDeleteConfirmProduct(p);
  };

  // Apply Physical Count
  const handleApplyAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalProduct) return;
    const hasCountedSizes = adjustSizes.length > 0;
    const qty = hasCountedSizes ? sumSizesStock(adjustSizes) : parseFloat(countedQty);
    if (isNaN(qty)) return;

    const adj: StockAdjustment = {
      id: 'adj-' + Date.now(),
      business_id: business.id,
      branch_id: branch.id,
      product_id: adjustModalProduct.id,
      system_qty: adjustModalProduct.current_stock,
      counted_qty: qty,
      difference: qty - adjustModalProduct.current_stock,
      sizes_counted: hasCountedSizes ? adjustSizes : undefined,
      reason: adjustReason,
      user_name: user.name,
      created_at: new Date().toISOString(),
    };

    db.applyPhysicalInventory(adj);
    setAdjustModalProduct(null);
    setCountedQty('');
    setAdjustSizes([]);
    refreshData();
    syncEngine.syncAll().then(refreshData).catch(() => {});
  };

  const handleSeedDemoData = () => {
    const seed = generateSeedData(business.id, branch.id);
    db.set('categories', seed.categories);
    db.set('suppliers', seed.suppliers);
    db.set('customers', seed.customers);
    db.set('products', seed.products);
    seed.products.forEach(p => db.addPendingCreate('products', p.id));
    refreshData();
    syncEngine.syncAll().then(refreshData).catch(() => {});
  };

  return (
    <div className={`max-w-7xl mx-auto p-3 sm:p-6 pb-24 ${lang === 'ar' ? 'text-right' : 'text-left'} space-y-4`}>
      
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <div>
          <h2 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-5 h-5 text-teal-600" />
            <span>{lang === 'ar' ? 'إدارة السلع والمخزون' : 'Gestion des produits et du stock'}</span>
          </h2>
          <span className="text-xs text-slate-500">
            {lang === 'ar' ? `إجمالي السلع المسجلة: ${products.length} سلعة` : `Total des produits enregistrés : ${products.length} articles`}
          </span>
        </div>

        <button
          onClick={handleOpenNew}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-sm shadow-teal-600/20 active:scale-95 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'ar' ? 'إضافة سلعة جديدة' : 'Nouveau produit'}</span>
        </button>
      </div>

      {/* Stock Financial Valuation Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Stock Value at Purchase Price (Capital Investi) */}
        <div className="bg-emerald-50/40 dark:bg-emerald-950/20 rounded-2xl p-4 sm:p-5 border border-emerald-500/35 dark:border-emerald-500/30 shadow-xs relative overflow-hidden group">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 text-xs mb-2">
            <span className="font-black flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
              <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{lang === 'ar' ? 'قيمة المخزون (سعر الشراء)' : "Valeur Stock (Prix d'achat)"}</span>
            </span>
            <button
              type="button"
              onClick={toggleValuation}
              className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              title={showValuation ? (lang === 'ar' ? 'إخفاء الأرقام' : 'Masquer') : (lang === 'ar' ? 'إظهار الأرقام' : 'Afficher')}
            >
              {showValuation ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight tabular-nums">
            {showValuation ? formatCurrency(stockValuation.totalPurchaseValue) : '••••••••'}
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-1">
            <span>{lang === 'ar' ? 'رأس المال المستثمر في السلع' : 'Capital investi en marchandises'}</span>
            {filteredStockValuation.isFiltered && showValuation && (
              <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 rounded tabular-nums">
                {lang === 'ar' ? `المعروض: ${formatCurrency(filteredStockValuation.filteredPurchaseValue)}` : `Filtré: ${formatCurrency(filteredStockValuation.filteredPurchaseValue)}`}
              </span>
            )}
          </div>
        </div>

        {/* 2. Stock Value at Sale Price */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span className="font-bold flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{lang === 'ar' ? 'قيمة المخزون (سعر البيع)' : 'Valeur Stock (Prix de vente)'}</span>
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">
            {showValuation ? formatCurrency(stockValuation.totalStockSaleValue) : '••••••••'}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-1">
            <span>{lang === 'ar' ? 'القيمة المتوقعة عند البيع' : 'Valeur marchande globale'}</span>
            {filteredStockValuation.isFiltered && showValuation && (
              <span className="text-[10px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 rounded tabular-nums">
                {lang === 'ar' ? `المعروض: ${formatCurrency(filteredStockValuation.filteredSaleValue)}` : `Filtré: ${formatCurrency(filteredStockValuation.filteredSaleValue)}`}
              </span>
            )}
          </div>
        </div>

        {/* 3. Expected Profit Margin */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span className="font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{lang === 'ar' ? 'الأرباح المتوقعة من المخزون' : 'Marge bénéficiaire attendue'}</span>
            </span>
            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 tabular-nums">
              +{stockValuation.profitMargin.toFixed(1)}%
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-teal-600 dark:text-teal-400 tracking-tight tabular-nums">
            {showValuation ? formatCurrency(stockValuation.expectedProfit) : '••••••••'}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            {lang === 'ar' ? 'الفارق بين البيع والشراء' : 'Bénéfice brut potentiel du stock'}
          </div>
        </div>

        {/* 4. Total Stock Units and Status */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2">
            <span className="font-bold flex items-center gap-1.5">
              <Package className="w-4 h-4 text-teal-600 shrink-0" />
              <span>{lang === 'ar' ? 'حجم المخزون الفعلي' : 'Unités en stock'}</span>
            </span>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
              {products.length} {lang === 'ar' ? 'صنف' : 'articles'}
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">
            {stockValuation.totalUnits.toLocaleString()} <span className="text-xs font-bold text-slate-400">{lang === 'ar' ? 'قطعة' : 'unités'}</span>
          </div>
          <div className="mt-2 text-[11px] flex items-center gap-2">
            {stockValuation.lowStockCount > 0 ? (
              <span className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                <span>{stockValuation.lowStockCount} {lang === 'ar' ? 'منخفض' : 'faible'}</span>
              </span>
            ) : null}
            {stockValuation.outOfStockCount > 0 ? (
              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                • {stockValuation.outOfStockCount} {lang === 'ar' ? 'نفد' : 'épuisé'}
              </span>
            ) : null}
            {stockValuation.lowStockCount === 0 && stockValuation.outOfStockCount === 0 ? (
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{lang === 'ar' ? 'المخزون مكتمل وممتاز' : 'Stock optimal'}</span>
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-wrap gap-2.5 items-center">
        
        {/* Search */}
        <div className="relative w-full sm:flex-1 sm:min-w-48">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => {
              const now = Date.now();
              const burst = searchBurstRef.current;

              if (e.key === 'Enter') {
                if (burst.buffer.length >= 4 && burst.maxGap <= 90 && now - burst.lastTime <= 180) {
                  e.preventDefault();
                  const decoded = normalizeBarcodeText(burst.buffer, { mapArabicLetters: true });
                  searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };
                  setSearch(decoded);
                  return;
                }
                searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };
                if (search.trim()) {
                  const normalized = normalizeBarcodeText(search, { mapArabicLetters: false });
                  if (normalized && normalized !== search.trim()) {
                    setSearch(normalized);
                  }
                }
                return;
              }

              const resolved = resolveHardwareBarcodeKey(e);
              if (resolved) {
                const gap = burst.lastTime > 0 ? now - burst.lastTime : 0;
                if (burst.lastTime > 0 && gap > 110) {
                  searchBurstRef.current = { buffer: resolved, lastTime: now, maxGap: 0 };
                } else {
                  searchBurstRef.current = {
                    buffer: burst.buffer + resolved,
                    lastTime: now,
                    maxGap: Math.max(burst.maxGap, gap),
                  };
                }
              } else if (e.key === 'Backspace' || e.key === 'Delete') {
                searchBurstRef.current = { buffer: '', lastTime: 0, maxGap: 0 };
              }
            }}
            placeholder={lang === 'ar' ? 'بحث باسم السلعة أو الباركود' : 'Rechercher par nom ou code-barres...'}
            className="w-full ps-9 pe-9 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs outline-hidden focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="button"
            onClick={() => {
              openBarcodeScanner('custom', (scannedCode) => {
                setSearch(scannedCode);
              });
            }}
            title={lang === 'ar' ? 'مسح الباركود بالكاميرا أو دوشيت البلوتوث' : 'Scanner (Caméra ou Douchette Bluetooth)'}
            className="absolute end-2 top-2 p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-teal-600 transition cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Category Filter */}
        <select
          value={selectedCat}
          onChange={e => setSelectedCat(e.target.value)}
          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs border border-transparent outline-hidden max-w-full"
        >
          <option value="all">{lang === 'ar' ? 'جميع الفئات' : 'Toutes les catégories'}</option>
          {categories.map(c => (
            <option key={c.id} value={c.id}>{formatCategoryName(c.name, lang)}</option>
          ))}
        </select>

        {/* Stock Status Filter */}
        <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
          <button
            onClick={() => setStockFilter('all')}
            className={`px-2.5 py-1 rounded-lg font-bold transition ${
              stockFilter === 'all' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'ar' ? 'الكل' : 'Tous'}
          </button>
          <button
            onClick={() => setStockFilter('low')}
            className={`px-2.5 py-1 rounded-lg font-bold transition ${
              stockFilter === 'low' ? 'bg-white dark:bg-slate-700 text-amber-600 shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'ar' ? 'منخفض' : 'Faible'}
          </button>
          <button
            onClick={() => setStockFilter('out')}
            className={`px-2.5 py-1 rounded-lg font-bold transition ${
              stockFilter === 'out' ? 'bg-white dark:bg-slate-700 text-rose-600 shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'ar' ? 'نفد' : 'Épuisé'}
          </button>
        </div>

        {/* View Mode Switcher (Cards vs Table) */}
        <div className="hidden sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs ms-auto">
          <button
            onClick={() => setViewMode('cards')}
            className={`p-1.5 rounded-lg transition ${
              viewMode === 'cards' || (viewMode === 'auto') ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-xs' : 'text-slate-500'
            }`}
            title={lang === 'ar' ? 'عرض البطاقات' : 'Vue Cartes'}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode('table')}
            className={`p-1.5 rounded-lg transition ${
              viewMode === 'table' ? 'bg-white dark:bg-slate-700 text-teal-600 shadow-xs' : 'text-slate-500'
            }`}
            title={lang === 'ar' ? 'عرض الجدول' : 'Vue Tableau'}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Products Display: Mobile Cards + Desktop Table */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-8 sm:p-12 text-center">
          <div className="flex flex-col items-center justify-center max-w-sm mx-auto space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 flex items-center justify-center">
              <Package className="w-7 h-7" />
            </div>
            <div className="font-bold text-base text-slate-800 dark:text-slate-200">
              {products.length === 0 
                ? (lang === 'ar' ? 'المخزون فارغ حالياً' : 'Le stock est actuellement vide') 
                : (lang === 'ar' ? 'لم يتم العثور على سلع مطابقة للبحث' : 'Aucun produit ne correspond à la recherche')}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {products.length === 0
                ? (lang === 'ar' ? 'يمكنك البدء بإضافة أول سلعة يدوياً للمتجر الخاص بك.' : 'Vous pouvez commencer par ajouter un produit.')
                : (lang === 'ar' ? 'جرّب تغيير كلمة البحث أو تصفية الفئات.' : 'Essayez de modifier votre recherche ou de filtrer par catégorie.')}
            </p>
            {products.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  onClick={async () => {
                    setIsPullingCloud(true);
                    try {
                      const res = await syncEngine.pullProductsDirectly(business.id);
                      if (res.count > 0) {
                        refreshData();
                      }
                    } finally {
                      setIsPullingCloud(false);
                    }
                  }}
                  disabled={isPullingCloud}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-teal-700 dark:text-teal-300 font-bold text-xs flex items-center gap-1.5 active:scale-95 transition cursor-pointer"
                >
                  <RotateCcw className={`w-4 h-4 ${isPullingCloud ? 'animate-spin' : ''}`} />
                  <span>{isPullingCloud ? (lang === 'ar' ? 'جاري التحميل...' : 'Chargement...') : (lang === 'ar' ? 'استرجاع السلع من السحابة' : 'Restaurer depuis le cloud')}</span>
                </button>
                <button
                  onClick={handleOpenNew}
                  className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'إضافة سلعة يدوياً' : 'Ajouter un produit'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Optimized Product Cards (Default on mobile, no horizontal scroll) */}
          <div className={`${viewMode === 'table' ? 'hidden' : 'block md:hidden'} space-y-3`}>
            {paginatedProducts.map(p => {
              const cat = categories.find(c => c.id === p.category_id);
              const margin = p.sale_price - p.purchase_price;
              const isLow = p.current_stock <= p.min_stock;
              const isOut = p.current_stock <= 0;

              return (
                <div 
                  key={p.id} 
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-4 overflow-hidden transition space-y-3"
                >
                  {/* Top row: Image, Title, Barcode and Stock Badge */}
                  <div className="flex items-start gap-3 justify-between">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <ProductImage
                        productId={p.id}
                        productName={p.name}
                        initialImageUrl={p.image_url}
                        onClick={(e) => { e.stopPropagation(); setZoomedProduct(p); }}
                        className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-slate-100 dark:border-slate-800 cursor-pointer hover:opacity-95 hover:scale-105 transition shadow-2xs"
                        title={lang === 'ar' ? 'انقر لتكبير الصورة للزبون' : 'Agrandir l\'image'}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm text-slate-900 dark:text-white leading-snug break-words">
                          {p.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-slate-400">
                          {cat && (
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium text-[10px]">
                              {formatCategoryName(cat.name, lang)}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-400">
                            {p.barcode}
                          </span>
                        </div>
                        {p.sizes && p.sizes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {p.sizes.map(sz => (
                              <span
                                key={sz.size}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border tabular-nums ${
                                  sz.stock <= 0
                                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                    : sz.stock <= 3
                                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                                    : 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                                }`}
                              >
                                <span>{sz.size}:</span>
                                <span>{sz.stock}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Stock status badge */}
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold shrink-0 self-start ${
                      isOut
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        : isLow
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    }`}>
                      {p.current_stock} {formatUnit(p.unit, lang)}
                    </span>
                  </div>

                  {/* Middle row: Financial Metrics in a dedicated neat box */}
                  <div className="bg-slate-50/80 dark:bg-slate-800/50 rounded-2xl p-2.5 grid grid-cols-3 gap-1 text-center text-xs border border-slate-100 dark:border-slate-800/80">
                    <div className="px-1">
                      <div className="text-[10px] text-slate-400 font-medium truncate">{lang === 'ar' ? 'سعر الشراء' : "Prix d'achat"}</div>
                      <div className="font-semibold text-slate-700 dark:text-slate-200 mt-0.5 text-xs truncate">
                        {formatCurrency(p.purchase_price)}
                      </div>
                    </div>
                    <div className="px-1 border-x border-slate-200/60 dark:border-slate-700/60">
                      <div className="text-[10px] text-slate-400 font-medium truncate">{lang === 'ar' ? 'سعر البيع' : 'Prix de vente'}</div>
                      <div className="font-bold text-teal-600 dark:text-teal-400 mt-0.5 text-xs truncate">
                        {formatCurrency(p.sale_price)}
                      </div>
                    </div>
                    <div className="px-1">
                      <div className="text-[10px] text-slate-400 font-medium truncate">{lang === 'ar' ? 'الربح المتوقع' : 'Bénéfice prévu'}</div>
                      <div className={`font-bold mt-0.5 text-xs truncate ${margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {margin > 0 ? `+${formatCurrency(margin)}` : margin < 0 ? `-${formatCurrency(Math.abs(margin))}` : formatCurrency(0)}
                      </div>
                    </div>
                  </div>

                  {/* Bottom row: Action Buttons */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <button
                      onClick={() => {
                        setAdjustModalProduct(p);
                        setCountedQty(p.current_stock.toString());
                        setAdjustSizes(p.sizes ? p.sizes.map(s => ({ ...s })) : []);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 text-teal-700 dark:text-teal-300 font-bold text-xs flex items-center gap-1.5 transition active:scale-95 cursor-pointer shadow-2xs"
                    >
                      <History className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <span>{lang === 'ar' ? 'جرد المخزون' : 'Inventaire'}</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleOpenEdit(p)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition active:scale-95 cursor-pointer"
                        title={lang === 'ar' ? 'تعديل السلعة' : 'Modifier'}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteProduct(p)}
                        className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 transition active:scale-95 cursor-pointer"
                        title={lang === 'ar' ? 'حذف' : 'Supprimer'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View (Shown on larger screens or when table view is selected) */}
          <div className={`${viewMode === 'cards' ? 'hidden' : 'hidden md:block'} bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className={`w-full ${lang === 'ar' ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-bold">
                  <tr>
                    <th className="p-3.5">{lang === 'ar' ? 'السلعة والباركود' : 'Produit & Code-barres'}</th>
                    <th className="p-3.5">{lang === 'ar' ? 'الفئة' : 'Catégorie'}</th>
                    <th className="p-3.5">{lang === 'ar' ? 'سعر الشراء' : "Prix d'achat"}</th>
                    <th className="p-3.5">{lang === 'ar' ? 'سعر البيع' : 'Prix de vente'}</th>
                    <th className="p-3.5">{lang === 'ar' ? 'الهامش الربحي' : 'Marge'}</th>
                    <th className="p-3.5">{lang === 'ar' ? 'المخزون الحالي' : 'Stock actuel'}</th>
                    <th className="p-3.5 text-center">{lang === 'ar' ? 'العمليات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedProducts.map(p => {
                    const cat = categories.find(c => c.id === p.category_id);
                    const margin = p.sale_price - p.purchase_price;
                    const isLow = p.current_stock <= p.min_stock;
                    const isOut = p.current_stock <= 0;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                        <td className="p-3.5">
                          <div className="flex items-center gap-2.5">
                            <ProductImage
                              productId={p.id}
                              productName={p.name}
                              initialImageUrl={p.image_url}
                              onClick={(e) => { e.stopPropagation(); setZoomedProduct(p); }}
                              className="w-12 h-12 rounded-xl object-cover border border-slate-100 dark:border-slate-800 cursor-pointer hover:scale-105 transition shadow-xs"
                              title={lang === 'ar' ? 'انقر لتكبير الصورة للزبون' : 'Agrandir l\'image'}
                            />
                            <div>
                              <div className="font-bold text-slate-900 dark:text-white">{p.name}</div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">{p.barcode}</div>
                              {p.sizes && p.sizes.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 mt-1">
                                  {p.sizes.map(sz => (
                                    <span
                                      key={sz.size}
                                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold border tabular-nums ${
                                        sz.stock <= 0
                                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                          : 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                                      }`}
                                    >
                                      <span>{sz.size}:</span>
                                      <span>{sz.stock}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300">
                          {cat ? formatCategoryName(cat.name, lang) : '-'}
                        </td>
                        <td className="p-3.5 font-semibold text-slate-500">
                          {formatCurrency(p.purchase_price)}
                        </td>
                        <td className="p-3.5 font-bold text-teal-600 dark:text-teal-400">
                          {formatCurrency(p.sale_price)}
                        </td>
                        <td className="p-3.5">
                          <span className={`font-semibold ${margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {margin > 0 ? `+${formatCurrency(margin)}` : margin < 0 ? `-${formatCurrency(Math.abs(margin))}` : formatCurrency(0)}
                          </span>
                        </td>
                        <td className="p-3.5">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold ${
                            isOut
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              : isLow
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          }`}>
                            {p.current_stock} {formatUnit(p.unit, lang)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {/* Physical Count Button */}
                            <button
                              onClick={() => {
                                setAdjustModalProduct(p);
                                setCountedQty(p.current_stock.toString());
                                setAdjustSizes(p.sizes ? p.sizes.map(s => ({ ...s })) : []);
                              }}
                              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-teal-600 cursor-pointer"
                              title={lang === 'ar' ? 'تسوية جرد فعلي (Inventaire physique)' : 'Inventaire physique'}
                            >
                              <History className="w-4 h-4" />
                            </button>
                            {/* Edit */}
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                              title={lang === 'ar' ? 'تعديل السلعة' : 'Modifier'}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {/* Delete */}
                            <button
                              onClick={() => handleDeleteProduct(p)}
                              className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950 text-rose-500 cursor-pointer"
                              title={lang === 'ar' ? 'حذف' : 'Supprimer'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination Navigation Bar */}
          {totalPages > 1 && (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 overflow-hidden">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium text-center sm:text-start">
                {lang === 'ar' ? (
                  <>
                    عرض <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</span> إلى{' '}
                    <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, filteredProducts.length)}</span> من أصل{' '}
                    <span className="font-bold text-teal-600 dark:text-teal-400">{filteredProducts.length}</span> سلعة
                  </>
                ) : (
                  <>
                    Affichage de <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</span> à{' '}
                    <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, filteredProducts.length)}</span> sur{' '}
                    <span className="font-bold text-teal-600 dark:text-teal-400">{filteredProducts.length}</span> produits
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <ChevronRight className={`w-4 h-4 ${lang === 'ar' ? '' : 'rotate-180'}`} />
                  <span>{lang === 'ar' ? 'السابق' : 'Précédent'}</span>
                </button>

                <div className="flex items-center gap-1 px-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter(page => {
                      if (totalPages <= 7) return true;
                      if (page === 1 || page === totalPages) return true;
                      if (Math.abs(page - currentPage) <= 1) return true;
                      return false;
                    })
                    .map((page, idx, arr) => {
                      const prev = arr[idx - 1];
                      const showEllipsis = prev && page - prev > 1;

                      return (
                        <React.Fragment key={page}>
                          {showEllipsis && (
                            <span className="px-1 text-slate-400 text-xs select-none">...</span>
                          )}
                          <button
                            onClick={() => setCurrentPage(page)}
                            className={`min-w-8 h-8 px-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                              currentPage === page
                                ? 'bg-teal-600 text-white shadow-xs'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {page}
                          </button>
                        </React.Fragment>
                      );
                    })}
                </div>

                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <span>{lang === 'ar' ? 'التالي' : 'Suivant'}</span>
                  <ChevronLeft className={`w-4 h-4 ${lang === 'ar' ? '' : 'rotate-180'}`} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Product Create / Edit Modal */}
      {isModalOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-3 overflow-y-auto animate-in fade-in duration-150"
        >
          <div className={`w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95 my-auto`}>
            
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                {editingProduct 
                  ? (lang === 'ar' ? 'تعديل بيانات السلعة' : 'Modifier les données du produit') 
                  : (lang === 'ar' ? 'إضافة سلعة جديدة للمحل' : 'Ajouter un nouveau produit')}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

             <form onSubmit={handleSaveProduct} className="space-y-3.5">
              {/* Product Image Upload */}
              <div className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-4 bg-slate-50/50 dark:bg-slate-800/20">
                {imageUrl ? (
                  <div className="flex items-center gap-4 w-full">
                    <div className="relative w-20 h-20 group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                      <img src={imageUrl} alt="Product" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => {
                          setImageUrl('');
                          setOriginalSize('');
                          setCompressedSize('');
                        }}
                        className="absolute inset-0 bg-black/65 flex items-center justify-center opacity-0 group-hover:opacity-100 transition text-white font-bold text-xs cursor-pointer"
                      >
                        {lang === 'ar' ? 'تغيير' : "Changer"}
                      </button>
                    </div>
                    
                    <div className={`flex-1 space-y-1.5 ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                      <div className="flex items-center justify-between">
                        <div className="text-emerald-600 dark:text-emerald-400 font-extrabold text-[11px] flex items-center gap-1.5 justify-start">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block shrink-0"></span>
                          <span>{lang === 'ar' ? '✓ تم ضغط وتحسين الصورة بنجاح!' : '✓ Image optimisée avec succès !'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setImageUrl('');
                            setOriginalSize('');
                            setCompressedSize('');
                          }}
                          className="text-[10px] text-rose-500 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'إلغاء الصورة' : 'Supprimer la photo'}
                        </button>
                      </div>
                      
                      <div className={`grid grid-cols-2 gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-[10px] ${lang === 'ar' ? 'text-right' : 'text-left'}`}>
                        <div>
                          <span className="text-slate-400 block">{lang === 'ar' ? 'الحجم الأصلي:' : 'Taille originale :'}</span>
                          <span className="font-bold text-slate-500 dark:text-slate-500 line-through">{originalSize || 'غير متوفر'}</span>
                        </div>
                        <div>
                          <span className="text-teal-600 dark:text-teal-400 block font-bold">{lang === 'ar' ? 'الحجم السحابي:' : 'Taille finale :'}</span>
                          <span className="font-extrabold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 rounded inline-block mt-0.5">{compressedSize || '24 KB'}</span>
                        </div>
                      </div>
                      
                      <p className="text-[9.5px] text-slate-400 leading-tight">
                        {lang === 'ar' 
                          ? '💡 توفير أكثر من 98% من مساحة التخزين! جودة فائقة وحجم اقتصادي جداً لا يؤثر على مساحتك في Supabase.'
                          : 'Gain d\'espace de 98%+. L\'image est compressée et ultra-légère.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-1.5 cursor-pointer w-full py-2 text-slate-500">
                    <Camera className="w-8 h-8 text-slate-400" />
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {lang === 'ar' ? 'تحميل صورة للمنتج (اختيارية)' : 'Photo du produit (optionnelle)'}
                    </span>
                    <span className="text-[9px] text-slate-400">
                      {lang === 'ar' ? 'اضغط لاختيار صورة أو التقاطها بالكاميرا (يمكنك حفظ السلعة بدون صورة)' : 'Cliquez pour choisir une photo ou enregistrez sans image'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'اسم السلعة أو المنتج *' : 'Nom du produit *'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: زيت لوسيور 1 لتر' : 'Ex: Huile Lesieur 1L'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              {/* Barcode + Camera Scan + Auto Generate */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كود الباركود (EAN-13)' : 'Code-barres (EAN-13)'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={barcode}
                    onChange={e => setBarcode(normalizeBarcodeText(e.target.value, { mapArabicLetters: true }))}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        return;
                      }
                      handleBarcodeInputKeyDown(e, setBarcode);
                    }}
                    placeholder="611..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      openBarcodeScanner('custom', (scannedCode) => {
                        setBarcode(scannedCode);
                      });
                    }}
                    className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition shrink-0"
                    title={lang === 'ar' ? 'مسح الباركود بالكاميرا أو دوشيت البلوتوث' : 'Scanner par caméra ou douchette Bluetooth'}
                  >
                    <Camera className="w-4 h-4" />
                    <Bluetooth className="w-3.5 h-3.5 opacity-90" />
                    <span>{lang === 'ar' ? 'كاميرا / دوشيت' : 'Scanner'}</span>
                  </button>
                </div>
              </div>

              {/* Category & Unit */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {lang === 'ar' ? 'الفئة / الصنف' : 'Catégorie'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowQuickAdd(!showQuickAdd)}
                      className="text-[10px] text-teal-600 hover:text-teal-700 font-extrabold flex items-center gap-0.5 cursor-pointer bg-transparent border-0"
                    >
                      {showQuickAdd ? (lang === 'ar' ? 'إلغاء' : 'Annuler') : `+ ${lang === 'ar' ? 'إضافة فئة' : 'Ajouter'}`}
                    </button>
                  </div>
                  <select
                    value={categoryId}
                    onChange={e => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="">{lang === 'ar' ? 'بدون فئة' : 'Sans catégorie'}</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{formatCategoryName(c.name, lang)}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'وحدة القياس' : 'Unité de mesure'}
                  </label>
                  <select
                    value={unit}
                    onChange={e => setUnit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="قطعة">{lang === 'ar' ? 'قطعة (Pièce)' : 'Pièce (قطعة)'}</option>
                    <option value="كغ">{lang === 'ar' ? 'كيلوغرام (Kg)' : 'Kilogramme (Kg)'}</option>
                    <option value="لتر">{lang === 'ar' ? 'لتر (Litre)' : 'Litre (L)'}</option>
                    <option value="علبة">{lang === 'ar' ? 'علبة (Boîte)' : 'Boîte (علبة)'}</option>
                    <option value="صندوق">{lang === 'ar' ? 'صندوق (Caisse)' : 'Caisse (صندوق)'}</option>
                    <option value="باكي">{lang === 'ar' ? 'باكي (Paquet)' : 'Paquet (باكي)'}</option>
                  </select>
                </div>
              </div>

              {/* Quick Add Category inline - Full Width right below Category & Unit */}
              {showQuickAdd && (
                <div className="bg-teal-50/50 dark:bg-teal-950/20 p-3 rounded-2xl border border-teal-150 dark:border-teal-900/40 space-y-2 animate-in slide-in-from-top-2 duration-150">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-teal-800 dark:text-teal-300">
                      {lang === 'ar' ? 'إضافة فئة جديدة سريعة للمحل :' : 'Ajouter une catégorie rapide :'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'اكتب اسم الفئة الجديدة هنا...' : 'Ex: Biscuits, Boissons...'}
                      value={quickCatName}
                      onChange={e => setQuickCatName(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:ring-1 focus:ring-teal-500 focus:outline-hidden"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={handleSaveQuickCategory}
                      className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition active:scale-95 cursor-pointer shadow-xs shrink-0"
                    >
                      {lang === 'ar' ? 'إضافة وحفظ' : 'Ajouter'}
                    </button>
                  </div>
                </div>
              )}

              {/* Prices & Margins */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? "ثمن الشراء (Prix d'achat DH)" : "Prix d'achat (DH)"}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={purchasePrice}
                    onChange={e => setPurchasePrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'ثمن البيع (Prix de vente DH) *' : 'Prix de vente (DH) *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={salePrice}
                    onChange={e => setSalePrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-teal-500 bg-white dark:bg-slate-800 text-xs font-extrabold text-teal-600"
                  />
                </div>

                <div className={`col-span-2 text-center text-xs font-bold pt-1 border-t border-slate-200 dark:border-slate-700 ${profitMargin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {lang === 'ar' ? 'هامش الربح في القطعة:' : 'Marge unitaire :'} {profitMargin > 0 ? `+${formatMAD(profitMargin, lang)}` : profitMargin < 0 ? `-${formatMAD(Math.abs(profitMargin), lang)}` : formatMAD(0, lang)} ({marginPercent}%)
                </div>
              </div>

              {/* Product Tax Rate (TVA %) if enabled */}
              {business.taxEnabled && (
                <div className={`p-3.5 bg-slate-50 dark:bg-slate-800/30 rounded-2xl border border-slate-150 dark:border-slate-800/65 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in slide-in-from-top-1 duration-200`}>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'نسبة الضريبة الخاصة بهذه السلعة (TVA %)' : 'Taux de TVA pour ce produit (%)'}
                  </label>
                  <div className="relative max-w-[150px]">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={taxRate}
                      onChange={e => setTaxRate(e.target.value)}
                      className={`w-full ps-8 pe-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold ${lang === 'ar' ? 'text-right' : 'text-left'}`}
                    />
                    <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400 select-none">%</span>
                  </div>
                </div>
              )}

              {/* Stock Quantities & Optional Sizes (Tailles) */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-teal-600 shrink-0" />
                    <div>
                      <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                        {lang === 'ar' ? 'توزيع المخزون حسب المقاس (Taille)' : 'Stock par taille (S, M, L, XL...)'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'ar' ? 'مثال: 30 قطعة في L و 20 قطعة في XL' : 'Ex: 30 pcs en L et 20 pcs en XL'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHasSizes(!hasSizes)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer shrink-0 border ${
                      hasSizes
                        ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-500'
                    }`}
                  >
                    {hasSizes
                      ? (lang === 'ar' ? '✓ مفعل' : '✓ Activé')
                      : (lang === 'ar' ? '+ تفعيل المقاسات' : '+ Activer tailles')}
                  </button>
                </div>

                {hasSizes ? (
                  <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                    {/* Preset Tabs: Clothing vs Shoes */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {lang === 'ar' ? 'اختر المقاسات السريعة:' : 'Tailles rapides :'}
                      </span>
                      <div className="inline-flex bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setSizePresetGroup('clothing')}
                          className={`px-2 py-1 rounded-md cursor-pointer transition ${
                            sizePresetGroup === 'clothing'
                              ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {lang === 'ar' ? 'ملابس (S - 3XL)' : 'Vêtements'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSizePresetGroup('shoes')}
                          className={`px-2 py-1 rounded-md cursor-pointer transition ${
                            sizePresetGroup === 'shoes'
                              ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {lang === 'ar' ? 'أحذية (36 - 45)' : 'Chaussures'}
                        </button>
                      </div>
                    </div>

                    {/* Quick Tap Size Chips */}
                    <div className="flex flex-wrap gap-1.5">
                      {(sizePresetGroup === 'clothing' ? CLOTHING_SIZE_PRESETS : SHOE_SIZE_PRESETS).map(preset => {
                        const isSelected = productSizes.some(s => s.size.trim().toUpperCase() === preset.toUpperCase());
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleToggleSizePreset(preset)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition cursor-pointer ${
                              isSelected
                                ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-500'
                            }`}
                          >
                            {isSelected ? `✓ ${preset}` : `+ ${preset}`}
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Size Input */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customSizeInput}
                        onChange={e => setCustomSizeInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSizeEntry(customSizeInput);
                          }
                        }}
                        placeholder={lang === 'ar' ? 'أو أضف مقاس خاص (مثلاً: 4 ans، Standard...)' : 'Ou taille personnalisée (ex: 4 ans, 46...)'}
                        className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddSizeEntry(customSizeInput)}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-teal-600 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        {lang === 'ar' ? 'إضافة' : 'Ajouter'}
                      </button>
                    </div>

                    {/* Added Sizes Quantity List */}
                    {productSizes.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {productSizes.map((sz, idx) => (
                          <div
                            key={`${sz.size}-${idx}`}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                          >
                            <span className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-black text-xs shrink-0 min-w-[2.5rem] text-center">
                              {sz.size}
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={sz.stock}
                              onChange={e => handleSizeStockChange(idx, e.target.value)}
                              onFocus={e => e.target.select()}
                              placeholder="0"
                              className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-center font-extrabold text-xs tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveSizeEntry(idx)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                              title={lang === 'ar' ? 'حذف المقاس' : 'Supprimer'}
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-2 text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                        {lang === 'ar' ? 'اختر مقاساً من الأعلى أو أضف مقاساً مخصصاً ثم حدد الكمية' : 'Sélectionnez ou ajoutez une taille ci-dessus'}
                      </div>
                    )}

                    {/* Auto Total & Min Stock */}
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'إجمالي المخزون المحسوب' : 'Stock total calculé'}
                        </label>
                        <div className="w-full px-3 py-2 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-xs font-black text-teal-800 dark:text-teal-300 tabular-nums">
                          {sumSizesStock(productSizes)} {formatUnit(unit, lang)}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'تنبيه الحد الأدنى' : 'Seuil alerte stock min'}
                        </label>
                        <input
                          type="number"
                          value={minStock}
                          onChange={e => setMinStock(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'المخزون المتوفر الآن' : 'Stock actuel disponible'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={currentStock}
                        onChange={e => setCurrentStock(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'تنبيه الحد الأدنى للمخزون' : 'Seuil alerte stock minimum'}
                      </label>
                      <input
                        type="number"
                        value={minStock}
                        onChange={e => setMinStock(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-md shadow-teal-600/20 cursor-pointer"
                >
                  {lang === 'ar' ? 'حفظ السلعة' : 'Enregistrer le produit'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Annuler'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Physical Count Adjustment Modal */}
      {adjustModalProduct && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setAdjustModalProduct(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-4 animate-in fade-in duration-150"
        >
          <div className={`w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95`}>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-1">
              {lang === 'ar' ? 'تسوية جرد فعلي (Inventaire)' : 'Inventaire physique'}
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              {lang === 'ar' ? 'المنتج:' : 'Produit :'} <strong>{adjustModalProduct.name}</strong>
            </p>

            <form onSubmit={handleApplyAdjustment} className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs flex justify-between">
                <span>{lang === 'ar' ? 'المخزون المسجل بالنظام:' : 'Stock enregistré au système :'}</span>
                <span className="font-bold">{adjustModalProduct.current_stock} {formatUnit(adjustModalProduct.unit, lang)}</span>
              </div>

              {adjustSizes.length > 0 ? (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {lang === 'ar' ? 'الكمية الحقيقية لكل مقاس:' : 'Quantité réelle par taille :'}
                  </label>
                  <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                    {adjustSizes.map((sz, idx) => (
                      <div key={sz.size} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="font-black text-xs text-teal-700 dark:text-teal-300">{sz.size}</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={sz.stock}
                          onChange={e => {
                            const val = Math.max(0, parseFloat(e.target.value.replace(',', '.')) || 0);
                            setAdjustSizes(prev => {
                              const next = prev.map((item, i) => (i === idx ? { ...item, stock: val } : item));
                              setCountedQty(sumSizesStock(next).toString());
                              return next;
                            });
                          }}
                          className="w-16 px-2 py-1 rounded-lg border border-teal-500 text-center text-xs font-extrabold bg-white dark:bg-slate-900"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-xs flex justify-between font-bold text-teal-800 dark:text-teal-300">
                    <span>{lang === 'ar' ? 'الإجمالي المعدود:' : 'Total compté :'}</span>
                    <span>{sumSizesStock(adjustSizes)} {formatUnit(adjustModalProduct.unit, lang)}</span>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الكمية الحقيقية الموجودة على الرف (المعدودة) *' : 'Quantité réelle comptée en rayon *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={countedQty}
                    onChange={e => setCountedQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-teal-500 text-center text-base font-extrabold"
                    autoFocus
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'سبب التعديل' : "Motif de l'ajustement"}
                </label>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={e => setAdjustReason(e.target.value)}
                  placeholder={lang === 'ar' ? 'جرد دوري بالمحل' : 'Inventaire périodique'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-teal-600 text-white font-bold text-xs cursor-pointer"
                >
                  {lang === 'ar' ? 'تسجيل الجرد وتصحيح المخزون' : 'Enregistrer et corriger le stock'}
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustModalProduct(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Annuler'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Delete Confirmation Dialog Modal */}
      {deleteConfirmProduct && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDeleteConfirmProduct(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center tajer-modal-backdrop p-4 animate-in fade-in duration-150"
        >
          <div className={`w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-100 dark:border-slate-800 ${lang === 'ar' ? 'text-right' : 'text-left'} animate-in zoom-in-95 duration-200`}>
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-50 dark:bg-rose-950/30 flex items-center justify-center text-rose-600 dark:text-rose-400">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                {lang === 'ar' ? 'تأكيد حذف المنتج' : 'Confirmer la suppression'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {lang === 'ar' ? (
                  <>
                    هل أنت متأكد من رغبتك في حذف المنتج{' '}
                    <span className="font-bold text-slate-900 dark:text-white">"{deleteConfirmProduct.name}"</span>؟ 
                    هذا الإجراء لا يمكن التراجع عنه وسيحذف السلعة من المخزن والكتالوج نهائياً.
                  </>
                ) : (
                  <>
                    Êtes-vous sûr de vouloir supprimer le produit{' '}
                    <span className="font-bold text-slate-900 dark:text-white">"{deleteConfirmProduct.name}"</span> ? 
                    Cette action est irréversible et supprimera le produit définitivement.
                  </>
                )}
              </p>
            </div>

            <div className="flex gap-2.5 mt-6">
              <button
                onClick={() => setDeleteConfirmProduct(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer select-none"
              >
                {lang === 'ar' ? 'إلغاء' : 'Annuler'}
              </button>
              <button
                onClick={async () => {
                  if (deleteConfirmProduct) {
                    const toDelete = deleteConfirmProduct;
                    setDeleteConfirmProduct(null);
                    await syncEngine.deleteProductEverywhere(toDelete.id, business.id, user.name);
                    refreshData();
                    syncEngine.syncAll().then(refreshData).catch(() => {});
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 transition cursor-pointer select-none"
              >
                {lang === 'ar' ? 'نعم، تأكيد الحذف' : 'Oui, supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Image Zoom Modal */}
      <ProductImageModal
        isOpen={Boolean(zoomedProduct)}
        onClose={() => setZoomedProduct(null)}
        product={zoomedProduct}
        lang={lang}
        formatCurrency={(val) => formatMAD(val, lang)}
      />

    </div>
  );
};
