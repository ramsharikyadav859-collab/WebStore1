import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, type User as FirebaseUser } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { translations, type Language } from '../i18n/translations';
import { ensureUserAndHotel } from '../services/firestoreService';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  HOTEL_ID,
  type AuditLog,
  type Category,
  type DailyStockEntry,
  type GroceryItem,
  type Hotel,
  type Indent,
  type IndentItem,
  type NoteEntry,
  type NotificationEntry,
  type OrderList,
  type OrderListItem,
  type PriceHistoryEntry,
  type Purchase,
  type PurchaseItem,
  type StockTransaction,
  type Supplier,
  type SupplierPrice,
  type UserProfile,
} from '../types/models';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'warning' | 'info';
}

interface AppContextValue {
  authUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  authLoading: boolean;
  authError: string | null;
  dataLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (typeof translations)['en'] | (typeof translations)['hi'];
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  // Live Firestore collections
  hotel: Hotel | null;
  users: UserProfile[];
  categories: Category[];
  items: GroceryItem[];
  suppliers: Supplier[];
  purchases: Purchase[];
  purchaseItems: PurchaseItem[];
  stockTransactions: StockTransaction[];
  dailyStock: DailyStockEntry[];
  supplierPrices: SupplierPrice[];
  priceHistory: PriceHistoryEntry[];
  notes: NoteEntry[];
  notifications: NotificationEntry[];
  auditLogs: AuditLog[];
  indents: Indent[];
  indentItems: IndentItem[];
  orderLists: OrderList[];
  orderListItems: OrderListItem[];
  // Permission flags
  isAdmin: boolean;
  isManagerOrAdmin: boolean;
  canIssueStock: boolean;
  isUserOnly: boolean;
  canEditMaster: boolean;
  canConfirmPurchase: boolean;
  canManageUsers: boolean;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('hg_theme') : null;
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [language, setLanguageState] = useState<Language>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('hg_lang') : null;
    return saved === 'hi' ? 'hi' : 'en';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Live collections
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [stockTransactions, setStockTransactions] = useState<StockTransaction[]>([]);
  const [dailyStock, setDailyStock] = useState<DailyStockEntry[]>([]);
  const [supplierPrices, setSupplierPrices] = useState<SupplierPrice[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [indents, setIndents] = useState<Indent[]>([]);
  const [indentItems, setIndentItems] = useState<IndentItem[]>([]);
  const [orderLists, setOrderLists] = useState<OrderList[]>([]);
  const [orderListItems, setOrderListItems] = useState<OrderListItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `tst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('hg_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    window.localStorage.setItem('hg_lang', lang);
  }, []);

  // Auth State Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        setUserProfile(null);
        setAuthLoading(false);
        return;
      }
      try {
        const profile = await ensureUserAndHotel(
          user.uid,
          user.email || '',
          user.displayName || user.email?.split('@')[0] || 'Hotel Staff'
        );
        setUserProfile(profile);
        setAuthError(null);
      } catch (err) {
        console.error('Failed to provision user profile:', err);
        setUserProfile(null);
        setAuthError(err instanceof Error ? err.message : 'Failed to load staff profile from Firestore.');
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to own user profile updates in real time
  useEffect(() => {
    if (!authUser) return;
    const unsub = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${authUser.uid}`)
    );
    return () => unsub();
  }, [authUser]);

  // Attach hotel collection listeners only when authenticated & active
  useEffect(() => {
    if (!authUser || !userProfile || userProfile.status !== 'active') {
      setHotel(null);
      setUsers([]);
      setCategories([]);
      setItems([]);
      setSuppliers([]);
      setPurchases([]);
      setPurchaseItems([]);
      setStockTransactions([]);
      setDailyStock([]);
      setSupplierPrices([]);
      setPriceHistory([]);
      setNotes([]);
      setNotifications([]);
      setAuditLogs([]);
      setIndents([]);
      setIndentItems([]);
      setOrderLists([]);
      setOrderListItems([]);
      return;
    }

    setDataLoading(true);
    const hotelFilter = where('hotelId', '==', HOTEL_ID);
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'hotels', HOTEL_ID),
        (snap) => {
          setHotel(snap.exists() ? (snap.data() as Hotel) : null);
          setDataLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `hotels/${HOTEL_ID}`)
      )
    );

    const subscribeCol = <T,>(
      path: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      sortFn?: (a: T, b: T) => number
    ) => {
      const q = query(collection(db, path), hotelFilter);
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as T);
            if (sortFn) list.sort(sortFn);
            setter(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, path)
        )
      );
    };

    const byTimeDesc = <T extends { createdAt?: { toMillis?: () => number } }>(a: T, b: T) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);

    subscribeCol<Category>('categories', setCategories, (a, b) => a.name.localeCompare(b.name));
    subscribeCol<GroceryItem>('items', setItems, (a, b) => a.name.localeCompare(b.name));
    subscribeCol<Supplier>('suppliers', setSuppliers, (a, b) => a.name.localeCompare(b.name));
    subscribeCol<Purchase>('purchases', setPurchases, byTimeDesc);
    subscribeCol<PurchaseItem>('purchaseItems', setPurchaseItems, byTimeDesc);
    subscribeCol<StockTransaction>('stockTransactions', setStockTransactions, byTimeDesc);
    subscribeCol<DailyStockEntry>('dailyStock', setDailyStock, (a, b) => b.date.localeCompare(a.date));
    subscribeCol<SupplierPrice>('supplierPrices', setSupplierPrices, (a, b) => a.itemName.localeCompare(b.itemName));
    subscribeCol<PriceHistoryEntry>('priceHistory', setPriceHistory, byTimeDesc);
    subscribeCol<NoteEntry>('notes', setNotes, byTimeDesc);
    subscribeCol<NotificationEntry>('notifications', setNotifications, byTimeDesc);
    subscribeCol<AuditLog>('auditLogs', setAuditLogs, byTimeDesc);
    subscribeCol<Indent>('indents', setIndents, byTimeDesc);
    subscribeCol<IndentItem>('indentItems', setIndentItems, byTimeDesc);

    if (userProfile.role === 'admin' || userProfile.role === 'manager' || userProfile.role === 'storekeeper') {
      subscribeCol<OrderList>('orderLists', setOrderLists, byTimeDesc);
      subscribeCol<OrderListItem>('orderListItems', setOrderListItems, (a, b) =>
        a.itemName.localeCompare(b.itemName)
      );
    } else {
      setOrderLists([]);
      setOrderListItems([]);
    }

    // Users list: bootstrapped admin can list all users; others see self
    if (authUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as UserProfile);
            list.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setUsers(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
    } else {
      setUsers(userProfile ? [userProfile] : []);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authUser, userProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      pushToast({ title: 'Signed in successfully', variant: 'success' });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      let msg = err instanceof Error ? err.message : 'Google Sign-In failed';
      if (code === 'auth/unauthorized-domain') {
        msg = `Domain "${host}" is not authorized in Firebase Auth. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains (Project: gen-lang-client-0793004608).`;
      } else if (code === 'auth/popup-blocked') {
        msg = 'Sign-in popup was blocked by the browser. Please allow popups for this site and try again.';
      } else if (code === 'auth/popup-closed-by-user') {
        msg = 'Sign-in popup was closed before completing Google authentication.';
      } else if (code === 'auth/operation-not-allowed') {
        msg = 'Google Sign-In provider is not enabled in Firebase Console -> Authentication -> Sign-in method.';
      }
      setAuthError(msg);
      pushToast({ title: 'Authentication failed', description: msg, variant: 'error' });
    }
  }, [pushToast]);

  const signOut = useCallback(async () => {
    await fbSignOut(auth);
    pushToast({ title: 'Signed out', variant: 'info' });
  }, [pushToast]);

  const isAdmin = userProfile?.role === 'admin' && userProfile?.status === 'active';
  const isManagerOrAdmin =
    (userProfile?.role === 'admin' || userProfile?.role === 'manager') && userProfile?.status === 'active';
  const canIssueStock =
    (userProfile?.role === 'admin' || userProfile?.role === 'manager' || userProfile?.role === 'storekeeper') &&
    userProfile?.status === 'active';
  const isUserOnly = userProfile?.role === 'user' && userProfile?.status === 'active';

  const value = useMemo<AppContextValue>(
    () => ({
      authUser,
      userProfile,
      authLoading,
      authError,
      dataLoading,
      signInWithGoogle,
      signOut,
      theme,
      toggleTheme,
      language,
      setLanguage,
      t: translations[language],
      toasts,
      pushToast,
      dismissToast,
      hotel,
      users,
      categories,
      items,
      suppliers,
      purchases,
      purchaseItems,
      stockTransactions,
      dailyStock,
      supplierPrices,
      priceHistory,
      notes,
      notifications,
      auditLogs,
      indents,
      indentItems,
      orderLists,
      orderListItems,
      isAdmin,
      isManagerOrAdmin,
      canIssueStock,
      isUserOnly,
      canEditMaster: isManagerOrAdmin,
      canConfirmPurchase: isManagerOrAdmin,
      canManageUsers: isAdmin,
    }),
    [
      authUser,
      userProfile,
      authLoading,
      authError,
      dataLoading,
      signInWithGoogle,
      signOut,
      theme,
      toggleTheme,
      language,
      setLanguage,
      toasts,
      pushToast,
      dismissToast,
      hotel,
      users,
      categories,
      items,
      suppliers,
      purchases,
      purchaseItems,
      stockTransactions,
      dailyStock,
      supplierPrices,
      priceHistory,
      notes,
      notifications,
      auditLogs,
      indents,
      indentItems,
      orderLists,
      orderListItems,
      isAdmin,
      isManagerOrAdmin,
      canIssueStock,
      isUserOnly,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
