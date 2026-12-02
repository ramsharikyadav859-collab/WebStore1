/**
 * Firestore Security Rules Test Suite (Adversarial Payloads)
 * Verifies identity integrity, role boundaries, terminal state locking,
 * immutable audit trails, and schema validation against firestore.rules.
 */
export interface DirtyDozenCase {
  id: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  description: string;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Non-bootstrapped user attempts role self-escalation to admin on create.',
    payload: { uid: 'attacker1', role: 'admin', status: 'active', hotelId: 'hotel-main' },
  },
  {
    id: 'DD-02',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Storekeeper attempts to elevate own role to manager.',
    payload: { role: 'manager' },
  },
  {
    id: 'DD-03',
    collection: 'items',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Shadow/ghost field injection (isVerified: true) on item creation.',
    payload: { itemId: 'item1', name: 'Basmati Rice', isVerified: true },
  },
  {
    id: 'DD-04',
    collection: 'hotels',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Unverified email spoofing bootstrapped admin email with email_verified=false.',
  },
  {
    id: 'DD-05',
    collection: 'items',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'ID poisoning with oversized/invalid characters (>128 chars or slashes).',
  },
  {
    id: 'DD-06',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    description: 'Storekeeper attempts to read another user PII document.',
  },
  {
    id: 'DD-07',
    collection: 'purchases',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Manager attempts to revert confirmed purchase status back to draft or alter totalAmount.',
    payload: { status: 'draft', totalAmount: 10 },
  },
  {
    id: 'DD-08',
    collection: 'dailyStock',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Storekeeper attempts to edit consumed quantity after daily closing isConfirmed=true.',
    payload: { consumed: 0 },
  },
  {
    id: 'DD-09',
    collection: 'categories',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Client-forged createdAt timestamp not matching server request.time.',
  },
  {
    id: 'DD-10',
    collection: 'items',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Negative stock quantity poisoning (currentStock: -25).',
    payload: { currentStock: -25 },
  },
  {
    id: 'DD-11',
    collection: 'priceHistory',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    description: 'Attempt to delete historical price hike record.',
  },
  {
    id: 'DD-12',
    collection: 'auditLogs',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    description: 'Attempt to delete or mutate immutable audit log.',
  },
  {
    id: 'DD-13',
    collection: 'stockTransactions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Department user role attempts to record stock_out movement directly without storekeeper privilege.',
  },
  {
    id: 'DD-14',
    collection: 'orderLists',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Storekeeper attempts to mark order list purchased or manager edits already purchased order list.',
    payload: { status: 'purchased' },
  },
  {
    id: 'DD-15',
    collection: 'indentItems',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Storekeeper attempts to issue more than requestedQty on an indent item.',
    payload: { issuedQty: 999 },
  },
];
