import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  FIELD_LIMITS,
  HOTEL_ID,
  type Category,
  type DailyStockEntry,
  type FollowUpStatus,
  type GroceryItem,
  type Hotel,
  type Indent,
  type IndentItem,
  type IndentPriority,
  type ItemUnit,
  type NoteEntityType,
  type NotePriority,
  type OrderList,
  type OrderListItem,
  type OrderListStatus,
  type PaymentStatus,
  type PriceHistoryEntry,
  type Purchase,
  type PurchaseStatus,
  type StockTxType,
  type Supplier,
  type UserProfile,
  type UserRole,
  type UserStatus,
} from '../types/models';
import { clampStr, generateId, getTodayISO, round2 } from '../utils/formatters';

function assertSafeId(id: string, label = 'ID'): string {
  const trimmed = clampStr(id, FIELD_LIMITS.ID_MAX);
  if (!trimmed || !FIELD_LIMITS.ID_PATTERN.test(trimmed)) {
    throw new Error(`Invalid ${label}: must be alphanumeric with _ or -`);
  }
  return trimmed;
}

function addAuditLogToBatch(
  batch: WriteBatch,
  actor: UserProfile,
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): void {
  const logId = generateId('log');
  const logRef = doc(db, 'auditLogs', logId);
  batch.set(logRef, {
    logId,
    hotelId: HOTEL_ID,
    action: clampStr(action, 80),
    entityType: clampStr(entityType, 60),
    entityId: clampStr(entityId, FIELD_LIMITS.ID_MAX) || 'system',
    summary: clampStr(summary, 500),
    actorUid: actor.uid,
    actorName: clampStr(actor.displayName, 100) || actor.email,
    actorRole: actor.role,
    createdAt: serverTimestamp(),
  });
}

