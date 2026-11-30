/**
 * Phase 0 Payload-First Security Test Suite for NYSUS Pharma Detailing.
 * Run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`)
 * to verify all 12 adversarial payloads return PERMISSION_DENIED.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  actor: 'anonymous' | 'unverifiedAdmin' | 'rep' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Private User Profile Read',
    actor: 'anonymous',
    operation: 'get',
    path: '/users/admin_uid_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    actor: 'unverifiedAdmin',
    operation: 'create',
    path: '/products/prod_spoof',
    payload: { productId: 'prod_spoof', productName: 'Spoof' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-Assigned Admin Role on Signup',
    actor: 'rep',
    operation: 'create',
    path: '/users/rep_uid_1',
    payload: {
      uid: 'rep_uid_1',
      displayName: 'Field Rep',
      email: 'rep@example.com',
      role: 'admin',
      active: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Rep Role Escalation Update',
    actor: 'rep',
    operation: 'update',
    path: '/users/rep_uid_1',
    payload: { role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'PII Cross-Read Between Field Reps',
    actor: 'rep',
    operation: 'get',
    path: '/users/rep_uid_2',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Rep Unauthorized Product Write',
    actor: 'rep',
    operation: 'create',
    path: '/products/prod_unauth',
    payload: { productId: 'prod_unauth', productName: 'Unauthorized' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Rep Reading Unpublished Draft Product',
    actor: 'rep',
    operation: 'get',
    path: '/products/prod_draft_unapproved',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shadow Ghost Field Injection',
    actor: 'admin',
    operation: 'create',
    path: '/products/prod_ghost',
    payload: {
      productId: 'prod_ghost',
      productName: 'Ghost Drug',
      isGhostField: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Document ID Poisoning (Path Traversal / Oversized)',
    actor: 'admin',
    operation: 'create',
    path: '/products/invalid$id!with*badchars',
    payload: { productId: 'invalid$id!with*badchars' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Orphaned Presentation Item Without Parent Product',
    actor: 'admin',
    operation: 'create',
    path: '/presentationItems/item_orphan',
    payload: {
      itemId: 'item_orphan',
      productId: 'non_existent_product',
      sortOrder: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-Forged Timestamp Instead of Server request.time',
    actor: 'admin',
    operation: 'update',
    path: '/products/prod_nysovia_60k',
    payload: { updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Malformed SHA-256 Checksum & Oversized Value Poisoning',
    actor: 'admin',
    operation: 'create',
    path: '/presentationItems/item_bad_hash',
    payload: {
      itemId: 'item_bad_hash',
      productId: 'prod_nysovia_60k',
      checksum: 'not-a-valid-sha256',
      title: 'A'.repeat(500),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Rep Listing Slide Payloads Collection (Bulk Scraping Denied)',
    actor: 'rep',
    operation: 'list',
    path: '/slidePayloads',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Orphaned Slide Payload Without Parent Presentation Item',
    actor: 'admin',
    operation: 'create',
    path: '/slidePayloads/orphan_slide_payload',
    payload: {
      itemId: 'orphan_slide_payload',
      productId: 'prod_nysovia_60k',
      imageDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Rep Unauthorized App Branding Modification',
    actor: 'rep',
    operation: 'update',
    path: '/appConfig/branding',
    payload: {
      configId: 'branding',
      companyName: 'Hijacked Pharma',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Admin Branding Shadow Field or Oversized Logo Injection',
    actor: 'admin',
    operation: 'create',
    path: '/appConfig/branding',
    payload: {
      configId: 'branding',
      companyName: 'Valid Pharma',
      logoDataUrl: 'data:image/png;base64,' + 'A'.repeat(400000),
      injectedScript: true,
    },
    expected: 'PERMISSION_DENIED',
  },
];
