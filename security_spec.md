# SIGA-PMT Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path in Firestore is strictly denied (`allow read, write: if false`).
2. **Credential Isolation**: Password hashes are stored ONLY in `/pmt_auth/{username}` using salted PBKDF2-SHA256 (`pbkdf2$...`), never in `/pmt_users/{userId}`. Collection listing of `/pmt_auth` is strictly forbidden (`allow list: if false`).
3. **Immutable Audit Trail**: `/pmt_audit_logs/{logId}` is append-only (`allow update, delete: if false`).
4. **Immutable Creation Metadata**: `id` and `createdAt` cannot be altered on updates across core operational collections.
5. **Terminal State Locking**: Once a `/pmt_change_requests/{reqId}` document transitions to `'aprovada'` or `'rejeitada'`, it cannot be mutated again.
6. **Strict Schema & Bounds**: Every write validates document ID regex (`^[a-zA-Z0-9._-]+$`, max 128 chars), strict allowed keys (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly(...)` on update), strict types, and explicit `.size()` caps on every string and array (`photos.size() <= 8`).
7. **No Unauthenticated Plaintext Password Storage**: `passwordHash` in `pmt_auth` must either be `null` (first-login pending) or match `^pbkdf2\\$[0-9a-f]+\\$[0-9a-f]+$`.

## 2. "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Shadow Field Injection on User**: `create /pmt_users/99` with extra ghost field `isSuperRoot: true` -> denied by `hasOnly`.
2. **Collection Enumeration on Credentials**: `list /pmt_auth` -> denied by `allow list: if false`.
3. **Plaintext Password Injection**: `update /pmt_auth/chefe` with `passwordHash: "123456"` (missing `pbkdf2$` format) -> denied by regex validation.
4. **Audit Log Tampering**: `update /pmt_audit_logs/1` or `delete /pmt_audit_logs/1` -> denied by `allow update, delete: if false`.
5. **Terminal Change Request Mutation**: `update /pmt_change_requests/5` where existing `status == 'aprovada'` -> denied by terminal state lock.
6. **ID Poisoning**: `create /pmt_vehicles/<1500-char-id>` -> denied by `isValidId()`.
7. **Oversized String DoW Attack**: `create /pmt_vehicles/10` with `notes` > 2000 chars -> denied by `.size() <= 2000`.
8. **Unbounded Photos Array**: `create /pmt_vehicles/10` with `photos` containing 20 elements -> denied by `photos.size() <= 8`.
9. **Invalid Role Escalation Value**: `create /pmt_users/5` with `role: "superadmin"` -> denied by role enum check.
10. **Negative Mileage Poisoning**: `create /pmt_vehicles/10` with `currentKm: -500` -> denied by `currentKm >= 0`.
11. **Immutable ID Mutation**: `update /pmt_vehicles/10` changing `id` or `createdAt` -> denied by `affectedKeys().hasOnly(...)` & immutability check.
12. **Unknown Collection Write**: `create /arbitrary_collection/hack` -> denied by catch-all `match /{document=**} { allow read, write: if false; }`.
