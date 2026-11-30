# Security Specification — NYSUS Pharma Detailing (Firestore Rules TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified document paths deny reads and writes.
2. **Verified Admin Writes**: All catalog, branding, and admin writes require `request.auth != null && request.auth.token.email_verified == true && isAdmin()`.
3. **Strict RBAC Separation**:
   - Only verified Administrators (bootstrapped admin email or `/admins/{uid}` document) can create, update, publish, or delete `/products`, `/presentationItems`, `/slidePayloads`, `/libraryVersions`, `/appConfig`, or `/admins`.
   - Field tablets (`MR1`–`MR9`) receive strictly **read-only** sync access to **published & active** non-PII catalog documents (`/products`, `/presentationItems`, `/slidePayloads`, `/libraryVersions`, and `/appConfig/branding`).
   - Unpublished or inactive products, drafts, and non-branding config documents are never readable by anyone except verified Administrators.
4. **No Self-Privilege Escalation**: A user creating `/users/{uid}` cannot assign `role: "admin"` and cannot mutate `role` or `active` after creation.
5. **PII Isolation**: `/users/{uid}` and `/admins/{uid}` contain email addresses and can only be read by `isVerifiedUser() && (isOwner(userId) || isAdmin())`.
6. **Parent Integrity**: Creating a `/presentationItems/{itemId}` document requires `/products/{productId}` to exist; creating `/slidePayloads/{itemId}` requires `/presentationItems/{itemId}` to exist.
7. **Temporal Integrity**: `createdAt`, `updatedAt`, and `publishedAt` timestamps must strictly equal `request.time`.
8. **Payload Bounds & Key Allowlists**: Every string is bounded with `.size()`, IDs match `^[a-zA-Z0-9_\-]+$`, specialty arrays are bounded to max 7 valid codes, and shadow/ghost fields are blocked via `hasOnly()`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Private User Profile Read**: Anonymous client attempts `get /users/admin_uid_1` or `get /products/prod_draft_unapproved`.
2. **Unverified Admin Email Spoof**: Token carries admin email string but `email_verified: false`.
3. **Self-Assigned Admin Role**: Rep creates `/users/{repUid}` with `role: "admin"`.
4. **Role Escalation Update**: Rep updates own `/users/{repUid}` changing `role` from `"rep"` to `"admin"`.
5. **PII Cross-Read**: Rep A attempts `get /users/{repBUid}` to scrape Rep B's email.
6. **Unauthorized Product Creation**: Authenticated Rep or anonymous client attempts to create `/products/prod_fake`.
7. **Unpublished Draft Scraping**: Rep or anonymous client attempts `get` or `list` on `/products/prod_draft` where `published: false`.
8. **Shadow Field Injection**: Admin attempts to create/update a product with an unallowed ghost field `isSuperApproved: true`.
9. **ID Poisoning**: Admin attempts to write `/products/../../../evil` or a 200-char ID.
10. **Orphaned Presentation Item**: Admin attempts to create `/presentationItems/item_1` referencing a non-existent `productId`.
11. **Client-Spoofed Timestamp**: Admin writes `updatedAt` with a backdated client timestamp instead of `request.time`.
12. **Invalid Checksum / Value Poisoning**: Admin writes a malformed non-64-char SHA-256 `checksum` or oversized 20KB `productName`.
13. **Orphaned or Oversized Slide Payload**: Admin attempts to create `/slidePayloads/orphan_item` without a matching `/presentationItems/{itemId}` parent or with an `imageDataUrl` exceeding 750,000 chars.
14. **Slide Payload Scraping / Rep Write**: Rep or anonymous client attempts `list /slidePayloads` or `create /slidePayloads/item_1`.
15. **Unauthorized Branding Tampering**: Rep or anonymous client attempts to update `/appConfig/branding` to hijack `companyName` or `logoDataUrl`.
16. **Oversized or Unsafe Logo Injection**: Admin attempts to write `/appConfig/branding` with an oversized `logoDataUrl` (> 350,000 chars) or ghost field `injectedScript: true`.
