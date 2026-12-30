// ============================================================================
// CORE AUTH & USER TYPES
// ============================================================================

export interface User {
  id: string;
  email: string;
  status: string;
  createdAt: string;
  teamId?: string | null;
  departmentId?: string | null;
  userRoles?: { role: { id: string; name: string } }[];
}

// ============================================================================
// AUTHORIZATION — RBAC + ABAC
// ============================================================================

/** The data-access scope bound to a role assignment */
export type ScopeType = 'OWN' | 'TEAM' | 'DEPARTMENT' | 'ORGANIZATION';

export interface Permission {
  id: string;
  slug: string;
  module: string;
  description: string;
  /** Plain-language tooltip copy; absent on older backends. */
  when_on?: string | null;
  when_off?: string | null;
  example?: string | null;
}

export interface Role {
  id: string;
  name: string;
  isSystem: boolean;
  createdAt: string;
  _count?: { users: number };
}

export interface Department {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { users: number };
}

export interface Team {
  id: string;
  name: string;
  departmentId: string | null;
  _count?: { users: number };
}

export interface UserRoleAssignment {
  id: string;
  email: string;
  status: string;
  teamId: string | null;
  departmentId: string | null;
  scopeType: ScopeType;
}


export interface AuthTokens {
  accessToken: string;
  sessionId: string;
  expiresAt: string;
  userId: string;
}

export interface Session {
  id: string;
  status: string;
  createdAt: string;
  lastActivityAt: string | null;
  expiresAt: string;
  isCurrent: boolean;
}

// ============================================================================
// CRM DOMAIN — ENUMS
// ============================================================================

export type LeadStatus = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'DISQUALIFIED' | 'CONVERTED';
export type LeadSource = 'WEBSITE' | 'REFERRAL' | 'COLD_CALL' | 'EMAIL_CAMPAIGN' | 'SOCIAL_MEDIA' | 'TRADE_SHOW' | 'OTHER';
export type LeadStage =
  // Active selectable stages
  | 'NEW' | 'QUALIFIED' | 'INTERESTED' | 'FOLLOW_UP' | 'CALL_BACK_REQUESTED' | 'CALL_NOT_RECEIVED' | 'OTHER' | 'DISQUALIFIED'
  // Legacy read-only values — historical records only
  | 'CONTACTED' | 'CONVERTED';

export type LeadActivityType =
  | 'STAGE_CHANGE' | 'FOLLOW_UP_SCHEDULED' | 'CALLBACK_SCHEDULED' | 'CALL_NOT_RECEIVED_EVENT'
  | 'ASSIGNMENT_CHANGE' | 'LEAD_CREATED' | 'NOTE_ADDED' | 'OTHER';
