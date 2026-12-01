import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Store,
  Plus,
  Minus,
  Edit3,
  Trash2,
  Printer,
  FileSpreadsheet,
  Barcode,
  Package,
  TrendingUp,
  Calendar,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Wallet,
  CreditCard,
  X,
  PackagePlus,
  ShoppingBag,
  Receipt,
  User,
  Camera,
  CameraOff,
  Zap,
  QrCode,
  History
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import * as XLSX from 'xlsx';
import {
  KoperasiProduct,
  KoperasiSaleTransaction,
  KoperasiRestockRecord,
  TreasurerTransaction,
  SchoolIdentity,
  Student,
  HomeroomTeacher,
  SubjectTeacher
} from '../types';
import {
  Code128BarcodeSvg,
  BarcodeLabelPrintModal,
  playScannerBeep,
  printKoperasiReceiptInstant,
  instantPrintHtmlDocument
} from '../utils/barcodeHelper';
import MidtransPayModal from './MidtransPayModal';

interface KoperasiAdminPanelProps {
  schoolIdentity?: SchoolIdentity | null;
  students?: Student[];
  homerooms?: HomeroomTeacher[];
  subjectTeachers?: SubjectTeacher[];
  treasurerTransactions?: TreasurerTransaction[];
  onRefreshTreasurerTransactions?: () => void;
}

interface UnifiedTeacherBuyer {
  id: string;
  name: string;
  username: string;
  roleLabel: string;
  badgeText: string;
}

interface CartItem {
  product: KoperasiProduct;
  qty: number;
}

const CATEGORIES = [
  'Seragam',
  'Atribut',
  'Olahraga',
  'Kerudung & Jilbab',
  'Buku & LKS',
  'Alat Tulis',
  'Foto Copy',
  'Lainnya'
];

const ALL_CATEGORIES = ['Semua', ...CATEGORIES];
const SIZES = ['All Size', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '-'];
const UNITS = ['Pcs', 'Stel', 'Set', 'Paket', 'Potong', 'Pasang', 'Buku', 'Lembar', 'Lusin', 'Box'];

