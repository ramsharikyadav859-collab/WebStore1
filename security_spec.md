# Security Specification — Hotel Grocery Stock & Price Manager

## 1. Data Invariants
1. **Identity & Role Integrity**: A user document `/users/{uid}` can only be created by the authenticated, email-verified user matching `uid`, and non-bootstrapped-admin users are strictly locked to `role in ['storekeeper', 'user']` on creation. Only `isAdmin()` can alter `role` or `status`.
2. **Department User Isolation (`user` role)**: Users with `role == 'user'` can view live catalog/stock availability and submit `/indents` & `/indentItems` for their own `requestedBy == request.auth.uid`, but are strictly denied from altering `/items.currentStock`, issuing `/stockTransactions`, editing `/dailyStock`, accessing `/orderLists`, or managing `/purchases`.
3. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time` (server timestamp). `createdAt` and `createdBy` are immutable after creation.
4. **Purchase Confirmation Atomicity & Terminal Lock**: Confirmed or cancelled purchases (`/purchases/{purchaseId}`) cannot have their `subtotal`, `discountAmount`, `gstAmount`, `totalAmount`, `supplierId`, or `status` altered once `confirmed` or `cancelled`.
5. **Daily Stock Register Lock**: Once a `/dailyStock/{dailyStockId}` entry has `isConfirmed == true`, storekeepers and managers cannot modify `openingStock`, `received`, `purchased`, `consumed`, `wastage`, or `closingStock`. Only an `admin` can unlock or correct a confirmed closing entry.
6. **Indent & Vendor Order List Workflow Locks**:
   - `/indents/{indentId}` must start with `status == 'pending'`; once `'issued'` or `'rejected'`, non-admins cannot mutate status. Storekeepers/Managers/Admins issue against indent lines (`issuedQty <= requestedQty`) via atomic transactions.
   - `/orderLists/{orderListId}` can only be created by `isStorekeeperOrAbove()` with `status == 'pending_manager'`; only `isManagerOrAdmin()` can dispatch/mark `'ordered'`, `'purchased'`, or `'cancelled'`. Terminal states (`'purchased'`, `'cancelled'`) lock non-admin edits.
7. **Immutable Audit & Price History**: `/auditLogs` and `/stockTransactions` are append-only (`update` and `delete` strictly forbidden). `/priceHistory` records cannot be deleted (`delete` strictly forbidden), and historical numeric prices cannot be modified.
8. **PII Isolation**: `/users/{userId}` contains `email` and `phone` and is readable only by the owning user or an `admin`.
9. **ID & Payload Bounds**: Every document ID must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`. Every string field has strict `.size()` bounds; every numeric stock/rate/quantity field enforces bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Role Self-Escalation on Create**: New user tries to create `/users/attackerUid` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Role Escalation via Update**: Storekeeper updates own `/users/storekeeperUid` changing `role` to `"manager"`. Expected: `PERMISSION_DENIED`.
3. **Shadow / Ghost Field Injection**: Manager creates `/items/item1` with an unexpected `isVerified: true` field. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Spoofing**: Request claims `email: "ramsharikyadav859@gmail.com"` with `email_verified: false`. Expected: `PERMISSION_DENIED`.
5. **Document ID Poisoning**: Client writes `/items/` with a 300-character ID or invalid characters (`../etc`). Expected: `PERMISSION_DENIED`.
6. **PII Blanket Read Leak**: Storekeeper attempts `get(/users/otherUid)` or `list(/users)`. Expected: `PERMISSION_DENIED`.
7. **Terminal State Bypass (Purchase)**: Manager attempts to revert a `status: "confirmed"` purchase back to `"draft"` or alter `totalAmount`. Expected: `PERMISSION_DENIED`.
8. **Terminal State Bypass (Daily Stock)**: Storekeeper attempts to edit `consumed` on a `dailyStock` record where `isConfirmed: true`. Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Client sends `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`. Expected: `PERMISSION_DENIED`.
10. **Negative Stock / Price Poisoning**: Client attempts to write `/items/item1` with `currentStock: -50` or `lastPurchaseRate: -10`. Expected: `PERMISSION_DENIED`.
11. **Price History Tampering / Deletion**: Manager attempts to delete a `/priceHistory/{id}` entry or change `newPrice`. Expected: `PERMISSION_DENIED`.
12. **Audit Log Erasure**: Admin or Manager attempts to update or delete an `/auditLogs/{logId}` entry. Expected: `PERMISSION_DENIED`.
13. **User Role Stock / Purchase Mutation**: Department `user` attempts to issue `/stockTransactions` or decrement `/items.currentStock`. Expected: `PERMISSION_DENIED`.
14. **Order List Terminal Bypass / Storekeeper Dispatch Spoof**: Storekeeper attempts to mark `/orderLists/{id}` `'ordered'` or `'purchased'`, or Manager edits a `'purchased'` order list. Expected: `PERMISSION_DENIED`.
15. **Indent Over-Issuance / Terminal Bypass**: Storekeeper sets `issuedQty > requestedQty` on `/indentItems/{id}` or modifies an already `'issued'` indent. Expected: `PERMISSION_DENIED`.
