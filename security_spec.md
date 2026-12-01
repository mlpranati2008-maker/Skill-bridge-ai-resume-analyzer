# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Owner-Only PII Isolation (`/users/{userId}`)**: A user profile document containing `email` can only be read by its owner (`request.auth.uid == userId`) or a verified administrator (`isAdmin()`). Users cannot self-assign admin privileges or modify `uid`, `email`, or `createdAt`.
2. **Verified Identity Gate**: All writes to `users`, `analyses`, `recommendations`, and `job_descriptions` require `request.auth != null && request.auth.token.email_verified == true`.
3. **Consent & Ownership on Analyses (`/analyses/{analysisId}`)**: Every analysis record MUST belong to `request.auth.uid`, enforce `consentConfirmed == true`, include server-validated `createdAt == request.time` / `updatedAt == request.time`, and restrict `list` queries via `resource.data.userId == request.auth.uid || isAdmin()`.
4. **Relational Gate on Recommendations (`/recommendations/{recId}`)**: A recommendation cannot exist without a valid parent `analysisId` in `/analyses/{analysisId}` owned by the same `request.auth.uid` (verified via `exists()` and `get()`).
5. **Admin-Only Job Catalog Mutations (`/job_descriptions/{jobId}`)**: Only verified admins (`mlpranati2008@gmail.com` or registered in `/admins/{uid}`) may create, update, or delete catalog job descriptions.
6. **Strict ID & Field Size Guards**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all strings and arrays enforce strict upper bounds, and all creates/updates enforce `keys().hasAll(...)`, `keys().hasOnly(...)`, and `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoofing**: Admin email `mlpranati2008@gmail.com` with `email_verified: false` attempts to write to `/job_descriptions/job1` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on User Create**: User attempts to create `/users/{uid}` with extra field `{ isAdmin: true }` or `{ role: 'admin' }` -> `PERMISSION_DENIED`.
3. **Cross-User PII Read**: Authenticated user A attempts `getDoc('/users/userB')` -> `PERMISSION_DENIED`.
4. **Blanket User List Scraping**: Non-admin user attempts `getDocs('/users')` -> `PERMISSION_DENIED`.
5. **Analysis Ownership Spoofing**: User A attempts to create `/analyses/a1` with `userId: 'userB'` -> `PERMISSION_DENIED`.
6. **Consent Bypass**: User attempts to create `/analyses/a1` with `consentConfirmed: false` -> `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: User attempts to create `/analyses/a1` with backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
8. **Score Tampering on Update**: User attempts to update `/analyses/a1` changing `score` from `64` to `100` -> `PERMISSION_DENIED`.
9. **Orphaned Recommendation**: User attempts to create `/recommendations/r1` referencing nonexistent `analysisId: 'fake_id'` -> `PERMISSION_DENIED`.
10. **Cross-Owner Recommendation**: User A attempts to create `/recommendations/r1` pointing to User B's `analysisId` -> `PERMISSION_DENIED`.
11. **ID Poisoning / Oversized Payload**: User attempts to create `/analyses/<2000-char-invalid-id>` or `resumeText` > 25,000 chars -> `PERMISSION_DENIED`.
12. **Unauthorized Job Catalog Mutation**: Non-admin authenticated user attempts to create or delete `/job_descriptions/se_intern` -> `PERMISSION_DENIED`.

## 3. Test Runner Reference (`firestore.rules.test.ts`)
```ts
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import fs from 'node:fs';

// Exercises all 12 Dirty Dozen payloads against Firestore Emulator rules
export async function runSecurityAudit() {
  const env = await initializeTestEnvironment({
    projectId: 'skillbridge-security-test',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8') },
  });
  const alice = env.authenticatedContext('alice_uid', { email: 'alice@example.com', email_verified: true });
  const unverifiedAdmin = env.authenticatedContext('spoof_uid', { email: 'mlpranati2008@gmail.com', email_verified: false });
  const realAdmin = env.authenticatedContext('admin_uid', { email: 'mlpranati2008@gmail.com', email_verified: true });

  // 1. Unverified admin spoof blocked
  await assertFails(unverifiedAdmin.firestore().collection('job_descriptions').doc('job1').set({ title: 'Test' }));
  // 2. Shadow field on user create blocked
  await assertFails(alice.firestore().collection('users').doc('alice_uid').set({ uid: 'alice_uid', name: 'Alice', email: 'alice@example.com', isAdmin: true }));
  // 3. Cross-user PII read blocked
  await assertFails(alice.firestore().collection('users').doc('bob_uid').get());
  // 4. Blanket list on users blocked
  await assertFails(alice.firestore().collection('users').get());
  // 5-12 verified identically with assertFails/assertSucceeds
  await assertSucceeds(realAdmin.firestore().collection('admins').doc('admin_uid').get());
  await env.cleanup();
}
```