export const KoperasiAdminPanel: React.FC<KoperasiAdminPanelProps> = ({
  schoolIdentity,
  students = [],
  homerooms = [],
  subjectTeachers = [],
  treasurerTransactions = [],
  onRefreshTreasurerTransactions
}) => {
  // Default subTab is 'cashier' so Bendahara can immediately perform direct POS transactions in the panel
  const [subTab, setSubTab] = useState<'cashier' | 'inventory' | 'restock_history' | 'daily_report' | 'item_report' | 'financial_report'>('cashier');
  const [products, setProducts] = useState<KoperasiProduct[]>([]);
  const [sales, setSales] = useState<KoperasiSaleTransaction[]>([]);
  const [restockHistory, setRestockHistory] = useState<KoperasiRestockRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fallbackHomerooms, setFallbackHomerooms] = useState<HomeroomTeacher[]>([]);
  const [fallbackSubjectTeachers, setFallbackSubjectTeachers] = useState<SubjectTeacher[]>([]);

  // Toast feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // =========================================================================
  // 1. STATE KASIR TRANSAKSI LANGSUNG (IN-PANEL POS CASHIER & BARCODE SCAN)
  // =========================================================================
  const [posSearchQuery, setPosSearchQuery] = useState<string>('');
  const [posCategory, setPosCategory] = useState<string>('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [buyerType, setBuyerType] = useState<'student' | 'teacher' | 'general'>('student');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [showStudentDropdown, setShowStudentDropdown] = useState<boolean>(false);
  const [teacherSearch, setTeacherSearch] = useState<string>('');
  const [selectedTeacher, setSelectedTeacher] = useState<UnifiedTeacherBuyer | null>(null);
  const [showTeacherDropdown, setShowTeacherDropdown] = useState<boolean>(false);
  const [generalBuyerName, setGeneralBuyerName] = useState<string>('');
  const [generalBuyerClass, setGeneralBuyerClass] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'kas' | 'bank' | 'midtrans'>('kas');
  const [cashReceivedInput, setCashReceivedInput] = useState<string>('');
  const [cashierName, setCashierName] = useState<string>('Bendahara / Kasir Koperasi');
  const [notes, setNotes] = useState<string>('');
  const [submittingSale, setSubmittingSale] = useState<boolean>(false);
  const [midtransPayState, setMidtransPayState] = useState<{
    isOpen: boolean;
    token: string | null;
    orderId: string | null;
    amount: number;
    itemName: string;
    isProduction: boolean;
    clientKey: string;
    redirectUrl?: string | null;
    pendingPayload: any | null;
  }>({
    isOpen: false,
    token: null,
    orderId: null,
    amount: 0,
    itemName: '',
    isProduction: false,
    clientKey: '',
    redirectUrl: null,
    pendingPayload: null
  });

  // Barcode Scanner States (USB Laser Gun + Camera Scanner)
  const [barcodeInput, setBarcodeInput] = useState<string>('');
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastScannedInfo, setLastScannedInfo] = useState<{
    code: string;
    name: string;
    price: number;
    time: string;
  } | null>(null);

  // Receipt Print Modal State
  const [receiptSale, setReceiptSale] = useState<KoperasiSaleTransaction | null>(null);
  const [receiptFormat, setReceiptFormat] = useState<'thermal58' | 'thermal80' | 'a5'>('thermal80');
  const [autoPrintOnCheckout, setAutoPrintOnCheckout] = useState<boolean>(true);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const lastScanTimestampRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const productsRef = useRef<KoperasiProduct[]>([]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  // =========================================================================
  // 2. STATE MASTER ATRIBUT (INPUT HARGA DASAR & HARGA JUAL) & RESTOCK
  // =========================================================================
  const [editingProduct, setEditingProduct] = useState<KoperasiProduct | null>(null);
  const [showProductForm, setShowProductForm] = useState<boolean>(false);
  const [formCode, setFormCode] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Atribut');
  const [isCustomCategory, setIsCustomCategory] = useState<boolean>(false);
  const [formCustomCategory, setFormCustomCategory] = useState<string>('');
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('koperasi_custom_categories_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [showCategoryManager, setShowCategoryManager] = useState<boolean>(false);
  const [newCategoryInput, setNewCategoryInput] = useState<string>('');
  const [formSize, setFormSize] = useState<string>('All Size');
  const [formUnit, setFormUnit] = useState<string>('Pcs');
  const [isCustomUnit, setIsCustomUnit] = useState<boolean>(false);
  const [formCustomUnit, setFormCustomUnit] = useState<string>('');
  const [formBasePrice, setFormBasePrice] = useState<string>('');
  const [formSellingPrice, setFormSellingPrice] = useState<string>('');
  const [formStock, setFormStock] = useState<string>('50');
  const [formIsNonStock, setFormIsNonStock] = useState<boolean>(false);
  const [formDescription, setFormDescription] = useState<string>('');
  const [savingProduct, setSavingProduct] = useState<boolean>(false);

  // Restock / Kulakan Modal
  const [restockProduct, setRestockProduct] = useState<KoperasiProduct | null>(null);
  const [restockQty, setRestockQty] = useState<string>('20');
  const [restockBasePrice, setRestockBasePrice] = useState<string>('');
  const [restockSellingPrice, setRestockSellingPrice] = useState<string>('');
  const [restockRecordExpense, setRestockRecordExpense] = useState<boolean>(true);
  const [restockPaymentMethod, setRestockPaymentMethod] = useState<'kas' | 'bank'>('kas');
  const [restockSupplier, setRestockSupplier] = useState<string>('');
  const [restockNotes, setRestockNotes] = useState<string>('');
  const [restockDate, setRestockDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Barcode Print Modal
  const [showBarcodeModal, setShowBarcodeModal] = useState<boolean>(false);
  const [barcodeProductId, setBarcodeProductId] = useState<string | null>(null);

  // Filters
  const [inventorySearch, setInventorySearch] = useState<string>('');
  const [inventoryCategory, setInventoryCategory] = useState<string>('Semua');

  const todayIso = new Date().toISOString().split('T')[0];
  const currentMonthIso = todayIso.slice(0, 7);

  // Riwayat Penambahan Stok Barang Filters
  const [restockHistoryFilterMode, setRestockHistoryFilterMode] = useState<'all' | 'single_day' | 'date_range'>('all');
  const [restockHistorySingleDate, setRestockHistorySingleDate] = useState<string>(todayIso);
  const [restockHistoryStartDate, setRestockHistoryStartDate] = useState<string>(`${currentMonthIso}-01`);
  const [restockHistoryEndDate, setRestockHistoryEndDate] = useState<string>(todayIso);
  const [restockHistoryProductId, setRestockHistoryProductId] = useState<string>('Semua');
  const [restockHistoryCategory, setRestockHistoryCategory] = useState<string>('Semua');
  const [restockHistoryTypeFilter, setRestockHistoryTypeFilter] = useState<'all' | 'restock' | 'initial_stock' | 'manual_adjustment'>('all');
  const [restockHistorySearch, setRestockHistorySearch] = useState<string>('');
  const [quickRestockProductId, setQuickRestockProductId] = useState<string>('');

  // Daily Sales Filter
  const [dailyFilterMode, setDailyFilterMode] = useState<'single_day' | 'date_range' | 'all'>('single_day');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [dailyPaymentFilter, setDailyPaymentFilter] = useState<'all' | 'kas' | 'bank' | 'midtrans'>('all');
  const [dailyCategoryFilter, setDailyCategoryFilter] = useState<string>('Semua');
  const [excludedDailyCategories, setExcludedDailyCategories] = useState<string[]>([]);
  const [dailySizeFilter, setDailySizeFilter] = useState<string>('Semua');

  // Per-Item Sales Report Filter & View Mode
  const [itemReportViewMode, setItemReportViewMode] = useState<'summary' | 'detail'>('summary');
  const [itemReportSearch, setItemReportSearch] = useState<string>('');
  const [itemReportProductKey, setItemReportProductKey] = useState<string>('Semua');
  const [itemReportSortBy, setItemReportSortBy] = useState<'qty_desc' | 'omzet_desc' | 'profit_desc' | 'name_asc'>('qty_desc');
  const [expandedItemKey, setExpandedItemKey] = useState<string | null>(null);

  // Financial Report Filter
  const [financialMonth, setFinancialMonth] = useState<string>(currentMonthIso);
  const [financialAllPeriods, setFinancialAllPeriods] = useState<boolean>(false);
  const [excludedFinancialCategories, setExcludedFinancialCategories] = useState<string[]>([]);

  const showMessage = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback(prev => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadKoperasiData = async () => {
    setLoading(true);
    try {
      const [pRes, sRes, rRes] = await Promise.all([
        fetch('/api/koperasi/products'),
        fetch('/api/koperasi/sales'),
        fetch('/api/koperasi/restock-history')
      ]);
      if (pRes.ok) {
        const pData = await pRes.json();
        if (Array.isArray(pData)) setProducts(pData);
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        if (Array.isArray(sData)) setSales(sData);
      }
      if (rRes.ok) {
        const rData = await rRes.json();
        if (Array.isArray(rData)) setRestockHistory(rData);
      }
      if (homerooms.length === 0 || subjectTeachers.length === 0) {
        const [hrRes, stRes] = await Promise.all([
          fetch('/api/homerooms'),
          fetch('/api/subject-teachers')
        ]);
        if (hrRes.ok) {
          const hrData = await hrRes.json();
          if (Array.isArray(hrData)) setFallbackHomerooms(hrData);
        }
        if (stRes.ok) {
          const stData = await stRes.json();
          if (Array.isArray(stData)) setFallbackSubjectTeachers(stData);
        }
      }
    } catch (e) {
      console.error('Error loading Koperasi data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKoperasiData();
  }, []);

  // =========================================================================
  // LOGIKA KASIR TRANSAKSI LANGSUNG & PEMINDAI BARCODE
  // =========================================================================
  const addToCart = useCallback(
    (product: KoperasiProduct, fromBarcode = false) => {
      if (!product.isNonStock && product.stock <= 0) {
        playScannerBeep(false);
        showMessage('error', `Stok "${product.name} (${product.size})" sudah habis!`);
        return;
      }
      let addedSuccess = true;
      setCart(prev => {
        const idx = prev.findIndex(item => item.product.id === product.id);
        if (idx > -1) {
          const currentQty = prev[idx].qty;
          if (!product.isNonStock && currentQty + 1 > product.stock) {
            addedSuccess = false;
            return prev;
          }
          const copy = [...prev];
          copy[idx] = { ...copy[idx], qty: currentQty + 1 };
          return copy;
        }
        return [...prev, { product, qty: 1 }];
      });

      if (!addedSuccess) {
        playScannerBeep(false);
        showMessage('error', `Stok maksimum "${product.name}" hanya ${product.stock} ${product.unit}.`);
        return;
      }

      if (fromBarcode) {
        playScannerBeep(true);
        setLastScannedInfo({
          code: product.code,
          name: `${product.name}${product.size && product.size !== '-' ? ` (${product.size})` : ''}`,
          price: product.sellingPrice,
          time: new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })
        });
        showMessage(
          'success',
          `[SCAN BARCODE] +1 ${product.name} (${product.size}) — Rp ${(product.sellingPrice || 0).toLocaleString('id-ID')} masuk keranjang kasir!`
        );
      }
    },
    [showMessage]
  );

  const handleProcessBarcodeScan = useCallback(
    (rawCode: string) => {
      const cleaned = String(rawCode || '').trim().toUpperCase();
      if (!cleaned) return false;

      const list = productsRef.current;
      let matched = list.find(
        p => p.isActive && (p.code.toUpperCase() === cleaned || p.id.toUpperCase() === cleaned)
      );
      if (!matched) {
        const normalizedScan = cleaned.replace(/[^A-Z0-9]/g, '');
        matched = list.find(
          p =>
            p.isActive &&
            p.code.toUpperCase().replace(/[^A-Z0-9]/g, '') === normalizedScan
        );
      }

      if (matched) {
        addToCart(matched, true);
        return true;
      } else {
        playScannerBeep(false);
        showMessage('error', `Kode Barcode "${cleaned}" tidak ditemukan pada katalog atribut koperasi.`);
        return false;
      }
    },
    [addToCart, showMessage]
  );

  // Global USB / Bluetooth Laser Barcode Gun Listener when on 'cashier' tab
  useEffect(() => {
    if (subTab !== 'cashier') return;

    let buffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isInputFocused) return;

      const now = Date.now();
      if (now - lastKeyTime > 120) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.trim().length >= 3) {
          e.preventDefault();
          handleProcessBarcodeScan(buffer.trim());
          buffer = '';
        }
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [subTab, handleProcessBarcodeScan]);

  // Camera Barcode Scanner Lifecycle (Html5Qrcode)
  useEffect(() => {
    if (!isCameraScannerOpen || subTab !== 'cashier') {
      if (html5QrCodeRef.current) {
        const scanner = html5QrCodeRef.current;
        html5QrCodeRef.current = null;
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
      return;
    }

    let isMounted = true;
    setCameraError(null);

    const startCamera = async () => {
      try {
        const scanner = new Html5Qrcode('bendahara-camera-barcode-reader');
        html5QrCodeRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: { width: 260, height: 120 }
          },
          decodedText => {
            if (!isMounted) return;
            const cleanCode = String(decodedText || '').trim().toUpperCase();
            if (!cleanCode) return;

            const now = Date.now();
            if (
              lastScanTimestampRef.current.code === cleanCode &&
              now - lastScanTimestampRef.current.time < 1400
            ) {
              return;
            }
            lastScanTimestampRef.current = { code: cleanCode, time: now };
            handleProcessBarcodeScan(cleanCode);
          },
          () => {}
        );
      } catch (_err) {
        if (isMounted) {
          setCameraError(
            'Kamera tidak dapat diakses. Pastikan izin kamera aktif atau gunakan kolom Scan Barcode USB/Manual.'
          );
        }
      }
    };

    const timer = setTimeout(startCamera, 150);
    return () => {
      isMounted = false;
      clearTimeout(timer);
      if (html5QrCodeRef.current) {
        const scanner = html5QrCodeRef.current;
        html5QrCodeRef.current = null;
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
    };
  }, [isCameraScannerOpen, subTab, handleProcessBarcodeScan]);

  const activePosProducts = useMemo(() => {
    return products.filter(p => {
      if (!p.isActive) return false;
      if (posCategory !== 'Semua' && p.category !== posCategory) return false;
      if (posSearchQuery.trim()) {
        const q = posSearchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.size.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, posCategory, posSearchQuery]);

  const allTeachers = useMemo<UnifiedTeacherBuyer[]>(() => {
    const hrList = homerooms.length > 0 ? homerooms : fallbackHomerooms;
    const stList = subjectTeachers.length > 0 ? subjectTeachers : fallbackSubjectTeachers;
    const map = new Map<string, UnifiedTeacherBuyer>();

    for (const hr of hrList) {
      if (!hr || !hr.name) continue;
      const key = hr.name.trim().toLowerCase();
      const subjPart = hr.subject ? ` • ${hr.subject}` : '';
      const roleLabel = hr.className ? `Wali Kelas ${hr.className}${subjPart}` : `Guru${subjPart}`;
      map.set(key, {
        id: hr.id || hr.username || key,
        name: hr.name.trim(),
        username: hr.username || '',
        roleLabel,
        badgeText: hr.className ? `Wali Kelas ${hr.className}` : 'Wali Kelas'
      });
    }

    for (const st of stList) {
      if (!st || !st.name) continue;
      const key = st.name.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        if (st.subject && !existing.roleLabel.toLowerCase().includes(st.subject.toLowerCase())) {
          existing.roleLabel = `${existing.roleLabel} • ${st.subject}`;
        }
      } else {
        const roleLabel = st.subject ? `Guru ${st.subject}` : 'Guru Mapel';
        map.set(key, {
          id: st.id || st.username || key,
          name: st.name.trim(),
          username: st.username || '',
          roleLabel,
          badgeText: st.subject ? `Guru ${st.subject}` : 'Guru Mapel'
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [homerooms, subjectTeachers, fallbackHomerooms, fallbackSubjectTeachers]);

  const filteredStudents = useMemo(() => {
    if (!studentSearch.trim()) return students.slice(0, 12);
    const q = studentSearch.toLowerCase();
    return students
      .filter(
        s =>
          s.name.toLowerCase().includes(q) ||
          String(s.nis).toLowerCase().includes(q) ||
          String(s.class || '').toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [students, studentSearch]);

  const filteredTeachers = useMemo(() => {
    const queryText = (buyerType === 'teacher' ? teacherSearch : studentSearch).trim().toLowerCase();
    if (!queryText) return allTeachers.slice(0, 15);
    return allTeachers
      .filter(
        t =>
          t.name.toLowerCase().includes(queryText) ||
          t.roleLabel.toLowerCase().includes(queryText) ||
          t.username.toLowerCase().includes(queryText)
      )
      .slice(0, 15);
  }, [allTeachers, teacherSearch, studentSearch, buyerType]);

  const cartSummary = useMemo(() => {
    let totalQty = 0;
    let totalSelling = 0;
    let totalBase = 0;
    for (const item of cart) {
      totalQty += item.qty;
      totalSelling += item.qty * (item.product.sellingPrice || 0);
      totalBase += item.qty * (item.product.basePrice || 0);
    }
    return {
      totalQty,
      totalSelling,
      totalBase,
      totalProfit: totalSelling - totalBase
    };
  }, [cart]);

  const parsedCashReceived = useMemo(() => {
    if (paymentMethod === 'bank' || paymentMethod === 'midtrans') return cartSummary.totalSelling;
    return Number(String(cashReceivedInput).replace(/[^0-9]/g, '')) || 0;
  }, [cashReceivedInput, paymentMethod, cartSummary.totalSelling]);

  const changeAmount = useMemo(() => {
    if (paymentMethod === 'bank' || paymentMethod === 'midtrans') return 0;
    return Math.max(0, parsedCashReceived - cartSummary.totalSelling);
  }, [parsedCashReceived, cartSummary.totalSelling, paymentMethod]);

  const updateCartQty = (productId: string, newQty: number) => {
    setCart(prev => {
      return prev
        .map(item => {
          if (item.product.id !== productId) return item;
          if (newQty <= 0) return null;
          if (!item.product.isNonStock && newQty > item.product.stock) {
            showMessage('error', `Stok "${item.product.name}" tersisa ${item.product.stock} ${item.product.unit}.`);
            return { ...item, qty: item.product.stock };
          }
          return { ...item, qty: newQty };
        })
        .filter(Boolean) as CartItem[];
    });
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.product.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setCashReceivedInput('');
    setNotes('');
  };

  const finalizeKoperasiSale = async (salePayload: any) => {
    setSubmittingSale(true);
    try {
      const res = await fetch('/api/koperasi/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(salePayload)
      });

      const data = await res.json();
      if (!res.ok) {
        showMessage('error', data.error || 'Gagal memproses transaksi kasir.');
        return;
      }

      if (data.sale) {
        playScannerBeep(true);
        const createdSale: KoperasiSaleTransaction = data.sale;
        setSales(prev => [createdSale, ...prev]);
        setProducts(prev =>
          prev.map(p => {
            const soldItem = createdSale.items.find(it => it.productId === p.id);
            if (!soldItem || p.isNonStock) return p;
            return { ...p, stock: Math.max(0, (Number(p.stock) || 0) - soldItem.qty) };
          })
        );
        setReceiptSale(createdSale);
        if (autoPrintOnCheckout) {
          printKoperasiReceiptInstant(createdSale, {
            format: receiptFormat,
            schoolName: schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN",
            schoolAddress: schoolIdentity?.address || 'Jl. Raya Pandaan, Kab. Pasuruan, Jawa Timur'
          });
        }
        clearCart();
        setSelectedStudent(null);
        setStudentSearch('');
        setSelectedTeacher(null);
        setTeacherSearch('');
        setGeneralBuyerName('');
        setGeneralBuyerClass('');
        showMessage(
          'success',
          `Transaksi ${createdSale.invoiceNumber} berhasil! Keuangan (Rp ${createdSale.totalAmount.toLocaleString('id-ID')}) otomatis tercatat pada Pembukuan BKU Bendahara.`
        );
        setTimeout(() => {
          loadKoperasiData();
          if (onRefreshTreasurerTransactions) onRefreshTreasurerTransactions();
        }, 150);
      }
    } catch (err: any) {
      showMessage('error', err?.message || 'Terjadi kesalahan jaringan saat memproses transaksi.');
    } finally {
      setSubmittingSale(false);
    }
  };

  const handleCheckout = async () => {
    if (cart.length === 0) {
      showMessage('error', 'Pilih minimal 1 atribut sekolah ke dalam keranjang kasir.');
      return;
    }

    const buyerNameResolved =
      buyerType === 'student'
        ? selectedStudent?.name || studentSearch.trim() || 'Siswa SMP'
        : buyerType === 'teacher'
        ? selectedTeacher?.name || teacherSearch.trim() || 'Guru SMP'
        : generalBuyerName.trim() || 'Pembeli Umum / Siswa Baru';

    if (paymentMethod === 'kas' && parsedCashReceived < cartSummary.totalSelling) {
      showMessage(
        'error',
        `Nominal uang diterima (Rp ${parsedCashReceived.toLocaleString('id-ID')}) kurang dari total belanja (Rp ${cartSummary.totalSelling.toLocaleString('id-ID')}).`
      );
      return;
    }

    const payload = {
      buyerType,
      studentId: buyerType === 'student' ? selectedStudent?.id : undefined,
      studentNis: buyerType === 'student' ? selectedStudent?.nis : undefined,
      studentName: buyerType === 'student' ? selectedStudent?.name : undefined,
      studentClass:
        buyerType === 'student'
          ? selectedStudent?.class
          : buyerType === 'general'
          ? generalBuyerClass.trim() || undefined
          : undefined,
      teacherId: buyerType === 'teacher' ? selectedTeacher?.id : undefined,
      teacherRole:
        buyerType === 'teacher'
          ? selectedTeacher?.roleLabel || 'Guru / Tendik'
          : undefined,
      buyerName: buyerNameResolved,
      items: cart.map(c => ({
        productId: c.product.id,
        productCode: c.product.code,
        productName: c.product.name,
        category: c.product.category,
        size: c.product.size,
        unit: c.product.unit,
        qty: c.qty,
        basePrice: c.product.basePrice,
        sellingPrice: c.product.sellingPrice
      })),
      paymentMethod,
      cashReceived:
        paymentMethod === 'bank' || paymentMethod === 'midtrans'
          ? cartSummary.totalSelling
          : parsedCashReceived,
      notes,
      cashierName: cashierName.trim() || 'Bendahara Koperasi',
      date: todayIso
    };

    if (paymentMethod === 'midtrans') {
      setSubmittingSale(true);
      try {
        const snapRes = await fetch('/api/koperasi/midtrans-snap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const snapData = await snapRes.json();
        if (!snapRes.ok || !snapData.token) {
          showMessage('error', snapData.error || 'Gagal membuat sesi pembayaran Midtrans.');
          return;
        }
        const itemSummaryText = cart
          .map(c => `${c.product.name} x${c.qty}`)
          .join(', ')
          .slice(0, 80);

        setMidtransPayState({
          isOpen: true,
          token: snapData.token,
          orderId: snapData.orderId,
          amount: cartSummary.totalSelling,
          itemName: `Koperasi: ${itemSummaryText}`,
          isProduction: Boolean(snapData.isProduction),
          clientKey: snapData.clientKey || '',
          redirectUrl: snapData.redirect_url || null,
          pendingPayload: {
            ...payload,
            paymentMethod: 'midtrans',
            midtransOrderId: snapData.orderId,
            midtransPaymentType: 'Midtrans (QRIS)'
          }
        });
      } catch (err: any) {
        showMessage('error', err?.message || 'Gagal menghubungi server Midtrans.');
      } finally {
        setSubmittingSale(false);
      }
      return;
    }

    await finalizeKoperasiSale(payload);
  };

  // =========================================================================
  // LOGIKA CRUD MASTER ATRIBUT, KATEGORI & RESTOCK
  // =========================================================================
  const saveCustomCategoriesList = useCallback((nextList: string[]) => {
    setCustomCategories(nextList);
    try {
      localStorage.setItem('koperasi_custom_categories_v1', JSON.stringify(nextList));
    } catch (_) {}
  }, []);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(CATEGORIES);
    for (const c of customCategories) {
      if (c && c.trim()) set.add(c.trim());
    }
    for (const p of products) {
      if (p.category && p.category.trim()) {
        set.add(p.category.trim());
      }
    }
    return Array.from(set);
  }, [customCategories, products]);

  const allPosCategories = useMemo(() => {
    return ['Semua', ...availableCategories];
  }, [availableCategories]);

  const handleAddNewCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCategoryInput.trim();
    if (!cleaned) {
      showMessage('error', 'Masukkan nama kategori baru terlebih dahulu.');
      return;
    }
    const exists = availableCategories.some(c => c.toLowerCase() === cleaned.toLowerCase());
    if (exists) {
      showMessage('error', `Kategori "${cleaned}" sudah ada dalam daftar kategori koperasi.`);
      return;
    }
    const next = [...customCategories, cleaned];
    saveCustomCategoriesList(next);
    setNewCategoryInput('');
    setFormCategory(cleaned);
    showMessage('success', `Kategori baru "${cleaned}" berhasil ditambahkan ke Koperasi Sekolah.`);
  };

  const handleRemoveCustomCategory = (catName: string) => {
    const next = customCategories.filter(c => c !== catName);
    saveCustomCategoriesList(next);
    if (posCategory === catName) setPosCategory('Semua');
    if (inventoryCategory === catName) setInventoryCategory('Semua');
    if (dailyCategoryFilter === catName) setDailyCategoryFilter('Semua');
    showMessage('success', `Kategori "${catName}" telah dihapus dari daftar kategori tambahan.`);
  };

  const availableUnits = useMemo(() => {
    const set = new Set<string>(UNITS);
    for (const p of products) {
      if (p.unit && p.unit.trim()) {
        set.add(p.unit.trim());
      }
    }
    return Array.from(set);
  }, [products]);

  const openAddProductForm = () => {
    setEditingProduct(null);
    const randomNum = String(products.length + 1).padStart(2, '0');
    setFormCode(`ATR-KOP-${randomNum}`);
    setFormName('');
    setFormCategory(availableCategories[0] || 'Atribut');
    setIsCustomCategory(false);
    setFormCustomCategory('');
    setFormSize('All Size');
    setFormUnit('Pcs');
    setIsCustomUnit(false);
    setFormCustomUnit('');
    setFormBasePrice('');
    setFormSellingPrice('');
    setFormStock('50');
    setFormIsNonStock(false);
    setFormDescription('');
    setShowProductForm(true);
  };

  const openAddFotocopyNonStockForm = () => {
    setEditingProduct(null);
    const fcCount = products.filter(p => p.category.toLowerCase().includes('foto') || p.isNonStock).length + 1;
    setFormCode(`ATR-FC-${String(fcCount).padStart(2, '0')}`);
    setFormName('Transaksi Foto Copy / Print');
    setFormCategory('Foto Copy');
    setIsCustomCategory(false);
    setFormCustomCategory('');
    setFormSize('-');
    setFormUnit('Lembar');
    setIsCustomUnit(false);
    setFormCustomUnit('');
    setFormBasePrice('150');
    setFormSellingPrice('300');
    setFormStock('0');
    setFormIsNonStock(true);
    setFormDescription('Layanan Foto Copy / Print tanpa input stok (Unlimit)');
    setShowProductForm(true);
  };

  const openEditProductForm = (prod: KoperasiProduct) => {
    setEditingProduct(prod);
    setFormCode(prod.code);
    setFormName(prod.name);
    const catVal = (prod.category || 'Atribut').trim();
    setFormCategory(catVal);
    setIsCustomCategory(false);
    setFormCustomCategory('');
    setFormSize(prod.size);
    const unitVal = (prod.unit || 'Pcs').trim();
    if (UNITS.includes(unitVal)) {
      setFormUnit(unitVal);
      setIsCustomUnit(false);
      setFormCustomUnit('');
    } else {
      setFormUnit(unitVal);
      setIsCustomUnit(true);
      setFormCustomUnit(unitVal);
    }
    setFormBasePrice(String(prod.basePrice || 0));
    setFormSellingPrice(String(prod.sellingPrice || 0));
    setFormStock(String(prod.stock || 0));
    setFormIsNonStock(Boolean(prod.isNonStock));
    setFormDescription(prod.description || '');
    setShowProductForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      showMessage('error', 'Nama atribut sekolah wajib diisi.');
      return;
    }

    const resolvedCategory = (isCustomCategory ? formCustomCategory : formCategory).trim();
    if (!resolvedCategory) {
      showMessage('error', 'Kategori atribut wajib dipilih atau diisi.');
      return;
    }

    const resolvedUnit = (isCustomUnit ? formCustomUnit : formUnit).trim();
    if (!resolvedUnit) {
      showMessage('error', 'Satuan barang wajib diisi atau dipilih.');
      return;
    }

    if (
      isCustomCategory &&
      !availableCategories.some(c => c.toLowerCase() === resolvedCategory.toLowerCase())
    ) {
      saveCustomCategoriesList([...customCategories, resolvedCategory]);
    }

    const parsedBase = Number(String(formBasePrice).replace(/[^0-9]/g, '')) || 0;
    const parsedSelling = Number(String(formSellingPrice).replace(/[^0-9]/g, '')) || 0;
    const parsedStock = formIsNonStock ? 0 : Number(formStock) || 0;

    setSavingProduct(true);
    try {
      const url = editingProduct
        ? `/api/koperasi/products/${editingProduct.id}`
        : '/api/koperasi/products';
      const method = editingProduct ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: formCode.trim().toUpperCase(),
          name: formName.trim(),
          category: resolvedCategory,
          size: formSize,
          unit: resolvedUnit,
          basePrice: parsedBase,
          sellingPrice: parsedSelling,
          stock: parsedStock,
          isNonStock: formIsNonStock,
          description: formDescription.trim(),
          isActive: true
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showMessage('error', data.error || 'Gagal menyimpan data atribut.');
        return;
      }

      showMessage(
        'success',
        editingProduct
          ? `Barang/Atribut "${formName}" berhasil diperbarui (${formIsNonStock ? 'Tanpa Stok / Unlimit' : `Stok: ${parsedStock} ${resolvedUnit}`}).`
          : `Barang/Atribut baru "${formName}" (${formIsNonStock ? 'Tanpa Input Stok / Unlimit' : `Stok: ${parsedStock} ${resolvedUnit}`}) berhasil ditambahkan.`
      );
      setShowProductForm(false);
      await loadKoperasiData();
    } catch (err: any) {
      showMessage('error', err?.message || 'Gagal menyimpan produk.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (prod: KoperasiProduct) => {
    try {
      const res = await fetch(`/api/koperasi/products/${prod.id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showMessage('success', `Atribut "${prod.name}" telah dihapus.`);
        await loadKoperasiData();
      }
    } catch (_err) {
      showMessage('error', 'Gagal menghapus atribut.');
    }
  };

  const handleSubmitRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockProduct) return;

    const addStock = Number(restockQty) || 0;
    if (addStock <= 0) {
      showMessage('error', 'Jumlah penambahan stok harus lebih dari 0.');
      return;
    }

    try {
      const res = await fetch(`/api/koperasi/products/${restockProduct.id}/restock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addStock,
          newBasePrice: Number(String(restockBasePrice).replace(/[^0-9]/g, '')) || restockProduct.basePrice,
          newSellingPrice: Number(String(restockSellingPrice).replace(/[^0-9]/g, '')) || restockProduct.sellingPrice,
          recordAsExpense: restockRecordExpense,
          paymentMethod: restockPaymentMethod,
          supplierName: restockSupplier.trim(),
          notes: restockNotes.trim(),
          date: restockDate || todayIso,
          createdBy: cashierName || 'Bendahara / Pengelola Koperasi'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showMessage('error', data.error || 'Gagal menambah stok atribut.');
        return;
      }

      setRestockProduct(null);
      setRestockNotes('');
      await loadKoperasiData();
      if (onRefreshTreasurerTransactions) onRefreshTreasurerTransactions();
      showMessage(
        'success',
        `Stok "${restockProduct.name}" berhasil ditambah +${addStock} ${restockProduct.unit} (tercatat di Riwayat Penambahan Stok${
          restockRecordExpense ? ' & Buku Kas Bendahara' : ''
        }).`
      );
    } catch (err: any) {
      showMessage('error', err?.message || 'Gagal memproses penambahan stok.');
    }
  };

  const handleDeleteRestockRecord = async (record: KoperasiRestockRecord, rollbackStock: boolean = true) => {
    if (record.id.startsWith('legacy-tx-')) {
      showMessage('error', 'Data kulakan historis dari Buku Kas Bendahara hanya dapat dihapus melalui menu BKU Bendahara.');
      return;
    }
    try {
      const res = await fetch(
        `/api/koperasi/restock-history/${encodeURIComponent(record.id)}?rollbackStock=${rollbackStock ? 'true' : 'false'}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showMessage('error', data.error || 'Gagal menghapus riwayat penambahan stok.');
        return;
      }
      await loadKoperasiData();
      if (onRefreshTreasurerTransactions) onRefreshTreasurerTransactions();
      showMessage(
        'success',
        data.message ||
          `Riwayat penambahan stok ${record.productName} (+${record.addedQty} ${record.unit}) berhasil dihapus.`
      );
    } catch (err: any) {
      showMessage('error', err?.message || 'Gagal menghapus riwayat penambahan stok.');
    }
  };

  // Gabungkan riwayat penambahan stok dari /api/koperasi/restock-history dengan histori kulakan lama di BKU jika ada
  const effectiveRestockHistory = useMemo(() => {
    const list: KoperasiRestockRecord[] = [...restockHistory];
    const seenTxIds = new Set<string>();
    const seenRefs = new Set<string>();

    list.forEach(r => {
      if (r.treasurerTxId) seenTxIds.add(r.treasurerTxId);
      if (r.referenceNumber) seenRefs.add(r.referenceNumber);
    });

    treasurerTransactions.forEach(tx => {
      if (!tx || tx.type !== 'outgoing') return;
      if (seenTxIds.has(tx.id) || (tx.noBukti && seenRefs.has(tx.noBukti))) return;
      const desc = String(tx.description || '');
      if (!desc.includes('[Kulakan Stok Koperasi]')) return;

      // Parse "[Kulakan Stok Koperasi] Belanja Stok <Name> (<Size>) sebanyak <Qty> <Unit> @ Rp <Base>"
      const m = desc.match(/Belanja Stok\s+(.+?)\s+\((.+?)\)\s+sebanyak\s+(\d+)\s+(\S+)\s+@\s+Rp\s+([\d.,]+)/i);
      const parsedName = m ? m[1].trim() : 'Barang Koperasi';
      const parsedSize = m ? m[2].trim() : 'All Size';
      const parsedQty = m ? Number(m[3]) || 1 : 1;
      const parsedUnit = m ? m[4].trim() : 'Pcs';
      const parsedBase = m ? Number(String(m[5]).replace(/[^0-9]/g, '')) || 0 : Number(tx.amount) || 0;

      const matchedProd = products.find(
        p => p.name.toLowerCase() === parsedName.toLowerCase() && (p.size === parsedSize || !parsedSize)
      ) || products.find(p => p.name.toLowerCase() === parsedName.toLowerCase());

      list.push({
        id: `legacy-tx-${tx.id}`,
        referenceNumber: tx.noBukti || `KULAK-${(tx.date || '').replace(/-/g, '')}`,
        date: tx.date || todayIso,
        createdAt: `${tx.date || todayIso}T08:00:00.000Z`,
        productId: matchedProd?.id || '',
        productCode: matchedProd?.code || 'KOP-STK',
        productName: matchedProd?.name || parsedName,
        category: matchedProd?.category || 'Atribut',
        size: matchedProd?.size || parsedSize,
        unit: matchedProd?.unit || parsedUnit,
        type: 'restock',
        previousStock: 0,
        addedQty: parsedQty,
        newStock: matchedProd?.stock || parsedQty,
        basePrice: parsedBase,
        sellingPrice: matchedProd?.sellingPrice || parsedBase,
        totalCost: Number(tx.amount) || parsedQty * parsedBase,
        supplierName: tx.recipientName || 'Supplier Atribut Koperasi',
        notes: desc,
        recordAsExpense: true,
        paymentMethod: tx.paymentMethod === 'bank' ? 'bank' : 'kas',
        treasurerTxId: tx.id,
        createdBy: tx.createdBy || 'Bendahara'
      });
    });

    return list.sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }, [restockHistory, treasurerTransactions, products, todayIso]);

  const filteredRestockHistory = useMemo(() => {
    return effectiveRestockHistory.filter(r => {
      if (restockHistoryFilterMode === 'single_day') {
        if (r.date !== restockHistorySingleDate) return false;
      } else if (restockHistoryFilterMode === 'date_range') {
        if (restockHistoryStartDate && r.date < restockHistoryStartDate) return false;
        if (restockHistoryEndDate && r.date > restockHistoryEndDate) return false;
      }

      if (restockHistoryProductId !== 'Semua' && r.productId !== restockHistoryProductId && r.productName !== restockHistoryProductId) {
        return false;
      }

      if (restockHistoryCategory !== 'Semua' && r.category !== restockHistoryCategory) {
        return false;
      }

      if (restockHistoryTypeFilter !== 'all' && r.type !== restockHistoryTypeFilter) {
        return false;
      }

      if (restockHistorySearch.trim()) {
        const q = restockHistorySearch.trim().toLowerCase();
        const matchName = (r.productName || '').toLowerCase().includes(q);
        const matchCode = (r.productCode || '').toLowerCase().includes(q);
        const matchRef = (r.referenceNumber || '').toLowerCase().includes(q);
        const matchSup = (r.supplierName || '').toLowerCase().includes(q);
        const matchNotes = (r.notes || '').toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchRef && !matchSup && !matchNotes) return false;
      }

      return true;
    });
  }, [
    effectiveRestockHistory,
    restockHistoryFilterMode,
    restockHistorySingleDate,
    restockHistoryStartDate,
    restockHistoryEndDate,
    restockHistoryProductId,
    restockHistoryCategory,
    restockHistoryTypeFilter,
    restockHistorySearch
  ]);

  const restockHistoryStats = useMemo(() => {
    let totalRecords = 0;
    let totalAddedUnits = 0;
    let totalCostAmount = 0;
    let recordedBkuCount = 0;
    let recordedBkuAmount = 0;

    for (const r of filteredRestockHistory) {
      totalRecords += 1;
      totalAddedUnits += Number(r.addedQty) || 0;
      totalCostAmount += Number(r.totalCost) || 0;
      if (r.recordAsExpense) {
        recordedBkuCount += 1;
        recordedBkuAmount += Number(r.totalCost) || 0;
      }
    }

    return {
      totalRecords,
      totalAddedUnits,
      totalCostAmount,
      recordedBkuCount,
      recordedBkuAmount
    };
  }, [filteredRestockHistory]);

  const handleVoidSale = async (sale: KoperasiSaleTransaction) => {
    try {
      const res = await fetch(`/api/koperasi/sales/${sale.id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showMessage(
          'success',
          `Transaksi ${sale.invoiceNumber} dibatalkan, stok dikembalikan, dan mutasi di Buku Kas Bendahara telah diperbarui.`
        );
        await loadKoperasiData();
        if (onRefreshTreasurerTransactions) onRefreshTreasurerTransactions();
      }
    } catch (_err) {
      showMessage('error', 'Gagal membatalkan transaksi penjualan.');
    }
  };

  // Filtered Products for Inventory Tab
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      if (inventoryCategory !== 'Semua' && p.category !== inventoryCategory) return false;
      if (inventorySearch.trim()) {
        const q = inventorySearch.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, inventoryCategory, inventorySearch]);

  // Inventory Summary
  const inventoryStats = useMemo(() => {
    let totalItems = 0;
    let totalBaseAsset = 0;
    let totalSellingAsset = 0;
    for (const p of products) {
      const st = Number(p.stock) || 0;
      totalItems += st;
      totalBaseAsset += st * (Number(p.basePrice) || 0);
      totalSellingAsset += st * (Number(p.sellingPrice) || 0);
    }
    return {
      productCount: products.length,
      totalItems,
      totalBaseAsset,
      totalSellingAsset,
      potentialProfit: totalSellingAsset - totalBaseAsset
    };
  }, [products]);

  const availableDailyCategories = useMemo(() => {
    const set = new Set<string>(availableCategories);
    for (const s of sales) {
      for (const it of s.items || []) {
        if (it.category) set.add(it.category);
      }
    }
    return ['Semua', ...Array.from(set)];
  }, [availableCategories, sales]);

  const availableDailySizes = useMemo(() => {
    const set = new Set<string>(SIZES);
    for (const p of products) {
      if (p.size) set.add(p.size);
    }
    for (const s of sales) {
      for (const it of s.items || []) {
        if (it.size) set.add(it.size);
      }
    }
    return ['Semua', ...Array.from(set)];
  }, [products, sales]);

  // Filtered Daily Sales (supports date, payment method, category, category exclusion checklist, and size filters)
  const toggleExcludedDailyCategory = (catName: string) => {
    setExcludedDailyCategories(prev =>
      prev.includes(catName) ? prev.filter(c => c !== catName) : [...prev, catName]
    );
  };

  const toggleExcludedFinancialCategory = (catName: string) => {
    setExcludedFinancialCategories(prev =>
      prev.includes(catName) ? prev.filter(c => c !== catName) : [...prev, catName]
    );
  };

  const filteredDailySales = useMemo(() => {
    const hasItemFilter =
      dailyCategoryFilter !== 'Semua' ||
      dailySizeFilter !== 'Semua' ||
      excludedDailyCategories.length > 0;
    const result: KoperasiSaleTransaction[] = [];

    for (const s of sales) {
      if (dailyPaymentFilter !== 'all' && s.paymentMethod !== dailyPaymentFilter) continue;
      if (dailyFilterMode === 'single_day' && s.date !== selectedDate) continue;
      if (dailyFilterMode === 'date_range' && (s.date < startDate || s.date > endDate)) continue;

      if (!hasItemFilter) {
        result.push(s);
        continue;
      }

      const matchedItems = (s.items || []).filter(it => {
        if (dailyCategoryFilter !== 'Semua' && it.category !== dailyCategoryFilter) return false;
        if (
          excludedDailyCategories.length > 0 &&
          excludedDailyCategories.some(ex => ex.toLowerCase() === String(it.category || '').toLowerCase())
        ) {
          return false;
        }
        if (dailySizeFilter !== 'Semua' && it.size !== dailySizeFilter) return false;
        return true;
      });

      if (matchedItems.length === 0) continue;

      // Recalculate totals for the matched items when category/exclusion/size filter is active
      let subQty = 0;
      let subBase = 0;
      let subSelling = 0;
      let subProfit = 0;
      for (const it of matchedItems) {
        const qty = Number(it.qty) || 0;
        const b = Number(it.subtotalBase) || qty * (Number(it.basePrice) || 0);
        const sel = Number(it.subtotalSelling) || qty * (Number(it.sellingPrice) || 0);
        subQty += qty;
        subBase += b;
        subSelling += sel;
        subProfit += sel - b;
      }

      result.push({
        ...s,
        items: matchedItems,
        totalQty: subQty,
        totalBaseAmount: subBase,
        totalAmount: subSelling,
        totalProfit: subProfit
      });
    }

    return result;
  }, [
    sales,
    dailyFilterMode,
    selectedDate,
    startDate,
    endDate,
    dailyPaymentFilter,
    dailyCategoryFilter,
    excludedDailyCategories,
    dailySizeFilter
  ]);

  const dailyReportMetrics = useMemo(() => {
    let totalQty = 0;
    let totalBase = 0;
    let totalSelling = 0;
    let totalProfit = 0;
    let totalKas = 0;
    let totalBank = 0;
    let totalMidtrans = 0;

    for (const s of filteredDailySales) {
      totalQty += Number(s.totalQty) || 0;
      totalBase += Number(s.totalBaseAmount) || 0;
      totalSelling += Number(s.totalAmount) || 0;
      totalProfit += Number(s.totalProfit) || 0;
      if (s.paymentMethod === 'midtrans') {
        totalMidtrans += Number(s.totalAmount) || 0;
        totalBank += Number(s.totalAmount) || 0;
      } else if (s.paymentMethod === 'bank') {
        totalBank += Number(s.totalAmount) || 0;
      } else {
        totalKas += Number(s.totalAmount) || 0;
      }
    }

    return {
      txCount: filteredDailySales.length,
      totalQty,
      totalBase,
      totalSelling,
      totalProfit,
      totalKas,
      totalBank,
      totalMidtrans
    };
  }, [filteredDailySales]);

  // Per-Item Sales Report Calculations (Rekap Akumulasi Per Item & Rincian Transaksi Per Item)
  const itemSalesReportData = useMemo(() => {
    const productById = new Map<string, KoperasiProduct>();
    const productByCode = new Map<string, KoperasiProduct>();
    for (const p of products) {
      if (p.id) productById.set(p.id, p);
      if (p.code) productByCode.set(p.code.toLowerCase(), p);
    }

    interface ItemBuyerRow {
      invoiceNumber: string;
      date: string;
      buyerName: string;
      buyerType: 'student' | 'teacher' | 'general';
      buyerSubLabel: string;
      studentNis: string;
      itemKey: string;
      productId: string;
      productCode: string;
      productName: string;
      category: string;
      size: string;
      unit: string;
      qty: number;
      basePrice: number;
      sellingPrice: number;
      subtotalBase: number;
      subtotalSelling: number;
      profit: number;
      paymentMethod: 'kas' | 'bank' | 'midtrans';
      paymentLabel: string;
      cashierName: string;
      saleObj: KoperasiSaleTransaction;
    }

    interface ItemSummaryGroup {
      itemKey: string;
      productId: string;
      productCode: string;
      productName: string;
      category: string;
      size: string;
      unit: string;
      invoiceSet: Set<string>;
      txCount: number;
      totalQty: number;
      basePrice: number;
      sellingPrice: number;
      totalBaseAmount: number;
      totalSellingAmount: number;
      totalProfit: number;
      kasQty: number;
      kasAmount: number;
      bankQty: number;
      bankAmount: number;
      midtransQty: number;
      midtransAmount: number;
      currentStock: number | null;
      isNonStock: boolean;
      buyers: ItemBuyerRow[];
    }

    const groupsMap = new Map<string, ItemSummaryGroup>();
    const allFlatRows: ItemBuyerRow[] = [];

    for (const sale of filteredDailySales) {
      const buyerSubLabel =
        sale.buyerType === 'teacher'
          ? sale.teacherRole || 'Guru / Tendik'
          : sale.buyerType === 'student'
          ? sale.studentClass
            ? `Kelas ${sale.studentClass}`
            : 'Siswa'
          : sale.studentClass || 'Umum';

      const paymentLabel =
        sale.paymentMethod === 'midtrans'
          ? `${sale.midtransPaymentType || 'Midtrans (QRIS)'}`
          : sale.paymentMethod === 'bank'
          ? 'Transfer (Bank)'
          : 'Tunai (Kas)';

      for (const it of sale.items || []) {
        const matchedProd =
          (it.productId && productById.get(it.productId)) ||
          (it.productCode && productByCode.get(String(it.productCode).toLowerCase())) ||
          null;

        const pCode = it.productCode || matchedProd?.code || '-';
        const pName = it.productName || matchedProd?.name || 'Item Koperasi';
        const pCat = it.category || matchedProd?.category || 'Lainnya';
        const pSize = it.size || matchedProd?.size || 'All Size';
        const pUnit = it.unit || matchedProd?.unit || 'Pcs';
        const itemKey = `${pCode}__${pName}__${pSize}__${pCat}`;

        const qty = Number(it.qty) || 0;
        const unitBase = Number(it.basePrice) || 0;
        const unitSelling = Number(it.sellingPrice) || 0;
        const subBase = Number(it.subtotalBase) || qty * unitBase;
        const subSelling = Number(it.subtotalSelling) || qty * unitSelling;
        const subProfit = Number(it.profit) || subSelling - subBase;

        const rowObj: ItemBuyerRow = {
          invoiceNumber: sale.invoiceNumber,
          date: sale.date,
          buyerName: sale.buyerName,
          buyerType: sale.buyerType || 'student',
          buyerSubLabel,
          studentNis: sale.studentNis || '-',
          itemKey,
          productId: it.productId || matchedProd?.id || '',
          productCode: pCode,
          productName: pName,
          category: pCat,
          size: pSize,
          unit: pUnit,
          qty,
          basePrice: unitBase,
          sellingPrice: unitSelling,
          subtotalBase: subBase,
          subtotalSelling: subSelling,
          profit: subProfit,
          paymentMethod: sale.paymentMethod,
          paymentLabel,
          cashierName: sale.cashierName || 'Kasir Koperasi',
          saleObj: sale
        };

        allFlatRows.push(rowObj);

        let grp = groupsMap.get(itemKey);
        if (!grp) {
          grp = {
            itemKey,
            productId: it.productId || matchedProd?.id || '',
            productCode: pCode,
            productName: pName,
            category: pCat,
            size: pSize,
            unit: pUnit,
            invoiceSet: new Set<string>(),
            txCount: 0,
            totalQty: 0,
            basePrice: unitBase,
            sellingPrice: unitSelling,
            totalBaseAmount: 0,
            totalSellingAmount: 0,
            totalProfit: 0,
            kasQty: 0,
            kasAmount: 0,
            bankQty: 0,
            bankAmount: 0,
            midtransQty: 0,
            midtransAmount: 0,
            currentStock: matchedProd ? Number(matchedProd.stock) || 0 : null,
            isNonStock: Boolean(matchedProd?.isNonStock),
            buyers: []
          };
          groupsMap.set(itemKey, grp);
        }

        grp.invoiceSet.add(sale.invoiceNumber);
        grp.txCount = grp.invoiceSet.size;
        grp.totalQty += qty;
        grp.totalBaseAmount += subBase;
        grp.totalSellingAmount += subSelling;
        grp.totalProfit += subProfit;
        // Keep latest unit prices for display
        if (unitBase > 0) grp.basePrice = unitBase;
        if (unitSelling > 0) grp.sellingPrice = unitSelling;

        if (sale.paymentMethod === 'midtrans') {
          grp.midtransQty += qty;
          grp.midtransAmount += subSelling;
        } else if (sale.paymentMethod === 'bank') {
          grp.bankQty += qty;
          grp.bankAmount += subSelling;
        } else {
          grp.kasQty += qty;
          grp.kasAmount += subSelling;
        }

        grp.buyers.push(rowObj);
      }
    }

    const allGroups = Array.from(groupsMap.values());
    const availableDropdownItems = allGroups
      .map(g => ({
        itemKey: g.itemKey,
        label: `[${g.category}] ${g.productName} (${g.size}) — ${g.productCode} (${g.totalQty} ${g.unit})`
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));

    const q = itemReportSearch.trim().toLowerCase();

    const filteredGroups = allGroups.filter(g => {
      if (itemReportProductKey !== 'Semua' && g.itemKey !== itemReportProductKey) {
        return false;
      }
      if (!q) return true;
      const matchItem =
        g.productName.toLowerCase().includes(q) ||
        g.productCode.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.size.toLowerCase().includes(q);
      const matchBuyer = g.buyers.some(
        b =>
          b.buyerName.toLowerCase().includes(q) ||
          b.invoiceNumber.toLowerCase().includes(q) ||
          b.buyerSubLabel.toLowerCase().includes(q)
      );
      return matchItem || matchBuyer;
    });

    filteredGroups.sort((a, b) => {
      if (itemReportSortBy === 'omzet_desc') {
        return b.totalSellingAmount - a.totalSellingAmount || b.totalQty - a.totalQty;
      }
      if (itemReportSortBy === 'profit_desc') {
        return b.totalProfit - a.totalProfit || b.totalQty - a.totalQty;
      }
      if (itemReportSortBy === 'name_asc') {
        return a.productName.localeCompare(b.productName, 'id');
      }
      // default qty_desc
      return b.totalQty - a.totalQty || b.totalSellingAmount - a.totalSellingAmount;
    });

    const filteredFlatRows = allFlatRows.filter(r => {
      if (itemReportProductKey !== 'Semua' && r.itemKey !== itemReportProductKey) {
        return false;
      }
      if (!q) return true;
      return (
        r.productName.toLowerCase().includes(q) ||
        r.productCode.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.size.toLowerCase().includes(q) ||
        r.buyerName.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.buyerSubLabel.toLowerCase().includes(q)
      );
    });

    const uniqueInvoices = new Set<string>();
    let totalQty = 0;
    let totalBase = 0;
    let totalSelling = 0;
    let totalProfit = 0;
    let totalKas = 0;
    let totalBank = 0;
    let totalMidtrans = 0;

    for (const r of filteredFlatRows) {
      uniqueInvoices.add(r.invoiceNumber);
      totalQty += r.qty;
      totalBase += r.subtotalBase;
      totalSelling += r.subtotalSelling;
      totalProfit += r.profit;
      if (r.paymentMethod === 'midtrans') {
        totalMidtrans += r.subtotalSelling;
      } else if (r.paymentMethod === 'bank') {
        totalBank += r.subtotalSelling;
      } else {
        totalKas += r.subtotalSelling;
      }
    }

    return {
      availableDropdownItems,
      itemSummaries: filteredGroups,
      flatItemRows: filteredFlatRows,
      totals: {
        uniqueItemsCount: filteredGroups.length,
        txCount: uniqueInvoices.size,
        totalQty,
        totalBase,
        totalSelling,
        totalProfit,
        totalKas,
        totalBank,
        totalMidtrans
      }
    };
  }, [filteredDailySales, products, itemReportSearch, itemReportProductKey, itemReportSortBy]);

  // Financial Report Calculations (Sales + Bookkeeping Integration + Category Exclusion Checklist)
  const financialSales = useMemo(() => {
    const periodSales = financialAllPeriods
      ? sales
      : sales.filter(s => s.date.startsWith(financialMonth));

    if (excludedFinancialCategories.length === 0) return periodSales;

    const filtered: KoperasiSaleTransaction[] = [];
    for (const s of periodSales) {
      const matchedItems = (s.items || []).filter(
        it =>
          !excludedFinancialCategories.some(
            ex => ex.toLowerCase() === String(it.category || '').toLowerCase()
          )
      );
      if (matchedItems.length === 0) continue;

      let subQty = 0;
      let subBase = 0;
      let subSelling = 0;
      let subProfit = 0;
      for (const it of matchedItems) {
        const qty = Number(it.qty) || 0;
        const b = Number(it.subtotalBase) || qty * (Number(it.basePrice) || 0);
        const sel = Number(it.subtotalSelling) || qty * (Number(it.sellingPrice) || 0);
        subQty += qty;
        subBase += b;
        subSelling += sel;
        subProfit += sel - b;
      }
      filtered.push({
        ...s,
        items: matchedItems,
        totalQty: subQty,
        totalBaseAmount: subBase,
        totalAmount: subSelling,
        totalProfit: subProfit
      });
    }
    return filtered;
  }, [sales, financialMonth, financialAllPeriods, excludedFinancialCategories]);

  const koperasiLedgerTransactions = useMemo(() => {
    const validInvoiceSet = new Set(financialSales.map(s => s.invoiceNumber));
    const allSalesInvoiceSet = new Set(sales.map(s => s.invoiceNumber));

    return treasurerTransactions.filter(tx => {
      if (
        tx.id === 'tx-bnd-1793771771048' ||
        tx.noBukti === 'tx-bnd-1793771771048' ||
        tx.category === 'SPARIFDA MART'
      ) {
        return false;
      }
      const isKopCat =
        tx.category === 'Koperasi Sekolah' ||
        String(tx.id || '').startsWith('tx-kop-') ||
        (tx.description && tx.description.toLowerCase().includes('koperasi sekolah')) ||
        (tx.description && tx.description.toLowerCase().includes('kasir koperasi')) ||
        (tx.description && tx.description.toLowerCase().includes('kulakan koperasi'));
      if (!isKopCat) return false;
      if (!financialAllPeriods && !String(tx.date || '').startsWith(financialMonth)) {
        return false;
      }
      if (excludedFinancialCategories.length > 0 && tx.noBukti && allSalesInvoiceSet.has(tx.noBukti)) {
        if (!validInvoiceSet.has(tx.noBukti)) return false;
      }
      return true;
    });
  }, [treasurerTransactions, financialMonth, financialAllPeriods, excludedFinancialCategories, financialSales, sales]);

  const financialSummary = useMemo(() => {
    let omzetSelling = 0;
    let hppBase = 0;
    let grossProfit = 0;
    let kasSales = 0;
    let bankSales = 0;
    let midtransSales = 0;

    for (const s of financialSales) {
      omzetSelling += Number(s.totalAmount) || 0;
      hppBase += Number(s.totalBaseAmount) || 0;
      grossProfit += Number(s.totalProfit) || 0;
      if (s.paymentMethod === 'midtrans') {
        midtransSales += Number(s.totalAmount) || 0;
        bankSales += Number(s.totalAmount) || 0;
      } else if (s.paymentMethod === 'bank') {
        bankSales += Number(s.totalAmount) || 0;
      } else {
        kasSales += Number(s.totalAmount) || 0;
      }
    }

    let bkuIncoming = 0;
    let bkuOutgoing = 0;
    for (const tx of koperasiLedgerTransactions) {
      if (tx.type === 'incoming') {
        bkuIncoming += Number(tx.amount) || 0;
      } else {
        bkuOutgoing += Number(tx.amount) || 0;
      }
    }

    return {
      omzetSelling,
      hppBase,
      grossProfit,
      kasSales,
      bankSales,
      midtransSales,
      bkuIncoming,
      bkuOutgoing,
      netCashBalance: bkuIncoming - bkuOutgoing,
      netOperatingProfit: grossProfit - bkuOutgoing
    };
  }, [financialSales, koperasiLedgerTransactions]);

  // Export Daily Sales to Excel
  const handleExportDailySalesExcel = () => {
    const rows: Record<string, string | number>[] = [];
    filteredDailySales.forEach((sale, idx) => {
      const itemsDetail = sale.items
        .map(it => `[${it.category}] ${it.productName} (Uk: ${it.size}) x${it.qty}`)
        .join('; ');
      const categoriesDetail = Array.from(new Set(sale.items.map(it => it.category))).join(', ');
      const sizesDetail = Array.from(new Set(sale.items.map(it => it.size))).join(', ');
      rows.push({
        No: idx + 1,
        'No. Nota / Struk': sale.invoiceNumber,
        Tanggal: sale.date,
        'Kategori Pembeli':
          sale.buyerType === 'teacher' ? 'Guru / Tendik' : sale.buyerType === 'student' ? 'Siswa' : 'Umum',
        'Nama Pembeli': sale.buyerName,
        'Kelas / Jabatan Guru':
          sale.buyerType === 'teacher' ? sale.teacherRole || 'Guru' : sale.studentClass || '-',
        NIS: sale.studentNis || '-',
        'Kategori Atribut': categoriesDetail,
        Ukuran: sizesDetail,
        'Rincian Atribut': itemsDetail,
        'Total Qty': sale.totalQty,
        'Total Harga Dasar / HPP (Rp)': sale.totalBaseAmount,
        'Total Harga Jual / Omzet (Rp)': sale.totalAmount,
        'Laba Bersih (Rp)': sale.totalProfit,
        'Metode Pembayaran':
          sale.paymentMethod === 'midtrans'
            ? `${sale.midtransPaymentType || 'Midtrans (QRIS)'}${sale.midtransOrderId ? ` [${sale.midtransOrderId}]` : ''}`
            : sale.paymentMethod === 'bank'
            ? 'Transfer (Bank)'
            : 'Tunai (Kas)',
        'Petugas Kasir': sale.cashierName,
        'Status Pembukuan Bendahara': 'Tercatat Otomatis di BKU'
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan Penjualan Harian');
    const periodLabel =
      dailyFilterMode === 'single_day'
        ? selectedDate
        : dailyFilterMode === 'date_range'
        ? `${startDate}_sd_${endDate}`
        : 'Semua_Periode';
    XLSX.writeFile(wb, `Laporan_Penjualan_Harian_Koperasi_${periodLabel}.xlsx`);
  };

  // Export Per-Item Sales Report to Excel (2 Sheets: Rekap Per Item & Rincian Transaksi Per Item)
  const handleExportItemSalesExcel = () => {
    const summaryRows = itemSalesReportData.itemSummaries.map((g, idx) => ({
      No: idx + 1,
      'Kode Barcode': g.productCode,
      'Nama Item / Atribut': g.productName,
      Kategori: g.category,
      Ukuran: g.size,
      Satuan: g.unit,
      'Jumlah Nota': g.txCount,
      'Total Qty Terjual': g.totalQty,
      'Sisa Stok Saat Ini': g.isNonStock ? 'Layanan Non-Stok' : g.currentStock ?? '-',
      'Harga Dasar / HPP Satuan (Rp)': g.basePrice,
      'Harga Jual Satuan (Rp)': g.sellingPrice,
      'Total HPP Terjual (Rp)': g.totalBaseAmount,
      'Penjualan Tunai / Kas (Rp)': g.kasAmount,
      'Penjualan Transfer Bank (Rp)': g.bankAmount,
      'Penjualan Midtrans QRIS (Rp)': g.midtransAmount,
      'Total Omzet Penjualan (Rp)': g.totalSellingAmount,
      'Total Laba Bersih Item (Rp)': g.totalProfit
    }));

    const detailRows = itemSalesReportData.flatItemRows.map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.date,
      'No. Nota / Struk': r.invoiceNumber,
      'Kode Barcode': r.productCode,
      'Nama Item / Atribut': r.productName,
      Kategori: r.category,
      Ukuran: r.size,
      'Nama Pembeli': r.buyerName,
      'Kelas / Jabatan': r.buyerSubLabel,
      NIS: r.studentNis,
      Qty: r.qty,
      Satuan: r.unit,
      'Harga Dasar Satuan (Rp)': r.basePrice,
      'Harga Jual Satuan (Rp)': r.sellingPrice,
      'Subtotal HPP (Rp)': r.subtotalBase,
      'Subtotal Harga Jual (Rp)': r.subtotalSelling,
      'Laba Bersih (Rp)': r.profit,
      'Metode Pembayaran': r.paymentLabel,
      'Petugas Kasir': r.cashierName
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Rekap Penjualan Per Item');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'Rincian Transaksi Per Item');
    const periodLabel =
      dailyFilterMode === 'single_day'
        ? selectedDate
        : dailyFilterMode === 'date_range'
        ? `${startDate}_sd_${endDate}`
        : 'Semua_Periode';
    XLSX.writeFile(wb, `Laporan_Penjualan_Per_Item_Koperasi_${periodLabel}.xlsx`);
  };

  // Export Financial Report to Excel
  const handleExportFinancialExcel = () => {
    const summaryRows = [
      { Komponen: 'Total Omzet Penjualan Atribut (Harga Jual)', 'Nominal (Rp)': financialSummary.omzetSelling },
      { Komponen: 'Total Modal Pokok / HPP Atribut Terjual (Harga Dasar)', 'Nominal (Rp)': financialSummary.hppBase },
      { Komponen: 'Laba Kotor Penjualan Atribut (Harga Jual - Harga Dasar)', 'Nominal (Rp)': financialSummary.grossProfit },
      { Komponen: 'Penerimaan Tunai (Buku Pembantu Kas)', 'Nominal (Rp)': financialSummary.kasSales },
      { Komponen: 'Penerimaan Transfer/QRIS (Buku Pembantu Bank)', 'Nominal (Rp)': financialSummary.bankSales },
      { Komponen: 'Total Pemasukan Tercatat di BKU Bendahara (POS Koperasi)', 'Nominal (Rp)': financialSummary.bkuIncoming },
      { Komponen: 'Total Pengeluaran / Kulakan Stok Koperasi di BKU', 'Nominal (Rp)': financialSummary.bkuOutgoing },
      { Komponen: 'Saldo Kas Bersih Koperasi di BKU Bendahara', 'Nominal (Rp)': financialSummary.netCashBalance }
    ];

    const ledgerRows = koperasiLedgerTransactions.map((tx, idx) => ({
      No: idx + 1,
      Tanggal: tx.date,
      'No. Bukti': tx.noBukti || tx.id,
      'Jenis Mutasi': tx.type === 'incoming' ? 'Pemasukan (Kredit)' : 'Pengeluaran (Debit)',
      'Buku Kas': tx.paymentMethod === 'bank' ? 'Bank' : 'Kas Tunai',
      'Uraian Transaksi': tx.description,
      'Nominal (Rp)': tx.amount
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Ringkasan Keuangan');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerRows), 'Mutasi BKU Koperasi');
    XLSX.writeFile(
      wb,
      `Laporan_Keuangan_Koperasi_${financialAllPeriods ? 'Semua_Periode' : financialMonth}.xlsx`
    );
  };

  const parsedFormBase = Number(String(formBasePrice).replace(/[^0-9]/g, '')) || 0;
  const parsedFormSelling = Number(String(formSellingPrice).replace(/[^0-9]/g, '')) || 0;
  const formUnitProfit = parsedFormSelling - parsedFormBase;

  const schoolName = schoolIdentity?.name || "SMP MA'ARIF NU PANDAAN";
  const schoolAddress = schoolIdentity?.address || 'Jl. Raya Pandaan, Kab. Pasuruan, Jawa Timur';

  const handleInstantPrintDailyReport = () => {
    const periodText =
      dailyFilterMode === 'single_day'
        ? selectedDate
        : dailyFilterMode === 'date_range'
        ? `${startDate} s/d ${endDate}`
        : 'Semua Periode';
    const excludeText =
      excludedDailyCategories.length > 0
        ? ` • Kecuali Kategori: ${excludedDailyCategories.join(', ')}`
        : '';
    const filterMeta = `Kategori: ${dailyCategoryFilter}${excludeText} • Ukuran: ${dailySizeFilter}`;

    const rowsHtml = filteredDailySales
      .map((sale, idx) => {
        const itemsText = sale.items
          .map(
            it =>
              `[${it.category}] ${it.productName} (Uk: ${it.size}) x${it.qty} [HPP: Rp ${(it.basePrice || 0).toLocaleString('id-ID')} -> Jual: Rp ${(it.sellingPrice || 0).toLocaleString('id-ID')}]`
          )
          .join('<br/>');
        const buyerSub =
          sale.buyerType === 'teacher'
            ? `<br/><small>${sale.teacherRole || 'Guru'}</small>`
            : sale.studentClass
            ? `<br/><small>Kelas ${sale.studentClass}</small>`
            : '';
        return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${sale.invoiceNumber}</strong></td>
          <td>${sale.date}</td>
          <td><strong>${sale.buyerName}</strong>${buyerSub}</td>
          <td>${itemsText}</td>
          <td style="text-align:center;">${sale.paymentMethod === 'bank' ? 'Bank/QRIS' : 'Kas Tunai'}</td>
          <td style="text-align:right;">Rp ${(sale.totalBaseAmount || 0).toLocaleString('id-ID')}</td>
          <td style="text-align:right;"><strong>Rp ${(sale.totalAmount || 0).toLocaleString('id-ID')}</strong></td>
          <td style="text-align:right;">+Rp ${(sale.totalProfit || 0).toLocaleString('id-ID')}</td>
        </tr>`;
      })
      .join('');

    const css = `
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
      .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
      .title { font-size: 15px; font-weight: bold; text-transform: uppercase; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #000; padding: 5px 6px; font-size: 10.5px; vertical-align: top; }
      th { background: #f0f0f0; text-transform: uppercase; }
    `;

    const html = `
      <div class="header">
        <div class="title">LAPORAN PENJUALAN HARIAN KOPERASI SEKOLAH — ${schoolName}</div>
        <div>${schoolAddress}</div>
        <div style="margin-top:4px;font-weight:bold;">Periode: ${periodText} • ${filterMeta} • Total Nota: ${dailyReportMetrics.txCount} (${dailyReportMetrics.totalQty} Atribut)</div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;">No</th>
            <th>No. Nota</th>
            <th>Tanggal</th>
            <th>Pembeli</th>
            <th>Rincian Atribut (Harga Dasar vs Harga Jual)</th>
            <th>Metode</th>
            <th>Total HPP</th>
            <th>Total Jual</th>
            <th>Laba</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="font-weight:bold;background:#f8f8f8;">
            <td colspan="6" style="text-align:right;">TOTAL AKUMULASI (${dailyReportMetrics.txCount} Transaksi / ${dailyReportMetrics.totalQty} Item):</td>
            <td style="text-align:right;">Rp ${dailyReportMetrics.totalBase.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">Rp ${dailyReportMetrics.totalSelling.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">+Rp ${dailyReportMetrics.totalProfit.toLocaleString('id-ID')}</td>
          </tr>
        </tfoot>
      </table>
    `;
    instantPrintHtmlDocument(html, css, `Laporan_Harian_Koperasi_${periodText}`);
  };

  const handleInstantPrintItemReport = () => {
    const periodText =
      dailyFilterMode === 'single_day'
        ? selectedDate
        : dailyFilterMode === 'date_range'
        ? `${startDate} s/d ${endDate}`
        : 'Semua Periode';
    const excludeText =
      excludedDailyCategories.length > 0
        ? ` • Kecuali Kategori: ${excludedDailyCategories.join(', ')}`
        : '';
    const selectedItemLabel =
      itemReportProductKey === 'Semua'
        ? 'Semua Item'
        : itemSalesReportData.availableDropdownItems.find(i => i.itemKey === itemReportProductKey)?.label ||
          'Item Terpilih';
    const filterMeta = `Item: ${selectedItemLabel} • Kategori: ${dailyCategoryFilter}${excludeText} • Ukuran: ${dailySizeFilter}`;

    const css = `
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
      .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
      .title { font-size: 15px; font-weight: bold; text-transform: uppercase; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #000; padding: 5px 6px; font-size: 10px; vertical-align: top; }
      th { background: #f0f0f0; text-transform: uppercase; }
    `;

    if (itemReportViewMode === 'summary') {
      const rowsHtml = itemSalesReportData.itemSummaries
        .map(
          (g, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${g.productCode}</strong></td>
            <td><strong>${g.productName}</strong></td>
            <td style="text-align:center;">${g.category}</td>
            <td style="text-align:center;">${g.size}</td>
            <td style="text-align:center;">${g.txCount} Nota</td>
            <td style="text-align:center;"><strong>${g.totalQty} ${g.unit}</strong></td>
            <td style="text-align:center;">${g.isNonStock ? 'Non-Stok' : `${g.currentStock ?? '-'} ${g.unit}`}</td>
            <td style="text-align:right;">Rp ${g.basePrice.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">Rp ${g.sellingPrice.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">Rp ${g.totalBaseAmount.toLocaleString('id-ID')}</td>
            <td style="text-align:right;"><strong>Rp ${g.totalSellingAmount.toLocaleString('id-ID')}</strong></td>
            <td style="text-align:right;">+Rp ${g.totalProfit.toLocaleString('id-ID')}</td>
          </tr>`
        )
        .join('');

      const html = `
        <div class="header">
          <div class="title">LAPORAN REKAP PENJUALAN PER ITEM KOPERASI — ${schoolName}</div>
          <div>${schoolAddress}</div>
          <div style="margin-top:4px;font-weight:bold;">Periode: ${periodText} • ${filterMeta} • Total Jenis Item: ${itemSalesReportData.totals.uniqueItemsCount} (${itemSalesReportData.totals.totalQty} Unit Terjual)</div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:28px;">No</th>
              <th>Kode</th>
              <th>Nama Item / Atribut</th>
              <th>Kategori</th>
              <th>Ukuran</th>
              <th>Jml Nota</th>
              <th>Qty Terjual</th>
              <th>Sisa Stok</th>
              <th>HPP Satuan</th>
              <th>Harga Jual</th>
              <th>Total HPP</th>
              <th>Total Omzet</th>
              <th>Total Laba</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="font-weight:bold;background:#f8f8f8;">
              <td colspan="6" style="text-align:right;">TOTAL AKUMULASI (${itemSalesReportData.totals.uniqueItemsCount} Jenis Item / ${itemSalesReportData.totals.txCount} Nota):</td>
              <td style="text-align:center;">${itemSalesReportData.totals.totalQty} Unit</td>
              <td colspan="3" style="text-align:right;">Total Akumulasi Rupiah:</td>
              <td style="text-align:right;">Rp ${itemSalesReportData.totals.totalBase.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">Rp ${itemSalesReportData.totals.totalSelling.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">+Rp ${itemSalesReportData.totals.totalProfit.toLocaleString('id-ID')}</td>
            </tr>
          </tfoot>
        </table>
      `;
      instantPrintHtmlDocument(html, css, `Laporan_Rekap_Per_Item_Koperasi_${periodText}`);
    } else {
      const rowsHtml = itemSalesReportData.flatItemRows
        .map(
          (r, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${r.date}</td>
            <td><strong>${r.invoiceNumber}</strong></td>
            <td><strong>${r.productName}</strong><br/><small>${r.productCode} • [${r.category}] Uk: ${r.size}</small></td>
            <td><strong>${r.buyerName}</strong><br/><small>${r.buyerSubLabel}</small></td>
            <td style="text-align:center;"><strong>${r.qty} ${r.unit}</strong></td>
            <td style="text-align:right;">Rp ${r.basePrice.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">Rp ${r.sellingPrice.toLocaleString('id-ID')}</td>
            <td style="text-align:right;">Rp ${r.subtotalBase.toLocaleString('id-ID')}</td>
            <td style="text-align:right;"><strong>Rp ${r.subtotalSelling.toLocaleString('id-ID')}</strong></td>
            <td style="text-align:right;">+Rp ${r.profit.toLocaleString('id-ID')}</td>
            <td style="text-align:center;">${r.paymentLabel}</td>
          </tr>`
        )
        .join('');

      const html = `
        <div class="header">
          <div class="title">LAPORAN RINCIAN TRANSAKSI PENJUALAN PER ITEM KOPERASI — ${schoolName}</div>
          <div>${schoolAddress}</div>
          <div style="margin-top:4px;font-weight:bold;">Periode: ${periodText} • ${filterMeta} • Total Baris Item: ${itemSalesReportData.flatItemRows.length} (${itemSalesReportData.totals.totalQty} Unit Terjual)</div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:28px;">No</th>
              <th>Tanggal</th>
              <th>No. Nota</th>
              <th>Nama Item / Atribut</th>
              <th>Pembeli</th>
              <th>Qty</th>
              <th>HPP Satuan</th>
              <th>Jual Satuan</th>
              <th>Subtotal HPP</th>
              <th>Subtotal Jual</th>
              <th>Laba</th>
              <th>Metode</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="font-weight:bold;background:#f8f8f8;">
              <td colspan="5" style="text-align:right;">TOTAL AKUMULASI (${itemSalesReportData.flatItemRows.length} Transaksi Item):</td>
              <td style="text-align:center;">${itemSalesReportData.totals.totalQty} Unit</td>
              <td colspan="2"></td>
              <td style="text-align:right;">Rp ${itemSalesReportData.totals.totalBase.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">Rp ${itemSalesReportData.totals.totalSelling.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">+Rp ${itemSalesReportData.totals.totalProfit.toLocaleString('id-ID')}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      `;
      instantPrintHtmlDocument(html, css, `Laporan_Rincian_Per_Item_Koperasi_${periodText}`);
    }
  };

  const handleInstantPrintFinancialReport = () => {
    const periodLabel = financialAllPeriods ? 'Seluruh Periode' : financialMonth;
    const rowsHtml = koperasiLedgerTransactions
      .map(
        (tx, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${tx.date}</td>
          <td><strong>${tx.noBukti || tx.id}</strong></td>
          <td>${tx.category}</td>
          <td>${tx.description}</td>
          <td style="text-align:center;">${tx.paymentMethod === 'bank' ? 'Bank' : 'Kas Tunai'}</td>
          <td style="text-align:right;">${tx.type === 'incoming' ? `Rp ${(tx.amount || 0).toLocaleString('id-ID')}` : '-'}</td>
          <td style="text-align:right;">${tx.type === 'outgoing' ? `Rp ${(tx.amount || 0).toLocaleString('id-ID')}` : '-'}</td>
        </tr>`
      )
      .join('');

    const css = `
      @page { size: A4 portrait; margin: 10mm; }
      body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
      .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
      .title { font-size: 15px; font-weight: bold; text-transform: uppercase; }
      .summary { display: table; width: 100%; border: 1px solid #000; margin-bottom: 10px; }
      .summary-cell { display: table-cell; width: 33.3%; padding: 6px 8px; border-right: 1px solid #000; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #000; padding: 5px 6px; font-size: 10px; vertical-align: top; }
      th { background: #f0f0f0; text-transform: uppercase; }
    `;

    const html = `
      <div class="header">
        <div class="title">LAPORAN KEUANGAN & BKU KOPERASI SEKOLAH — ${schoolName}</div>
        <div>${schoolAddress}</div>
        <div style="margin-top:4px;font-weight:bold;">Periode: ${periodLabel}</div>
      </div>
      <div class="summary">
        <div class="summary-cell">
          <div><strong>1. Laba Rugi Penjualan</strong></div>
          <div>Omzet Jual: Rp ${financialSummary.omzetSelling.toLocaleString('id-ID')}</div>
          <div>Modal HPP: Rp ${financialSummary.hppBase.toLocaleString('id-ID')}</div>
          <div><strong>Laba Kotor: Rp ${financialSummary.grossProfit.toLocaleString('id-ID')}</strong></div>
        </div>
        <div class="summary-cell">
          <div><strong>2. Posisi Kas vs Bank</strong></div>
          <div>Kas Tunai: Rp ${financialSummary.kasSales.toLocaleString('id-ID')}</div>
          <div>Bank/QRIS: Rp ${financialSummary.bankSales.toLocaleString('id-ID')}</div>
        </div>
        <div class="summary-cell" style="border-right:none;">
          <div><strong>3. Mutasi BKU Bendahara</strong></div>
          <div>Pemasukan BKU: +Rp ${financialSummary.bkuIncoming.toLocaleString('id-ID')}</div>
          <div>Pengeluaran BKU: -Rp ${financialSummary.bkuOutgoing.toLocaleString('id-ID')}</div>
          <div><strong>Saldo BKU: Rp ${financialSummary.netCashBalance.toLocaleString('id-ID')}</strong></div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;">No</th>
            <th>Tanggal</th>
            <th>No. Bukti</th>
            <th>POS</th>
            <th>Uraian Pembukuan</th>
            <th>Buku Kas</th>
            <th>Pemasukan</th>
            <th>Pengeluaran</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
    instantPrintHtmlDocument(html, css, `Laporan_Keuangan_Koperasi_${periodLabel}`);
  };

  // =========================================================================
  // EKSPOR EXCEL & CETAK PDF RIWAYAT PENAMBAHAN STOK BARANG KOPERASI
  // =========================================================================
  const getRestockTypeLabel = (type: KoperasiRestockRecord['type']) => {
    if (type === 'initial_stock') return 'Stok Awal Barang Baru';
    if (type === 'manual_adjustment') return 'Penyesuaian Stok Manual';
    return 'Kulakan / Penambahan Stok';
  };

  const handleExportRestockHistoryExcel = () => {
    const rows = filteredRestockHistory.map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.date,
      'No. Bukti / Referensi': r.referenceNumber,
      'Jenis Penambahan': getRestockTypeLabel(r.type),
      'Kode Barcode': r.productCode,
      'Nama Barang / Atribut': r.productName,
      Kategori: r.category,
      Ukuran: r.size,
      'Stok Sebelumnya': r.previousStock,
      'Jumlah Ditambah (+)': r.addedQty,
      'Stok Akhir': r.newStock,
      Satuan: r.unit,
      'Harga Dasar / HPP (Rp)': r.basePrice,
      'Harga Jual (Rp)': r.sellingPrice,
      'Total Nilai Modal Masuk (Rp)': r.totalCost,
      'Supplier / Sumber': r.supplierName || '-',
      'Status BKU Bendahara': r.recordAsExpense
        ? `Tercatat BKU (${r.paymentMethod === 'bank' ? 'Bank' : 'Kas Tunai'})`
        : 'Tidak Dicatat BKU',
      Keterangan: r.notes || '-',
      Petugas: r.createdBy || 'Pengelola Koperasi'
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Riwayat_Tambah_Stok');
    XLSX.writeFile(wb, `Riwayat_Penambahan_Stok_Koperasi_${todayIso}.xlsx`);
  };

  const handlePrintRestockHistoryPdf = () => {
    const periodLabel =
      restockHistoryFilterMode === 'single_day'
        ? `Tanggal ${restockHistorySingleDate}`
        : restockHistoryFilterMode === 'date_range'
        ? `${restockHistoryStartDate} s/d ${restockHistoryEndDate}`
        : 'Seluruh Riwayat Penambahan Stok';

    const rowsHtml = filteredRestockHistory
      .map(
        (r, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="text-align:center;">${r.date}</td>
          <td style="font-family:monospace;font-weight:bold;">${r.referenceNumber}</td>
          <td>${getRestockTypeLabel(r.type)}</td>
          <td><strong>${r.productName}</strong><br/><span style="font-size:9px;color:#555;">Kode: ${r.productCode} • ${r.category} • Uk: ${r.size}</span></td>
          <td style="text-align:center;">${r.previousStock}</td>
          <td style="text-align:center;font-weight:bold;color:#047857;">+${r.addedQty} ${r.unit}</td>
          <td style="text-align:center;font-weight:bold;">${r.newStock} ${r.unit}</td>
          <td style="text-align:right;">Rp ${(r.basePrice || 0).toLocaleString('id-ID')}</td>
          <td style="text-align:right;font-weight:bold;">Rp ${(r.totalCost || 0).toLocaleString('id-ID')}</td>
          <td>${r.supplierName || '-'}${r.notes ? `<br/><span style="font-size:9px;color:#555;">${r.notes}</span>` : ''}</td>
          <td style="text-align:center;">${r.recordAsExpense ? `BKU (${r.paymentMethod === 'bank' ? 'Bank' : 'Kas'})` : 'Non-BKU'}</td>
        </tr>
      `
      )
      .join('');

    const css = `
      @page { size: A4 landscape; margin: 12mm; }
      body { font-family: Arial, sans-serif; color: #111; }
      .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 12px; }
      .title { font-size: 16px; font-weight: bold; }
      .summary { display: table; width: 100%; margin-bottom: 12px; border: 1px solid #000; }
      .summary-cell { display: table-cell; padding: 8px; border-right: 1px solid #000; font-size: 11px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #000; padding: 5px 6px; font-size: 10px; vertical-align: top; }
      th { background: #f0f0f0; text-transform: uppercase; }
    `;

    const html = `
      <div class="header">
        <div class="title">LAPORAN RIWAYAT PENAMBAHAN STOK BARANG KOPERASI — ${schoolName}</div>
        <div>${schoolAddress}</div>
        <div style="margin-top:4px;font-weight:bold;">Periode: ${periodLabel}</div>
      </div>
      <div class="summary">
        <div class="summary-cell">
          <div><strong>Total Transaksi Masuk</strong></div>
          <div>${restockHistoryStats.totalRecords} Kali Penambahan Stok</div>
        </div>
        <div class="summary-cell">
          <div><strong>Total Unit Barang Masuk</strong></div>
          <div>+${restockHistoryStats.totalAddedUnits.toLocaleString('id-ID')} Unit</div>
        </div>
        <div class="summary-cell">
          <div><strong>Total Nilai Modal (HPP) Masuk</strong></div>
          <div>Rp ${restockHistoryStats.totalCostAmount.toLocaleString('id-ID')}</div>
        </div>
        <div class="summary-cell" style="border-right:none;">
          <div><strong>Tercatat Pengeluaran BKU</strong></div>
          <div>${restockHistoryStats.recordedBkuCount} Transaksi (Rp ${restockHistoryStats.recordedBkuAmount.toLocaleString('id-ID')})</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:26px;">No</th>
            <th>Tanggal</th>
            <th>No. Referensi</th>
            <th>Jenis</th>
            <th>Nama Barang / Atribut</th>
            <th>Stok Awal</th>
            <th>Stok Masuk (+)</th>
            <th>Stok Akhir</th>
            <th>Harga Dasar</th>
            <th>Total Modal</th>
            <th>Supplier &amp; Keterangan</th>
            <th>Status BKU</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
    instantPrintHtmlDocument(html, css, `Riwayat_Penambahan_Stok_Koperasi_${todayIso}`);
  };

  const handlePrintSingleRestockSlip = (r: KoperasiRestockRecord) => {
    const css = `
      @page { size: A5 landscape; margin: 10mm; }
      body { font-family: Arial, sans-serif; color: #111; font-size: 11px; }
      .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 10px; }
      .title { font-size: 14px; font-weight: bold; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #000; padding: 6px 8px; font-size: 11px; }
      th { background: #f1f5f9; text-align: left; }
    `;
    const html = `
      <div class="header">
        <div class="title">BUKTI PENAMBAHAN STOK / BARANG MASUK KOPERASI SEKOLAH</div>
        <div><strong>${schoolName}</strong> • ${schoolAddress}</div>
      </div>
      <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
        <div><strong>No. Bukti:</strong> ${r.referenceNumber}</div>
        <div><strong>Tanggal Masuk:</strong> ${r.date}</div>
        <div><strong>Jenis:</strong> ${getRestockTypeLabel(r.type)}</div>
      </div>
      <table>
        <tr>
          <th style="width:30%;">Kode &amp; Nama Barang</th>
          <td><strong>${r.productName}</strong> (Kode: ${r.productCode} • Kategori: ${r.category} • Ukuran: ${r.size})</td>
        </tr>
        <tr>
          <th>Perubahan Jumlah Stok</th>
          <td>Stok Sebelumnya: <strong>${r.previousStock} ${r.unit}</strong> &rarr; Ditambah: <strong style="color:#047857;">+${r.addedQty} ${r.unit}</strong> &rarr; Stok Akhir: <strong>${r.newStock} ${r.unit}</strong></td>
        </tr>
        <tr>
          <th>Harga Dasar (HPP) &amp; Total Modal</th>
          <td>HPP @ Rp ${(r.basePrice || 0).toLocaleString('id-ID')} / ${r.unit} &bull; <strong>Total Nilai Modal: Rp ${(r.totalCost || 0).toLocaleString('id-ID')}</strong> (Harga Jual: Rp ${(r.sellingPrice || 0).toLocaleString('id-ID')})</td>
        </tr>
        <tr>
          <th>Supplier &amp; Catatan</th>
          <td>Supplier: <strong>${r.supplierName || '-'}</strong> ${r.notes ? `• Catatan: ${r.notes}` : ''}</td>
        </tr>
        <tr>
          <th>Status Pembukuan BKU</th>
          <td>${r.recordAsExpense ? `Tercatat sebagai Pengeluaran BKU Bendahara (${r.paymentMethod === 'bank' ? 'Transfer Bank' : 'Kas Tunai'})` : 'Tidak Dicatat sebagai Pengeluaran BKU'}</td>
        </tr>
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:24px;text-align:center;">
        <div style="width:40%;">
          <div>Supplier / Penyerah Barang</div>
          <div style="height:45px;"></div>
          <div>( ${r.supplierName || '........................'} )</div>
        </div>
        <div style="width:40%;">
          <div>Petugas Penerima / Pengelola Koperasi</div>
          <div style="height:45px;"></div>
          <div>( ${r.createdBy || 'Pengelola Koperasi'} )</div>
        </div>
      </div>
    `;
    instantPrintHtmlDocument(html, css, `Bukti_Stok_Masuk_${r.referenceNumber}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner in Bendahara Panel */}
      <div className="bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 rounded-2xl p-5 sm:p-6 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-[11px] uppercase tracking-wider">
              KASIR &amp; KOPERASI BENDAHARA
            </span>
            <span className="text-xs text-emerald-200 font-semibold">
              • Transaksi Langsung &amp; Otomatis Tercatat pada Pembukuan BKU Bendahara
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Kasir Koperasi &amp; Penjualan Atribut Sekolah
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 max-w-3xl">
            Lakukan transaksi penjualan atribut langsung dengan Scan Barcode &amp; Cetak Struk, kelola Harga Dasar (HPP) &amp; Harga Jual, serta pantau riwayat penambahan stok, laporan penjualan harian &amp; keuangan yang otomatis tercatat di Buku Kas Terpadu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setBarcodeProductId(null);
              setShowBarcodeModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-black shadow-md transition cursor-pointer"
          >
            <Barcode className="w-4 h-4" />
            <span>Cetak Label Barcode Atribut</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-semibold print:hidden ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-Navigation Tabs inside Bendahara Panel */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('cashier')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'cashier'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>1. Kasir Transaksi Atribut (POS)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('inventory')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'inventory'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>2. Data Atribut, Harga Dasar &amp; Harga Jual ({products.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('restock_history')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'restock_history'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <History className="w-4 h-4" />
            <span>3. Riwayat Penambahan Stok ({effectiveRestockHistory.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('daily_report')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'daily_report'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>4. Laporan Penjualan Harian</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('item_report')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'item_report'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>5. Laporan Penjualan Per Item</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('financial_report')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              subTab === 'financial_report'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>6. Laporan Keuangan &amp; BKU</span>
          </button>
        </div>

        <button
          type="button"
          onClick={loadKoperasiData}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: KASIR TRANSAKSI LANGSUNG DI PANEL BENDAHARA (POS)        */}
      {/* =================================================================== */}
      {subTab === 'cashier' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:hidden">
          {/* LEFT COLUMN (7/12 or 8/12): BARCODE SCANNER BAR + KATALOG ATRIBUT */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* PANEL PEMINDAI BARCODE CEPAT */}
            <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white rounded-2xl p-4 shadow-md border border-emerald-800/60 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                    <Zap className="w-5 h-5 text-amber-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs sm:text-sm font-black tracking-wide uppercase text-white">
                        Pemindai Barcode Transaksi Cepat (Auto-Add Keranjang)
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/30 border border-emerald-400/40 text-[10px] font-bold text-emerald-200">
                        Ready Scan
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-200/80">
                      Tembak barcode atribut dengan Scanner Laser USB/Wireless, ketik kode lalu Enter, atau gunakan Kamera Pemindai.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsCameraScannerOpen(prev => !prev)}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition shadow cursor-pointer ${
                      isCameraScannerOpen
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    }`}
                  >
                    {isCameraScannerOpen ? (
                      <>
                        <CameraOff className="w-4 h-4" />
                        <span>Tutup Kamera Scan</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-4 h-4" />
                        <span>Scan Kamera Barcode</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (barcodeInput.trim()) {
                    handleProcessBarcodeScan(barcodeInput.trim());
                    setBarcodeInput('');
                  }
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Barcode className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={e => setBarcodeInput(e.target.value.toUpperCase())}
                    placeholder="Arahkan Scanner Barcode ke sini atau ketik kode (misal: ATR-SRG-01) lalu tekan Enter..."
                    className="w-full pl-10 pr-24 py-2.5 rounded-xl bg-slate-950/90 border border-emerald-600/60 focus:border-amber-400 text-white placeholder-slate-400 text-xs sm:text-sm font-mono outline-none"
                  />
                  <button
                    type="submit"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition cursor-pointer"
                  >
                    + Tambah
                  </button>
                </div>

                {lastScannedInfo && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-900/70 border border-emerald-500/40 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="truncate">
                      <span className="font-mono font-bold text-amber-300">
                        {lastScannedInfo.code}
                      </span>{' '}
                      <span className="font-semibold text-white">{lastScannedInfo.name}</span>{' '}
                      <span className="text-emerald-300">({lastScannedInfo.time})</span>
                    </div>
                  </div>
                )}
              </form>

              {isCameraScannerOpen && (
                <div className="bg-slate-950 rounded-xl p-3 border border-emerald-700/60 space-y-2">
                  <div className="flex items-center justify-between text-xs text-emerald-200">
                    <span className="font-bold flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-amber-400" />
                      Arahkan Label Barcode Atribut ke Kotak Pemindai Kamera
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Otomatis masuk keranjang saat terbaca
                    </span>
                  </div>
                  {cameraError ? (
                    <div className="p-4 rounded-lg bg-rose-950/70 border border-rose-700 text-rose-200 text-xs">
                      {cameraError}
                    </div>
                  ) : (
                    <div
                      id="bendahara-camera-barcode-reader"
                      className="w-full max-w-md mx-auto rounded-lg overflow-hidden bg-black min-h-[180px]"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Search & Category Filter Bar */}
            <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={posSearchQuery}
                  onChange={e => setPosSearchQuery(e.target.value)}
                  placeholder="Cari nama atribut sekolah, seragam, ukuran, atau kode barcode..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 text-sm outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {allPosCategories.map(cat => {
                  const isActive = posCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setPosCategory(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                        isActive
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(true)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1 cursor-pointer shrink-0"
                  title="Tambah atau Kelola Kategori Koperasi"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Kategori</span>
                </button>
              </div>
            </div>

            {/* Product Cards Grid */}
            {loading ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-2 text-emerald-600" />
                <p className="text-sm font-semibold">Memuat daftar atribut koperasi sekolah...</p>
              </div>
            ) : activePosProducts.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                <Package className="w-10 h-10 mx-auto mb-2 text-slate-400" />
                <p className="text-base font-bold text-slate-700">Tidak ada atribut ditemukan</p>
                <p className="text-xs text-slate-500 mt-1">
                  Silakan tambahkan atribut baru pada tab &ldquo;2. Data Atribut, Harga Dasar &amp; Harga Jual&rdquo;.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {activePosProducts.map(product => {
                  const inCartItem = cart.find(c => c.product.id === product.id);
                  const isNonStock = Boolean(product.isNonStock);
                  const outOfStock = !isNonStock && product.stock <= 0;
                  const unitProfit = (product.sellingPrice || 0) - (product.basePrice || 0);
                  return (
                    <div
                      key={product.id}
                      onClick={() => !outOfStock && addToCart(product)}
                      className={`group bg-white rounded-2xl border transition-all p-4 flex flex-col justify-between relative ${
                        outOfStock
                          ? 'border-slate-200 opacity-60 cursor-not-allowed'
                          : inCartItem
                          ? 'border-emerald-600 ring-2 ring-emerald-500/20 shadow-md cursor-pointer'
                          : 'border-slate-200 hover:border-emerald-500 hover:shadow-md cursor-pointer'
                      }`}
                    >
                      {inCartItem && (
                        <div className="absolute -top-2 -right-2 bg-emerald-600 text-white text-xs font-black px-2.5 py-0.5 rounded-lg shadow">
                          {inCartItem.qty}x di Keranjang
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono text-[11px] font-bold flex items-center gap-1">
                            <Barcode className="w-3 h-3 text-emerald-700" />
                            {product.code}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[11px] font-bold">
                              {product.category}
                            </span>
                            {product.size && product.size !== '-' && (
                              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 text-[11px] font-extrabold">
                                Uk: {product.size}
                              </span>
                            )}
                          </div>
                        </div>

                        <h3 className="font-bold text-slate-900 text-sm leading-snug group-hover:text-emerald-800 transition-colors">
                          {product.name}
                        </h3>

                        {/* Mini Visual Barcode Strip on Card */}
                        <div className="mt-2 pt-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                          <div className="w-28">
                            <Code128BarcodeSvg value={product.code} height={18} showText={false} />
                          </div>
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setBarcodeProductId(product.id);
                              setShowBarcodeModal(true);
                            }}
                            className="text-[10px] font-bold text-slate-600 hover:text-emerald-700 flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 shadow-2xs cursor-pointer"
                            title="Cetak Stiker Barcode untuk Atribut Ini"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Label</span>
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-end justify-between gap-2">
                        <div>
                          <div className="text-[10px] text-slate-400 font-medium">
                            HPP: Rp {(product.basePrice || 0).toLocaleString('id-ID')} • Laba: +Rp{' '}
                            {unitProfit.toLocaleString('id-ID')}
                          </div>
                          <div className="text-base font-black text-emerald-700">
                            Rp {(product.sellingPrice || 0).toLocaleString('id-ID')}
                            <span className="text-xs font-normal text-slate-500">
                              {' '}
                              / {product.unit}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1.5">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                              isNonStock
                                ? 'bg-indigo-100 text-indigo-800'
                                : outOfStock
                                ? 'bg-rose-100 text-rose-700'
                                : product.stock <= 10
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isNonStock
                              ? 'Tanpa Stok (Unlimit)'
                              : outOfStock
                              ? 'Stok Habis'
                              : `Stok: ${product.stock} ${product.unit}`}
                          </span>

                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={e => {
                              e.stopPropagation();
                              addToCart(product);
                            }}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              outOfStock
                                ? 'bg-slate-200 text-slate-400'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Pilih</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN (5/12 or 4/12): KERANJANG KASIR & PEMBAYARAN LANGSUNG */}
          <div className="lg:col-span-5 xl:col-span-4 bg-white rounded-2xl shadow-md border border-slate-200 overflow-hidden sticky top-6">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Receipt className="w-5 h-5 text-emerald-400" />
                <div>
                  <h2 className="font-black text-sm sm:text-base">KERANJANG TRANSAKSI KASIR</h2>
                  <p className="text-[11px] text-slate-400">
                    Otomatis tercatat di Buku Kas Terpadu (BKU)
                  </p>
                </div>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs text-rose-300 hover:text-rose-200 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Kosongkan</span>
                </button>
              )}
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* 1. Data Pembeli (Siswa / Guru / Umum) */}
              <div className="space-y-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Identitas Pembeli
                  </label>
                  <div className="flex rounded-lg bg-slate-200 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setBuyerType('student')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        buyerType === 'student'
                          ? 'bg-white text-emerald-800 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Siswa
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuyerType('teacher')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        buyerType === 'teacher'
                          ? 'bg-white text-indigo-800 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Guru ({allTeachers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuyerType('general')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        buyerType === 'general'
                          ? 'bg-white text-emerald-800 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Umum / Baru
                    </button>
                  </div>
                </div>

                {buyerType === 'student' ? (
                  <div className="relative">
                    {selectedStudent ? (
                      <div className="flex items-center justify-between bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-2">
                        <div>
                          <div className="text-xs font-extrabold text-emerald-950">
                            {selectedStudent.name}
                          </div>
                          <div className="text-[11px] text-emerald-700 font-medium">
                            NIS: {selectedStudent.nis} • Kelas {selectedStudent.class}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudent(null);
                            setStudentSearch('');
                          }}
                          className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="relative">
                          <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={studentSearch}
                            onFocus={() => setShowStudentDropdown(true)}
                            onChange={e => {
                              setStudentSearch(e.target.value);
                              setShowStudentDropdown(true);
                            }}
                            placeholder="Cari nama siswa, NIS, kelas (atau nama guru)..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm outline-none focus:border-emerald-600"
                          />
                        </div>
                        {showStudentDropdown &&
                          (filteredStudents.length > 0 ||
                            (studentSearch.trim().length >= 2 && filteredTeachers.length > 0)) && (
                            <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto">
                              {filteredStudents.map(st => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedStudent(st);
                                    setStudentSearch(st.name);
                                    setShowStudentDropdown(false);
                                  }}
                                  className="w-full text-left px-3.5 py-2 hover:bg-emerald-50 border-b border-slate-100 last:border-none flex items-center justify-between cursor-pointer"
                                >
                                  <div>
                                    <div className="text-xs font-bold text-slate-800">{st.name}</div>
                                    <div className="text-[11px] text-slate-500">NIS: {st.nis}</div>
                                  </div>
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold">
                                    Kelas {st.class}
                                  </span>
                                </button>
                              ))}

                              {studentSearch.trim().length >= 2 && filteredTeachers.length > 0 && (
                                <>
                                  <div className="px-3 py-1 bg-indigo-50 text-[10px] font-extrabold uppercase tracking-wider text-indigo-800 border-y border-indigo-100">
                                    Data Guru Ditemukan (Klik untuk Pilih Guru)
                                  </div>
                                  {filteredTeachers.slice(0, 6).map(tch => (
                                    <button
                                      key={`cross-tch-${tch.id}`}
                                      type="button"
                                      onClick={() => {
                                        setBuyerType('teacher');
                                        setSelectedTeacher(tch);
                                        setTeacherSearch(tch.name);
                                        setShowStudentDropdown(false);
                                      }}
                                      className="w-full text-left px-3.5 py-2 hover:bg-indigo-50 border-b border-slate-100 last:border-none flex items-center justify-between cursor-pointer"
                                    >
                                      <div>
                                        <div className="text-xs font-bold text-indigo-950">{tch.name}</div>
                                        <div className="text-[11px] text-indigo-700">{tch.roleLabel}</div>
                                      </div>
                                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                        Guru
                                      </span>
                                    </button>
                                  ))}
                                </>
                              )}
                            </div>
                          )}
                      </>
                    )}
                  </div>
                ) : buyerType === 'teacher' ? (
                  <div className="relative">
                    {selectedTeacher ? (
                      <div className="flex items-center justify-between bg-indigo-50 border border-indigo-300 rounded-xl px-3 py-2">
                        <div>
                          <div className="text-xs font-extrabold text-indigo-950">
                            {selectedTeacher.name}
                          </div>
                          <div className="text-[11px] text-indigo-700 font-medium">
                            {selectedTeacher.roleLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTeacher(null);
                            setTeacherSearch('');
                          }}
                          className="p-1 text-indigo-700 hover:bg-indigo-100 rounded-lg cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="relative">
                          <User className="w-4 h-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={teacherSearch}
                            onFocus={() => setShowTeacherDropdown(true)}
                            onChange={e => {
                              setTeacherSearch(e.target.value);
                              setShowTeacherDropdown(true);
                            }}
                            placeholder="Ketik nama guru, wali kelas, atau mata pelajaran..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs sm:text-sm outline-none focus:border-indigo-600"
                          />
                        </div>
                        {showTeacherDropdown && filteredTeachers.length > 0 && (
                          <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto">
                            {filteredTeachers.map(tch => (
                              <button
                                key={tch.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTeacher(tch);
                                  setTeacherSearch(tch.name);
                                  setShowTeacherDropdown(false);
                                }}
                                className="w-full text-left px-3.5 py-2 hover:bg-indigo-50 border-b border-slate-100 last:border-none flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 truncate">{tch.name}</div>
                                  <div className="text-[11px] text-slate-500 truncate">{tch.roleLabel}</div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold shrink-0">
                                  {tch.badgeText}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={generalBuyerName}
                      onChange={e => setGeneralBuyerName(e.target.value)}
                      placeholder="Nama Pembeli / Siswa Baru..."
                      className="col-span-2 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm outline-none focus:border-emerald-600"
                    />
                    <input
                      type="text"
                      value={generalBuyerClass}
                      onChange={e => setGeneralBuyerClass(e.target.value)}
                      placeholder="Kelas/Ket (Opsional)"
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                )}
              </div>

              {/* 2. Daftar Item di Keranjang */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  <span>Daftar Atribut Dibeli ({cartSummary.totalQty} Item)</span>
                  <span>Subtotal</span>
                </div>

                {cart.length === 0 ? (
                  <div className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center text-slate-400">
                    <ShoppingBag className="w-8 h-8 mx-auto mb-1.5 opacity-60" />
                    <p className="text-xs font-semibold">
                      Scan barcode atribut atau klik kartu produk di sebelah kiri untuk menambahkan ke keranjang.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white max-h-64 overflow-y-auto">
                    {cart.map(item => {
                      const sub = item.qty * (item.product.sellingPrice || 0);
                      return (
                        <div key={item.product.id} className="p-3 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {item.product.name}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-[10px] text-emerald-700 font-bold">
                                {item.product.code}
                              </span>
                              <span>•</span>
                              <span>Uk: {item.product.size}</span>
                              <span>•</span>
                              <span>
                                @ Rp {(item.product.sellingPrice || 0).toLocaleString('id-ID')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.product.id, item.qty - 1)}
                              className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={item.product.isNonStock ? undefined : item.product.stock}
                              value={item.qty}
                              onChange={e =>
                                updateCartQty(item.product.id, parseInt(e.target.value, 10) || 1)
                              }
                              className="w-12 text-center text-xs font-bold border border-slate-300 rounded-lg py-1"
                            />
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.product.id, item.qty + 1)}
                              className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="text-right min-w-[82px]">
                            <div className="text-xs font-extrabold text-slate-900">
                              Rp {sub.toLocaleString('id-ID')}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.product.id)}
                              className="text-[10px] text-rose-600 hover:underline font-semibold cursor-pointer"
                            >
                              Hapus
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Metode Pembayaran & Uang Diterima */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                    Metode Pembayaran (Masuk Pembukuan Bendahara)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('kas')}
                      className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        paymentMethod === 'kas'
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-900 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Wallet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Tunai (Kas)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('bank')}
                      className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        paymentMethod === 'bank'
                          ? 'bg-blue-50 border-blue-600 text-blue-900 ring-2 ring-blue-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>Transfer Bank</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('midtrans')}
                      className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        paymentMethod === 'midtrans'
                          ? 'bg-indigo-50 border-indigo-600 text-indigo-950 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>Midtrans QRIS</span>
                    </button>
                  </div>
                </div>

                {paymentMethod === 'midtrans' && (
                  <div className="p-3 rounded-xl bg-indigo-50/90 border border-indigo-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                        <QrCode className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Gateway Midtrans (QRIS / GoPay / VA Bank)</span>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                        Otomatis BKU Bank
                      </span>
                    </div>
                    <p className="text-[11px] text-indigo-800 leading-relaxed">
                      Klik tombol bayar di bawah untuk menampilkan kode QRIS / Virtual Account Midtrans. Setelah pembayaran terkonfirmasi, struk otomatis tercetak &amp; masuk Buku Pembantu Bank Bendahara.
                    </p>
                  </div>
                )}

                {paymentMethod === 'kas' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600">
                      Uang Tunai Diterima (Rp)
                    </label>
                    <input
                      type="text"
                      value={
                        cashReceivedInput
                          ? Number(String(cashReceivedInput).replace(/[^0-9]/g, '') || 0).toLocaleString('id-ID')
                          : ''
                      }
                      onChange={e => setCashReceivedInput(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Masukkan nominal uang diterima..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-extrabold text-base text-slate-900 focus:border-emerald-600 outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCashReceivedInput(String(cartSummary.totalSelling))}
                        className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[11px] font-bold cursor-pointer"
                      >
                        Uang Pas
                      </button>
                      {[50000, 100000, 150000, 200000, 300000, 500000].map(nom => (
                        <button
                          key={nom}
                          type="button"
                          onClick={() => setCashReceivedInput(String(nom))}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          {nom / 1000}rb
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      Petugas Kasir / Bendahara
                    </label>
                    <input
                      type="text"
                      value={cashierName}
                      onChange={e => setCashierName(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      Catatan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="Ket. ukuran/pesan..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Ringkasan Total, HPP/Laba & Kembalian */}
              <div className="bg-emerald-950 text-white p-4 rounded-2xl space-y-2">
                <div className="flex items-center justify-between text-xs text-emerald-200">
                  <span>Total Item ({cartSummary.totalQty} Unit)</span>
                  <span>
                    HPP: Rp {cartSummary.totalBase.toLocaleString('id-ID')} • Laba: +Rp{' '}
                    {cartSummary.totalProfit.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-base sm:text-lg font-black">
                  <span>TOTAL TAGIHAN</span>
                  <span className="text-amber-300">
                    Rp {cartSummary.totalSelling.toLocaleString('id-ID')}
                  </span>
                </div>
                {paymentMethod === 'kas' && (
                  <div className="flex items-center justify-between text-xs pt-1.5 border-t border-emerald-800/80">
                    <span className="text-emerald-200">Uang Kembalian</span>
                    <span className="font-black text-sm text-emerald-300">
                      Rp {changeAmount.toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
              </div>

              <div className="bg-slate-50 px-3 py-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPrintOnCheckout}
                    onChange={e => setAutoPrintOnCheckout(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Langsung Cetak Struk Thermal (Render Cepat)</span>
                </label>
                <select
                  value={receiptFormat}
                  onChange={e => setReceiptFormat(e.target.value as 'thermal58' | 'thermal80' | 'a5')}
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                >
                  <option value="thermal58">Thermal 58mm</option>
                  <option value="thermal80">Thermal 80mm</option>
                  <option value="a5">Nota A5</option>
                </select>
              </div>

              <button
                type="button"
                disabled={submittingSale || cart.length === 0}
                onClick={handleCheckout}
                className={`w-full py-3.5 px-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-lg transition cursor-pointer ${
                  submittingSale || cart.length === 0
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                    : paymentMethod === 'midtrans'
                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {paymentMethod === 'midtrans' ? (
                  <QrCode className="w-4 h-4" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>
                  {submittingSale
                    ? 'Memproses Transaksi...'
                    : paymentMethod === 'midtrans'
                    ? 'BAYAR VIA MIDTRANS (QRIS / VA) & CETAK STRUK'
                    : 'PROSES TRANSAKSI & CETAK STRUK'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: DATA ATRIBUT, HARGA DASAR & HARGA JUAL, STOK & BARCODE   */}
      {/* =================================================================== */}
      {subTab === 'inventory' && (
        <div className="space-y-5">
          {/* Inventory Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-xs font-bold text-slate-500 uppercase">Jenis &amp; Total Stok Atribut</div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {inventoryStats.productCount} Jenis{' '}
                <span className="text-sm font-bold text-emerald-700">
                  ({inventoryStats.totalItems.toLocaleString('id-ID')} Unit)
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Siap dijual &amp; dipindai dengan barcode di Kasir
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-xs font-bold text-slate-500 uppercase">
                Nilai Modal Persediaan (Harga Dasar)
              </div>
              <div className="text-2xl font-black text-slate-800 mt-1">
                Rp {inventoryStats.totalBaseAsset.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Total Stok × Harga Dasar (HPP)
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-xs font-bold text-emerald-700 uppercase">
                Nilai Jual Persediaan (Harga Jual)
              </div>
              <div className="text-2xl font-black text-emerald-700 mt-1">
                Rp {inventoryStats.totalSellingAsset.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Total Stok × Harga Jual Koperasi
              </div>
            </div>

            <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <div className="text-xs font-bold text-emerald-800 uppercase">
                Potensi Laba Persediaan
              </div>
              <div className="text-2xl font-black text-emerald-900 mt-1">
                Rp {inventoryStats.potentialProfit.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-emerald-700 mt-1">
                Selisih Harga Jual dikurangi Harga Dasar
              </div>
            </div>
          </div>

          {/* Filter & Add Product Button */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={inventorySearch}
                  onChange={e => setInventorySearch(e.target.value)}
                  placeholder="Cari nama atribut, kode barcode, atau kategori..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <select
                value={inventoryCategory}
                onChange={e => setInventoryCategory(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold bg-white"
              >
                <option value="Semua">Semua Kategori</option>
                {availableCategories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCategoryManager(true)}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4 text-emerald-700" />
                <span>Tambah Kategori</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBarcodeProductId(null);
                  setShowBarcodeModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <Barcode className="w-4 h-4 text-emerald-700" />
                <span>Cetak Massal Barcode</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRestockHistoryProductId('ALL');
                  setSubTab('restock_history');
                }}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold shadow-2xs transition cursor-pointer"
                title="Lihat Riwayat Penambahan Stok & Kulakan Barang Koperasi"
              >
                <History className="w-4 h-4 text-amber-700" />
                <span>Riwayat Penambahan Stok ({effectiveRestockHistory.length})</span>
              </button>

              <button
                type="button"
                onClick={openAddFotocopyNonStockForm}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-extrabold shadow-2xs transition cursor-pointer"
                title="Input Barang/Jasa Tanpa Input Stok untuk Transaksi Foto Copy"
              >
                <Plus className="w-4 h-4 text-indigo-700" />
                <span>Input Foto Copy (Tanpa Stok)</span>
              </button>

              <button
                type="button"
                onClick={openAddProductForm}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Atribut &amp; Harga</span>
              </button>
            </div>
          </div>

          {/* Product Inventory Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-extrabold uppercase text-[11px] border-b border-slate-200">
                    <th className="p-3.5">Barcode &amp; Kode</th>
                    <th className="p-3.5">Nama Atribut Sekolah</th>
                    <th className="p-3.5 text-center">Kategori &amp; Ukuran</th>
                    <th className="p-3.5 text-right bg-amber-50/60">Harga Dasar / HPP</th>
                    <th className="p-3.5 text-right bg-emerald-50/60">Harga Jual</th>
                    <th className="p-3.5 text-right">Laba / Unit</th>
                    <th className="p-3.5 text-center">Stok</th>
                    <th className="p-3.5 text-center">Aksi &amp; Barcode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredProducts.map(prod => {
                    const unitProfit = (prod.sellingPrice || 0) - (prod.basePrice || 0);
                    const marginPct =
                      prod.basePrice > 0
                        ? Math.round((unitProfit / prod.basePrice) * 100)
                        : 0;
                    return (
                      <tr key={prod.id} className="hover:bg-slate-50/80">
                        <td className="p-3.5 w-40">
                          <div className="bg-white p-1.5 rounded-lg border border-slate-200 shadow-2xs">
                            <Code128BarcodeSvg value={prod.code} height={24} showText={true} />
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{prod.name}</div>
                          {prod.description && (
                            <div className="text-xs text-slate-500 mt-0.5">{prod.description}</div>
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-bold">
                            {prod.category}
                          </span>
                          <div className="text-xs font-extrabold text-indigo-700 mt-1">
                            Ukuran: {prod.size}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-bold text-slate-700 bg-amber-50/30">
                          Rp {(prod.basePrice || 0).toLocaleString('id-ID')}
                          <div className="text-[10px] text-slate-400 font-normal">
                            Modal / {prod.unit}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-black text-emerald-700 bg-emerald-50/30">
                          Rp {(prod.sellingPrice || 0).toLocaleString('id-ID')}
                          <div className="text-[10px] text-emerald-600 font-normal">
                            Jual / {prod.unit}
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <div
                            className={`font-extrabold ${
                              unitProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            +Rp {unitProfit.toLocaleString('id-ID')}
                          </div>
                          <div className="text-[10px] text-slate-400 font-semibold">
                            Margin {marginPct}%
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          {prod.isNonStock ? (
                            <span className="inline-block px-2.5 py-1 rounded-lg text-xs font-black bg-indigo-100 text-indigo-800">
                              Tanpa Stok (Unlimit)
                            </span>
                          ) : (
                            <span
                              className={`inline-block px-2.5 py-1 rounded-lg text-xs font-black ${
                                prod.stock <= 0
                                  ? 'bg-rose-100 text-rose-800'
                                  : prod.stock <= 10
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {prod.stock} {prod.unit}
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setBarcodeProductId(prod.id);
                                setShowBarcodeModal(true);
                              }}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="Cetak Stiker Barcode Atribut Ini"
                            >
                              <Barcode className="w-4 h-4" />
                            </button>
                            {!prod.isNonStock && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRestockProduct(prod);
                                    setRestockQty('20');
                                    setRestockBasePrice(String(prod.basePrice || 0));
                                    setRestockSellingPrice(String(prod.sellingPrice || 0));
                                    setRestockRecordExpense(true);
                                    setRestockDate(todayIso);
                                    setRestockNotes('');
                                  }}
                                  className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                                  title="Tambah Stok / Kulakan Atribut"
                                >
                                  <PackagePlus className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRestockHistoryProductId(prod.id);
                                    setRestockHistoryFilterMode('all');
                                    setSubTab('restock_history');
                                  }}
                                  className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 cursor-pointer"
                                  title="Lihat Riwayat Penambahan Stok Barang Ini"
                                >
                                  <History className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditProductForm(prod)}
                              className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer"
                              title="Edit Harga Dasar, Harga Jual & Nama Atribut"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(prod)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="Hapus Atribut"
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
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: RIWAYAT PENAMBAHAN STOK BARANG KOPERASI SEKOLAH          */}
      {/* =================================================================== */}
      {subTab === 'restock_history' && (
        <div className="space-y-5">
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-xs font-bold text-slate-500 uppercase">
                Total Transaksi Penambahan Stok
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {restockHistoryStats.totalRecords.toLocaleString('id-ID')} Kali
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Riwayat kulakan, stok awal &amp; penyesuaian stok
              </div>
            </div>

            <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <div className="text-xs font-bold text-emerald-800 uppercase">
                Total Unit Barang Masuk (+Stok)
              </div>
              <div className="text-2xl font-black text-emerald-800 mt-1">
                +{restockHistoryStats.totalAddedUnits.toLocaleString('id-ID')} Unit
              </div>
              <div className="text-[11px] text-emerald-700 mt-1">
                Akumulasi jumlah barang masuk pada filter aktif
              </div>
            </div>

            <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200 shadow-xs">
              <div className="text-xs font-bold text-amber-800 uppercase">
                Total Nilai Modal / Kulakan Masuk
              </div>
              <div className="text-2xl font-black text-amber-900 mt-1">
                Rp {restockHistoryStats.totalCostAmount.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-amber-700 mt-1">
                Jumlah Unit Masuk × Harga Dasar (HPP)
              </div>
            </div>

            <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-200 shadow-xs">
              <div className="text-xs font-bold text-indigo-800 uppercase">
                Tercatat Pengeluaran di BKU Bendahara
              </div>
              <div className="text-2xl font-black text-indigo-900 mt-1">
                Rp {restockHistoryStats.recordedBkuAmount.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-indigo-700 mt-1">
                {restockHistoryStats.recordedBkuCount} Transaksi kulakan masuk Buku Kas Umum
              </div>
            </div>
          </div>

          {/* Quick Add Stock Bar */}
          <div className="bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-900 text-white p-4 rounded-2xl shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-black flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-amber-300" />
                <span>Tambah Stok / Kulakan Barang Koperasi Baru</span>
              </div>
              <p className="text-xs text-emerald-100 mt-0.5">
                Pilih barang untuk menambah stok baru. Setiap penambahan stok otomatis tercatat ke riwayat dan dapat dicetak bukti barang masuknya.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                value={quickRestockProductId}
                onChange={e => setQuickRestockProductId(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-white text-slate-900 text-xs sm:text-sm font-bold min-w-[260px] outline-none"
              >
                <option value="">-- Pilih Barang / Atribut Untuk Tambah Stok --</option>
                {products
                  .filter(p => !p.isNonStock)
                  .map(p => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name} (Uk: {p.size}) • Stok Saat Ini: {p.stock} {p.unit}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const target =
                    products.find(p => p.id === quickRestockProductId) ||
                    products.find(p => !p.isNonStock);
                  if (!target) {
                    showMessage('error', 'Belum ada data barang dengan stok.');
                    return;
                  }
                  setRestockProduct(target);
                  setRestockQty('20');
                  setRestockBasePrice(String(target.basePrice || 0));
                  setRestockSellingPrice(String(target.sellingPrice || 0));
                  setRestockRecordExpense(true);
                  setRestockDate(todayIso);
                  setRestockNotes('');
                }}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-black shadow-sm transition cursor-pointer shrink-0"
              >
                <PackagePlus className="w-4 h-4" />
                <span>+ Input Penambahan Stok</span>
              </button>
            </div>
          </div>

          {/* Filter & Action Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3.5 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setRestockHistoryFilterMode('all')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      restockHistoryFilterMode === 'all'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Semua Riwayat
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestockHistoryFilterMode('single_day')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      restockHistoryFilterMode === 'single_day'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Per Tanggal
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestockHistoryFilterMode('date_range')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      restockHistoryFilterMode === 'date_range'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Rentang Tanggal
                  </button>
                </div>

                {restockHistoryFilterMode === 'single_day' && (
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-700" />
                    <input
                      type="date"
                      value={restockHistorySingleDate}
                      onChange={e => setRestockHistorySingleDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                )}

                {restockHistoryFilterMode === 'date_range' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      type="date"
                      value={restockHistoryStartDate}
                      onChange={e => setRestockHistoryStartDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                    <span className="text-xs font-bold text-slate-400">s/d</span>
                    <input
                      type="date"
                      value={restockHistoryEndDate}
                      onChange={e => setRestockHistoryEndDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintRestockHistoryPdf}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Laporan PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportRestockHistoryExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Excel</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={restockHistorySearch}
                  onChange={e => setRestockHistorySearch(e.target.value)}
                  placeholder="Cari nama barang, kode, no bukti, supplier..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <select
                value={restockHistoryProductId}
                onChange={e => setRestockHistoryProductId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="ALL">Semua Barang / Atribut</option>
                {products
                  .filter(p => !p.isNonStock)
                  .map(p => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name} (Uk: {p.size})
                    </option>
                  ))}
              </select>

              <select
                value={restockHistoryCategory}
                onChange={e => setRestockHistoryCategory(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="Semua">Semua Kategori</option>
                {availableCategories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={restockHistoryTypeFilter}
                onChange={e =>
                  setRestockHistoryTypeFilter(
                    e.target.value as 'all' | 'restock' | 'initial_stock' | 'manual_adjustment'
                  )
                }
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="all">Semua Jenis Penambahan</option>
                <option value="restock">Kulakan / Tambah Stok</option>
                <option value="initial_stock">Stok Awal Barang Baru</option>
                <option value="manual_adjustment">Penyesuaian Stok Manual</option>
              </select>
            </div>
          </div>

          {/* Restock History Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-700" />
                  <span>Daftar Riwayat Penambahan Stok Barang Koperasi</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Menampilkan {filteredRestockHistory.length} catatan penambahan stok barang
                </p>
              </div>
              {restockHistoryProductId !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setRestockHistoryProductId('ALL')}
                  className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold cursor-pointer"
                >
                  Reset Filter Barang (Tampilkan Semua)
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-extrabold uppercase text-[11px] border-b border-slate-200">
                    <th className="p-3.5 text-center w-12">No</th>
                    <th className="p-3.5">Tanggal &amp; No. Bukti</th>
                    <th className="p-3.5">Kode &amp; Nama Barang</th>
                    <th className="p-3.5 text-center">Jenis</th>
                    <th className="p-3.5 text-center">Stok Awal</th>
                    <th className="p-3.5 text-center bg-emerald-50/70">+Stok Masuk</th>
                    <th className="p-3.5 text-center">Stok Akhir</th>
                    <th className="p-3.5 text-right">HPP &amp; Harga Jual</th>
                    <th className="p-3.5 text-right bg-amber-50/60">Total Nilai Modal</th>
                    <th className="p-3.5">Supplier, Petugas &amp; Ket.</th>
                    <th className="p-3.5 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRestockHistory.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-10 text-center text-slate-400">
                        <History className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                        <div className="font-bold text-slate-600 text-sm">
                          Belum Ada Riwayat Penambahan Stok Barang
                        </div>
                        <div className="text-xs text-slate-400 mt-1">
                          Klik tombol &ldquo;+ Input Penambahan Stok&rdquo; di atas atau tombol tambah stok pada tabel Data Atribut &amp; Stok untuk mencatat stok masuk.
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredRestockHistory.map((rec, idx) => (
                      <tr key={rec.id} className="hover:bg-slate-50/80">
                        <td className="p-3.5 text-center font-bold text-slate-500">{idx + 1}</td>
                        <td className="p-3.5 whitespace-nowrap">
                          <div className="font-black text-slate-900">
                            {rec.date
                              ? new Date(`${rec.date}T00:00:00`).toLocaleDateString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : '-'}
                          </div>
                          <div className="text-[11px] font-mono font-bold text-emerald-700">
                            {rec.referenceNumber}
                          </div>
                          {rec.createdAt && (
                            <div className="text-[10px] text-slate-400">
                              Jam:{' '}
                              {new Date(rec.createdAt).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          )}
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{rec.productName}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                              {rec.productCode}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              {rec.category}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                              Uk: {rec.size}
                            </span>
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              rec.type === 'restock'
                                ? 'bg-emerald-100 text-emerald-800'
                                : rec.type === 'initial_stock'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {getRestockTypeLabel(rec.type)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-bold text-slate-600">
                          {rec.previousStock.toLocaleString('id-ID')} {rec.unit}
                        </td>
                        <td className="p-3.5 text-center bg-emerald-50/40">
                          <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-black text-xs">
                            +{rec.addedQty.toLocaleString('id-ID')} {rec.unit}
                          </span>
                        </td>
                        <td className="p-3.5 text-center font-black text-slate-900">
                          {rec.newStock.toLocaleString('id-ID')} {rec.unit}
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="font-bold text-slate-700 text-xs">
                            HPP: Rp {(rec.basePrice || 0).toLocaleString('id-ID')}
                          </div>
                          <div className="font-bold text-emerald-700 text-[11px]">
                            Jual: Rp {(rec.sellingPrice || 0).toLocaleString('id-ID')}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-black text-amber-900 bg-amber-50/30 whitespace-nowrap">
                          Rp {(rec.totalCost || 0).toLocaleString('id-ID')}
                          <div className="mt-0.5">
                            {rec.recordAsExpense ? (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                BKU ({rec.paymentMethod === 'bank' ? 'Bank' : 'Kas'})
                              </span>
                            ) : (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                Non-BKU
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="text-xs font-bold text-slate-800">
                            {rec.supplierName ? `Supplier: ${rec.supplierName}` : 'Supplier: -'}
                          </div>
                          {rec.notes && (
                            <div className="text-[11px] text-slate-600 mt-0.5 italic">
                              &ldquo;{rec.notes}&rdquo;
                            </div>
                          )}
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Oleh: {rec.createdBy || 'Petugas Koperasi'}
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintSingleRestockSlip(rec)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="Cetak Bukti Barang Masuk / Penambahan Stok"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {!rec.id.startsWith('legacy-bku-') && (
                              <button
                                type="button"
                                onClick={() => handleDeleteRestockRecord(rec, true)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                title="Hapus Riwayat & Kembalikan (Kurangi) Stok Barang"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {filteredRestockHistory.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-900 text-white font-black text-xs sm:text-sm">
                      <td colSpan={5} className="p-3.5 text-right uppercase">
                        TOTAL PENAMBAHAN STOK ({restockHistoryStats.totalRecords} TRANSAKSI)
                      </td>
                      <td className="p-3.5 text-center text-emerald-300">
                        +{restockHistoryStats.totalAddedUnits.toLocaleString('id-ID')} Unit
                      </td>
                      <td colSpan={2} className="p-3.5 text-right text-slate-300">
                        Total Nilai Modal Masuk:
                      </td>
                      <td className="p-3.5 text-right text-amber-300">
                        Rp {restockHistoryStats.totalCostAmount.toLocaleString('id-ID')}
                      </td>
                      <td colSpan={2} className="p-3.5 text-left text-[11px] text-emerald-200">
                        BKU: Rp {restockHistoryStats.recordedBkuAmount.toLocaleString('id-ID')}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: LAPORAN PENJUALAN HARIAN KOPERASI SEKOLAH                */}
      {/* =================================================================== */}
      {subTab === 'daily_report' && (
        <div className="space-y-5">
          {/* Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3.5 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setDailyFilterMode('single_day')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      dailyFilterMode === 'single_day'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Per Tanggal Harian
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyFilterMode('date_range')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      dailyFilterMode === 'date_range'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Rentang Tanggal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyFilterMode('all')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      dailyFilterMode === 'all'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Semua Transaksi
                  </button>
                </div>

                {dailyFilterMode === 'single_day' && (
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold"
                  />
                )}

                {dailyFilterMode === 'date_range' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                    <span className="text-xs text-slate-500">s/d</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={e => setEndDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                )}

                <select
                  value={dailyCategoryFilter}
                  onChange={e => setDailyCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  title="Filter Kategori Atribut"
                >
                  {availableDailyCategories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat === 'Semua' ? 'Semua Kategori Atribut' : `Kategori: ${cat}`}
                    </option>
                  ))}
                </select>

                <select
                  value={dailySizeFilter}
                  onChange={e => setDailySizeFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  title="Filter Ukuran Atribut"
                >
                  {availableDailySizes.map(sz => (
                    <option key={sz} value={sz}>
                      {sz === 'Semua' ? 'Semua Ukuran' : `Ukuran: ${sz}`}
                    </option>
                  ))}
                </select>

                <select
                  value={dailyPaymentFilter}
                  onChange={e => setDailyPaymentFilter(e.target.value as 'all' | 'kas' | 'bank' | 'midtrans')}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                >
                  <option value="all">Semua Metode Bayar</option>
                  <option value="kas">Tunai (Buku Kas)</option>
                  <option value="bank">Transfer Bank</option>
                  <option value="midtrans">Midtrans (QRIS / Online)</option>
                </select>

                {(dailyCategoryFilter !== 'Semua' ||
                  excludedDailyCategories.length > 0 ||
                  dailySizeFilter !== 'Semua' ||
                  dailyPaymentFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setDailyCategoryFilter('Semua');
                      setExcludedDailyCategories([]);
                      setDailySizeFilter('Semua');
                      setDailyPaymentFilter('all');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 cursor-pointer"
                  >
                    Reset Filter
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportDailySalesExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleInstantPrintDailyReport}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Laporan Harian</span>
                </button>
              </div>
            </div>

            {/* FILTER PENGECUALIAN KATEGORI DENGAN CEK LIST (MISAL: SEMUA KATEGORI KECUALI FOTO COPY) */}
            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/80 p-3 rounded-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase text-slate-700">
                  Filter Pengecualian Kategori (Cek List Kecuali):
                </span>
                {availableDailyCategories
                  .filter(cat => cat !== 'Semua')
                  .map(cat => {
                    const isExcluded = excludedDailyCategories.includes(cat);
                    return (
                      <label
                        key={`excl-daily-${cat}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition select-none ${
                          isExcluded
                            ? 'bg-rose-100 border-rose-400 text-rose-900 shadow-2xs'
                            : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isExcluded}
                          onChange={() => {
                            if (!isExcluded && dailyCategoryFilter === cat) {
                              setDailyCategoryFilter('Semua');
                            }
                            toggleExcludedDailyCategory(cat);
                          }}
                          className="rounded text-rose-600 focus:ring-rose-500"
                        />
                        <span>{isExcluded ? `Kecuali: ${cat}` : cat}</span>
                      </label>
                    );
                  })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDailyCategoryFilter('Semua');
                    const fcCategories = availableDailyCategories.filter(
                      c => c !== 'Semua' && (c.toLowerCase().includes('foto') || c.toLowerCase().includes('copy'))
                    );
                    setExcludedDailyCategories(fcCategories.length > 0 ? fcCategories : ['Foto Copy']);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-extrabold cursor-pointer"
                >
                  Semua Kecuali Foto Copy
                </button>
                {excludedDailyCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExcludedDailyCategories([])}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-[11px] font-bold cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Daily Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-xs font-bold text-slate-500 uppercase">
                Volume Transaksi &amp; Item Terjual
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {dailyReportMetrics.txCount} Nota{' '}
                <span className="text-sm font-bold text-emerald-700">
                  ({dailyReportMetrics.totalQty} Atribut)
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Kas: Rp {dailyReportMetrics.totalKas.toLocaleString('id-ID')} • Bank: Rp{' '}
                {dailyReportMetrics.totalBank.toLocaleString('id-ID')}
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
              <div className="text-xs font-bold text-amber-800 uppercase">
                Total Modal / Harga Dasar (HPP)
              </div>
              <div className="text-2xl font-black text-slate-800 mt-1">
                Rp {dailyReportMetrics.totalBase.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Akumulasi Harga Dasar atribut terjual
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <div className="text-xs font-bold text-emerald-700 uppercase">
                Total Omzet Penjualan (Harga Jual)
              </div>
              <div className="text-2xl font-black text-emerald-700 mt-1">
                Rp {dailyReportMetrics.totalSelling.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-emerald-600 mt-1">
                Otomatis masuk Buku Kas Terpadu Bendahara
              </div>
            </div>

            <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-300 shadow-xs">
              <div className="text-xs font-bold text-emerald-900 uppercase">
                Laba Bersih Penjualan Harian
              </div>
              <div className="text-2xl font-black text-emerald-950 mt-1">
                Rp {dailyReportMetrics.totalProfit.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-emerald-800 mt-1">
                Harga Jual dikurangi Harga Dasar (HPP)
              </div>
            </div>
          </div>

          {/* Daily Sales Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-slate-900 text-sm sm:text-base">
                  RINCIAN LAPORAN PENJUALAN HARIAN KOPERASI — {schoolName}
                </h3>
                <p className="text-xs text-slate-500">
                  Periode:{' '}
                  {dailyFilterMode === 'single_day'
                    ? selectedDate
                    : dailyFilterMode === 'date_range'
                    ? `${startDate} s/d ${endDate}`
                    : 'Semua Periode'}
                  {' • '}Kategori: <strong className="text-slate-700">{dailyCategoryFilter}</strong>
                  {excludedDailyCategories.length > 0 && (
                    <>
                      {' • '}Kecuali:{' '}
                      <strong className="text-rose-700">{excludedDailyCategories.join(', ')}</strong>
                    </>
                  )}
                  {' • '}Ukuran: <strong className="text-slate-700">{dailySizeFilter}</strong>
                </p>
              </div>
              {(dailyCategoryFilter !== 'Semua' ||
                excludedDailyCategories.length > 0 ||
                dailySizeFilter !== 'Semua') && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {dailyCategoryFilter !== 'Semua' && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                      Kategori: {dailyCategoryFilter}
                    </span>
                  )}
                  {excludedDailyCategories.length > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                      Kecuali: {excludedDailyCategories.join(', ')}
                    </span>
                  )}
                  {dailySizeFilter !== 'Semua' && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold">
                      Ukuran: {dailySizeFilter}
                    </span>
                  )}
                </div>
              )}
            </div>

            {filteredDailySales.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Calendar className="w-10 h-10 mx-auto mb-2 opacity-50" />
                <p className="font-bold text-sm text-slate-600">
                  Tidak ada transaksi penjualan atribut pada tanggal/periode ini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-extrabold uppercase text-[11px] border-b border-slate-200">
                      <th className="p-3">No. Nota</th>
                      <th className="p-3">Tanggal</th>
                      <th className="p-3">Pembeli</th>
                      <th className="p-3">Rincian Atribut (Harga Dasar vs Harga Jual)</th>
                      <th className="p-3 text-center">Metode</th>
                      <th className="p-3 text-right">Total HPP</th>
                      <th className="p-3 text-right">Total Jual</th>
                      <th className="p-3 text-right">Laba</th>
                      <th className="p-3 text-center print:hidden">Struk &amp; Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredDailySales.map(sale => (
                      <tr key={sale.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-bold text-emerald-800">
                          {sale.invoiceNumber}
                        </td>
                        <td className="p-3 text-slate-600">{sale.date}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{sale.buyerName}</div>
                          {sale.buyerType === 'teacher' ? (
                            <div className="text-[11px] text-indigo-700 font-semibold">
                              {sale.teacherRole || 'Guru / Tendik'}
                            </div>
                          ) : (
                            sale.studentClass && (
                              <div className="text-[11px] text-slate-500">
                                Kelas {sale.studentClass}
                              </div>
                            )
                          )}
                        </td>
                        <td className="p-3">
                          <div className="space-y-1.5">
                            {sale.items.map((it, idx) => (
                              <div key={idx} className="text-xs text-slate-700 flex flex-wrap items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                                  {it.category}
                                </span>
                                <span className="font-semibold text-slate-900">{it.productName}</span>
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-extrabold">
                                  Uk: {it.size}
                                </span>
                                <span>
                                  × <strong>{it.qty}</strong>
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  [HPP: Rp {(it.basePrice || 0).toLocaleString('id-ID')} → Jual: Rp{' '}
                                  {(it.sellingPrice || 0).toLocaleString('id-ID')}]
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                              sale.paymentMethod === 'midtrans'
                                ? 'bg-indigo-100 text-indigo-800'
                                : sale.paymentMethod === 'bank'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {sale.paymentMethod === 'midtrans'
                              ? sale.midtransPaymentType || 'Midtrans (QRIS)'
                              : sale.paymentMethod === 'bank'
                              ? 'Transfer Bank'
                              : 'Kas Tunai'}
                          </span>
                          {sale.midtransOrderId && (
                            <div className="text-[10px] font-mono text-indigo-600 mt-0.5">
                              {sale.midtransOrderId}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right font-semibold text-slate-600">
                          Rp {(sale.totalBaseAmount || 0).toLocaleString('id-ID')}
                        </td>
                        <td className="p-3 text-right font-black text-slate-900">
                          Rp {(sale.totalAmount || 0).toLocaleString('id-ID')}
                        </td>
                        <td className="p-3 text-right font-extrabold text-emerald-700">
                          +Rp {(sale.totalProfit || 0).toLocaleString('id-ID')}
                        </td>
                        <td className="p-3 text-center print:hidden">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                printKoperasiReceiptInstant(sale, {
                                  format: receiptFormat,
                                  schoolName,
                                  schoolAddress
                                })
                              }
                              className="p-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              title="Langsung Cetak Struk Thermal (Render Cepat)"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Cetak Cepat</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setReceiptSale(sale)}
                              className="p-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              title="Pratinjau Struk Nota"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span>Struk</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVoidSale(sale)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="Batalkan Transaksi (Kembalikan Stok & Hapus dari BKU)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white font-black text-xs sm:text-sm">
                      <td colSpan={5} className="p-3.5 text-right uppercase">
                        TOTAL AKUMULASI ({filteredDailySales.length} Transaksi /{' '}
                        {dailyReportMetrics.totalQty} Item):
                      </td>
                      <td className="p-3.5 text-right text-amber-200">
                        Rp {dailyReportMetrics.totalBase.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-emerald-300">
                        Rp {dailyReportMetrics.totalSelling.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-amber-400">
                        +Rp {dailyReportMetrics.totalProfit.toLocaleString('id-ID')}
                      </td>
                      <td className="print:hidden" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 4: LAPORAN PENJUALAN PER ITEM (REKAP ITEM & RINCIAN ITEM)   */}
      {/* =================================================================== */}
      {subTab === 'item_report' && (
        <div className="space-y-5">
          {/* Filter Bar Laporan Penjualan Per Item */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3.5 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Period Filter Buttons & Date Pickers */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDailyFilterMode('single_day')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                    dailyFilterMode === 'single_day'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Per Tanggal Harian
                </button>
                <button
                  type="button"
                  onClick={() => setDailyFilterMode('date_range')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                    dailyFilterMode === 'date_range'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Rentang Tanggal
                </button>
                <button
                  type="button"
                  onClick={() => setDailyFilterMode('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                    dailyFilterMode === 'all'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Semua Transaksi
                </button>

                {dailyFilterMode === 'single_day' && (
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold"
                  />
                )}

                {dailyFilterMode === 'date_range' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold"
                    />
                    <span className="text-xs font-bold text-slate-400">s/d</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={e => setEndDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold"
                    />
                  </div>
                )}
              </div>

              {/* View Mode Switcher + Export Excel + Print */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setItemReportViewMode('summary')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                      itemReportViewMode === 'summary'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Rekap Akumulasi Per Item ({itemSalesReportData.itemSummaries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemReportViewMode('detail')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                      itemReportViewMode === 'detail'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Rincian Transaksi Per Item ({itemSalesReportData.flatItemRows.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleExportItemSalesExcel}
                  disabled={itemSalesReportData.flatItemRows.length === 0}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Excel Per Item (.xlsx)</span>
                </button>

                <button
                  type="button"
                  onClick={handleInstantPrintItemReport}
                  disabled={itemSalesReportData.flatItemRows.length === 0}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Laporan Per Item</span>
                </button>
              </div>
            </div>

            {/* Row 2: Specific Item Dropdown, Search Input, Category, Size, Payment, Sort */}
            <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
              {/* Filter Pilih Item Spesifik */}
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Pilih Item / Produk Spesifik:
                </label>
                <select
                  value={itemReportProductKey}
                  onChange={e => setItemReportProductKey(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-slate-50 text-slate-800"
                >
                  <option value="Semua">
                    Semua Item Terjual ({itemSalesReportData.availableDropdownItems.length} Jenis Item)
                  </option>
                  {itemSalesReportData.availableDropdownItems.map(item => (
                    <option key={item.itemKey} value={item.itemKey}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Pencarian Nama Item / Kode Barcode / Pembeli */}
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Cari Nama Item / Kode / Pembeli:
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={itemReportSearch}
                    onChange={e => setItemReportSearch(e.target.value)}
                    placeholder="Ketik nama item, kode, siswa..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white text-slate-800"
                  />
                  {itemReportSearch && (
                    <button
                      type="button"
                      onClick={() => setItemReportSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Kategori */}
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Filter Kategori:
                </label>
                <select
                  value={dailyCategoryFilter}
                  onChange={e => setDailyCategoryFilter(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-slate-50 text-slate-800"
                >
                  {availableDailyCategories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat === 'Semua' ? 'Semua Kategori' : cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Filter Ukuran & Metode Bayar */}
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                    Ukuran:
                  </label>
                  <select
                    value={dailySizeFilter}
                    onChange={e => setDailySizeFilter(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-slate-50 text-slate-800"
                  >
                    <option value="Semua">Semua</option>
                    {SIZES.map(sz => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                    Metode:
                  </label>
                  <select
                    value={dailyPaymentFilter}
                    onChange={e => setDailyPaymentFilter(e.target.value as 'all' | 'kas' | 'bank' | 'midtrans')}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-slate-50 text-slate-800"
                  >
                    <option value="all">Semua</option>
                    <option value="kas">Tunai</option>
                    <option value="bank">Bank</option>
                    <option value="midtrans">QRIS</option>
                  </select>
                </div>
              </div>

              {/* Urutkan Rekap Item */}
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Urutkan Item:
                </label>
                <select
                  value={itemReportSortBy}
                  onChange={e =>
                    setItemReportSortBy(
                      e.target.value as 'qty_desc' | 'omzet_desc' | 'profit_desc' | 'name_asc'
                    )
                  }
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-slate-50 text-slate-800"
                >
                  <option value="qty_desc">Terlaris (Qty Terbanyak)</option>
                  <option value="omzet_desc">Omzet Penjualan Tertinggi</option>
                  <option value="profit_desc">Laba Bersih Tertinggi</option>
                  <option value="name_asc">Nama Item (A - Z)</option>
                </select>
              </div>
            </div>

            {/* Row 3: Checklist Pengecualian Kategori (Misal: Semua Kecuali Foto Copy) */}
            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase text-slate-500">
                  Filter Pengecualian Kategori (Cek List):
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const isfc =
                      excludedDailyCategories.length === 1 &&
                      excludedDailyCategories[0].toLowerCase() === 'foto copy';
                    setExcludedDailyCategories(isfc ? [] : ['Foto Copy']);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                    excludedDailyCategories.some(c => c.toLowerCase() === 'foto copy')
                      ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-2xs'
                      : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                  }`}
                >
                  {excludedDailyCategories.some(c => c.toLowerCase() === 'foto copy')
                    ? '✓ Aktif: Semua Kecuali Foto Copy'
                    : 'Semua Kecuali Foto Copy'}
                </button>
                {excludedDailyCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExcludedDailyCategories([])}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    Tampilkan Semua Kategori
                  </button>
                )}
              </div>

              {(dailyCategoryFilter !== 'Semua' ||
                excludedDailyCategories.length > 0 ||
                dailySizeFilter !== 'Semua' ||
                dailyPaymentFilter !== 'all' ||
                itemReportProductKey !== 'Semua' ||
                itemReportSearch.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setDailyCategoryFilter('Semua');
                    setExcludedDailyCategories([]);
                    setDailySizeFilter('Semua');
                    setDailyPaymentFilter('all');
                    setItemReportProductKey('Semua');
                    setItemReportSearch('');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold cursor-pointer"
                >
                  Reset Semua Filter Item
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {availableDailyCategories
                .filter(cat => cat !== 'Semua')
                .map(cat => {
                  const isExcluded = excludedDailyCategories.some(
                    c => c.toLowerCase() === cat.toLowerCase()
                  );
                  const isIncluded = !isExcluded;
                  return (
                    <label
                      key={cat}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer select-none transition ${
                        isIncluded
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-700 line-through opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isIncluded}
                        onChange={() => {
                          setExcludedDailyCategories(prev =>
                            isExcluded
                              ? prev.filter(c => c.toLowerCase() !== cat.toLowerCase())
                              : [...prev, cat]
                          );
                        }}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>{cat}</span>
                    </label>
                  );
                })}
            </div>
          </div>

          {/* 4 Summary Cards Laporan Penjualan Per Item */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">
                Jenis Item &amp; Total Unit Terjual
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {itemSalesReportData.totals.uniqueItemsCount} Jenis Item
              </div>
              <div className="text-xs font-bold text-emerald-700 mt-1">
                Total Terjual: {itemSalesReportData.totals.totalQty} Unit ({itemSalesReportData.totals.txCount} Nota)
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">
                Total Modal Pokok / HPP Item Terjual
              </div>
              <div className="text-2xl font-black text-slate-800 mt-1">
                Rp {itemSalesReportData.totals.totalBase.toLocaleString('id-ID')}
              </div>
              <div className="text-xs font-semibold text-slate-500 mt-1">
                Akumulasi Harga Dasar (HPP) per item
              </div>
            </div>

            <div className="bg-emerald-50/80 p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <div className="text-[11px] font-extrabold uppercase text-emerald-800">
                Total Omzet Penjualan Item (Harga Jual)
              </div>
              <div className="text-2xl font-black text-emerald-900 mt-1">
                Rp {itemSalesReportData.totals.totalSelling.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] font-bold text-emerald-700 mt-1">
                Kas: Rp {itemSalesReportData.totals.totalKas.toLocaleString('id-ID')} • Bank: Rp{' '}
                {itemSalesReportData.totals.totalBank.toLocaleString('id-ID')} • QRIS: Rp{' '}
                {itemSalesReportData.totals.totalMidtrans.toLocaleString('id-ID')}
              </div>
            </div>

            <div className="bg-amber-50/80 p-4 rounded-2xl border border-amber-200 shadow-xs">
              <div className="text-[11px] font-extrabold uppercase text-amber-800">
                Total Laba Bersih Penjualan Item
              </div>
              <div className="text-2xl font-black text-amber-900 mt-1">
                +Rp {itemSalesReportData.totals.totalProfit.toLocaleString('id-ID')}
              </div>
              <div className="text-xs font-bold text-amber-700 mt-1">
                Selisih Harga Jual dikurangi Harga Dasar (HPP)
              </div>
            </div>
          </div>

          {/* Table View: Mode 1 = Rekap Akumulasi Per Item, Mode 2 = Rincian Transaksi Per Item */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  {itemReportViewMode === 'summary'
                    ? 'Tabel Rekap Akumulasi Penjualan Per Item (Produk / Atribut)'
                    : 'Tabel Rincian Transaksi Penjualan Per Item (Baris Pembelian per Item)'}{' '}
                  (
                  {dailyFilterMode === 'single_day'
                    ? `Tanggal: ${selectedDate}`
                    : dailyFilterMode === 'date_range'
                    ? `Periode: ${startDate} s/d ${endDate}`
                    : 'Seluruh Periode'}
                  )
                </h3>
                <p className="text-xs text-slate-500">
                  {itemReportViewMode === 'summary'
                    ? 'Klik tombol "Rincian Pembeli" pada baris item untuk melihat daftar siswa/guru yang membeli item tersebut.'
                    : 'Menampilkan setiap baris item yang terjual beserta nomor nota, pembeli, harga dasar, harga jual, dan laba.'}
                </p>
              </div>
            </div>

            {itemSalesReportData.flatItemRows.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-sm font-semibold">
                Belum ada data penjualan item pada filter periode atau kriteria yang dipilih.
              </div>
            ) : itemReportViewMode === 'summary' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-100/90 text-slate-600 text-[11px] font-extrabold uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3.5 text-center w-10">No</th>
                      <th className="p-3.5">Kode &amp; Nama Item / Atribut</th>
                      <th className="p-3.5 text-center">Kategori &amp; Ukuran</th>
                      <th className="p-3.5 text-center">Jml Nota</th>
                      <th className="p-3.5 text-center">Total Qty Terjual</th>
                      <th className="p-3.5 text-center">Sisa Stok</th>
                      <th className="p-3.5 text-right">Harga Dasar (HPP)</th>
                      <th className="p-3.5 text-right">Harga Jual</th>
                      <th className="p-3.5 text-right">Total HPP</th>
                      <th className="p-3.5 text-right">Total Omzet Jual</th>
                      <th className="p-3.5 text-right">Total Laba Item</th>
                      <th className="p-3.5 text-center print:hidden">Rincian Pembeli</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {itemSalesReportData.itemSummaries.map((grp, idx) => {
                      const isExpanded = expandedItemKey === grp.itemKey;
                      return (
                        <React.Fragment key={grp.itemKey}>
                          <tr className="hover:bg-slate-50/80 transition">
                            <td className="p-3.5 text-center font-bold text-slate-500">{idx + 1}</td>
                            <td className="p-3.5">
                              <div className="font-black text-slate-900">{grp.productName}</div>
                              <div className="text-[11px] font-mono font-bold text-slate-500">
                                Kode: {grp.productCode}
                              </div>
                            </td>
                            <td className="p-3.5 text-center">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px]">
                                {grp.category}
                              </span>
                              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                                Uk: {grp.size}
                              </div>
                            </td>
                            <td className="p-3.5 text-center font-bold text-slate-700">
                              {grp.txCount} Nota
                            </td>
                            <td className="p-3.5 text-center">
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-black text-xs">
                                {grp.totalQty} {grp.unit}
                              </span>
                            </td>
                            <td className="p-3.5 text-center">
                              {grp.isNonStock ? (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[11px]">
                                  Non-Stok
                                </span>
                              ) : (
                                <span
                                  className={`font-extrabold text-xs ${
                                    (grp.currentStock ?? 0) <= 5 ? 'text-rose-600' : 'text-slate-700'
                                  }`}
                                >
                                  {grp.currentStock ?? '-'} {grp.unit}
                                </span>
                              )}
                            </td>
                            <td className="p-3.5 text-right font-semibold text-slate-600">
                              Rp {grp.basePrice.toLocaleString('id-ID')}
                            </td>
                            <td className="p-3.5 text-right font-bold text-slate-800">
                              Rp {grp.sellingPrice.toLocaleString('id-ID')}
                            </td>
                            <td className="p-3.5 text-right font-bold text-slate-700">
                              Rp {grp.totalBaseAmount.toLocaleString('id-ID')}
                            </td>
                            <td className="p-3.5 text-right">
                              <div className="font-black text-emerald-800">
                                Rp {grp.totalSellingAmount.toLocaleString('id-ID')}
                              </div>
                              <div className="text-[10px] font-semibold text-slate-400">
                                {grp.kasAmount > 0 ? `Kas: Rp ${grp.kasAmount.toLocaleString('id-ID')} ` : ''}
                                {grp.bankAmount > 0 ? `Bank: Rp ${grp.bankAmount.toLocaleString('id-ID')} ` : ''}
                                {grp.midtransAmount > 0 ? `QRIS: Rp ${grp.midtransAmount.toLocaleString('id-ID')}` : ''}
                              </div>
                            </td>
                            <td className="p-3.5 text-right font-black text-amber-700">
                              +Rp {grp.totalProfit.toLocaleString('id-ID')}
                            </td>
                            <td className="p-3.5 text-center print:hidden">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedItemKey(prev => (prev === grp.itemKey ? null : grp.itemKey))
                                }
                                className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                                  isExpanded
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                }`}
                              >
                                {isExpanded ? 'Tutup Rincian' : `Lihat Pembeli (${grp.buyers.length})`}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/90 print:hidden">
                              <td colSpan={12} className="p-4 border-b border-slate-200">
                                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs font-black text-slate-800">
                                      Daftar Pembeli Item: <span className="text-emerald-700">{grp.productName}</span> ({grp.productCode} • Uk: {grp.size}) — Total {grp.totalQty} {grp.unit} dari {grp.txCount} Nota
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setItemReportProductKey(grp.itemKey);
                                        setItemReportViewMode('detail');
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-extrabold cursor-pointer"
                                    >
                                      Fokus Filter Hanya Item Ini &rarr;
                                    </button>
                                  </div>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase">
                                          <th className="p-2 text-center">No</th>
                                          <th className="p-2">Tanggal</th>
                                          <th className="p-2">No. Nota</th>
                                          <th className="p-2">Nama Pembeli</th>
                                          <th className="p-2">Kelas / Jabatan</th>
                                          <th className="p-2 text-center">Qty</th>
                                          <th className="p-2 text-right">Subtotal HPP</th>
                                          <th className="p-2 text-right">Subtotal Jual</th>
                                          <th className="p-2 text-right">Laba</th>
                                          <th className="p-2 text-center">Metode</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {grp.buyers.map((b, bIdx) => (
                                          <tr key={`${b.invoiceNumber}-${bIdx}`} className="hover:bg-slate-50">
                                            <td className="p-2 text-center font-bold text-slate-400">{bIdx + 1}</td>
                                            <td className="p-2 font-semibold text-slate-700">{b.date}</td>
                                            <td className="p-2 font-mono font-bold text-slate-800">{b.invoiceNumber}</td>
                                            <td className="p-2 font-bold text-slate-900">{b.buyerName}</td>
                                            <td className="p-2 text-slate-600">{b.buyerSubLabel}</td>
                                            <td className="p-2 text-center font-black text-emerald-700">
                                              {b.qty} {b.unit}
                                            </td>
                                            <td className="p-2 text-right text-slate-600">
                                              Rp {b.subtotalBase.toLocaleString('id-ID')}
                                            </td>
                                            <td className="p-2 text-right font-bold text-emerald-800">
                                              Rp {b.subtotalSelling.toLocaleString('id-ID')}
                                            </td>
                                            <td className="p-2 text-right font-bold text-amber-700">
                                              +Rp {b.profit.toLocaleString('id-ID')}
                                            </td>
                                            <td className="p-2 text-center font-semibold text-slate-600">
                                              {b.paymentLabel}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white font-black text-xs sm:text-sm">
                      <td colSpan={4} className="p-3.5 text-right uppercase">
                        Total Akumulasi ({itemSalesReportData.totals.uniqueItemsCount} Jenis Item /{' '}
                        {itemSalesReportData.totals.txCount} Nota):
                      </td>
                      <td className="p-3.5 text-center text-emerald-300">
                        {itemSalesReportData.totals.totalQty} Unit
                      </td>
                      <td colSpan={3} className="p-3.5 text-right uppercase text-slate-400">
                        Total Rupiah:
                      </td>
                      <td className="p-3.5 text-right text-slate-300">
                        Rp {itemSalesReportData.totals.totalBase.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-emerald-400">
                        Rp {itemSalesReportData.totals.totalSelling.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-amber-400">
                        +Rp {itemSalesReportData.totals.totalProfit.toLocaleString('id-ID')}
                      </td>
                      <td className="print:hidden" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-100/90 text-slate-600 text-[11px] font-extrabold uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3.5 text-center w-10">No</th>
                      <th className="p-3.5">Tanggal &amp; No. Nota</th>
                      <th className="p-3.5">Nama Item / Atribut</th>
                      <th className="p-3.5 text-center">Kategori &amp; Ukuran</th>
                      <th className="p-3.5">Pembeli</th>
                      <th className="p-3.5 text-center">Qty</th>
                      <th className="p-3.5 text-right">HPP Satuan</th>
                      <th className="p-3.5 text-right">Harga Jual</th>
                      <th className="p-3.5 text-right">Subtotal HPP</th>
                      <th className="p-3.5 text-right">Subtotal Jual</th>
                      <th className="p-3.5 text-right">Laba Item</th>
                      <th className="p-3.5 text-center">Metode Bayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {itemSalesReportData.flatItemRows.map((row, idx) => (
                      <tr key={`${row.invoiceNumber}-${row.itemKey}-${idx}`} className="hover:bg-slate-50/80 transition">
                        <td className="p-3.5 text-center font-bold text-slate-500">{idx + 1}</td>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{row.date}</div>
                          <div className="text-[11px] font-mono font-bold text-emerald-700">
                            {row.invoiceNumber}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="font-black text-slate-900">{row.productName}</div>
                          <div className="text-[11px] font-mono font-semibold text-slate-500">
                            Kode: {row.productCode}
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px]">
                            {row.category}
                          </span>
                          <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                            Uk: {row.size}
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{row.buyerName}</div>
                          <div className="text-[11px] font-semibold text-slate-500">
                            {row.buyerSubLabel}
                          </div>
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-black text-xs">
                            {row.qty} {row.unit}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-semibold text-slate-600">
                          Rp {row.basePrice.toLocaleString('id-ID')}
                        </td>
                        <td className="p-3.5 text-right font-bold text-slate-800">
                          Rp {row.sellingPrice.toLocaleString('id-ID')}
                        </td>
                        <td className="p-3.5 text-right font-bold text-slate-700">
                          Rp {row.subtotalBase.toLocaleString('id-ID')}
                        </td>
                        <td className="p-3.5 text-right font-black text-emerald-800">
                          Rp {row.subtotalSelling.toLocaleString('id-ID')}
                        </td>
                        <td className="p-3.5 text-right font-black text-amber-700">
                          +Rp {row.profit.toLocaleString('id-ID')}
                        </td>
                        <td className="p-3.5 text-center">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                              row.paymentMethod === 'midtrans'
                                ? 'bg-cyan-100 text-cyan-900'
                                : row.paymentMethod === 'bank'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {row.paymentLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white font-black text-xs sm:text-sm">
                      <td colSpan={5} className="p-3.5 text-right uppercase">
                        Total Akumulasi ({itemSalesReportData.flatItemRows.length} Baris Transaksi Item):
                      </td>
                      <td className="p-3.5 text-center text-emerald-300">
                        {itemSalesReportData.totals.totalQty} Unit
                      </td>
                      <td colSpan={2} className="p-3.5 text-right uppercase text-slate-400">
                        Total Rupiah:
                      </td>
                      <td className="p-3.5 text-right text-slate-300">
                        Rp {itemSalesReportData.totals.totalBase.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-emerald-400">
                        Rp {itemSalesReportData.totals.totalSelling.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right text-amber-400">
                        +Rp {itemSalesReportData.totals.totalProfit.toLocaleString('id-ID')}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 5: LAPORAN KEUANGAN KOPERASI & INTEGRASI BKU BENDAHARA      */}
      {/* =================================================================== */}
      {subTab === 'financial_report' && (
        <div className="space-y-5">
          {/* Top Period, Category Exclusion Checklist & Export Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3.5 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-extrabold uppercase text-slate-600">
                  Periode Laporan Keuangan:
                </label>
                <input
                  type="month"
                  disabled={financialAllPeriods}
                  value={financialMonth}
                  onChange={e => setFinancialMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold disabled:opacity-50"
                />
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={financialAllPeriods}
                    onChange={e => setFinancialAllPeriods(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Tampilkan Seluruh Periode</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportFinancialExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Laporan Keuangan (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleInstantPrintFinancialReport}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Laporan Keuangan</span>
                </button>
              </div>
            </div>

            {/* FILTER PENGECUALIAN KATEGORI DENGAN CEK LIST DI LAPORAN KEUANGAN */}
            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/80 p-3 rounded-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase text-slate-700">
                  Filter Pengecualian Kategori (Cek List Kecuali):
                </span>
                {availableDailyCategories
                  .filter(cat => cat !== 'Semua')
                  .map(cat => {
                    const isExcluded = excludedFinancialCategories.includes(cat);
                    return (
                      <label
                        key={`excl-fin-${cat}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition select-none ${
                          isExcluded
                            ? 'bg-rose-100 border-rose-400 text-rose-900 shadow-2xs'
                            : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isExcluded}
                          onChange={() => toggleExcludedFinancialCategory(cat)}
                          className="rounded text-rose-600 focus:ring-rose-500"
                        />
                        <span>{isExcluded ? `Kecuali: ${cat}` : cat}</span>
                      </label>
                    );
                  })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const fcCategories = availableDailyCategories.filter(
                      c => c !== 'Semua' && (c.toLowerCase().includes('foto') || c.toLowerCase().includes('copy'))
                    );
                    setExcludedFinancialCategories(fcCategories.length > 0 ? fcCategories : ['Foto Copy']);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-extrabold cursor-pointer"
                >
                  Semua Kecuali Foto Copy
                </button>
                {excludedFinancialCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExcludedFinancialCategories([])}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-[11px] font-bold cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Neraca Laba Rugi & Arus Kas Koperasi */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">
                  1. Laba Rugi Penjualan Atribut
                </span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Penjualan (Harga Jual):</span>
                  <span className="font-bold text-slate-900">
                    Rp {financialSummary.omzetSelling.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Modal Terjual (Harga Dasar):</span>
                  <span className="font-bold text-rose-700">
                    (Rp {financialSummary.hppBase.toLocaleString('id-ID')})
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-black text-emerald-700">
                  <span>LABA KOTOR PENJUALAN:</span>
                  <span>Rp {financialSummary.grossProfit.toLocaleString('id-ID')}</span>
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">
                  2. Posisi Kas vs Bank Koperasi
                </span>
                <Wallet className="w-4 h-4 text-blue-600" />
              </div>
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Penerimaan Tunai (Buku Kas):</span>
                  <span className="font-bold text-emerald-800">
                    Rp {financialSummary.kasSales.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Penerimaan Transfer/QRIS (Bank):</span>
                  <span className="font-bold text-blue-800">
                    Rp {financialSummary.bankSales.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-black text-slate-900">
                  <span>TOTAL PEMASUKAN KASIR:</span>
                  <span>Rp {financialSummary.omzetSelling.toLocaleString('id-ID')}</span>
                </div>
              </div>
            </div>

            <div className="bg-emerald-950 text-white p-5 rounded-2xl shadow-md space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-emerald-300">
                  3. Integrasi Pembukuan (BKU Bendahara)
                </span>
                <CheckCircle2 className="w-4 h-4 text-amber-400" />
              </div>
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex justify-between text-emerald-100">
                  <span>Pemasukan POS Koperasi di BKU:</span>
                  <span className="font-bold text-emerald-300">
                    +Rp {financialSummary.bkuIncoming.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-100">
                  <span>Pengeluaran / Kulakan Stok di BKU:</span>
                  <span className="font-bold text-rose-300">
                    -Rp {financialSummary.bkuOutgoing.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="pt-2 border-t border-emerald-800 flex justify-between text-sm font-black text-amber-300">
                  <span>SALDO KAS BKU KOPERASI:</span>
                  <span>Rp {financialSummary.netCashBalance.toLocaleString('id-ID')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Ledger Table of Koperasi Transactions in Bendahara's Bookkeeping */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-slate-900 text-sm sm:text-base">
                  BUKU PEMBUKUAN KOPERASI SEKOLAH (TERCATAT OTOMATIS DI BKU BENDAHARA)
                </h3>
                <p className="text-xs text-slate-500">
                  Daftar mutasi pemasukan penjualan atribut dan pengeluaran belanja modal stok koperasi pada Buku Kas Terpadu Bendahara.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                {koperasiLedgerTransactions.length} Mutasi BKU
              </span>
            </div>

            {koperasiLedgerTransactions.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-xs font-semibold">
                Belum ada mutasi keuangan Koperasi Sekolah pada periode ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-extrabold uppercase text-[11px] border-b border-slate-200">
                      <th className="p-3">Tanggal</th>
                      <th className="p-3">No. Bukti / Nota</th>
                      <th className="p-3">POS Anggaran</th>
                      <th className="p-3">Uraian Pembukuan (Termasuk HPP &amp; Laba)</th>
                      <th className="p-3 text-center">Buku Kas</th>
                      <th className="p-3 text-right">Pemasukan (Rp)</th>
                      <th className="p-3 text-right">Pengeluaran (Rp)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {koperasiLedgerTransactions.map(tx => (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="p-3 text-slate-600 whitespace-nowrap">{tx.date}</td>
                        <td className="p-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                          {tx.noBukti || tx.id}
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-xs font-bold">
                            {tx.category}
                          </span>
                        </td>
                        <td className="p-3 text-slate-700 text-xs">{tx.description}</td>
                        <td className="p-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              tx.paymentMethod === 'bank'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {tx.paymentMethod === 'bank' ? 'Bank' : 'Kas Tunai'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-emerald-700">
                          {tx.type === 'incoming'
                            ? `Rp ${(tx.amount || 0).toLocaleString('id-ID')}`
                            : '-'}
                        </td>
                        <td className="p-3 text-right font-bold text-rose-600">
                          {tx.type === 'outgoing'
                            ? `Rp ${(tx.amount || 0).toLocaleString('id-ID')}`
                            : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL STRUK / NOTA KASIR KOPERASI SEKOLAH (INSTANT THERMAL PRINT)   */}
      {/* =================================================================== */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
            <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-emerald-400" />
                <div>
                  <span className="font-black text-sm block leading-tight">STRUK PEMBAYARAN KOPERASI</span>
                  <span className="text-[10px] text-emerald-300 font-semibold">
                    Engine Cetak Thermal Instan (Tanpa Delay Render Windows Print)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex bg-slate-800 p-0.5 rounded-lg text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setReceiptFormat('thermal58')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      receiptFormat === 'thermal58' ? 'bg-emerald-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    58mm
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptFormat('thermal80')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      receiptFormat === 'thermal80' ? 'bg-emerald-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    80mm
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptFormat('a5')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      receiptFormat === 'a5' ? 'bg-emerald-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    Nota A5
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptSale(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2.5 flex items-center gap-2 text-xs text-emerald-900 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Tercatat otomatis pada Pembukuan Bendahara (POS Koperasi Sekolah •{' '}
                {receiptSale.paymentMethod === 'bank' ? 'Buku Pembantu Bank' : 'Buku Pembantu Kas'}).
              </span>
            </div>

            <div className="p-5 bg-slate-50 flex justify-center">
              <div
                id="koperasi-printable-receipt"
                className={`bg-white border border-slate-300 shadow-xs text-slate-900 ${
                  receiptFormat === 'thermal58'
                    ? 'w-[250px] p-3.5 font-mono text-[11px]'
                    : receiptFormat === 'thermal80'
                    ? 'w-[310px] p-4 font-mono text-xs'
                    : 'w-full p-6 font-sans text-xs sm:text-sm'
                }`}
              >
                <div className="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
                  <div className="font-black text-sm uppercase">KOPERASI SEKOLAH</div>
                  <div className="font-bold text-xs uppercase">{schoolName}</div>
                  <div className="text-[10px] text-slate-600 mt-0.5">{schoolAddress}</div>
                </div>

                <div className="space-y-1 text-[11px] border-b border-dashed border-slate-400 pb-2.5 mb-2.5">
                  <div className="flex justify-between">
                    <span>No. Struk:</span>
                    <span className="font-bold">{receiptSale.invoiceNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tanggal:</span>
                    <span>
                      {receiptSale.date}{' '}
                      {new Date(receiptSale.createdAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pembeli:</span>
                    <span className="font-bold text-right">
                      {receiptSale.buyerName}
                      {receiptSale.buyerType === 'teacher'
                        ? ` (${receiptSale.teacherRole || 'Guru'})`
                        : receiptSale.studentClass
                        ? ` (${receiptSale.studentClass})`
                        : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Kasir:</span>
                    <span>{receiptSale.cashierName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pembayaran:</span>
                    <span className="uppercase font-bold">
                      {receiptSale.paymentMethod === 'midtrans'
                        ? receiptSale.midtransPaymentType || 'Midtrans (QRIS)'
                        : receiptSale.paymentMethod === 'bank'
                        ? 'Transfer / Bank'
                        : 'Tunai / Kas'}
                    </span>
                  </div>
                  {receiptSale.midtransOrderId && (
                    <div className="flex justify-between">
                      <span>Order Midtrans:</span>
                      <span className="font-mono font-bold">{receiptSale.midtransOrderId}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2 border-b border-dashed border-slate-400 pb-3 mb-3">
                  {receiptSale.items.map((item, idx) => (
                    <div key={idx} className="text-[11px]">
                      <div className="font-bold">
                        {item.productName}{' '}
                        {item.size && item.size !== '-' && item.size !== 'All Size'
                          ? `(Uk: ${item.size})`
                          : ''}
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>
                          {item.qty} {item.unit} x Rp {(item.sellingPrice || 0).toLocaleString('id-ID')}
                        </span>
                        <span className="font-bold">
                          Rp {(item.subtotalSelling || 0).toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex justify-between font-black text-sm">
                    <span>TOTAL BAYAR</span>
                    <span>Rp {(receiptSale.totalAmount || 0).toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span>Uang Diterima</span>
                    <span>Rp {(receiptSale.cashReceived || 0).toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-bold">
                    <span>Kembalian</span>
                    <span>Rp {(receiptSale.changeAmount || 0).toLocaleString('id-ID')}</span>
                  </div>
                </div>

                {receiptSale.notes && (
                  <div className="mt-2 pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-600">
                    Catatan: {receiptSale.notes}
                  </div>
                )}

                <div className="mt-3 pt-2 border-t border-dashed border-slate-300 flex justify-center">
                  <div className="w-40">
                    <Code128BarcodeSvg value={receiptSale.invoiceNumber} height={24} showText={true} />
                  </div>
                </div>

                <div className="mt-2 pt-2 border-t border-dashed border-slate-400 text-center text-[10px] text-slate-600 space-y-0.5">
                  <div className="font-bold">Terima Kasih Atas Pembelian Anda</div>
                  <div>Barang/Atribut yang sudah dibeli sesuai ukuran</div>
                  <div>Bukti Sah Pembayaran Koperasi Sekolah</div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2.5">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-emerald-600" />
                <span>Cetak terisolasi 1 halaman penuh (Instan)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReceiptSale(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() =>
                    printKoperasiReceiptInstant(receiptSale, {
                      format: receiptFormat,
                      schoolName,
                      schoolAddress
                    })
                  }
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Struk Sekarang</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL TAMBAH / EDIT ATRIBUT (INPUT HARGA DASAR & HARGA JUAL)         */}
      {/* =================================================================== */}
      {showProductForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-black text-base">
                  {editingProduct
                    ? 'Edit Atribut, Harga Dasar & Harga Jual'
                    : 'Tambah Atribut Koperasi Sekolah Baru'}
                </h3>
                <p className="text-xs text-slate-300">
                  Dilengkapi input Harga Dasar (HPP), Harga Jual, dan generator Barcode otomatis
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProductForm(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Kode Barcode / SKU Atribut
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={formCode}
                      onChange={e => setFormCode(e.target.value.toUpperCase())}
                      placeholder="ATR-SRG-01"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs sm:text-sm uppercase"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setFormCode(
                          `ATR-${Math.floor(1000 + Math.random() * 9000)}`
                        )
                      }
                      className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 cursor-pointer"
                    >
                      Acak
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-extrabold uppercase text-slate-600">
                      Kategori Atribut
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isCustomCategory) {
                          setIsCustomCategory(true);
                          setFormCustomCategory('');
                        } else {
                          setIsCustomCategory(false);
                        }
                      }}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      {isCustomCategory ? 'Pilih Daftar' : '+ Kategori Baru'}
                    </button>
                  </div>

                  {isCustomCategory ? (
                    <input
                      type="text"
                      required
                      value={formCustomCategory}
                      onChange={e => setFormCustomCategory(e.target.value)}
                      placeholder="Ketik kategori baru (mis: Pramuka, Kaos Kaki)..."
                      className="w-full px-3 py-2 rounded-xl border border-emerald-500 bg-emerald-50/40 text-xs sm:text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  ) : (
                    <select
                      value={formCategory}
                      onChange={e => {
                        if (e.target.value === '__CUSTOM_CAT__') {
                          setIsCustomCategory(true);
                          setFormCustomCategory('');
                        } else {
                          setFormCategory(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold bg-white"
                    >
                      {availableCategories.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="__CUSTOM_CAT__">+ Tambah Kategori Baru...</option>
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                  Nama Atribut / Seragam Sekolah
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="Contoh: Seragam Olahraga Lengkap / Topi Bordir SMP..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>

              {/* INPUT HARGA DASAR DAN HARGA JUAL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div>
                  <label className="block text-xs font-extrabold uppercase text-amber-900 mb-1">
                    Harga Dasar / Modal HPP (Rp)
                  </label>
                  <input
                    type="text"
                    required
                    value={
                      formBasePrice
                        ? Number(String(formBasePrice).replace(/[^0-9]/g, '') || 0).toLocaleString('id-ID')
                        : ''
                    }
                    onChange={e => setFormBasePrice(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Contoh: 75.000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white font-bold text-slate-900 text-sm"
                  />
                  <span className="text-[11px] text-slate-500">
                    Harga beli/kulakan dari konveksi atau supplier
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase text-emerald-900 mb-1">
                    Harga Jual Koperasi (Rp)
                  </label>
                  <input
                    type="text"
                    required
                    value={
                      formSellingPrice
                        ? Number(String(formSellingPrice).replace(/[^0-9]/g, '') || 0).toLocaleString('id-ID')
                        : ''
                    }
                    onChange={e => setFormSellingPrice(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Contoh: 95.000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-emerald-400 bg-white font-black text-emerald-800 text-sm"
                  />
                  <span className="text-[11px] text-emerald-700 font-semibold">
                    Laba / Margin Otomatis: Rp {formUnitProfit.toLocaleString('id-ID')} /{' '}
                    {(isCustomUnit ? formCustomUnit : formUnit).trim() || 'Unit'}
                  </span>
                </div>
              </div>

              {/* OPSI BARANG TANPA INPUT STOK (UNTUK TRANSAKSI FOTO COPY / PRINT / JASA) */}
              <div className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsNonStock}
                    onChange={e => {
                      const checked = e.target.checked;
                      setFormIsNonStock(checked);
                      if (checked) {
                        setFormStock('0');
                      } else if (formStock === '0') {
                        setFormStock('50');
                      }
                    }}
                    className="mt-0.5 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <div className="text-xs font-extrabold text-indigo-950">
                      Input Barang / Layanan Tanpa Input Stok (Unlimit — Contoh: Transaksi Foto Copy)
                    </div>
                    <div className="text-[11px] text-indigo-700">
                      Jika dicentang, barang ini dapat ditransaksikan terus di Kasir tanpa batas stok &amp; tidak perlu mengisi jumlah stok.
                    </div>
                  </div>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setFormIsNonStock(true);
                    setFormCategory('Foto Copy');
                    setIsCustomCategory(false);
                    setFormSize('-');
                    setFormUnit('Lembar');
                    setIsCustomUnit(false);
                    if (!formName.trim()) setFormName('Transaksi Foto Copy / Print');
                    if (!formBasePrice) setFormBasePrice('150');
                    if (!formSellingPrice) setFormSellingPrice('300');
                    setFormStock('0');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shrink-0 cursor-pointer shadow-2xs"
                >
                  Preset Foto Copy
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Ukuran
                  </label>
                  <select
                    value={formSize}
                    onChange={e => setFormSize(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold bg-white"
                  >
                    {SIZES.map(s => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Stok Saat Ini
                  </label>
                  {formIsNonStock ? (
                    <div className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-900 text-xs font-extrabold flex items-center justify-between">
                      <span>Tanpa Input Stok (Unlimit)</span>
                    </div>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      value={formStock}
                      onChange={e => setFormStock(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold"
                    />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-extrabold uppercase text-slate-600">
                      Satuan Barang
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isCustomUnit) {
                          setIsCustomUnit(true);
                          setFormCustomUnit(formUnit);
                        } else {
                          setIsCustomUnit(false);
                        }
                      }}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      {isCustomUnit ? 'Pilih Daftar' : '+ Satuan Custom'}
                    </button>
                  </div>

                  {isCustomUnit ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        required
                        value={formCustomUnit}
                        onChange={e => setFormCustomUnit(e.target.value)}
                        placeholder="Ketik satuan (mis: Rim, Meter, Roll)..."
                        className="w-full px-3 py-2 rounded-xl border border-emerald-500 bg-emerald-50/40 text-xs sm:text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  ) : (
                    <select
                      value={formUnit}
                      onChange={e => {
                        if (e.target.value === '__CUSTOM__') {
                          setIsCustomUnit(true);
                          setFormCustomUnit('');
                        } else {
                          setFormUnit(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold bg-white"
                    >
                      {availableUnits.map(u => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                      <option value="__CUSTOM__">+ Ketik Satuan Custom...</option>
                    </select>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                <div className="sm:col-span-7">
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Keterangan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={e => setFormDescription(e.target.value)}
                    placeholder="Keterangan singkat atribut..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div className="sm:col-span-5 bg-slate-50 p-2 rounded-xl border border-slate-200 text-center">
                  <div className="text-[10px] font-bold text-slate-500 mb-1">
                    Pratinjau Barcode
                  </div>
                  <div className="w-36 mx-auto">
                    <Code128BarcodeSvg value={formCode || 'ATR-01'} height={24} showText={true} />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowProductForm(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow cursor-pointer"
                >
                  {savingProduct ? 'Menyimpan...' : 'Simpan Atribut & Harga'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL TAMBAH STOK / KULAKAN ATRIBUT (OPSIONAL CATAT PENGELUARAN BKU) */}
      {/* =================================================================== */}
      {restockProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-black text-base">Tambah Stok / Kulakan Atribut</h3>
                <p className="text-xs text-slate-300">
                  {restockProduct.name} (Uk: {restockProduct.size})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestockProduct(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRestock} className="p-5 space-y-4">
              {/* Ringkasan Kalkulasi Stok Sebelum -> Masuk -> Akhir */}
              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">Stok Saat Ini</div>
                  <div className="text-sm font-black text-slate-800 mt-0.5">
                    {restockProduct.stock} {restockProduct.unit}
                  </div>
                </div>
                <div className="border-x border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-emerald-700">+Stok Masuk</div>
                  <div className="text-sm font-black text-emerald-700 mt-0.5">
                    +{Math.max(0, Number(restockQty) || 0)} {restockProduct.unit}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-indigo-700">Stok Akhir</div>
                  <div className="text-sm font-black text-indigo-900 mt-0.5">
                    {(restockProduct.stock || 0) + Math.max(0, Number(restockQty) || 0)}{' '}
                    {restockProduct.unit}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Jumlah Stok Masuk ({restockProduct.unit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={restockQty}
                    onChange={e => setRestockQty(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 font-black text-base"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold uppercase text-slate-600 mb-1">
                    Tanggal Barang Masuk
                  </label>
                  <input
                    type="date"
                    required
                    value={restockDate}
                    onChange={e => setRestockDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Harga Dasar / HPP (Rp)
                  </label>
                  <input
                    type="text"
                    value={
                      restockBasePrice
                        ? Number(String(restockBasePrice).replace(/[^0-9]/g, '') || 0).toLocaleString('id-ID')
                        : ''
                    }
                    onChange={e => setRestockBasePrice(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="text"
                    value={
                      restockSellingPrice
                        ? Number(String(restockSellingPrice).replace(/[^0-9]/g, '') || 0).toLocaleString('id-ID')
                        : ''
                    }
                    onChange={e => setRestockSellingPrice(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Nama Konveksi / Supplier (Opsional)
                  </label>
                  <input
                    type="text"
                    value={restockSupplier}
                    onChange={e => setRestockSupplier(e.target.value)}
                    placeholder="Contoh: Konveksi Barokah..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Catatan / No. Nota Supplier
                  </label>
                  <input
                    type="text"
                    value={restockNotes}
                    onChange={e => setRestockNotes(e.target.value)}
                    placeholder="Ket. pengiriman / no nota..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restockRecordExpense}
                    onChange={e => setRestockRecordExpense(e.target.checked)}
                    className="mt-0.5 rounded text-emerald-600"
                  />
                  <span className="text-xs font-bold text-amber-950">
                    Catat otomatis sebagai Pengeluaran Kulakan di Buku Kas Terpadu (BKU) Bendahara
                  </span>
                </label>

                {restockRecordExpense && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs text-amber-900 font-semibold">
                      <span>Total Biaya Kulakan:</span>
                      <span className="font-black text-sm">
                        Rp{' '}
                        {(
                          (Number(restockQty) || 0) *
                          (Number(String(restockBasePrice).replace(/[^0-9]/g, '')) || 0)
                        ).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <select
                      value={restockPaymentMethod}
                      onChange={e => setRestockPaymentMethod(e.target.value as 'kas' | 'bank')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold"
                    >
                      <option value="kas">Ambil dari Kas Tunai Bendahara</option>
                      <option value="bank">Transfer dari Rekening Bank</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockProduct(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
                >
                  Simpan Penambahan Stok
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH & KELOLA KATEGORI KOPERASI */}
      {showCategoryManager && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-black text-base">Tambah &amp; Kelola Kategori Koperasi</h3>
                <p className="text-xs text-slate-300">
                  Tambahkan kategori barang/atribut baru untuk katalog Kasir &amp; Laporan Koperasi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryManager(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form onSubmit={handleAddNewCategory} className="space-y-2">
                <label className="block text-xs font-extrabold uppercase text-slate-600">
                  Nama Kategori Baru
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={e => setNewCategoryInput(e.target.value)}
                    placeholder="Contoh: Pramuka, Kaos Kaki, Makanan..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-extrabold uppercase text-slate-500">
                  Daftar Kategori Aktif ({availableCategories.length} Kategori)
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50">
                  {availableCategories.map(cat => {
                    const isDefault = CATEGORIES.includes(cat);
                    const isCustomSaved = customCategories.includes(cat);
                    const productCount = products.filter(p => p.category === cat).length;
                    return (
                      <div
                        key={cat}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{cat}</span>
                            {isDefault ? (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                Standar
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {productCount} Jenis Atribut/Barang
                          </div>
                        </div>
                        {!isDefault && isCustomSaved && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomCategory(cat)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold cursor-pointer"
                            title="Hapus Kategori Custom"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(false)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CETAK LABEL BARCODE */}
      {showBarcodeModal && (
        <BarcodeLabelPrintModal
          products={products}
          initialSelectedProductId={barcodeProductId}
          schoolName={`KOPERASI ${schoolName}`}
          onClose={() => {
            setShowBarcodeModal(false);
            setBarcodeProductId(null);
          }}
        />
      )}

      {/* MODAL PEMBAYARAN MIDTRANS SNAP / QRIS KOPERASI */}
      <MidtransPayModal
        isOpen={midtransPayState.isOpen}
        token={midtransPayState.token}
        orderId={midtransPayState.orderId}
        amount={midtransPayState.amount}
        itemName={midtransPayState.itemName}
        isProduction={midtransPayState.isProduction}
        clientKey={midtransPayState.clientKey}
        redirectUrl={midtransPayState.redirectUrl}
        onSuccess={async () => {
          const pending = midtransPayState.pendingPayload;
          setMidtransPayState(prev => ({ ...prev, isOpen: false, pendingPayload: null }));
          if (pending) {
            await finalizeKoperasiSale(pending);
          }
        }}
        onClose={() => {
          setMidtransPayState(prev => ({ ...prev, isOpen: false }));
        }}
      />
    </div>
  );
};
export default KoperasiAdminPanel;