export type LeadActivityState = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export interface LeadActivity {
  id: string;
  tenantId: string;
  leadId: string;
  actorUserId: string | null;
  actor?: { id: string; firstName: string | null; lastName: string | null } | null;
  type: LeadActivityType;
  state: LeadActivityState;
  subject: string;
  metadata: Record<string, unknown>;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type LeadPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type OpportunityStage = 'PROSPECTING' | 'QUALIFICATION' | 'PROPOSAL' | 'NEGOTIATION' | 'CLOSED_WON' | 'CLOSED_LOST';
export type ActivityType = 'CALL' | 'EMAIL' | 'MEETING' | 'NOTE' | 'TASK';

// ============================================================================
// CRM DOMAIN — MODELS
// ============================================================================

export interface LeadTag {
  id: string;
  tenantId: string;
  name: string;
  color: string | null;
  usageCount: number;
}

// ============================================================================
// CUSTOM FIELDS — metadata-driven, extensible to any module
// ============================================================================

export type CustomFieldType = 'text' | 'number' | 'date' | 'dropdown';

export interface CustomFieldDef {
  id: string;
  tenantId: string;
  module: 'lead'; // expand to union when other modules need it
  name: string;
  key: string; // snake_case, derived from name, immutable after creation
  type: CustomFieldType;
  options?: string[]; // only populated for dropdown type
  required: boolean;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFieldValue {
  fieldId: string;
  key: string;
  type: CustomFieldType;
  value: string | null;
}

export interface Lead {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: LeadSource;
  status: LeadStatus;
  score: number | null;
  stage: LeadStage | null;
  followUpDate: string | null;
  expectedValue: string | null; // Decimal comes back as string from JSON
  priority: LeadPriority;
  expectedCloseDate: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  area: string | null; // renamed "Office / Factory Location" in UI
  postalCode: string | null;
  freeformAddress: string | null;
  ownerId: string | null;
  owner?: { id: string; firstName: string | null; lastName: string | null } | null;
  notes: string | null;
  tags: LeadTag[];
  customFieldValues?: CustomFieldValue[];
  lastMeaningfulActivityAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null; // set while the lead sits in the Recycle Bin
  // Manual, user-toggled flag shown read-only on the Leads list row.
  waitingHigherAuthority: boolean;
  // Case ID & handoff fields
  caseId: string | null;
  handoffState: HandoffState;
  handoffReturnCount: number;
  handoffReturnedAt: string | null;
  handoffReturnReason: HandoffReturnReason | null;
  managerReviewRequired: boolean;
  autoDropAt: string | null;
  portalPhone: string | null;
  portalPhoneActivatedAt: string | null;
}

// ============================================================================
// DYNAMIC FORM ENGINE — Architecture foundation for configurable forms
// ============================================================================

export type FormFieldType =
  | 'text' | 'email' | 'phone' | 'number' | 'currency' | 'percentage'
  | 'dropdown' | 'multi-select' | 'checkbox' | 'radio' | 'textarea'
  | 'date' | 'datetime' | 'url'
  | 'user-picker' | 'department-picker' | 'tag-selector';

export interface FormFieldOption {
  value: string;
  label: string;
}

export interface VisibilityCondition {
  field: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'greater_than' | 'less_than';
  value: unknown;
}

export interface FormFieldConfig {
  key: string;
  label: string;
  type: FormFieldType;
  placeholder?: string;
  helperText?: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: FormFieldOption[];
  visible?: boolean;
  displayOrder: number;
  visibilityCondition?: VisibilityCondition;
  width?: 'full' | 'half';
}

export interface FormSectionConfig {
  id: string;
  label: string;
  description?: string;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  displayOrder: number;
  visible?: boolean;
  fields: FormFieldConfig[];
}

export interface FormConfig {
  id: string;
  module: string;
  tenantId?: string;
  sections: FormSectionConfig[];
}

export interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  role: string | null;
  isMain: boolean;
  company: string | null;
  leadId: string | null;
  createdAt: string;
}

export interface Opportunity {
  id: string;
  title: string;
  leadId: string;
  contactId: string | null;
  ownerId: string;
  value: string;
  currency: string;
  stage: OpportunityStage;
  expectedCloseDate: string | null;
  closedAt: string | null;
  lostReason: string | null;
  createdAt: string;
  lead?: { id: string; firstName: string; lastName: string; company: string | null } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
  daysInStage?: number;
}

export interface Activity {
  id: string;
  opportunityId: string;
  userId: string;
  type: ActivityType;
  subject: string;
  notes: string | null;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface PipelineRecord {
  id: string;
  opportunityId: string;
  stage: string;
  enteredAt: string;
  exitedAt: string | null;
  durationDays: number | null;
}

export interface DashboardStats {
  totalLeads: number;
  leadsChange: number;
  openOpportunities: number;
  oppChange: number;
  pipelineValue: string;
  pipelineValueCr: string;
}

// ============================================================================
// PAGINATION & FILTER HELPERS
// ============================================================================

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface FilterState {
  status?: LeadStatus | LeadStatus[];
  source?: LeadSource | LeadSource[];
  stage?: OpportunityStage | OpportunityStage[];
  owner?: string;
  type?: ActivityType | ActivityType[];
  dateRange?: [string, string];
  valueRange?: [number, number];
  searchQuery?: string;
}

export interface PaginationState {
  page: number;
  pageSize: number;
  total?: number;
}

// ============================================================================
// S3 FINANCE DOMAIN — ENUMS
// ============================================================================

export type InvoiceStatus = 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export type PaymentMethod = 'CREDIT_CARD' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' | 'CASH' | 'NEFT' | 'RTGS' | 'IMPS' | 'OTHER';
export type PaymentStatus = 'PENDING' | 'RECEIVED' | 'FAILED' | 'REFUNDED' | 'CANCELLED';

// ============================================================================
// S3 FINANCE DOMAIN — MODELS
// ============================================================================

export interface Invoice {
  id: string;
  tenantId: string;
  opportunityId: string;
  amount: number | string;
  taxPercentage: number | string;
  discount: number | string;
  otherCharges: number | string;
  taxAmount: number | string;
  totalAmount: number | string;
  paymentTerms: string | null;
  internalNotes: string | null;
  invoiceNotes: string | null;
  termsConditions: string | null;
  attachments: string[];
  status: InvoiceStatus; // worked out by the server from payments and due date
  billingName: string | null;
  issuerName: string | null; // the firm's name when it was sent, null while a draft
  paidAmount: string;
  refundedAmount: string;
  balance: string;
  dueDate: string | null;
  invoiceDate: string;
  invoiceNumber: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  opportunity?: {
    title?: string;
    lead?: { firstName?: string; lastName?: string; company?: string };
    contact?: { firstName?: string; lastName?: string; company?: string };
  };
}

export interface Payment {
  id: string;
  tenantId: string;
  invoiceId: string;
  invoice?: { id: string; invoiceNumber: string | null; billingName: string | null };
  amount: number | string;
  method: PaymentMethod;
  referenceNumber: string | null;
  bankName: string | null;
  chequeNumber: string | null;
  status: PaymentStatus;
  receivedBy: string | null;
  notes: string | null;
  attachmentUrl: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ============================================================================
// S4 DOCUMENTATION TRACKER DOMAIN
// ============================================================================

export type DocPresetCategory = 'GOVERNMENT' | 'FINANCIAL' | 'LEGAL' | 'OPERATIONAL' | 'COMPLIANCE' | 'CUSTOM';
export type DocDocumentStatus =
  | 'REQUESTED' | 'PENDING_COLLECTION' | 'RECEIVED' | 'UNDER_VERIFICATION'
  | 'APPROVED' | 'REJECTED' | 'RE_REQUESTED' | 'EXPIRED'
  | 'NOT_APPLICABLE' | 'WAIVED' | 'MANAGER_APPROVED';
export type DocCaseStatus = 'INCOMING' | 'ACTIVE' | 'RETURNED' | 'DOCUMENTATION_READY' | 'TRANSFERRED_TO_PROCESS' | 'CLOSED' | 'CANCELLED' | 'CLOSED_NO_DOCS' | 'PENDING_PROCESS_REVIEW' | 'RETURNED_TO_DOCUMENTATION';
export type DocNoteType   = 'INTERNAL' | 'CUSTOMER' | 'CLIENT_VISIBLE';
export type DocStorageType =
  | 'GOOGLE_DRIVE' | 'ONEDRIVE' | 'DROPBOX' | 'SHAREPOINT' | 'NAS_PATH'
  | 'LOCAL_FOLDER' | 'PHYSICAL_CABINET' | 'REFERENCE_NUMBER' | 'EMAIL'
  | 'EXTERNAL_PORTAL' | 'STORED_OFFLINE' | 'OTHER';
export type DocEventType =
  | 'CASE_CREATED' | 'PRESET_APPLIED' | 'DOCUMENT_STATUS_CHANGED' | 'DOCUMENT_RECEIVED'
  | 'DOCUMENT_VERIFIED' | 'DOCUMENT_REJECTED' | 'DOCUMENT_WAIVED' | 'DOCUMENT_APPROVED'
  | 'REMINDER_SENT' | 'NOTE_ADDED' | 'STORAGE_REF_ADDED' | 'MANAGER_OVERRIDE'
  | 'TRANSFERRED_TO_PROCESS' | 'CASE_CLOSED' | 'CASE_CANCELLED' | 'EXPIRY_WARNING'
  | 'CASE_ID_GENERATED' | 'PORTAL_ACTIVATED' | 'PORTAL_DEACTIVATED'
  | 'PORTAL_CONTACT_CHANGE_REQUESTED' | 'PORTAL_CONTACT_CHANGED'
  | 'HANDOFF_SUBMITTED' | 'HANDOFF_ACCEPTED' | 'HANDOFF_REJECTED' | 'CASE_RETURNED'
  | 'PORTAL_SESSION_STARTED' | 'PORTAL_AUTH_FAILED' | 'PORTAL_AUTH_LOCKED';

// ============================================================================
// HANDOFF DOMAIN
// ============================================================================

export type HandoffState = 'NONE' | 'HANDED_OFF' | 'ACCEPTED' | 'RETURNED' | 'RESENT' | 'MANAGER_REVIEW_REQUIRED' | 'AUTO_DROPPED';
/** @deprecated Use HandoffState instead — kept for backward compat during migration */
export type HandoffFlag = HandoffState;

export type HandoffReturnReason =
  | 'WRONG_OR_MISSING_CONTACT'
  | 'WRONG_PRESET'
  | 'INCOMPLETE_INFORMATION'
  | 'DUPLICATE_CASE'
  | 'COMPLIANCE_ISSUE'
  | 'OTHER';

export const HANDOFF_RETURN_REASON_LABELS: Record<HandoffReturnReason, string> = {
  WRONG_OR_MISSING_CONTACT: 'Wrong or missing contact',
  WRONG_PRESET: 'Wrong preset',
  INCOMPLETE_INFORMATION: 'Incomplete information',
  DUPLICATE_CASE: 'Duplicate case',
  COMPLIANCE_ISSUE: 'Compliance issue',
  OTHER: 'Other',
};

// Process -> Documentation return reasons (mirrors the server's checkReturnReason)
export type ProcessReturnReason =
  | 'MISSING_DOCUMENT'
  | 'INCORRECT_DOCUMENT'
  | 'DATA_MISMATCH'
  | 'NEEDS_CLARIFICATION'
  | 'COMPLIANCE_ISSUE'
  | 'OTHER';

export const PROCESS_RETURN_REASON_LABELS: Record<ProcessReturnReason, string> = {
  MISSING_DOCUMENT: 'Missing document',
  INCORRECT_DOCUMENT: 'Incorrect document',
  DATA_MISMATCH: 'Data mismatch',
  NEEDS_CLARIFICATION: 'Needs clarification',
  COMPLIANCE_ISSUE: 'Compliance issue',
  OTHER: 'Other',
};

// ============================================================================
// PORTAL DOMAIN
// ============================================================================

export interface PortalContactChangeRequest {
  id: string;
  caseId: string;
  requestedBy: string;
  newPhone: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface DocPresetItem {
  id: string;
  presetId: string;
  tenantId: string;
  name: string;
  description: string | null;
  isMandatory: boolean;
  isBlocking: boolean;
  displayOrder: number;
  verificationRequired: boolean;
  expiryTrackingEnabled: boolean;
  expiryDays: number | null;
  metadataFields: unknown[];
  notes: string | null;
  conditionRule: unknown | null;
  createdAt: string;
}

export interface DocPreset {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  category: DocPresetCategory;
  color: string | null;
  icon: string | null;
  isActive: boolean;
  version: number;
  usageCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  items: DocPresetItem[];
  _count?: { cases: number };
}

export interface DocStorageRef {
  id: string;
  tenantId: string;
  documentId: string;
  storageType: DocStorageType;
  reference: string;
  label: string | null;
  addedBy: string;
  createdAt: string;
}

export interface DocCaseDocument {
  id: string;
  tenantId: string;
  caseId: string;
  presetItemId: string | null;
  name: string;
  description: string | null;
  isMandatory: boolean;
  requireDate: boolean;
  requireNote: boolean;
  isBlocking: boolean;
  displayOrder: number;
  verificationRequired: boolean;
  expiryTrackingEnabled: boolean;
  expiryDate: string | null;
  status: DocDocumentStatus;
  processRequirementStatus?: 'PENDING_EXTERNAL' | 'BLOCKED' | 'RECEIVED_BY_PROCESS' | null; // Phase 1d — Process-owned annotation
  receivedAt: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  verificationRemarks: string | null;
  rejectionReason: string | null;
  isWaived: boolean;
  waivedBy: string | null;
  waivedReason: string | null;
  notes: string | null;
  clientVisible: boolean;
  createdAt: string;
  updatedAt: string;
  storageRefs: DocStorageRef[];
  metadataValues?: ({ documentDate?: string | null } & Record<string, unknown>) | null;
  // Component-document provenance. Optional: older payloads (and test fixtures
  // built from partial literals) omit them entirely.
  requirementDedupeKey?: string | null;
  isComponentMerged?: boolean;
  componentSources?: DocCaseDocumentComponentSource[];
}

/** One component that requires a (possibly shared) case document requirement. */
export interface DocCaseDocumentComponentSource {
  id: string;
  componentId: string;
  componentName: string;
  componentDocumentId: string | null;
  componentDocumentName: string | null;
  policyAssignmentId: string;
  policyComponentId: string;
  isMandatoryAtLink: boolean;
  displayOrderAtLink: number;
  componentDocument: { isActive: boolean; deletedAt: string | null } | null;
}

export interface DocCaseEvent {
  id: string;
  tenantId: string;
  caseId: string;
  documentId: string | null;
  eventType: DocEventType;
  actorUserId: string | null;
  actorDepartment: string | null;
  fromStatus: DocDocumentStatus | null;
  toStatus: DocDocumentStatus | null;
  remarks: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface DocCaseNote {
  id: string;
  tenantId: string;
  caseId: string;
  noteType: DocNoteType;
  content: string;
  clientVisible: boolean;
  createdBy: string;
  createdAt: string;
}

export interface DocManagerOverride {
  id: string;
  tenantId: string;
  caseId: string;
  overriddenBy: string;
  reason: string;
  allowedAt: string;
  expiresAt: string | null;
}

// ─── Multi-policy assignment read model (from getCaseById) ──────────────────
export interface PolicyComponentSummary {
  id: string;
  name: string;
  description: string | null;
  isMandatory: boolean;
  displayOrder: number;
  isActive: boolean;
  deletedAt: string | null;
}
export type ComponentProcessStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
export interface ComponentAssignee {
  id: string;
  firstName: string | null;
  lastName: string | null;
  emailHandle: string;
  eligible: boolean;
}
type ProcessReqStatus = 'PENDING_EXTERNAL' | 'BLOCKED' | 'RECEIVED_BY_PROCESS' | null;
export interface ComponentWriteResult {
  selectionId: string;
  assignedTo: string | null;
  processStatus: ComponentProcessStatus;
}
/** How a finished component went, as it was written down that day. No dates: nothing is claimed. */
export interface ComponentResult { on: string | null; proposedDate: string | null; actualDate: string | null; daysLate: number | null }
export type StatusStage = 'APPLICATION' | 'CLAIM';
/** The firm's own status of a component. All of it is absent from an older server and while the old deadline rules are on. */
export interface StatusFields {
  status?: { name: string; stage: StatusStage; archived?: true; oldList?: true } | null;
  claimCycle?: number;
  usualNext?: string;
  canChangeStatus?: true;
  result?: ComponentResult;
}
/** One way a status can go: itself, then what it moves on to by itself. */
export interface StatusStep { id: string; name: string; stage: StatusStage; startsNextCycle: boolean; finishes: boolean }
export interface StatusChoices extends StatusFields {
  statusId: string | null;
  version: number;
  usualNextId: string | null;
  today: { proposedDate: string | null; actualDate: string | null; daysLate: number | null };
  missing: number;
  options: { id: string; name: string; stage: StatusStage; path: StatusStep[] }[];
  last: { who: string | null; at: string; to: string | null } | null;
  /** Only for who may undo the start of a claim cycle, while there is one. */
  reverse?: { claimCycle: number; status: string | null; proposedDate: string | null; actualDate: string | null; since: (string | null)[] };
}
export interface UrgentComponent extends StatusFields { selectionId: string; componentName: string; assigned: boolean; processStatus: ComponentProcessStatus; deadline: DeadlineView | null }
export interface MyComponentRow extends StatusFields {
  selectionId: string;
  componentName: string;
  isMandatory: boolean;
  policyName: string;
  processStatus: ComponentProcessStatus;
  case: { id: string; caseNumber: string | null; company: string | null; frozen: boolean };
  requirementStatuses: ProcessReqStatus[];
  /** Only while the firm has deadlines switched on. */
  deadline?: DeadlineView | null;
  holder?: HoldView | null;
  closing?: ClosingView | null;
}
export interface ComponentDetail extends StatusFields {
  selectionId: string;
  componentName: string;
  isMandatory: boolean;
  policyName: string;
  processStatus: ComponentProcessStatus;
  assignedAt: string | null;
  assignee: ComponentAssignee | null;
  case: { id: string; caseNumber: string | null; company: string | null; windowOpen: boolean; frozen: boolean };
  requirements: {
    id: string;
    name: string;
    isMandatory: boolean;
    status: DocDocumentStatus;
    processRequirementStatus: ProcessReqStatus;
    sharedWith: { componentName: string; assigneeName: string | null }[];
    /** Its newest stored file; absent from a backend older than this field. */
    file?: { id: string; uploadedAt: string } | null;
  }[];
  /** Only while the firm has deadlines switched on. */
  deadline?: DeadlineView | null;
  holder?: HoldView | null;
  closing?: ClosingView | null;
  calendar?: OfficeCalendar;
}
export interface SelectedPolicyComponent {
  selectionId: string;
  componentId: string;
  displayOrder: number;
  component: PolicyComponentSummary;
  assignee?: ComponentAssignee | null;
  processStatus?: ComponentProcessStatus;
}
/** Days are 'YYYY-MM-DD'. `today` is the server's Indian calendar day. */
export interface OfficeCalendar {
  today: string;
  workingWeekdays: number[]; // 0 = Sunday
  holidays: { date: string; name: string }[];
  /** Office days between the Proposed Date and the last office day before the Actual Date. */
  safety: { suggested: number; minimum: number };
}
export interface DeadlineView {
  actualDate: string;
  proposedDate: string | null;
  version: number;
}
/** null or absent while the firm has deadlines switched off. */
export interface CaseDeadlines extends OfficeCalendar { bySelection: Record<string, DeadlineView>; holders: Record<string, HoldView>; closing?: Record<string, ClosingView> }
/** Who has to act on a component now, as this reader may see it. `step` only for who sees every case. */
export interface HoldView {
  holderName: string | null;
  holding: boolean;    // the reader is the Holder
  byAssignee: boolean; // the Holder is the person who does the work
  answerBy: string | null;
  accepted: boolean;   // "I have it", by the present assignee
  ask: { day: string; reason: string; byName: string | null; answererName: string | null } | null;
  refused: string | null;
  step?: { text: string; day: string } | null;
}
/** What was filed or stopped in the present round. Only what applies is there. */
export interface ClosingView {
  filed?: { on: string; number: string; byName: string | null; mine: boolean; late: boolean };
  checkedByName?: string | null;
  due?: string | null;   // the day by which it has to be checked
  round?: number;        // only on what is over
  sentBack?: string;
  beforeChecks?: true;   // finished before the firm had deadlines
  stopped?: { reason: string | null; agreedByName: string | null; late: boolean };
  /** `reason` only for who sees every case. */
  stopAsked?: { reason: string | null; byName: string | null; answererName: string | null; myTurn: boolean };
}
/** What the windows to file, check and stop show. */
export interface ClosingFacts {
  secondName: string | null; // who checks a filing of the reader
  agreesName: string | null; // who agrees to a stop
  checkBy: string;
  filing: { id: string; number: string; filedOn: string; byName: string | null; mine: boolean; file: string } | null;
  stop: { id: string; reason: string; byName: string | null; mine: boolean } | null;
  /** Another component with the same number; 'OTHER' when the reader may not know which. */
  usedOn: { componentName: string; clientName: string } | 'OTHER' | null;
}
export interface OpenComponent { selectionId: string; componentName: string; clientName: string; state: ComponentState; holderName: string | null }
export type DeadlineState = 'PAST_ACTUAL' | 'PAST_PROPOSED' | 'DUE_SOON' | 'UNDATED' | 'NOT_DUE';
export type ComponentState = DeadlineState | 'FILED' | 'COMPLETED' | 'STOPPED';
export interface DeadlineLine {
  selectionId: string;
  caseId: string;
  componentName: string;
  policyName: string;
  caseNumber: string | null;
  companyName: string | null;
  clientName: string;
  inProcess: boolean;
  /** On what is over: Process had completed the case, and who did the work. */
  reopens?: boolean;
  doesName?: string | null;
  state: ComponentState;
  closing?: ClosingView | null;
  processStatus: ComponentProcessStatus;
  assignee: { id: string; name: string | null; silentSince: string | null } | null;
  deadline: DeadlineView | null;
  noRoomReason: string | null;
  holder: HoldView | null;
  received: number;
  total: number;
  closedDay: boolean;     // the office is closed on the Proposed Date
  yearConfirmed: boolean; // the holidays of the year of the Actual Date
  decided: boolean;
  decision: { kind: string; who: string | null; toName: string | null; text: string | null; number?: string | null; day: string | null; actualDate: string | null; proposedDate: string | null } | null;
}
export type DeadlineListName = 'decide' | 'soon' | 'undated' | 'closed';
export interface DeadlineList {
  day: string;
  counts: { decide: number; soon: number; undated: number; closed: number; late: number; open: number };
  total: number;
  decided: number;
  page: number;
  pageSize: number;
  complete: boolean;
  closed: { by: string | null; mine: boolean; at: string; lines: number } | null;
  mayClose: boolean;
  closers: string[];
  then: { at: string; name: string } | null;
  calendar: OfficeCalendar;
  lines: DeadlineLine[];
}
export interface NearestDeadline { componentName: string; state: ComponentState; actualDate: string | null; proposedDate: string | null; more: number }
export interface NewDates { actualDate: string; proposedDate: string | null; source: string; noRoomReason?: string }
export interface DeadlineHistoryLine {
  id: string;
  // Of a status line (kind STATUS_…): the names as they were that day.
  claimCycle?: number;
  fromStatus?: string | null;
  toStatus?: string | null;
  endedOn?: string;
  daysLate?: number | null;
  reversed?: true;
  recordedLater?: true;
  round?: number;
  number?: string;
  filedOn?: string;
  file?: string;
  filingId?: string;
  late?: boolean;
  at: string;
  kind: string;
  who: string | null;
  toName: string | null;
  fromName: string | null;
  actualDate?: string;
  proposedDate?: string | null;
  noRoomReason?: string | null;
  source?: string;
  reason?: string;
  before?: { actualDate: string; proposedDate: string | null };
  why?: string;
  text?: string;
  day?: string;
}
export interface PolicyCaseTypeSummary {
  id: string;
  name: string;
  key: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: string | null;
}
export interface DocCasePolicyAssignment {
  id: string;            // real id, or `legacy:<caseTypeId>` for a derived entry
  caseTypeId: string;
  proposalDate: string | null;
  actualDate: string | null;
  displayOrder: number;
  isPrimary: boolean;
  derived: boolean;
  caseType: PolicyCaseTypeSummary;
  components: SelectedPolicyComponent[];
}

export type DocActivityType = 'FOLLOW_UP' | 'CALL' | 'MEETING' | 'DOC_REQUESTED' | 'NOTE' | 'OTHER';
export type DocActivityState = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export interface DocActivity {
  id: string;
  tenantId: string;
  caseId: string;
  actorUserId: string | null;
  type: DocActivityType;
  state: DocActivityState;
  subject: string;
  metadata: Record<string, unknown>;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  // Present on the global GET /documentation/activities list (thin case + lead projection).
  case?: { id: string; caseNumber: string | null; leadId: string; lead?: { id: string; company: string | null; firstName: string | null; lastName: string | null } };
  actor?: { id: string; firstName: string | null; lastName: string | null } | null;
}

export interface DocCase {
  ownerEligible?: boolean | null;
  id: string;
  tenantId: string;
  leadId: string;
  caseNumber: string | null; // HPX-XXXX-XXXX public case identifier
  presetId: string | null;
  caseTypeId: string | null;
  presetVersion: number | null;
  assignedTo: string | null;
  assignedUser?: { id: string; firstName: string | null; lastName: string | null; emailHandle?: string | null } | null;
  status: DocCaseStatus;
  priority: number;
  totalDocs: number;
  receivedDocs: number;
  verifiedDocs: number;
  approvedDocs: number;
  rejectedDocs: number;
  mandatoryDocs: number;
  mandatoryApproved: number;
  completionPercent: number;
  isReady: boolean;
  dueDate: string | null;
  transferredAt: string | null;
  transferredBy: string | null;
  closedAt: string | null;
  closedReason: string | null;
  notes: string | null;
  handoffState: HandoffState;
  handoffAt: string | null;
  handoffBy: string | null;
  acceptedAt: string | null;
  acceptedBy: string | null;
  returnedAt: string | null;
  returnCount: number;
  returnReasonCode: HandoffReturnReason | null;
  returnReasonNote: string | null;
  handoverRemarks?: string | null;
  processReturnReasonCode?: ProcessReturnReason | null;
  processReturnReasonNote?: string | null;
  processReturnCount?: number;
  processHandoffAt?: string | null;
  processHandoffBy?: string | null;
  processHandoffByName?: string | null;
  /** Process case view only; null while the firm has deadlines switched off. */
  deadlines?: CaseDeadlines | null;
  componentDates?: Record<string, { actualDate: string; proposedDate: string | null }>;
  componentStatuses?: Record<string, StatusFields>;
  /** Process queue only: the open components of the case, and the most urgent one. */
  components?: { open: number; needDates: number; urgent: UrgentComponent } | null;
  /** Process queue only, while the firm has deadlines switched on. */
  nearest?: NearestDeadline | null;
  processHandoffState?: 'NONE' | 'PENDING_REVIEW' | 'ACCEPTED' | 'COMPLETED' | 'RETURNED' | null;
  processCompletedAt?: string | null;
  caseType?: { id: string; name: string } | null;
  managerReviewRequired: boolean;
  autoDropAt: string | null;
  portalEnabled: boolean;
  portalEnabledAt: string | null;
  portalActivatedAt: string | null;
  portalPhoneLast4: string | null;
  clientVisibleNotesCount: number;
  clientVisibleDocsCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lead: {
    id: string;
    firstName: string;
    lastName: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    status?: string;
  };
  preset: { id: string; name: string; category: DocPresetCategory; color: string | null; icon: string | null } | null;
  documents?: DocCaseDocument[];
  uploadedDocuments?: CaseDocument[];
  downloadableFileCount?: number;
  events?: DocCaseEvent[];
  caseNotes?: DocCaseNote[];
  docActivities?: DocActivity[];
  overrides?: DocManagerOverride[];
  policyAssignments?: DocCasePolicyAssignment[];
  _count?: { documents: number };
  latestMandateStatus?: 'PENDING_UPLOAD' | 'UPLOADED' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'SUPERSEDED' | null;
}

// ─── Unified document files (firm direct upload, Phase 1) ───────────────────
export type DocFileStatus = 'UPLOADING' | 'SCANNING' | 'RECEIVED' | 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'ARCHIVED' | 'MALWARE_DETECTED';
export type DocFileCategory = 'MANDATE' | 'REQUIREMENT' | 'GENERAL' | 'CUSTOM_GROUP_DOCUMENT' | 'CUSTOM_FIELD_DOCUMENT';
export type UploadedByParty = 'CLIENT' | 'FIRM' | 'SYSTEM';
export type DocSourceChannel = 'CLIENT_PORTAL' | 'WHATSAPP' | 'EMAIL' | 'PHYSICAL' | 'FIRM_UPLOAD' | 'OTHER';

export interface CaseDocument {
  id: string;
  category: DocFileCategory;
  name: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string | null;
  status: DocFileStatus;
  sourceChannel: DocSourceChannel;
  uploadedByParty: UploadedByParty;
  uploadedByUserId: string | null;
  clientVisible: boolean;
  internalNote: string | null;
  isActive: boolean;
  receivedAt: string;
  expiresAt: string | null;
  versionOfId: string | null;
  requirementId: string | null;
  verifiedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface DocDashboardKPIs {
  totalCases: number;
  activeCases: number;
  readyCases: number;
  transferredCases: number;
  pendingProcessReview: number;
  returnedToDocumentation: number;
  pendingVerification: number;
  overdueDocCount: number;
  rejectedDocs: number;
  todayActivity: number;
  overdueStages: number;
  atRiskStages: number;
}
