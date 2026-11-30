export type SpecialtyCode =
  | 'CP'
  | 'PEDIA'
  | 'ENDO'
  | 'DIABETO'
  | 'CARDIO'
  | 'GYN'
  | 'GP'
  | 'ALL';

export interface SpecialtyDefinition {
  code: SpecialtyCode;
  shortLabel: string;
  fullName: string;
  description: string;
}

export const SPECIALTIES: SpecialtyDefinition[] = [
  {
    code: 'CP',
    shortLabel: 'CP',
    fullName: 'Consultant Physician',
    description: 'Internal medicine and multi-system clinical therapies',
  },
  {
    code: 'PEDIA',
    shortLabel: 'PEDIA',
    fullName: 'Pediatrics',
    description: 'Neonatal, infant, and pediatric developmental care',
  },
  {
    code: 'ENDO',
    shortLabel: 'ENDO',
    fullName: 'Endocrinology',
    description: 'Thyroid, bone-mineral, and hormonal homeostasis',
  },
  {
    code: 'DIABETO',
    shortLabel: 'DIABETO',
    fullName: 'Diabetology',
    description: 'Glycemic control and cardiometabolic risk management',
  },
  {
    code: 'CARDIO',
    shortLabel: 'CARDIO',
    fullName: 'Cardiology',
    description: 'Hypertension, vascular protection, and lipid protocols',
  },
  {
    code: 'GYN',
    shortLabel: 'GYN',
    fullName: 'Gynecology',
    description: 'Maternal hematology, prenatal nutrition, and women’s health',
  },
  {
    code: 'GP',
    shortLabel: 'GP',
    fullName: 'General Practitioner',
    description: 'Primary care essentials and outpatient formulations',
  },
  {
    code: 'ALL',
    shortLabel: 'ALL',
    fullName: 'All Products',
    description: 'Complete offline pharmaceutical detailing portfolio',
  },
];

export const ASSIGNABLE_SPECIALTIES = SPECIALTIES.filter((s) => s.code !== 'ALL');

export type SlideSourceType = 'image' | 'pdf-page' | 'pptx-slide' | 'clinical-deck';

export interface PrescribingInfo {
  indications: string;
  dosage: string;
  contraindications: string;
  adverseEvents: string;
  storage: string;
}

export interface ProductRecord {
  id: string;
  name: string;
  molecule: string;
  therapeuticClass: string;
  summary: string;
  specialtyIds: Exclude<SpecialtyCode, 'ALL'>[];
  prescribingInfo: PrescribingInfo;
  version?: number;
  active?: boolean;
  published?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SlideRecord {
  id: string;
  productId: string;
  /** Explicit admin-defined sequence index (0-based). Never rely on filename order. */
  sortOrder: number;
  title: string;
  sourceType: SlideSourceType;
  originalFileName: string;
  mimeType: string;
  width: number;
  height: number;
  imageBlob: Blob;
  thumbnailBlob: Blob;
  checksum?: string;
  storagePath?: string;
  thumbnailPath?: string;
  warnings?: string[];
  createdAt: string;
}

export interface LibraryMetadata {
  packageVersion: string;
  lastImportDate: string | null;
  lastImportFileName: string | null;
  lastExportDate: string | null;
  packageChecksum: string | null;
  lastSyncDate?: string | null;
  latestCloudVersion?: string | null;
}

export type FirebaseUserRole = 'admin' | 'rep';

export interface FirebaseUserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: FirebaseUserRole;
  active: boolean;
}

export interface CloudSyncProgress {
  phase: 'checking' | 'uploading' | 'downloading' | 'verifying' | 'committing';
  message: string;
  current: number;
  total: number;
}

export interface AppSettings {
  companyName: string;
  customLogoBlob: Blob | null;
  adminPinHash: string | null;
  libraryMeta: LibraryMetadata;
}

export interface ImportProgressEvent {
  fileName: string;
  stage: string;
  current: number;
  total: number;
}

export interface ImportReport {
  slidesAdded: SlideRecord[];
  warnings: { fileName: string; slideIndex?: number; message: string }[];
}

export interface PackageImportResult {
  success: boolean;
  rolledBack: boolean;
  packageVersion?: string;
  productsImported: number;
  slidesImported: number;
  message: string;
}

export interface TeamAccount {
  username: string;
  displayName: string;
  territory: string;
  role: FirebaseUserRole;
  active: boolean;
  lastLoginAt: string | null;
  updatedAt: string;
}

export interface TeamSession {
  token: string | null;
  user: TeamAccount;
  offlineOnly?: boolean;
}

export interface TeamBrandingPayload {
  companyName: string;
  logoDataUrl: string;
  logoMimeType: string;
  updatedAt: string;
  updatedBy: string;
}

export interface TeamSyncManifest {
  hasPublishedLibrary: boolean;
  version: string;
  notes: string;
  publishedAt: string | null;
  publishedBy: string | null;
  productCount: number;
  slideCount: number;
  pendingDownloadCount: number;
  hasUpdate: boolean;
  branding: TeamBrandingPayload;
}

