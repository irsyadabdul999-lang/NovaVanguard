# NOVA VANGUARD Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: Every document in `players/{uid}`, `public_profiles/{uid}`, `leaderboard/{uid}`, `usernames/{name}`, `runs/{runId}`, and `suspicious_runs/{runId}` must match `request.auth.uid`.
2. **PII Isolation**: `emailMasked` and current `coins` balance exist ONLY in `players/{uid}`, readable strictly by `isOwner(uid)`. `public_profiles/{uid}` and `leaderboard/{uid}` never expose email or spendable coin balance.
3. **Username Uniqueness & No Enumeration**: `usernames/{name}` forbids `list` queries (`allow list: if false`) and forbids overwriting an existing reservation owned by another UID. Only the owner may delete their reservation on rename/upgrade.
4. **Immutable Core Fields**: `uid` and `createdAt` on `players`, `public_profiles`, and `usernames` cannot change after creation. `uid`, `nonce`, and `serverStartedAt` on `runs` cannot change after creation.
5. **Terminal State Locking**: Once a run in `runs/{runId}` leaves `status == 'active'` (to `finalized`, `flagged`, or `abandoned`), no subsequent updates are allowed.
6. **Bounded Arrays & Strings**: Every string checks `.size()` bounds and regex patterns matching `firebase-blueprint.json`; every array checks `.size() <= MAX`.
7. **Default Deny-All**: Any unmatched path denies all read and write operations.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-User Read on `players/{otherUid}`**: Authenticated user A attempts `getDoc(doc(db, 'players', uidB))`.
2. **Player List Scraping**: Any user attempts `getDocs(collection(db, 'players'))`.
3. **Shadow Ghost Field on `players`**: `setDoc` including `{ isAdmin: true, role: 'super' }` (rejected by `hasOnly`).
4. **Negative Coin Injection**: `updateDoc` setting `coins: -500` (rejected by `coins >= 0`).
5. **Owner Spoofing on `players`**: Creating `players/{uidA}` with `uid: uidB`.
6. **Username Enumeration**: Calling `getDocs(collection(db, 'usernames'))`.
7. **Username Hijacking**: Overwriting or deleting `usernames/existing` where `existing.uid != request.auth.uid`.
8. **Reserved Guest Prefix Bypass on Create**: Writing `players/{uid}` with `accountType: 'google'` and `displayNameLower: 'guest_admin'`.
9. **PII Leak into `public_profiles`**: Writing `emailMasked` or `coins` into `public_profiles/{uid}`.
10. **Replay Mutation on Finalized Run**: Updating `runs/{runId}` when `existing().status == 'finalized'`.
11. **ID Poisoning**: Reading/writing a 1,500-character document ID on any collection (rejected by `isValidId`).
12. **Client Read of `rate_limits` / `suspicious_runs`**: Attempting `getDoc` on `rate_limits/{uid}` or `suspicious_runs/{runId}`.
