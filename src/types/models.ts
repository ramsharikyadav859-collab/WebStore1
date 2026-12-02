import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'manager' | 'storekeeper' | 'user';
export type UserStatus = 'active' | 'inactive';
export type ItemUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'pack' | 'box' | 'dozen' | 'tin' | 'bag';
export type PaymentStatus = 'paid' | 'pending' | 'partial';
export type PurchaseStatus = 'draft' | 'confirmed' | 'cancelled';
export type StockTxType = 'stock_in' | 'stock_out' | 'purchase' | 'wastage' | 'adjustment';
export type NoteEntityType = 'item' | 'supplier' | 'purchase' | 'stock_transaction' | 'general';
export type NotePriority = 'low' | 'medium' | 'high' | 'urgent';
export type FollowUpStatus = 'open' | 'in_progress' | 'resolved';
export type NotificationType =
  | 'low_stock'
  | 'out_of_stock'
  | 'price_hike'
  | 'purchase_confirmed'
  | 'daily_closing'
  | 'indent_request'
  | 'order_list'
  | 'system';
export type NotificationSeverity = 'info' | 'warning' | 'critical';
export type IndentPriority = 'normal' | 'urgent';
export type IndentStatus = 'pending' | 'partial' | 'issued' | 'rejected';
export type OrderListStatus = 'pending_manager' | 'ordered' | 'purchased' | 'cancelled';

export const HOTEL_ID = 'hotel-main';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'ramsharikyadav859@gmail.com';
export const ITEM_UNITS: ItemUnit[] = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'box', 'dozen', 'tin', 'bag'];

// Boundary constants synchronized with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  NAME_MAX: 120,
  SHORT_MAX: 80,
  CODE_MAX: 40,
  REMARKS_MAX: 500,
  DESC_MAX: 500,
  NOTE_DESC_MAX: 2000,
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
} as const;

export interface Hotel {
  hotelId: string;
  name: string;
  address?: string;
  city?: string;
  gstNumber?: string;
  phone?: string;
  email?: string;
  currency: 'INR';
  lowStockAlertEnabled: boolean;
  priceHikeThresholdPct: number;
  updatedBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  hotelId: string;
  department?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Category {
  categoryId: string;
  hotelId: string;
  name: string;
  nameHi?: string;
  description?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GroceryItem {
  itemId: string;
  itemCode: string;
  hotelId: string;
  name: string;
  nameHi?: string;
  categoryId: string;
  categoryName: string;
  unit: ItemUnit;
  openingStock: number;
  currentStock: number;
  minimumStock: number;
  lastPurchaseRate: number;
  currentMarketRate: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  description?: string;
  remarks?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Supplier {
  supplierId: string;
  hotelId: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  gstNumber?: string;
  address?: string;
  categoryFocus?: string;
  paymentTerms?: string;
  rating?: number;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Purchase {
  purchaseId: string;
  hotelId: string;
  supplierId: string;
  supplierName: string;
  invoiceNumber: string;
  purchaseDate: string;
  subtotal: number;
  discountAmount: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  status: PurchaseStatus;
  invoiceUrl?: string;
  invoiceFileName?: string;
  remarks?: string;
  itemCount: number;
  createdBy: string;
  createdByName: string;
  confirmedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PurchaseItem {
  purchaseItemId: string;
  hotelId: string;
  purchaseId: string;
  purchaseDate: string;
  supplierId: string;
  supplierName: string;
  itemId: string;
  itemName: string;
  quantity: number;
  unit: ItemUnit;
  rate: number;
  discountPct: number;
  gstPct: number;
  lineTotal: number;
  remarks?: string;
  createdBy: string;
  createdAt: Timestamp;
}

export interface StockTransaction {
  transactionId: string;
  hotelId: string;
  itemId: string;
  itemName: string;
  unit: ItemUnit;
  type: StockTxType;
  quantity: number;
  previousStock: number;
  newStock: number;
  unitRate: number;
  totalValue: number;
  transactionDate: string;
  referenceType: 'manual' | 'purchase' | 'daily_register' | 'indent';
  referenceId?: string;
  department?: string;
  remarks?: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
}

export interface DailyStockEntry {
  dailyStockId: string;
  hotelId: string;
  date: string;
  itemId: string;
  itemName: string;
  categoryName: string;
  unit: ItemUnit;
  openingStock: number;
  received: number;
  purchased: number;
  consumed: number;
  wastage: number;
  closingStock: number;
  remarks?: string;
  isConfirmed: boolean;
  confirmedBy?: string;
  confirmedByName?: string;
  staffId: string;
  staffName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SupplierPrice {
  priceId: string;
  hotelId: string;
  itemId: string;
  itemName: string;
  categoryName: string;
  supplierId: string;
  supplierName: string;
  quotedUnit: string;
  baseUnit: ItemUnit;
  conversionFactor: number;
  quotedRate: number;
  gstPct: number;
  normalizedRateExclGst: number;
  normalizedRateInclGst: number;
  effectiveDate: string;
  remarks?: string;
  updatedBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PriceHistoryEntry {
  historyId: string;
  hotelId: string;
  itemId: string;
  itemName: string;
  categoryName: string;
  unit: ItemUnit;
  supplierId?: string;
  supplierName: string;
  previousPrice: number;
  newPrice: number;
  amountIncreased: number;
  percentageIncreased: number;
  changeDate: string;
  reason?: string;
  managementNotes?: string;
  isAlertTriggered: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
}

export interface NoteEntry {
  noteId: string;
  hotelId: string;
  entityType: NoteEntityType;
  entityId?: string;
  entityLabel?: string;
  title: string;
  description: string;
  priority: NotePriority;
  followUpStatus: FollowUpStatus;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface NotificationEntry {
  notificationId: string;
  hotelId: string;
  type: NotificationType;
  title: string;
  message: string;
  severity: NotificationSeverity;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  createdBy: string;
  createdAt: Timestamp;
}

export interface AuditLog {
  logId: string;
  hotelId: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  createdAt: Timestamp;
}

export interface Indent {
  indentId: string;
  hotelId: string;
  indentNumber: string;
  department: string;
  neededDate: string;
  priority: IndentPriority;
  status: IndentStatus;
  itemCount: number;
  remarks?: string;
  requestedBy: string;
  requestedByName: string;
  issuedBy?: string;
  issuedByName?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface IndentItem {
  indentItemId: string;
  hotelId: string;
  indentId: string;
  itemId: string;
  itemName: string;
  unit: ItemUnit;
  requestedQty: number;
  issuedQty: number;
  remarks?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface OrderList {
  orderListId: string;
  hotelId: string;
  orderNumber: string;
  title: string;
  neededDate: string;
  status: OrderListStatus;
  itemCount: number;
  targetSupplierId?: string;
  targetSupplierName?: string;
  remarks?: string;
  createdBy: string;
  createdByName: string;
  orderedBy?: string;
  orderedByName?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface OrderListItem {
  orderListItemId: string;
  hotelId: string;
  orderListId: string;
  itemId: string;
  itemName: string;
  categoryName: string;
  unit: ItemUnit;
  currentStockAtOrder: number;
  orderQty: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  estimatedRate: number;
  remarks?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
