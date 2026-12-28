import type { DocumentPackEstimate, DocumentPackSelection } from './documentPacks';
export type ServiceCode = "documents" | "vehicles" | "equipment" | "fleet";
export type ServiceStatus =
  | "submitted"
  | "reviewing"
  | "needs_info"
  | "quoted"
  | "accepted"
  | "processing"
  | "ready"
  | "completed"
  | "rejected"
  | "cancelled";
export type Appointment = { id: string; startsAt: string; address: string; state: 'proposed' | 'confirmed' | 'reschedule' };
export interface IntakeRevision {
  id: string;
  expectedUpdatedAt: string;
  mode: 'full' | 'add_documents' | 'renewal';
}
export interface IntakeOptions {
  version: string; city: string; repaymentInstructions: string; validityDays: number;
  dossierRateBps: number; creditRateBps: number; taxRateBps: number;
  prices: { vehicle: string; code: string; amountMinor: number; pieces: string[] }[];
}
export interface ProOffering {
  intake?: IntakeOptions;
  documentContractEnabled?: boolean;
  code: ServiceCode;
  name: string;
  description: string;
  availability: "open" | "coming_soon" | "paused";
  engagementEnabled: boolean;
  documentOptions: { code: string; label: string }[];
}
export type DocumentIdentity = { source: 'kyc' | 'existing' } | { source: 'upload'; uri: string };
export interface ProApplication {
  /** Read-only link to the preserved original dossier. */
  relatedDocumentCaseId?: string;
  documentVehicleType?: DocumentPackSelection['code'];
  documentPack?: DocumentPackSelection;
  /** Read-only server snapshot; excluded from submitted applicationSnapshot. */
  documentPackEstimate?: DocumentPackEstimate;
  fullName: string;
  phone: string;
  vehicleDescription: string;
  plate?: string;
  documents: string[];
  description: string;
}
export interface ProCaseRow {
  blockedByCommitment?: boolean;
  awaitingSignatures?: boolean;
  appointmentState?: Appointment['state'] | 'waiting' | 'ratified' | 'unavailable';
  id: string;
  serviceCode: ServiceCode;
  status: ServiceStatus;
  createdAt: string;
  fullName: string;
  customerMessage: string;
}
export interface ContractProfile {
  birthDate: string; birthPlace: string; address: string; identityType: string;
  mobileMoney: string; vehicle: string; chassis: string; plate: string; usage: string; language: string;
}
export interface DocumentContractPreview {
  digest: string;
  sections: { title: string; body: string }[];
}
export interface ProQuote {
  intake?: { signedName: string; signedAt: string; mention: string; appointment?: Appointment };
  contractOffer?: { city: string; requiredPieces: string[] };
  contract?: DocumentContractPreview & { approvedAt: string; verified?: { signedOn: string; verifiedAt: string } };
  costBreakdown?: { documents: { code: string; amountMinor: number }[]; feesMinor: number };
  repaymentInstructions?: string;
  version: number;
  currency: string;
  totalMinor: number;
  depositMinor: number;
  providerName: string;
  description: string;
  validUntil: string;
  installments: { dueDate: string; amountMinor: number }[];
  retainedDocuments: { code: string; label: string }[];
  terms: { version: string; text: string } | null;
}
export interface ProCase extends ProCaseRow {
  callback?: boolean;
  updatedAt: string;
  canEdit?: boolean;
  canCreateNew?: boolean;
  currentDocumentId?: string;
  editMode?: IntakeRevision['mode'];
  application: ProApplication;
  quote: ProQuote | null;
  canAccept: boolean;
  acceptedAt: string | null;
  ledger?: { id: string; kind: 'deposit' | 'funding' | 'repayment'; amountMinor: number; currency: string; createdAt: string }[];
  finances: {
    currency: string | null;
    fundedMinor: number;
    repaidMinor: number;
    balanceMinor: number;
    depositPaidMinor: number;
    settled: boolean;
    installments: {
      dueDate: string;
      amountMinor: number;
      remainingMinor: number;
    }[];
  };
  documents: {
    id: string;
    code: string;
    label: string;
    status: "expected" | "held" | "release_ready" | "returned";
    receipt: string;
    returnReceipt: string;
  }[];
  events: { id: string; action: string; createdAt: string }[];
}
export interface CurrentDocumentCase {
  cancelledRequest?: { id: string; createdAt: string };
  request: { id: string; status: ServiceStatus; appointmentState?: Appointment['state'] | 'waiting' | 'ratified' | 'unavailable'; canEdit: boolean } | null;
}