function addNotificationToBatch(
  batch: WriteBatch,
  actor: UserProfile,
  type:
    | 'low_stock'
    | 'out_of_stock'
    | 'price_hike'
    | 'purchase_confirmed'
    | 'daily_closing'
    | 'indent_request'
    | 'order_list'
    | 'system',
  title: string,
  message: string,
  severity: 'info' | 'warning' | 'critical',
  entityType?: string,
  entityId?: string
): void {
  const notificationId = generateId('ntf');
  const ntfRef = doc(db, 'notifications', notificationId);
  batch.set(ntfRef, {
    notificationId,
    hotelId: HOTEL_ID,
    type,
    title: clampStr(title, 150),
    message: clampStr(message, 500),
    severity,
    entityType: clampStr(entityType, 50),
    entityId: clampStr(entityId, FIELD_LIMITS.ID_MAX),
    isRead: false,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
}

// ============================================================================
// User & Hotel Bootstrapping
// ============================================================================
export async function ensureUserAndHotel(
  uid: string,
  email: string,
  displayName: string
): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  let profile: UserProfile;
  const isBootstrapAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  if (!snap.exists()) {
    const newProfile = {
      uid,
      displayName: clampStr(displayName || email.split('@')[0], 100) || 'Hotel Staff',
      email: clampStr(email, 150),
      phone: '',
      role: (isBootstrapAdmin ? 'admin' : 'storekeeper') as UserRole,
      status: 'active' as UserStatus,
      hotelId: HOTEL_ID,
      department: isBootstrapAdmin ? 'Management' : 'Kitchen Store',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, newProfile);
      const createdSnap = await getDoc(userRef);
      profile = createdSnap.data() as UserProfile;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }
  } else {
    profile = snap.data() as UserProfile;
  }

  // Ensure hotel config exists when admin logs in
  const hotelRef = doc(db, 'hotels', HOTEL_ID);
  try {
    const hotelSnap = await getDoc(hotelRef);
    if (!hotelSnap.exists() && (profile.role === 'admin' || isBootstrapAdmin)) {
      await setDoc(hotelRef, {
        hotelId: HOTEL_ID,
        name: 'The Grand Aurum Palace',
        address: '14 Heritage Boulevard, Connaught Place',
        city: 'New Delhi',
        gstNumber: '07AAACG1234F1Z5',
        phone: '+91 11 4500 8800',
        email: email,
        currency: 'INR',
        lowStockAlertEnabled: true,
        priceHikeThresholdPct: 5,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-admins cannot create hotels; ignore if hotel doesn't exist yet
  }

  return profile;
}

export async function updateHotelSettings(
  actor: UserProfile,
  data: Pick<Hotel, 'name' | 'address' | 'city' | 'gstNumber' | 'phone' | 'email' | 'lowStockAlertEnabled' | 'priceHikeThresholdPct'>
): Promise<void> {
  const hotelRef = doc(db, 'hotels', HOTEL_ID);
  try {
    const batch = writeBatch(db);
    batch.update(hotelRef, {
      name: clampStr(data.name, 120) || 'Hotel Property',
      address: clampStr(data.address, 300),
      city: clampStr(data.city, 80),
      gstNumber: clampStr(data.gstNumber, 30),
      phone: clampStr(data.phone, 30),
      email: clampStr(data.email, 150),
      lowStockAlertEnabled: Boolean(data.lowStockAlertEnabled),
      priceHikeThresholdPct: Math.max(0, Math.min(100, Number(data.priceHikeThresholdPct) || 5)),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, actor, 'UPDATE_HOTEL_SETTINGS', 'hotels', HOTEL_ID, `Updated hotel settings for ${data.name}`);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${HOTEL_ID}`);
  }
}

export async function updateUserRoleAndStatus(
  actor: UserProfile,
  targetUid: string,
  updates: { displayName: string; phone?: string; role: UserRole; status: UserStatus; department?: string }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), {
      displayName: clampStr(updates.displayName, 100) || 'Staff Member',
      phone: clampStr(updates.phone, 30),
      role: updates.role,
      status: updates.status,
      department: clampStr(updates.department, 80),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(
      batch,
      actor,
      'UPDATE_USER_RBAC',
      'users',
      targetUid,
      `Set user ${updates.displayName} role=${updates.role}, status=${updates.status}`
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

// ============================================================================
// Categories CRUD
// ============================================================================
export async function saveCategory(
  actor: UserProfile,
  input: { categoryId?: string; name: string; nameHi?: string; description?: string; isActive: boolean }
): Promise<string> {
  const isNew = !input.categoryId;
  const categoryId = isNew ? generateId('cat') : assertSafeId(input.categoryId!, 'categoryId');
  const catRef = doc(db, 'categories', categoryId);
  try {
    const batch = writeBatch(db);
    if (isNew) {
      batch.set(catRef, {
        categoryId,
        hotelId: HOTEL_ID,
        name: clampStr(input.name, 80),
        nameHi: clampStr(input.nameHi, 80),
        description: clampStr(input.description, 300),
        isActive: Boolean(input.isActive),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'CREATE_CATEGORY', 'categories', categoryId, `Created category ${input.name}`);
    } else {
      batch.update(catRef, {
        name: clampStr(input.name, 80),
        nameHi: clampStr(input.nameHi, 80),
        description: clampStr(input.description, 300),
        isActive: Boolean(input.isActive),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'UPDATE_CATEGORY', 'categories', categoryId, `Updated category ${input.name}`);
    }
    await batch.commit();
    return categoryId;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `categories/${categoryId}`);
  }
}

// ============================================================================
// Grocery Items CRUD
// ============================================================================
export async function saveGroceryItem(
  actor: UserProfile,
  input: {
    itemId?: string;
    itemCode: string;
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
  }
): Promise<string> {
  const isNew = !input.itemId;
  const itemId = isNew ? generateId('itm') : assertSafeId(input.itemId!, 'itemId');
  const itemRef = doc(db, 'items', itemId);

  try {
    const batch = writeBatch(db);
    if (isNew) {
      const opening = Math.max(0, round2(input.openingStock));
      const current = Math.max(0, round2(input.currentStock));
      batch.set(itemRef, {
        itemId,
        itemCode: clampStr(input.itemCode, 40) || itemId.toUpperCase(),
        hotelId: HOTEL_ID,
        name: clampStr(input.name, 120),
        nameHi: clampStr(input.nameHi, 120),
        categoryId: assertSafeId(input.categoryId, 'categoryId'),
        categoryName: clampStr(input.categoryName, 80),
        unit: input.unit,
        openingStock: opening,
        currentStock: current,
        minimumStock: Math.max(0, round2(input.minimumStock)),
        lastPurchaseRate: Math.max(0, round2(input.lastPurchaseRate)),
        currentMarketRate: Math.max(0, round2(input.currentMarketRate)),
        preferredSupplierId: clampStr(input.preferredSupplierId, 128),
        preferredSupplierName: clampStr(input.preferredSupplierName, 120),
        description: clampStr(input.description, 500),
        remarks: clampStr(input.remarks, 500),
        isActive: Boolean(input.isActive),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (current <= Math.max(0, round2(input.minimumStock))) {
        addNotificationToBatch(
          batch,
          actor,
          current === 0 ? 'out_of_stock' : 'low_stock',
          current === 0 ? `Out of Stock: ${input.name}` : `Low Stock: ${input.name}`,
          `Initial stock ${current} ${input.unit} is at or below minimum (${input.minimumStock} ${input.unit}).`,
          current === 0 ? 'critical' : 'warning',
          'item',
          itemId
        );
      }
      addAuditLogToBatch(batch, actor, 'CREATE_ITEM', 'items', itemId, `Added item ${input.name} (${input.itemCode})`);
    } else {
      batch.update(itemRef, {
        itemCode: clampStr(input.itemCode, 40),
        name: clampStr(input.name, 120),
        nameHi: clampStr(input.nameHi, 120),
        categoryId: assertSafeId(input.categoryId, 'categoryId'),
        categoryName: clampStr(input.categoryName, 80),
        unit: input.unit,
        openingStock: Math.max(0, round2(input.openingStock)),
        currentStock: Math.max(0, round2(input.currentStock)),
        minimumStock: Math.max(0, round2(input.minimumStock)),
        lastPurchaseRate: Math.max(0, round2(input.lastPurchaseRate)),
        currentMarketRate: Math.max(0, round2(input.currentMarketRate)),
        preferredSupplierId: clampStr(input.preferredSupplierId, 128),
        preferredSupplierName: clampStr(input.preferredSupplierName, 120),
        description: clampStr(input.description, 500),
        remarks: clampStr(input.remarks, 500),
        isActive: Boolean(input.isActive),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'UPDATE_ITEM', 'items', itemId, `Updated item ${input.name}`);
    }
    await batch.commit();
    return itemId;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `items/${itemId}`);
  }
}

export async function toggleItemActive(actor: UserProfile, item: GroceryItem): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'items', item.itemId), {
      isActive: !item.isActive,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(
      batch,
      actor,
      item.isActive ? 'DEACTIVATE_ITEM' : 'ACTIVATE_ITEM',
      'items',
      item.itemId,
      `${item.isActive ? 'Deactivated' : 'Activated'} item ${item.name}`
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `items/${item.itemId}`);
  }
}

export interface BulkImportItemRow {
  itemCode: string;
  name: string;
  nameHi?: string;
  categoryName: string;
  unit: ItemUnit;
  openingStock: number;
  currentStock: number;
  minimumStock: number;
  lastPurchaseRate: number;
  currentMarketRate: number;
  preferredSupplierName?: string;
  description?: string;
  remarks?: string;
}

export async function bulkImportGroceryItems(
  actor: UserProfile,
  rows: BulkImportItemRow[],
  existingCategories: Category[],
  existingItems: GroceryItem[],
  existingSuppliers: Supplier[],
  duplicateMode: 'skip' | 'update'
): Promise<{ created: number; updated: number; skipped: number; categoriesCreated: number }> {
  if (rows.length === 0) {
    return { created: 0, updated: 0, skipped: 0, categoriesCreated: 0 };
  }

  // 1. Resolve or create missing categories first (items rules require category doc to exist)
  const categoryByName = new Map<string, { categoryId: string; name: string }>();
  existingCategories.forEach((c) => {
    categoryByName.set(c.name.trim().toLowerCase(), { categoryId: c.categoryId, name: c.name });
  });

  const missingCategoryNames = new Map<string, string>();
  rows.forEach((r) => {
    const catName = clampStr(r.categoryName || 'General Groceries', 80) || 'General Groceries';
    const key = catName.toLowerCase();
    if (!categoryByName.has(key) && !missingCategoryNames.has(key)) {
      missingCategoryNames.set(key, catName);
    }
  });

  let categoriesCreated = 0;
  if (missingCategoryNames.size > 0) {
    try {
      const entries = Array.from(missingCategoryNames.entries());
      for (let i = 0; i < entries.length; i += 200) {
        const catBatch = writeBatch(db);
        const chunk = entries.slice(i, i + 200);
        chunk.forEach(([key, catName]) => {
          const categoryId = generateId('cat');
          catBatch.set(doc(db, 'categories', categoryId), {
            categoryId,
            hotelId: HOTEL_ID,
            name: catName,
            nameHi: '',
            description: 'Auto-created during Excel item list import',
            isActive: true,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          categoryByName.set(key, { categoryId, name: catName });
          categoriesCreated += 1;
        });
        await catBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'categories/bulk_import');
    }
  }

  // 2. Lookup maps for existing items and suppliers
  const itemByCode = new Map<string, GroceryItem>();
  const itemByName = new Map<string, GroceryItem>();
  existingItems.forEach((it) => {
    itemByCode.set(it.itemCode.trim().toLowerCase(), it);
    itemByName.set(it.name.trim().toLowerCase(), it);
  });

  const supplierByName = new Map<string, Supplier>();
  existingSuppliers.forEach((s) => {
    supplierByName.set(s.name.trim().toLowerCase(), s);
  });

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let nextSeq = existingItems.length + 1;

  const ops: Array<{ type: 'create' | 'update'; itemId: string; payload: Record<string, unknown>; isLow: boolean; isOut: boolean; name: string; unit: ItemUnit; curr: number; min: number }> = [];

  for (const row of rows) {
    const cleanName = clampStr(row.name, 120);
    if (!cleanName) {
      skipped += 1;
      continue;
    }

    const catKey = (clampStr(row.categoryName || 'General Groceries', 80) || 'General Groceries').toLowerCase();
    const cat = categoryByName.get(catKey)!;

    const rawCode = clampStr(row.itemCode, 40);
    const existing =
      (rawCode ? itemByCode.get(rawCode.toLowerCase()) : undefined) ||
      itemByName.get(cleanName.toLowerCase());

    const sup = row.preferredSupplierName
      ? supplierByName.get(row.preferredSupplierName.trim().toLowerCase())
      : undefined;

    const opening = Math.max(0, round2(row.openingStock));
    const current = Math.max(0, round2(row.currentStock));
    const minimum = Math.max(0, round2(row.minimumStock));
    const lastRate = Math.max(0, round2(row.lastPurchaseRate));
    const marketRate = Math.max(0, round2(row.currentMarketRate || lastRate));

    if (existing) {
      if (duplicateMode === 'skip') {
        skipped += 1;
        continue;
      }
      ops.push({
        type: 'update',
        itemId: existing.itemId,
        name: cleanName,
        unit: row.unit,
        curr: current,
        min: minimum,
        isLow: false,
        isOut: false,
        payload: {
          itemCode: rawCode || existing.itemCode,
          name: cleanName,
          nameHi: clampStr(row.nameHi, 120),
          categoryId: cat.categoryId,
          categoryName: cat.name,
          unit: row.unit,
          openingStock: opening,
          currentStock: current,
          minimumStock: minimum,
          lastPurchaseRate: lastRate,
          currentMarketRate: marketRate,
          preferredSupplierId: sup?.supplierId || existing.preferredSupplierId || '',
          preferredSupplierName: sup?.name || clampStr(row.preferredSupplierName, 120) || existing.preferredSupplierName || '',
          description: clampStr(row.description, 500),
          remarks: clampStr(row.remarks, 500),
          isActive: true,
          updatedAt: serverTimestamp(),
        },
      });
      updated += 1;
    } else {
      const itemId = generateId('itm');
      const generatedCode = rawCode || `GRC-${String(nextSeq++).padStart(3, '0')}`;
      const newDoc = {
        itemId,
        itemCode: generatedCode,
        hotelId: HOTEL_ID,
        name: cleanName,
        nameHi: clampStr(row.nameHi, 120),
        categoryId: cat.categoryId,
        categoryName: cat.name,
        unit: row.unit,
        openingStock: opening,
        currentStock: current,
        minimumStock: minimum,
        lastPurchaseRate: lastRate,
        currentMarketRate: marketRate,
        preferredSupplierId: sup?.supplierId || '',
        preferredSupplierName: sup?.name || clampStr(row.preferredSupplierName, 120),
        description: clampStr(row.description, 500),
        remarks: clampStr(row.remarks, 500),
        isActive: true,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      // Register in maps to prevent duplicate codes inside the same sheet
      itemByCode.set(generatedCode.toLowerCase(), newDoc as unknown as GroceryItem);
      itemByName.set(cleanName.toLowerCase(), newDoc as unknown as GroceryItem);

      ops.push({
        type: 'create',
        itemId,
        name: cleanName,
        unit: row.unit,
        curr: current,
        min: minimum,
        isLow: current > 0 && current <= minimum,
        isOut: current === 0 && minimum > 0,
        payload: newDoc,
      });
      created += 1;
    }
  }

  if (ops.length === 0) {
    return { created, updated, skipped, categoriesCreated };
  }

  try {
    // Chunk safely at 150 items per batch (max ~300 ops + 1 audit log < 500 Firestore batch cap)
    for (let i = 0; i < ops.length; i += 150) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + 150);
      chunk.forEach((op) => {
        const ref = doc(db, 'items', op.itemId);
        if (op.type === 'create') {
          batch.set(ref, op.payload);
          if (op.isOut || op.isLow) {
            addNotificationToBatch(
              batch,
              actor,
              op.isOut ? 'out_of_stock' : 'low_stock',
              op.isOut ? `Out of Stock: ${op.name}` : `Low Stock: ${op.name}`,
              `Imported stock ${op.curr} ${op.unit} is at or below minimum (${op.min} ${op.unit}).`,
              op.isOut ? 'critical' : 'warning',
              'item',
              op.itemId
            );
          }
        } else {
          batch.update(ref, op.payload);
        }
      });
      if (i === 0) {
        addAuditLogToBatch(
          batch,
          actor,
          'BULK_IMPORT_ITEMS',
          'items',
          'excel_import',
          `Excel import: ${created} created, ${updated} updated, ${skipped} skipped (${categoriesCreated} categories auto-created)`
        );
      }
      await batch.commit();
    }
    return { created, updated, skipped, categoriesCreated };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'items/bulk_import');
  }
}


// ============================================================================
// Suppliers CRUD
// ============================================================================
export async function saveSupplier(
  actor: UserProfile,
  input: {
    supplierId?: string;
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
  }
): Promise<string> {
  const isNew = !input.supplierId;
  const supplierId = isNew ? generateId('sup') : assertSafeId(input.supplierId!, 'supplierId');
  const supRef = doc(db, 'suppliers', supplierId);
  try {
    const batch = writeBatch(db);
    if (isNew) {
      batch.set(supRef, {
        supplierId,
        hotelId: HOTEL_ID,
        name: clampStr(input.name, 120),
        contactPerson: clampStr(input.contactPerson, 100),
        phone: clampStr(input.phone, 30),
        email: clampStr(input.email, 150),
        gstNumber: clampStr(input.gstNumber, 30),
        address: clampStr(input.address, 300),
        categoryFocus: clampStr(input.categoryFocus, 100),
        paymentTerms: clampStr(input.paymentTerms, 100),
        rating: Math.max(0, Math.min(5, Number(input.rating ?? 4.5))),
        isActive: Boolean(input.isActive),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'CREATE_SUPPLIER', 'suppliers', supplierId, `Added supplier ${input.name}`);
    } else {
      batch.update(supRef, {
        name: clampStr(input.name, 120),
        contactPerson: clampStr(input.contactPerson, 100),
        phone: clampStr(input.phone, 30),
        email: clampStr(input.email, 150),
        gstNumber: clampStr(input.gstNumber, 30),
        address: clampStr(input.address, 300),
        categoryFocus: clampStr(input.categoryFocus, 100),
        paymentTerms: clampStr(input.paymentTerms, 100),
        rating: Math.max(0, Math.min(5, Number(input.rating ?? 4.5))),
        isActive: Boolean(input.isActive),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'UPDATE_SUPPLIER', 'suppliers', supplierId, `Updated supplier ${input.name}`);
    }
    await batch.commit();
    return supplierId;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `suppliers/${supplierId}`);
  }
}

// ============================================================================
// Atomic Stock In / Stock Out / Wastage Transaction
// ============================================================================
export async function recordStockMovement(
  actor: UserProfile,
  input: {
    itemId: string;
    type: StockTxType;
    quantity: number;
    unitRate?: number;
    transactionDate: string;
    department?: string;
    remarks?: string;
  }
): Promise<void> {
  const qty = round2(input.quantity);
  if (qty <= 0) throw new Error('Quantity must be greater than zero.');

  const itemRef = doc(db, 'items', input.itemId);
  const dailyId = `${input.transactionDate}_${input.itemId}`;
  const dailyRef = doc(db, 'dailyStock', dailyId);
  const txId = generateId('tx');
  const txRef = doc(db, 'stockTransactions', txId);

  try {
    await runTransaction(db, async (transaction) => {
      const itemSnap = await transaction.get(itemRef);
      if (!itemSnap.exists()) throw new Error('Grocery item not found.');
      const item = itemSnap.data() as GroceryItem;

      const dailySnap = await transaction.get(dailyRef);
      const isOut = input.type === 'stock_out' || input.type === 'wastage';
      const prevStock = round2(item.currentStock);
      const nextStock = isOut ? round2(prevStock - qty) : round2(prevStock + qty);
      if (nextStock < 0) {
        throw new Error(`Insufficient stock for ${item.name}. Available: ${prevStock} ${item.unit}`);
      }

      const rate = round2(input.unitRate ?? (item.lastPurchaseRate || item.currentMarketRate));
      const totalValue = round2(qty * rate);

      transaction.update(itemRef, {
        currentStock: nextStock,
        updatedAt: serverTimestamp(),
      });

      transaction.set(txRef, {
        transactionId: txId,
        hotelId: HOTEL_ID,
        itemId: item.itemId,
        itemName: item.name,
        unit: item.unit,
        type: input.type,
        quantity: qty,
        previousStock: prevStock,
        newStock: nextStock,
        unitRate: rate,
        totalValue,
        transactionDate: input.transactionDate,
        referenceType: 'manual',
        referenceId: '',
        department: clampStr(input.department, 80) || 'Main Kitchen',
        remarks: clampStr(input.remarks, 500),
        createdBy: actor.uid,
        createdByName: clampStr(actor.displayName, 100) || actor.email,
        createdAt: serverTimestamp(),
      });

      // Synchronize daily stock register row if not confirmed
      if (!dailySnap.exists()) {
        const received = input.type === 'stock_in' ? qty : 0;
        const purchased = input.type === 'purchase' ? qty : 0;
        const consumed = input.type === 'stock_out' ? qty : 0;
        const wastage = input.type === 'wastage' ? qty : 0;
        const closing = Math.max(0, round2(prevStock + received + purchased - consumed - wastage));
        transaction.set(dailyRef, {
          dailyStockId: dailyId,
          hotelId: HOTEL_ID,
          date: input.transactionDate,
          itemId: item.itemId,
          itemName: item.name,
          categoryName: item.categoryName,
          unit: item.unit,
          openingStock: prevStock,
          received,
          purchased,
          consumed,
          wastage,
          closingStock: closing,
          remarks: clampStr(input.remarks, 500),
          isConfirmed: false,
          confirmedBy: '',
          confirmedByName: '',
          staffId: actor.uid,
          staffName: clampStr(actor.displayName, 100) || actor.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const d = dailySnap.data() as DailyStockEntry;
        if (!d.isConfirmed) {
          const received = round2(d.received + (input.type === 'stock_in' ? qty : 0));
          const purchased = round2(d.purchased + (input.type === 'purchase' ? qty : 0));
          const consumed = round2(d.consumed + (input.type === 'stock_out' ? qty : 0));
          const wastage = round2(d.wastage + (input.type === 'wastage' ? qty : 0));
          const closing = Math.max(0, round2(d.openingStock + received + purchased - consumed - wastage));
          transaction.update(dailyRef, {
            received,
            purchased,
            consumed,
            wastage,
            closingStock: closing,
            staffId: actor.uid,
            staffName: clampStr(actor.displayName, 100) || actor.email,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (nextStock <= item.minimumStock) {
        const ntfId = generateId('ntf');
        transaction.set(doc(db, 'notifications', ntfId), {
          notificationId: ntfId,
          hotelId: HOTEL_ID,
          type: nextStock === 0 ? 'out_of_stock' : 'low_stock',
          title: nextStock === 0 ? `Out of Stock: ${item.name}` : `Low Stock Alert: ${item.name}`,
          message: `Stock is now ${nextStock} ${item.unit} (Minimum required: ${item.minimumStock} ${item.unit}).`,
          severity: nextStock === 0 ? 'critical' : 'warning',
          entityType: 'item',
          entityId: item.itemId,
          isRead: false,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      const logId = generateId('log');
      transaction.set(doc(db, 'auditLogs', logId), {
        logId,
        hotelId: HOTEL_ID,
        action: `STOCK_${input.type.toUpperCase()}`,
        entityType: 'items',
        entityId: item.itemId,
        summary: `${input.type} ${qty} ${item.unit} of ${item.name} (${prevStock} -> ${nextStock})`,
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, 100) || actor.email,
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient stock')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `stockTransactions/${txId}`);
  }
}

// ============================================================================
// Daily Stock Register Save & Atomic Confirmation
// ============================================================================
export async function saveDailyStockRows(
  actor: UserProfile,
  date: string,
  rows: Array<{
    item: GroceryItem;
    openingStock: number;
    received: number;
    purchased: number;
    consumed: number;
    wastage: number;
    remarks: string;
  }>,
  confirmClosing: boolean
): Promise<void> {
  try {
    await runTransaction(db, async (transaction) => {
      // Read existing daily docs and items first (Firestore requires all reads before writes)
      const existingDailyDocs = await Promise.all(
        rows.map((r) => transaction.get(doc(db, 'dailyStock', `${date}_${r.item.itemId}`)))
      );

      rows.forEach((row, idx) => {
        const dailyId = `${date}_${row.item.itemId}`;
        const dailyRef = doc(db, 'dailyStock', dailyId);
        const existingSnap = existingDailyDocs[idx];
        const existingData = existingSnap.exists() ? (existingSnap.data() as DailyStockEntry) : null;

        if (existingData?.isConfirmed && actor.role !== 'admin') {
          return; // Locked once confirmed unless admin unlocks
        }

        const opening = Math.max(0, round2(row.openingStock));
        const received = Math.max(0, round2(row.received));
        const purchased = Math.max(0, round2(row.purchased));
        const consumed = Math.max(0, round2(row.consumed));
        const wastage = Math.max(0, round2(row.wastage));
        const closing = Math.max(0, round2(opening + received + purchased - consumed - wastage));

        const payload = {
          dailyStockId: dailyId,
          hotelId: HOTEL_ID,
          date,
          itemId: row.item.itemId,
          itemName: row.item.name,
          categoryName: row.item.categoryName,
          unit: row.item.unit,
          openingStock: opening,
          received,
          purchased,
          consumed,
          wastage,
          closingStock: closing,
          remarks: clampStr(row.remarks, 500),
          isConfirmed: confirmClosing,
          confirmedBy: confirmClosing ? actor.uid : '',
          confirmedByName: confirmClosing ? clampStr(actor.displayName, 100) || actor.email : '',
          staffId: actor.uid,
          staffName: clampStr(actor.displayName, 100) || actor.email,
          updatedAt: serverTimestamp(),
        };

        if (!existingSnap.exists()) {
          transaction.set(dailyRef, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        } else {
          transaction.update(dailyRef, {
            openingStock: payload.openingStock,
            received: payload.received,
            purchased: payload.purchased,
            consumed: payload.consumed,
            wastage: payload.wastage,
            closingStock: payload.closingStock,
            remarks: payload.remarks,
            isConfirmed: payload.isConfirmed,
            confirmedBy: payload.confirmedBy,
            confirmedByName: payload.confirmedByName,
            staffId: payload.staffId,
            staffName: payload.staffName,
            updatedAt: payload.updatedAt,
          });
        }

        // Sync item's live currentStock when confirming daily closing
        if (confirmClosing) {
          transaction.update(doc(db, 'items', row.item.itemId), {
            currentStock: closing,
            updatedAt: serverTimestamp(),
          });
        }
      });

      if (confirmClosing) {
        const ntfId = generateId('ntf');
        transaction.set(doc(db, 'notifications', ntfId), {
          notificationId: ntfId,
          hotelId: HOTEL_ID,
          type: 'daily_closing',
          title: `Daily Closing Confirmed (${date})`,
          message: `${rows.length} items reconciled and locked by ${actor.displayName}.`,
          severity: 'info',
          entityType: 'dailyStock',
          entityId: date,
          isRead: false,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      const logId = generateId('log');
      transaction.set(doc(db, 'auditLogs', logId), {
        logId,
        hotelId: HOTEL_ID,
        action: confirmClosing ? 'CONFIRM_DAILY_STOCK' : 'SAVE_DAILY_STOCK',
        entityType: 'dailyStock',
        entityId: date,
        summary: `${confirmClosing ? 'Confirmed closing' : 'Saved register'} for ${date} (${rows.length} items)`,
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, 100) || actor.email,
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `dailyStock/${date}`);
  }
}

// ============================================================================
// Purchase Management & Invoice Upload
// ============================================================================
export async function uploadPurchaseInvoiceFile(
  purchaseId: string,
  file: File
): Promise<{ url: string; fileName: string; storageWarning?: string }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const storageRef = ref(storage, `invoices/${HOTEL_ID}/${purchaseId}/${Date.now()}_${safeName}`);
  try {
    await uploadBytes(storageRef, file);
    const url = await getDownloadURL(storageRef);
    return { url, fileName: safeName };
  } catch (err) {
    console.warn('Firebase Storage upload fallback:', err);
    return {
      url: '',
      fileName: safeName,
      storageWarning: 'File metadata saved; enable Firebase Storage rules in Firebase Console to store binary invoice PDFs/images.',
    };
  }
}

export interface PurchaseLineInput {
  item: GroceryItem;
  quantity: number;
  rate: number;
  discountPct: number;
  gstPct: number;
  remarks?: string;
}

export async function createPurchaseWithItems(
  actor: UserProfile,
  input: {
    supplier: Supplier;
    invoiceNumber: string;
    purchaseDate: string;
    paymentStatus: PaymentStatus;
    confirmImmediately: boolean;
    invoiceUrl?: string;
    invoiceFileName?: string;
    remarks?: string;
    lines: PurchaseLineInput[];
    priceHikeThresholdPct?: number;
  }
): Promise<string> {
  if (input.lines.length === 0) throw new Error('Add at least one line item to the purchase.');
  const purchaseId = generateId('pur');
  const thresholdPct = input.priceHikeThresholdPct ?? 5;

  let subtotal = 0;
  let totalDiscount = 0;
  let totalGst = 0;

  const computedLines = input.lines.map((line) => {
    const qty = Math.max(0.01, round2(line.quantity));
    const rate = Math.max(0, round2(line.rate));
    const gross = round2(qty * rate);
    const disc = round2((gross * Math.max(0, Math.min(100, line.discountPct))) / 100);
    const taxable = round2(gross - disc);
    const gst = round2((taxable * Math.max(0, Math.min(100, line.gstPct))) / 100);
    const lineTotal = round2(taxable + gst);
    subtotal = round2(subtotal + gross);
    totalDiscount = round2(totalDiscount + disc);
    totalGst = round2(totalGst + gst);
    return { ...line, qty, rate, lineTotal };
  });

  const totalAmount = round2(subtotal - totalDiscount + totalGst);
  const status: PurchaseStatus = input.confirmImmediately ? 'confirmed' : 'draft';

  try {
    await runTransaction(db, async (transaction) => {
      // Read items & dailyStock before writes when confirming
      const itemSnaps = input.confirmImmediately
        ? await Promise.all(computedLines.map((l) => transaction.get(doc(db, 'items', l.item.itemId))))
        : [];
      const dailySnaps = input.confirmImmediately
        ? await Promise.all(
            computedLines.map((l) => transaction.get(doc(db, 'dailyStock', `${input.purchaseDate}_${l.item.itemId}`)))
          )
        : [];

      const purchaseRef = doc(db, 'purchases', purchaseId);
      transaction.set(purchaseRef, {
        purchaseId,
        hotelId: HOTEL_ID,
        supplierId: input.supplier.supplierId,
        supplierName: clampStr(input.supplier.name, 120),
        invoiceNumber: clampStr(input.invoiceNumber, 60),
        purchaseDate: input.purchaseDate,
        subtotal,
        discountAmount: totalDiscount,
        gstAmount: totalGst,
        totalAmount,
        paymentStatus: input.paymentStatus,
        status,
        invoiceUrl: clampStr(input.invoiceUrl, 1000),
        invoiceFileName: clampStr(input.invoiceFileName, 200),
        remarks: clampStr(input.remarks, 500),
        itemCount: computedLines.length,
        createdBy: actor.uid,
        createdByName: clampStr(actor.displayName, 100) || actor.email,
        confirmedBy: input.confirmImmediately ? actor.uid : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      computedLines.forEach((line, idx) => {
        const piId = generateId('pi');
        transaction.set(doc(db, 'purchaseItems', piId), {
          purchaseItemId: piId,
          hotelId: HOTEL_ID,
          purchaseId,
          purchaseDate: input.purchaseDate,
          supplierId: input.supplier.supplierId,
          supplierName: clampStr(input.supplier.name, 120),
          itemId: line.item.itemId,
          itemName: clampStr(line.item.name, 120),
          quantity: line.qty,
          unit: line.item.unit,
          rate: line.rate,
          discountPct: round2(line.discountPct),
          gstPct: round2(line.gstPct),
          lineTotal: line.lineTotal,
          remarks: clampStr(line.remarks, 300),
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });

        if (input.confirmImmediately) {
          const itemSnap = itemSnaps[idx];
          const currentItem = itemSnap.exists() ? (itemSnap.data() as GroceryItem) : line.item;
          const prevStock = round2(currentItem.currentStock);
          const nextStock = round2(prevStock + line.qty);
          const prevRate = round2(currentItem.lastPurchaseRate);

          transaction.update(doc(db, 'items', currentItem.itemId), {
            currentStock: nextStock,
            lastPurchaseRate: line.rate,
            currentMarketRate: line.rate,
            updatedAt: serverTimestamp(),
          });

          const txId = generateId('tx');
          transaction.set(doc(db, 'stockTransactions', txId), {
            transactionId: txId,
            hotelId: HOTEL_ID,
            itemId: currentItem.itemId,
            itemName: currentItem.name,
            unit: currentItem.unit,
            type: 'purchase',
            quantity: line.qty,
            previousStock: prevStock,
            newStock: nextStock,
            unitRate: line.rate,
            totalValue: line.lineTotal,
            transactionDate: input.purchaseDate,
            referenceType: 'purchase',
            referenceId: purchaseId,
            department: 'Central Store',
            remarks: clampStr(`Invoice ${input.invoiceNumber} (${input.supplier.name})`, 500),
            createdBy: actor.uid,
            createdByName: clampStr(actor.displayName, 100) || actor.email,
            createdAt: serverTimestamp(),
          });

          // Daily Stock sync
          const dailyId = `${input.purchaseDate}_${currentItem.itemId}`;
          const dailyRef = doc(db, 'dailyStock', dailyId);
          const dSnap = dailySnaps[idx];
          if (!dSnap.exists()) {
            transaction.set(dailyRef, {
              dailyStockId: dailyId,
              hotelId: HOTEL_ID,
              date: input.purchaseDate,
              itemId: currentItem.itemId,
              itemName: currentItem.name,
              categoryName: currentItem.categoryName,
              unit: currentItem.unit,
              openingStock: prevStock,
              received: 0,
              purchased: line.qty,
              consumed: 0,
              wastage: 0,
              closingStock: nextStock,
              remarks: `Purchase Inv ${input.invoiceNumber}`,
              isConfirmed: false,
              confirmedBy: '',
              confirmedByName: '',
              staffId: actor.uid,
              staffName: clampStr(actor.displayName, 100) || actor.email,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            const dData = dSnap.data() as DailyStockEntry;
            if (!dData.isConfirmed) {
              const purchased = round2(dData.purchased + line.qty);
              const closing = Math.max(0, round2(dData.openingStock + dData.received + purchased - dData.consumed - dData.wastage));
              transaction.update(dailyRef, {
                purchased,
                closingStock: closing,
                updatedAt: serverTimestamp(),
              });
            }
          }

          // Price Hike Detection & Append-Only Price History
          if (prevRate > 0 && line.rate !== prevRate) {
            const diff = round2(line.rate - prevRate);
            const pct = round2((diff / prevRate) * 100);
            const isAlert = pct > thresholdPct;
            const histId = generateId('ph');
            transaction.set(doc(db, 'priceHistory', histId), {
              historyId: histId,
              hotelId: HOTEL_ID,
              itemId: currentItem.itemId,
              itemName: currentItem.name,
              categoryName: currentItem.categoryName,
              unit: currentItem.unit,
              supplierId: input.supplier.supplierId,
              supplierName: clampStr(input.supplier.name, 120),
              previousPrice: prevRate,
              newPrice: line.rate,
              amountIncreased: diff,
              percentageIncreased: pct,
              changeDate: input.purchaseDate,
              reason: `Purchase Invoice ${input.invoiceNumber}`,
              managementNotes: isAlert ? `Auto-flagged: increase exceeded ${thresholdPct}% threshold.` : '',
              isAlertTriggered: isAlert,
              createdBy: actor.uid,
              createdByName: clampStr(actor.displayName, 100) || actor.email,
              createdAt: serverTimestamp(),
            });

            if (isAlert) {
              const ntfId = generateId('ntf');
              transaction.set(doc(db, 'notifications', ntfId), {
                notificationId: ntfId,
                hotelId: HOTEL_ID,
                type: 'price_hike',
                title: `Price Hike Alert (+${pct}%): ${currentItem.name}`,
                message: `${input.supplier.name} billed ₹${line.rate}/${currentItem.unit} (was ₹${prevRate}/${currentItem.unit}).`,
                severity: pct >= 15 ? 'critical' : 'warning',
                entityType: 'item',
                entityId: currentItem.itemId,
                isRead: false,
                createdBy: actor.uid,
                createdAt: serverTimestamp(),
              });
            }
          }
        }
      });

      if (input.confirmImmediately) {
        const ntfId = generateId('ntf');
        transaction.set(doc(db, 'notifications', ntfId), {
          notificationId: ntfId,
          hotelId: HOTEL_ID,
          type: 'purchase_confirmed',
          title: `Purchase Confirmed: ${input.invoiceNumber}`,
          message: `₹${totalAmount.toLocaleString('en-IN')} from ${input.supplier.name} added to inventory.`,
          severity: 'info',
          entityType: 'purchase',
          entityId: purchaseId,
          isRead: false,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      const logId = generateId('log');
      transaction.set(doc(db, 'auditLogs', logId), {
        logId,
        hotelId: HOTEL_ID,
        action: input.confirmImmediately ? 'CONFIRM_PURCHASE' : 'DRAFT_PURCHASE',
        entityType: 'purchases',
        entityId: purchaseId,
        summary: `${input.confirmImmediately ? 'Confirmed' : 'Saved draft'} purchase ${input.invoiceNumber} (${input.supplier.name}) ₹${totalAmount}`,
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, 100) || actor.email,
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
    });

    return purchaseId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `purchases/${purchaseId}`);
  }
}

export async function confirmDraftPurchase(
  actor: UserProfile,
  purchase: Purchase,
  lines: Array<{ itemId: string; quantity: number; rate: number; lineTotal: number }>,
  priceHikeThresholdPct = 5
): Promise<void> {
  if (purchase.status !== 'draft') throw new Error('Only draft purchases can be confirmed.');
  try {
    await runTransaction(db, async (transaction) => {
      const itemSnaps = await Promise.all(lines.map((l) => transaction.get(doc(db, 'items', l.itemId))));
      transaction.update(doc(db, 'purchases', purchase.purchaseId), {
        status: 'confirmed',
        confirmedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      lines.forEach((line, idx) => {
        const snap = itemSnaps[idx];
        if (!snap.exists()) return;
        const item = snap.data() as GroceryItem;
        const prevStock = round2(item.currentStock);
        const nextStock = round2(prevStock + line.quantity);
        const prevRate = round2(item.lastPurchaseRate);

        transaction.update(doc(db, 'items', item.itemId), {
          currentStock: nextStock,
          lastPurchaseRate: line.rate,
          currentMarketRate: line.rate,
          updatedAt: serverTimestamp(),
        });

        const txId = generateId('tx');
        transaction.set(doc(db, 'stockTransactions', txId), {
          transactionId: txId,
          hotelId: HOTEL_ID,
          itemId: item.itemId,
          itemName: item.name,
          unit: item.unit,
          type: 'purchase',
          quantity: line.quantity,
          previousStock: prevStock,
          newStock: nextStock,
          unitRate: line.rate,
          totalValue: line.lineTotal,
          transactionDate: purchase.purchaseDate,
          referenceType: 'purchase',
          referenceId: purchase.purchaseId,
          department: 'Central Store',
          remarks: `Confirmed Invoice ${purchase.invoiceNumber}`,
          createdBy: actor.uid,
          createdByName: clampStr(actor.displayName, 100) || actor.email,
          createdAt: serverTimestamp(),
        });

        if (prevRate > 0 && line.rate !== prevRate) {
          const diff = round2(line.rate - prevRate);
          const pct = round2((diff / prevRate) * 100);
          const isAlert = pct > priceHikeThresholdPct;
          const histId = generateId('ph');
          transaction.set(doc(db, 'priceHistory', histId), {
            historyId: histId,
            hotelId: HOTEL_ID,
            itemId: item.itemId,
            itemName: item.name,
            categoryName: item.categoryName,
            unit: item.unit,
            supplierId: purchase.supplierId,
            supplierName: purchase.supplierName,
            previousPrice: prevRate,
            newPrice: line.rate,
            amountIncreased: diff,
            percentageIncreased: pct,
            changeDate: purchase.purchaseDate,
            reason: `Purchase Invoice ${purchase.invoiceNumber}`,
            managementNotes: isAlert ? `Auto-flagged: >${priceHikeThresholdPct}% increase.` : '',
            isAlertTriggered: isAlert,
            createdBy: actor.uid,
            createdByName: clampStr(actor.displayName, 100) || actor.email,
            createdAt: serverTimestamp(),
          });
        }
      });

      const logId = generateId('log');
      transaction.set(doc(db, 'auditLogs', logId), {
        logId,
        hotelId: HOTEL_ID,
        action: 'CONFIRM_PURCHASE',
        entityType: 'purchases',
        entityId: purchase.purchaseId,
        summary: `Confirmed draft purchase ${purchase.invoiceNumber}`,
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, 100) || actor.email,
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `purchases/${purchase.purchaseId}`);
  }
}

export async function updatePurchasePayment(
  actor: UserProfile,
  purchaseId: string,
  paymentStatus: PaymentStatus,
  remarks?: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'purchases', purchaseId), {
      paymentStatus,
      remarks: clampStr(remarks, 500),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, actor, 'UPDATE_PURCHASE_PAYMENT', 'purchases', purchaseId, `Updated payment status to ${paymentStatus}`);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `purchases/${purchaseId}`);
  }
}

// ============================================================================
// Supplier Prices & Price Hike Tracking
// ============================================================================
export async function upsertSupplierPrice(
  actor: UserProfile,
  input: {
    item: GroceryItem;
    supplier: Supplier;
    quotedUnit: string;
    conversionFactor: number;
    quotedRate: number;
    gstPct: number;
    effectiveDate: string;
    remarks?: string;
    recordPriceHikeIfChanged?: boolean;
    previousBenchmarkRate?: number;
    hikeReason?: string;
    thresholdPct?: number;
  }
): Promise<void> {
  const factor = Math.max(0.001, Number(input.conversionFactor) || 1);
  const quotedRate = Math.max(0, round2(input.quotedRate));
  const gstPct = Math.max(0, Math.min(100, round2(input.gstPct)));
  const normalizedExcl = round2(quotedRate / factor);
  const normalizedIncl = round2(normalizedExcl * (1 + gstPct / 100));

  const priceId = `${input.item.itemId}_${input.supplier.supplierId}`;
  const priceRef = doc(db, 'supplierPrices', priceId);

  try {
    const existingSnap = await getDoc(priceRef);
    const batch = writeBatch(db);

    if (!existingSnap.exists()) {
      batch.set(priceRef, {
        priceId,
        hotelId: HOTEL_ID,
        itemId: input.item.itemId,
        itemName: clampStr(input.item.name, 120),
        categoryName: clampStr(input.item.categoryName, 80),
        supplierId: input.supplier.supplierId,
        supplierName: clampStr(input.supplier.name, 120),
        quotedUnit: clampStr(input.quotedUnit, 40) || input.item.unit,
        baseUnit: input.item.unit,
        conversionFactor: factor,
        quotedRate,
        gstPct,
        normalizedRateExclGst: normalizedExcl,
        normalizedRateInclGst: normalizedIncl,
        effectiveDate: input.effectiveDate,
        remarks: clampStr(input.remarks, 300),
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(priceRef, {
        itemName: clampStr(input.item.name, 120),
        categoryName: clampStr(input.item.categoryName, 80),
        supplierName: clampStr(input.supplier.name, 120),
        quotedUnit: clampStr(input.quotedUnit, 40) || input.item.unit,
        baseUnit: input.item.unit,
        conversionFactor: factor,
        quotedRate,
        gstPct,
        normalizedRateExclGst: normalizedExcl,
        normalizedRateInclGst: normalizedIncl,
        effectiveDate: input.effectiveDate,
        remarks: clampStr(input.remarks, 300),
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }

    const prevPrice = existingSnap.exists()
      ? round2((existingSnap.data() as { normalizedRateInclGst: number }).normalizedRateInclGst)
      : round2(input.previousBenchmarkRate ?? input.item.currentMarketRate);

    if (input.recordPriceHikeIfChanged && prevPrice > 0 && normalizedIncl !== prevPrice) {
      const diff = round2(normalizedIncl - prevRateSafe(prevPrice));
      const pct = round2((diff / prevPrice) * 100);
      const threshold = input.thresholdPct ?? 5;
      const isAlert = pct > threshold;
      const histId = generateId('ph');
      batch.set(doc(db, 'priceHistory', histId), {
        historyId: histId,
        hotelId: HOTEL_ID,
        itemId: input.item.itemId,
        itemName: input.item.name,
        categoryName: input.item.categoryName,
        unit: input.item.unit,
        supplierId: input.supplier.supplierId,
        supplierName: input.supplier.name,
        previousPrice: prevPrice,
        newPrice: normalizedIncl,
        amountIncreased: diff,
        percentageIncreased: pct,
        changeDate: input.effectiveDate,
        reason: clampStr(input.hikeReason || 'Supplier quote update', 300),
        managementNotes: isAlert ? `Auto-flagged: exceeded ${threshold}% threshold.` : '',
        isAlertTriggered: isAlert,
        createdBy: actor.uid,
        createdByName: clampStr(actor.displayName, 100) || actor.email,
        createdAt: serverTimestamp(),
      });

      if (isAlert) {
        addNotificationToBatch(
          batch,
          actor,
          'price_hike',
          `Quote Hike Alert (+${pct}%): ${input.item.name}`,
          `${input.supplier.name} quoted ₹${normalizedIncl}/${input.item.unit} incl. GST (prev ₹${prevPrice}).`,
          pct >= 15 ? 'critical' : 'warning',
          'item',
          input.item.itemId
        );
      }
    }

    addAuditLogToBatch(
      batch,
      actor,
      'UPSERT_SUPPLIER_PRICE',
      'supplierPrices',
      priceId,
      `Updated ${input.supplier.name} quote for ${input.item.name}: ₹${normalizedIncl}/${input.item.unit} incl. GST`
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `supplierPrices/${priceId}`);
  }
}

function prevRateSafe(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export async function recordManualPriceChange(
  actor: UserProfile,
  input: {
    item: GroceryItem;
    supplierName: string;
    supplierId?: string;
    previousPrice: number;
    newPrice: number;
    changeDate: string;
    reason: string;
    managementNotes?: string;
    thresholdPct?: number;
  }
): Promise<void> {
  const prev = Math.max(0, round2(input.previousPrice));
  const next = Math.max(0, round2(input.newPrice));
  const diff = round2(next - prev);
  const pct = prev > 0 ? round2((diff / prev) * 100) : 0;
  const threshold = input.thresholdPct ?? 5;
  const isAlert = pct > threshold;
  const histId = generateId('ph');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'priceHistory', histId), {
      historyId: histId,
      hotelId: HOTEL_ID,
      itemId: input.item.itemId,
      itemName: input.item.name,
      categoryName: input.item.categoryName,
      unit: input.item.unit,
      supplierId: clampStr(input.supplierId, 128),
      supplierName: clampStr(input.supplierName, 120) || 'Market Benchmark',
      previousPrice: prev,
      newPrice: next,
      amountIncreased: diff,
      percentageIncreased: pct,
      changeDate: input.changeDate,
      reason: clampStr(input.reason, 300),
      managementNotes: clampStr(input.managementNotes, 500),
      isAlertTriggered: isAlert,
      createdBy: actor.uid,
      createdByName: clampStr(actor.displayName, 100) || actor.email,
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'items', input.item.itemId), {
      currentMarketRate: next,
      updatedAt: serverTimestamp(),
    });

    if (isAlert) {
      addNotificationToBatch(
        batch,
        actor,
        'price_hike',
        `Price Hike (+${pct}%): ${input.item.name}`,
        `${input.supplierName} revised rate from ₹${prev} to ₹${next}/${input.item.unit}.`,
        pct >= 15 ? 'critical' : 'warning',
        'item',
        input.item.itemId
      );
    }

    addAuditLogToBatch(
      batch,
      actor,
      'RECORD_PRICE_HISTORY',
      'priceHistory',
      histId,
      `Logged price change for ${input.item.name}: ₹${prev} -> ₹${next} (${pct}%)`
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `priceHistory/${histId}`);
  }
}

export async function updatePriceHistoryNotes(
  actor: UserProfile,
  entry: PriceHistoryEntry,
  reason: string,
  managementNotes: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'priceHistory', entry.historyId), {
      reason: clampStr(reason, 300),
      managementNotes: clampStr(managementNotes, 500),
    });
    addAuditLogToBatch(batch, actor, 'UPDATE_PRICE_NOTES', 'priceHistory', entry.historyId, `Updated management notes for ${entry.itemName}`);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `priceHistory/${entry.historyId}`);
  }
}

// ============================================================================
// Notes CRUD
// ============================================================================
export async function saveNote(
  actor: UserProfile,
  input: {
    noteId?: string;
    entityType: NoteEntityType;
    entityId?: string;
    entityLabel?: string;
    title: string;
    description: string;
    priority: NotePriority;
    followUpStatus: FollowUpStatus;
  }
): Promise<string> {
  const isNew = !input.noteId;
  const noteId = isNew ? generateId('note') : assertSafeId(input.noteId!, 'noteId');
  const noteRef = doc(db, 'notes', noteId);
  try {
    const batch = writeBatch(db);
    if (isNew) {
      batch.set(noteRef, {
        noteId,
        hotelId: HOTEL_ID,
        entityType: input.entityType,
        entityId: clampStr(input.entityId, 128),
        entityLabel: clampStr(input.entityLabel, 150),
        title: clampStr(input.title, 150),
        description: clampStr(input.description, FIELD_LIMITS.NOTE_DESC_MAX),
        priority: input.priority,
        followUpStatus: input.followUpStatus,
        createdBy: actor.uid,
        createdByName: clampStr(actor.displayName, 100) || actor.email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'CREATE_NOTE', 'notes', noteId, `Added note: ${input.title}`);
    } else {
      batch.update(noteRef, {
        title: clampStr(input.title, 150),
        description: clampStr(input.description, FIELD_LIMITS.NOTE_DESC_MAX),
        priority: input.priority,
        followUpStatus: input.followUpStatus,
        updatedAt: serverTimestamp(),
      });
      addAuditLogToBatch(batch, actor, 'UPDATE_NOTE', 'notes', noteId, `Updated note: ${input.title}`);
    }
    await batch.commit();
    return noteId;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `notes/${noteId}`);
  }
}

export async function removeNote(actor: UserProfile, noteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notes', noteId));
    const batch = writeBatch(db);
    addAuditLogToBatch(batch, actor, 'DELETE_NOTE', 'notes', noteId, `Deleted note ${noteId}`);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notes/${noteId}`);
  }
}

// ============================================================================
// Notifications
// ============================================================================
export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const batch = writeBatch(db);
    ids.slice(0, 200).forEach((id) => {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

// ============================================================================
// Starter Hotel Kitchen Catalog Seeder (Real Firestore Documents)
// ============================================================================
export async function seedStarterCatalog(actor: UserProfile): Promise<void> {
  const today = getTodayISO();
  const batch = writeBatch(db);

  const categories: Array<{ id: string; name: string; nameHi: string; desc: string }> = [
    { id: 'cat_grains', name: 'Grains & Pulses', nameHi: 'अनाज एवं दालें', desc: 'Basmati rice, flours, lentils, and dry staples' },
    { id: 'cat_dairy', name: 'Dairy & Fats', nameHi: 'डेयरी एवं घी', desc: 'Milk, butter, paneer, cream, and pure desi ghee' },
    { id: 'cat_oils', name: 'Edible Oils', nameHi: 'खाद्य तेल', desc: 'Mustard, sunflower, olive, and frying oils' },
    { id: 'cat_spices', name: 'Spices & Masalas', nameHi: 'मसाले एवं जड़ी-बूटियां', desc: 'Whole spices, saffron, cardamom, and ground blends' },
    { id: 'cat_produce', name: 'Fresh Produce', nameHi: 'ताज़ी सब्जियां एवं फल', desc: 'Onions, tomatoes, potatoes, and seasonal greens' },
  ];

  categories.forEach((c) => {
    batch.set(doc(db, 'categories', c.id), {
      categoryId: c.id,
      hotelId: HOTEL_ID,
      name: c.name,
      nameHi: c.nameHi,
      description: c.desc,
      isActive: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const suppliers = [
    { id: 'sup_bharat', name: 'Bharat Agro Wholesale', contact: 'Rajesh Gupta', phone: '+91 98110 22340', gst: '07AABCB4411K1Z2', focus: 'Grains & Oils', terms: 'Net 15 Days', rating: 4.7 },
    { id: 'sup_annapurna', name: 'Annapurna Dairy & Fresh', contact: 'Vikram Sharma', phone: '+91 98102 77891', gst: '07AADCA8821M1Z8', focus: 'Dairy & Produce', terms: 'Weekly Settlement', rating: 4.8 },
    { id: 'sup_royalspice', name: 'Royal Spice Traders', contact: 'Imran Khan', phone: '+91 98991 55412', gst: '07AAECR9912N1Z4', focus: 'Spices & Dry Fruits', terms: 'Net 30 Days', rating: 4.5 },
  ];

  suppliers.forEach((s) => {
    batch.set(doc(db, 'suppliers', s.id), {
      supplierId: s.id,
      hotelId: HOTEL_ID,
      name: s.name,
      contactPerson: s.contact,
      phone: s.phone,
      email: `${s.id.replace('sup_', '')}@hotelvendors.in`,
      gstNumber: s.gst,
      address: 'Azadpur & Khari Baoli Mandi, New Delhi',
      categoryFocus: s.focus,
      paymentTerms: s.terms,
      rating: s.rating,
      isActive: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const items: Array<{
    id: string; code: string; name: string; nameHi: string; catId: string; catName: string;
    unit: ItemUnit; open: number; curr: number; min: number; rate: number; supId: string; supName: string;
  }> = [
    { id: 'itm_basmati', code: 'GRC-001', name: 'Aged Basmati Rice (Royal)', nameHi: 'बासमती चावल', catId: 'cat_grains', catName: 'Grains & Pulses', unit: 'kg', open: 180, curr: 145, min: 50, rate: 118, supId: 'sup_bharat', supName: 'Bharat Agro Wholesale' },
    { id: 'itm_atta', code: 'GRC-002', name: 'Chakki Whole Wheat Atta', nameHi: 'गेहूं का आटा', catId: 'cat_grains', catName: 'Grains & Pulses', unit: 'kg', open: 200, curr: 160, min: 60, rate: 42, supId: 'sup_bharat', supName: 'Bharat Agro Wholesale' },
    { id: 'itm_ghee', code: 'GRC-003', name: 'Pure Cow Desi Ghee', nameHi: 'शुद्ध देसी घी', catId: 'cat_dairy', catName: 'Dairy & Fats', unit: 'L', open: 45, curr: 14, min: 20, rate: 640, supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh' },
    { id: 'itm_paneer', code: 'GRC-004', name: 'Fresh Malai Paneer', nameHi: 'ताज़ा पनीर', catId: 'cat_dairy', catName: 'Dairy & Fats', unit: 'kg', open: 35, curr: 28, min: 15, rate: 390, supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh' },
    { id: 'itm_sunflower', code: 'GRC-005', name: 'Refined Sunflower Oil', nameHi: 'सूरजमुखी तेल', catId: 'cat_oils', catName: 'Edible Oils', unit: 'L', open: 120, curr: 95, min: 40, rate: 148, supId: 'sup_bharat', supName: 'Bharat Agro Wholesale' },
    { id: 'itm_cardamom', code: 'GRC-006', name: 'Green Cardamom (8mm Bold)', nameHi: 'हरी इलायची', catId: 'cat_spices', catName: 'Spices & Masalas', unit: 'kg', open: 8, curr: 3, min: 5, rate: 2650, supId: 'sup_royalspice', supName: 'Royal Spice Traders' },
    { id: 'itm_onion', code: 'GRC-007', name: 'Red Nasik Onion (Grade A)', nameHi: 'लाल प्याज', catId: 'cat_produce', catName: 'Fresh Produce', unit: 'kg', open: 150, curr: 0, min: 40, rate: 48, supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh' },
    { id: 'itm_tomato', code: 'GRC-008', name: 'Hybrid Cooking Tomatoes', nameHi: 'टमाटर', catId: 'cat_produce', catName: 'Fresh Produce', unit: 'kg', open: 90, curr: 64, min: 30, rate: 44, supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh' },
  ];

  items.forEach((it) => {
    batch.set(doc(db, 'items', it.id), {
      itemId: it.id,
      itemCode: it.code,
      hotelId: HOTEL_ID,
      name: it.name,
      nameHi: it.nameHi,
      categoryId: it.catId,
      categoryName: it.catName,
      unit: it.unit,
      openingStock: it.open,
      currentStock: it.curr,
      minimumStock: it.min,
      lastPurchaseRate: it.rate,
      currentMarketRate: it.rate,
      preferredSupplierId: it.supId,
      preferredSupplierName: it.supName,
      description: `Standard hotel kitchen grade ${it.name}`,
      remarks: '',
      isActive: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Seed multi-supplier price comparisons
  const quotes: Array<{ itemId: string; itemName: string; cat: string; unit: ItemUnit; supId: string; supName: string; qUnit: string; factor: number; rate: number; gst: number }> = [
    { itemId: 'itm_basmati', itemName: 'Aged Basmati Rice (Royal)', cat: 'Grains & Pulses', unit: 'kg', supId: 'sup_bharat', supName: 'Bharat Agro Wholesale', qUnit: '25 kg Bag', factor: 25, rate: 2800, gst: 5 },
    { itemId: 'itm_basmati', itemName: 'Aged Basmati Rice (Royal)', cat: 'Grains & Pulses', unit: 'kg', supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh', qUnit: '1 kg Pack', factor: 1, rate: 122, gst: 5 },
    { itemId: 'itm_basmati', itemName: 'Aged Basmati Rice (Royal)', cat: 'Grains & Pulses', unit: 'kg', supId: 'sup_royalspice', supName: 'Royal Spice Traders', qUnit: '10 kg Bag', factor: 10, rate: 1240, gst: 5 },
    { itemId: 'itm_ghee', itemName: 'Pure Cow Desi Ghee', cat: 'Dairy & Fats', unit: 'L', supId: 'sup_annapurna', supName: 'Annapurna Dairy & Fresh', qUnit: '15 L Tin', factor: 15, rate: 8900, gst: 12 },
    { itemId: 'itm_ghee', itemName: 'Pure Cow Desi Ghee', cat: 'Dairy & Fats', unit: 'L', supId: 'sup_bharat', supName: 'Bharat Agro Wholesale', qUnit: '1 L Jar', factor: 1, rate: 625, gst: 12 },
    { itemId: 'itm_cardamom', itemName: 'Green Cardamom (8mm Bold)', cat: 'Spices & Masalas', unit: 'kg', supId: 'sup_royalspice', supName: 'Royal Spice Traders', qUnit: '1 kg Pack', factor: 1, rate: 2520, gst: 5 },
    { itemId: 'itm_cardamom', itemName: 'Green Cardamom (8mm Bold)', cat: 'Spices & Masalas', unit: 'kg', supId: 'sup_bharat', supName: 'Bharat Agro Wholesale', qUnit: '1 kg Pack', factor: 1, rate: 2710, gst: 5 },
  ];

  quotes.forEach((q) => {
    const priceId = `${q.itemId}_${q.supId}`;
    const excl = round2(q.rate / q.factor);
    const incl = round2(excl * (1 + q.gst / 100));
    batch.set(doc(db, 'supplierPrices', priceId), {
      priceId,
      hotelId: HOTEL_ID,
      itemId: q.itemId,
      itemName: q.itemName,
      categoryName: q.cat,
      supplierId: q.supId,
      supplierName: q.supName,
      quotedUnit: q.qUnit,
      baseUnit: q.unit,
      conversionFactor: q.factor,
      quotedRate: q.rate,
      gstPct: q.gst,
      normalizedRateExclGst: excl,
      normalizedRateInclGst: incl,
      effectiveDate: today,
      remarks: 'Verified seasonal hotel contract quote',
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Seed initial price hike history & alert
  batch.set(doc(db, 'priceHistory', 'ph_seed_cardamom'), {
    historyId: 'ph_seed_cardamom',
    hotelId: HOTEL_ID,
    itemId: 'itm_cardamom',
    itemName: 'Green Cardamom (8mm Bold)',
    categoryName: 'Spices & Masalas',
    unit: 'kg',
    supplierId: 'sup_royalspice',
    supplierName: 'Royal Spice Traders',
    previousPrice: 2350,
    newPrice: 2650,
    amountIncreased: 300,
    percentageIncreased: 12.77,
    changeDate: today,
    reason: 'Seasonal crop shortage in Idukki auction',
    managementNotes: 'Compare alternate quotes before next bulk order.',
    isAlertTriggered: true,
    createdBy: actor.uid,
    createdByName: clampStr(actor.displayName, 100) || actor.email,
    createdAt: serverTimestamp(),
  });

  addNotificationToBatch(
    batch,
    actor,
    'out_of_stock',
    'Out of Stock: Red Nasik Onion (Grade A)',
    'Current stock is 0 kg (minimum 40 kg). Immediate procurement required.',
    'critical',
    'item',
    'itm_onion'
  );
  addNotificationToBatch(
    batch,
    actor,
    'low_stock',
    'Low Stock: Pure Cow Desi Ghee',
    'Current stock 14 L is below minimum 20 L.',
    'warning',
    'item',
    'itm_ghee'
  );
  addNotificationToBatch(
    batch,
    actor,
    'price_hike',
    'Price Hike Alert (+12.77%): Green Cardamom (8mm Bold)',
    'Rate jumped from ₹2,350 to ₹2,650/kg via Royal Spice Traders.',
    'warning',
    'item',
    'itm_cardamom'
  );

  addAuditLogToBatch(batch, actor, 'SEED_STARTER_CATALOG', 'items', 'starter_catalog', 'Initialized hotel kitchen starter catalog in Firestore');

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'starter_catalog');
  }
}

// ============================================================================
// User Requirement Indents & Storekeeper Issuing
// ============================================================================
export async function createIndentWithItems(
  actor: UserProfile,
  input: {
    department: string;
    neededDate: string;
    priority: IndentPriority;
    remarks?: string;
    lines: Array<{ item: GroceryItem; requestedQty: number; remarks?: string }>;
  }
): Promise<string> {
  const validLines = input.lines
    .map((l) => ({ ...l, qty: round2(l.requestedQty) }))
    .filter((l) => l.qty > 0);
  if (validLines.length === 0) {
    throw new Error('Add at least one item with quantity greater than zero.');
  }

  const indentId = generateId('ind');
  const datePart = (input.neededDate || getTodayISO()).replace(/-/g, '').slice(2);
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  const indentNumber = `IND-${datePart}-${randPart}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'indents', indentId), {
      indentId,
      hotelId: HOTEL_ID,
      indentNumber,
      department: clampStr(input.department, 80) || 'Main Kitchen',
      neededDate: input.neededDate || getTodayISO(),
      priority: input.priority,
      status: 'pending',
      itemCount: validLines.length,
      remarks: clampStr(input.remarks, 500),
      requestedBy: actor.uid,
      requestedByName: clampStr(actor.displayName, 100) || actor.email,
      issuedBy: '',
      issuedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    validLines.forEach((line) => {
      const indentItemId = generateId('indi');
      batch.set(doc(db, 'indentItems', indentItemId), {
        indentItemId,
        hotelId: HOTEL_ID,
        indentId,
        itemId: line.item.itemId,
        itemName: clampStr(line.item.name, 120),
        unit: line.item.unit,
        requestedQty: line.qty,
        issuedQty: 0,
        remarks: clampStr(line.remarks, 300),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    addNotificationToBatch(
      batch,
      actor,
      'indent_request',
      `${input.priority === 'urgent' ? 'Urgent ' : ''}Requirement Indent: ${indentNumber}`,
      `${actor.displayName || actor.email} (${input.department}) requested ${validLines.length} item(s) for ${input.neededDate}.`,
      input.priority === 'urgent' ? 'warning' : 'info',
      'indent',
      indentId
    );

    addAuditLogToBatch(
      batch,
      actor,
      'CREATE_INDENT',
      'indents',
      indentId,
      `Submitted requirement indent ${indentNumber} (${validLines.length} items) for ${input.department}`
    );

    await batch.commit();
    return indentId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `indents/${indentId}`);
  }
}

export async function issueIndentItems(
  actor: UserProfile,
  indent: Indent,
  allIndentLines: IndentItem[],
  issueRequests: Array<{ indentItem: IndentItem; issueNowQty: number; remarks?: string }>,
  transactionDate: string,
  remarks?: string
): Promise<{ nextStatus: 'partial' | 'issued'; issuedCount: number }> {
  const toIssue = issueRequests
    .map((r) => ({ ...r, qty: round2(r.issueNowQty) }))
    .filter((r) => r.qty > 0);
  if (toIssue.length === 0) {
    throw new Error('Enter an issue quantity greater than zero for at least one available item.');
  }

  let nextStatus: 'partial' | 'issued' = 'partial';

  try {
    await runTransaction(db, async (transaction) => {
      // 1. All reads first
      const indentSnap = await transaction.get(doc(db, 'indents', indent.indentId));
      if (!indentSnap.exists()) throw new Error('Indent not found.');
      const currentIndent = indentSnap.data() as Indent;
      if (currentIndent.status === 'issued' || currentIndent.status === 'rejected') {
        throw new Error(`Indent ${currentIndent.indentNumber} is already ${currentIndent.status}.`);
      }

      const itemSnaps = await Promise.all(
        toIssue.map((r) => transaction.get(doc(db, 'items', r.indentItem.itemId)))
      );
      const indentItemSnaps = await Promise.all(
        allIndentLines.map((l) => transaction.get(doc(db, 'indentItems', l.indentItemId)))
      );
      const dailySnaps = await Promise.all(
        toIssue.map((r) => transaction.get(doc(db, 'dailyStock', `${transactionDate}_${r.indentItem.itemId}`)))
      );

      // Build map of updated issuedQty for every line on this indent
      const updatedIssuedByLineId = new Map<string, number>();
      allIndentLines.forEach((l, idx) => {
        const snap = indentItemSnaps[idx];
        const currentIssued = snap.exists() ? round2((snap.data() as IndentItem).issuedQty) : round2(l.issuedQty);
        updatedIssuedByLineId.set(l.indentItemId, currentIssued);
      });

      const issuedSummaryParts: string[] = [];

      // 2. Validate & write each issued line
      toIssue.forEach((req, idx) => {
        const itemSnap = itemSnaps[idx];
        if (!itemSnap.exists()) {
          throw new Error(`Grocery item ${req.indentItem.itemName} not found.`);
        }
        const item = itemSnap.data() as GroceryItem;
        const currentIssued = updatedIssuedByLineId.get(req.indentItem.indentItemId) ?? 0;
        const remaining = round2(req.indentItem.requestedQty - currentIssued);
        if (req.qty > remaining + 0.0001) {
          throw new Error(
            `Cannot issue ${req.qty} ${item.unit} for ${item.name}; only ${Math.max(0, remaining)} ${item.unit} remaining on indent.`
          );
        }

        const prevStock = round2(item.currentStock);
        const nextStock = round2(prevStock - req.qty);
        if (nextStock < 0) {
          throw new Error(`Insufficient stock for ${item.name}. Available: ${prevStock} ${item.unit}`);
        }

        const nextLineIssued = Math.min(req.indentItem.requestedQty, round2(currentIssued + req.qty));
        updatedIssuedByLineId.set(req.indentItem.indentItemId, nextLineIssued);

        const rate = round2(item.lastPurchaseRate || item.currentMarketRate);
        const totalValue = round2(req.qty * rate);

        transaction.update(doc(db, 'items', item.itemId), {
          currentStock: nextStock,
          updatedAt: serverTimestamp(),
        });

        transaction.update(doc(db, 'indentItems', req.indentItem.indentItemId), {
          issuedQty: nextLineIssued,
          remarks: clampStr(req.remarks ?? req.indentItem.remarks, 300),
          updatedAt: serverTimestamp(),
        });

        const txId = generateId('tx');
        transaction.set(doc(db, 'stockTransactions', txId), {
          transactionId: txId,
          hotelId: HOTEL_ID,
          itemId: item.itemId,
          itemName: item.name,
          unit: item.unit,
          type: 'stock_out',
          quantity: req.qty,
          previousStock: prevStock,
          newStock: nextStock,
          unitRate: rate,
          totalValue,
          transactionDate,
          referenceType: 'indent',
          referenceId: indent.indentId,
          department: clampStr(indent.department, 80) || 'Main Kitchen',
          remarks: clampStr(remarks || `Issued against Indent ${indent.indentNumber}`, 500),
          createdBy: actor.uid,
          createdByName: clampStr(actor.displayName, 100) || actor.email,
          createdAt: serverTimestamp(),
        });

        // Daily stock sync
        const dailyId = `${transactionDate}_${item.itemId}`;
        const dailyRef = doc(db, 'dailyStock', dailyId);
        const dSnap = dailySnaps[idx];
        if (!dSnap.exists()) {
          const closing = Math.max(0, round2(prevStock - req.qty));
          transaction.set(dailyRef, {
            dailyStockId: dailyId,
            hotelId: HOTEL_ID,
            date: transactionDate,
            itemId: item.itemId,
            itemName: item.name,
            categoryName: item.categoryName,
            unit: item.unit,
            openingStock: prevStock,
            received: 0,
            purchased: 0,
            consumed: req.qty,
            wastage: 0,
            closingStock: closing,
            remarks: clampStr(`Indent ${indent.indentNumber}`, 500),
            isConfirmed: false,
            confirmedBy: '',
            confirmedByName: '',
            staffId: actor.uid,
            staffName: clampStr(actor.displayName, 100) || actor.email,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const dData = dSnap.data() as DailyStockEntry;
          if (!dData.isConfirmed) {
            const consumed = round2(dData.consumed + req.qty);
            const closing = Math.max(0, round2(dData.openingStock + dData.received + dData.purchased - consumed - dData.wastage));
            transaction.update(dailyRef, {
              consumed,
              closingStock: closing,
              staffId: actor.uid,
              staffName: clampStr(actor.displayName, 100) || actor.email,
              updatedAt: serverTimestamp(),
            });
          }
        }

        if (nextStock <= item.minimumStock) {
          const ntfId = generateId('ntf');
          transaction.set(doc(db, 'notifications', ntfId), {
            notificationId: ntfId,
            hotelId: HOTEL_ID,
            type: nextStock === 0 ? 'out_of_stock' : 'low_stock',
            title: nextStock === 0 ? `Out of Stock: ${item.name}` : `Low Stock Alert: ${item.name}`,
            message: `Stock is now ${nextStock} ${item.unit} after issuing Indent ${indent.indentNumber}.`,
            severity: nextStock === 0 ? 'critical' : 'warning',
            entityType: 'item',
            entityId: item.itemId,
            isRead: false,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }

        issuedSummaryParts.push(`${item.name} (${req.qty} ${item.unit})`);
      });

      const allComplete = allIndentLines.every((l) => {
        const issuedVal = updatedIssuedByLineId.get(l.indentItemId) ?? l.issuedQty;
        return issuedVal + 0.0001 >= l.requestedQty;
      });
      nextStatus = allComplete ? 'issued' : 'partial';

      transaction.update(doc(db, 'indents', indent.indentId), {
        status: nextStatus,
        issuedBy: actor.uid,
        issuedByName: clampStr(actor.displayName, 100) || actor.email,
        remarks: clampStr(remarks ?? indent.remarks, 500),
        updatedAt: serverTimestamp(),
      });

      const logId = generateId('log');
      transaction.set(doc(db, 'auditLogs', logId), {
        logId,
        hotelId: HOTEL_ID,
        action: 'ISSUE_INDENT',
        entityType: 'indents',
        entityId: indent.indentId,
        summary: `Issued (${nextStatus}) for ${indent.indentNumber}: ${issuedSummaryParts.join(', ')}`,
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, 100) || actor.email,
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
    });

    return { nextStatus, issuedCount: toIssue.length };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient stock') ||
        err.message.includes('Cannot issue') ||
        err.message.includes('already'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `indents/${indent.indentId}`);
  }
}

export async function rejectIndent(actor: UserProfile, indent: Indent, reason: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'indents', indent.indentId), {
      status: 'rejected',
      issuedBy: actor.uid,
      issuedByName: clampStr(actor.displayName, 100) || actor.email,
      remarks: clampStr(reason || 'Rejected by storekeeper', 500),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(
      batch,
      actor,
      'REJECT_INDENT',
      'indents',
      indent.indentId,
      `Rejected indent ${indent.indentNumber}: ${reason || 'N/A'}`
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `indents/${indent.indentId}`);
  }
}

// ============================================================================
// Vendor Order Lists (Storekeeper Prepares -> Manager WhatsApp Dispatch)
// ============================================================================
export async function createOrderListWithItems(
  actor: UserProfile,
  input: {
    title: string;
    neededDate: string;
    targetSupplier?: Supplier | null;
    remarks?: string;
    lines: Array<{
      item: GroceryItem;
      orderQty: number;
      remarks?: string;
    }>;
  }
): Promise<string> {
  const validLines = input.lines
    .map((l) => ({ ...l, qty: round2(l.orderQty) }))
    .filter((l) => l.qty > 0);
  if (validLines.length === 0) {
    throw new Error('Select at least one item with order quantity greater than zero.');
  }

  const orderListId = generateId('ord');
  const datePart = (input.neededDate || getTodayISO()).replace(/-/g, '').slice(2);
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  const orderNumber = `ORD-${datePart}-${randPart}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orderLists', orderListId), {
      orderListId,
      hotelId: HOTEL_ID,
      orderNumber,
      title: clampStr(input.title, 120) || `Grocery Order ${orderNumber}`,
      neededDate: input.neededDate || getTodayISO(),
      status: 'pending_manager',
      itemCount: validLines.length,
      targetSupplierId: clampStr(input.targetSupplier?.supplierId, 128),
      targetSupplierName: clampStr(input.targetSupplier?.name, 120),
      remarks: clampStr(input.remarks, 500),
      createdBy: actor.uid,
      createdByName: clampStr(actor.displayName, 100) || actor.email,
      orderedBy: '',
      orderedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    validLines.forEach((line) => {
      const orderListItemId = generateId('ordi');
      batch.set(doc(db, 'orderListItems', orderListItemId), {
        orderListItemId,
        hotelId: HOTEL_ID,
        orderListId,
        itemId: line.item.itemId,
        itemName: clampStr(line.item.name, 120),
        categoryName: clampStr(line.item.categoryName, 80) || 'General',
        unit: line.item.unit,
        currentStockAtOrder: Math.max(0, round2(line.item.currentStock)),
        orderQty: line.qty,
        preferredSupplierId: clampStr(line.item.preferredSupplierId, 128),
        preferredSupplierName: clampStr(line.item.preferredSupplierName, 120),
        estimatedRate: Math.max(0, round2(line.item.lastPurchaseRate || line.item.currentMarketRate)),
        remarks: clampStr(line.remarks, 300),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    addNotificationToBatch(
      batch,
      actor,
      'order_list',
      `Vendor Order List Ready: ${orderNumber}`,
      `${actor.displayName || actor.email} prepared ${validLines.length} item(s) for vendor ordering (${input.title}).`,
      'warning',
      'orderList',
      orderListId
    );

    addAuditLogToBatch(
      batch,
      actor,
      'CREATE_ORDER_LIST',
      'orderLists',
      orderListId,
      `Created vendor order list ${orderNumber} (${validLines.length} items)`
    );

    await batch.commit();
    return orderListId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orderLists/${orderListId}`);
  }
}

export async function updateOrderListStatus(
  actor: UserProfile,
  orderList: OrderList,
  status: OrderListStatus,
  opts?: { targetSupplier?: Supplier | null; remarks?: string }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const hasSupplierOverride = opts && 'targetSupplier' in opts;
    batch.update(doc(db, 'orderLists', orderList.orderListId), {
      title: orderList.title,
      neededDate: orderList.neededDate,
      status,
      targetSupplierId: hasSupplierOverride
        ? clampStr(opts?.targetSupplier?.supplierId, 128)
        : clampStr(orderList.targetSupplierId, 128),
      targetSupplierName: hasSupplierOverride
        ? clampStr(opts?.targetSupplier?.name, 120)
        : clampStr(orderList.targetSupplierName, 120),
      remarks: clampStr(opts?.remarks ?? orderList.remarks, 500),
      orderedBy: status === 'ordered' || status === 'purchased' ? actor.uid : clampStr(orderList.orderedBy, 128),
      orderedByName:
        status === 'ordered' || status === 'purchased'
          ? clampStr(actor.displayName, 100) || actor.email
          : clampStr(orderList.orderedByName, 100),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(
      batch,
      actor,
      'UPDATE_ORDER_LIST',
      'orderLists',
      orderList.orderListId,
      `Updated order list ${orderList.orderNumber} status to ${status}`
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orderLists/${orderList.orderListId}`);
  }
}

export async function updateOrderListItemQty(
  actor: UserProfile,
  item: OrderListItem,
  orderQty: number,
  remarks?: string
): Promise<void> {
  const qty = Math.max(0.01, round2(orderQty));
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orderListItems', item.orderListItemId), {
      orderQty: qty,
      preferredSupplierId: clampStr(item.preferredSupplierId, 128),
      preferredSupplierName: clampStr(item.preferredSupplierName, 120),
      remarks: clampStr(remarks ?? item.remarks, 300),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(
      batch,
      actor,
      'UPDATE_ORDER_LIST_ITEM',
      'orderListItems',
      item.orderListItemId,
      `Adjusted order qty for ${item.itemName} to ${qty} ${item.unit}`
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orderListItems/${item.orderListItemId}`);
  }
}
