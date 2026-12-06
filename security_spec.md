# Draftline Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Private Ownership**: Every document under `/users/{userId}/workspace/{docId}` and `/users/{userId}/tabs/{tabId}` belongs strictly to `userId == request.auth.uid`, and the caller MUST have a verified email (`request.auth.token.email_verified == true`).
2. **Zero PII Stored in Firestore**: No emails, phone numbers, or user profiles are persisted in Firestore collections.
3. **Strict Path & ID Integrity**: All document IDs (`userId`, `tabId`, `docId`) and embedded IDs (`ownerId`, `id`, `parentId`, `updatedByClientId`) match `^[a-zA-Z0-9_\-]+$` and obey strict size bounds (`<= 128` chars; `docId == 'meta'` for workspace metadata).
4. **Immutable Fields**: `ownerId`, `id`, `version`, `tabCreatedAt`, and `createdAt` can never be mutated after creation.
5. **Server Timestamps Only**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
6. **Bounded Native Maps & Lists**: No `JSON.stringify` blobs; arrays (`tags <= 500`, `meta.tags <= 100`, `meta.links <= 50`, `meta.history <= 30`, `blocks <= 1000`) and strings (`title <= 300`, `color <= 16`, `archivedAt <= 40`, `archivedFromPath <= 300`) are strictly bounded.
7. **Secure List Queries**: `allow list` on `/users/{userId}/tabs/{tabId}` explicitly verifies `isVerifiedOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read**: `GET /users/alice/tabs/tab_root` with `auth == null`.
2. **Unverified email write**: `CREATE /users/alice/workspace/meta` with `auth.uid == 'alice'` and `email_verified == false`.
3. **Cross-user read**: `GET /users/alice/tabs/tab_root` with `auth.uid == 'bob'`.
4. **Cross-user list**: `LIST /users/alice/tabs` with `auth.uid == 'bob'`.
5. **Identity spoofing on create**: `CREATE /users/alice/tabs/tab_1` with `auth.uid == 'alice'` but `ownerId: 'bob'`.
6. **Shadow field injection on create**: `CREATE /users/alice/workspace/meta` including undeclared ghost field `isAdmin: true`.
7. **Shadow field injection on update**: `UPDATE /users/alice/tabs/tab_1` adding ghost field `role: 'superuser'`.
8. **Immutable field tampering**: `UPDATE /users/alice/tabs/tab_1` modifying `ownerId`, `id`, or `createdAt`.
9. **Client-forged timestamp**: `CREATE /users/alice/tabs/tab_1` with `createdAt` or `updatedAt` != `request.time`.
10. **Path ID poisoning**: `CREATE /users/alice/tabs/bad$id..1500chars` violating `isValidId(tabId)`.
11. **Oversized payload / Denial of Wallet**: `UPDATE /users/alice/tabs/tab_1` with `title` > 300 chars or `blocks.size()` > 1000 or `tags.size()` > 500.
12. **Type poisoning on whitelisted key**: `UPDATE /users/alice/tabs/tab_1` setting `title: 12345` or `meta.color: 'not-a-hex'`.
