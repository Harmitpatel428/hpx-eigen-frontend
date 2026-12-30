/**
 * What somebody did, so that name + words + subject read as one sentence. The subject stands at the … or at the end.
 * Put a … wherever the sentence is not whole without its subject.
 */
const DID: Record<string, string> = {
  // people
  USER_LOGIN: 'signed in', USER_LOGOUT: 'signed out', ALL_SESSIONS_INVALIDATED: 'signed out of every device', TOKEN_REFRESH_FAILED: 'had to sign in again',
  SIGN_IN_CODE_SENT: 'asked for a sign-in code', SIGN_IN_CODE_REFUSED: 'typed a wrong sign-in code', EMAIL_VERIFIED: 'confirmed the email address', USER_DETAILS_COMPLETED: 'filled in the missing details', PROFILE_UPDATED: 'changed the profile',
  PASSWORD_CHANGED: 'changed the password', PASSWORD_RESET_COMPLETED: 'set a new password by email', ADMIN_PASSWORD_RESET: 'set a new password for …',
  INVITATION_CREATED: 'invited …', INVITATION_ACCEPTED: 'joined the firm', INVITATION_REVOKED: 'withdrew the invitation of …', USER_SUSPENDED: 'blocked …', USER_TERMINATED: 'removed …',
  UserRoleAssigned: 'gave … a role', UserRoleUnassigned: 'took a role from …', role_assigned: 'gave … a role',
  RoleCreated: 'created the role', RoleCloned: 'copied a role as', RoleUpdated: 'changed the role', RoleDeleted: 'deleted the role', role_created: 'created the role',
  permissions_initialized: 'prepared the permissions', department_created: 'added the department', team_created: 'added the team',
  // clients
  LEAD_CREATED: 'added the client', LEAD_UPDATED: 'changed the client', LEAD_STAGE_CHANGED: 'moved … to another stage', LEAD_CONVERTED: 'converted the client', LEAD_WAITING_HIGHER_AUTHORITY_SET: 'changed “waiting for higher authority” for …',
  LEAD_DELETED: 'moved … to the Recycle Bin', LEAD_RESTORED: 'brought … back from the Recycle Bin', LEAD_PERMANENTLY_DELETED: 'deleted … for good',
  LEADS_BULK_ASSIGNED: 'gave new owners to …', LEADS_BULK_DELETED: 'moved … to the Recycle Bin', LEADS_BULK_RESTORED: 'brought … back from the Recycle Bin', LEADS_BULK_PERMANENTLY_DELETED: 'deleted … for good',
  OPPORTUNITY_CREATED: 'opened a deal for …', OPPORTUNITY_UPDATED: 'changed the deal of …', OPPORTUNITY_STAGE_ADVANCED: 'moved the deal of … forward', OPPORTUNITY_DELETED: 'deleted the deal of …',
  ACTIVITY_CREATED: 'added an activity', ACTIVITY_UPDATED: 'changed an activity', ACTIVITY_COMPLETED: 'finished an activity', ACTIVITY_DELETED: 'deleted an activity',
  // component statuses
  COMPONENT_STATUS_LIST_CREATED: 'added a list of statuses', COMPONENT_STATUS_LIST_UPDATED: 'changed a list of statuses', COMPONENT_STATUS_CREATED: 'added a component status', COMPONENT_STATUS_UPDATED: 'changed a component status',
  COMPONENT_STATUS_ARCHIVED: 'archived a component status', COMPONENT_STATUS_ORDER_CHANGED: 'changed the order of the component statuses', CASE_TYPE_COMPONENT_STATUS_LIST_CHANGED: 'chose another list of statuses for a component',
  PROCESS_COMPONENT_STATUS_SELECTED: 'changed the status of a part of …', PROCESS_COMPONENT_CYCLE_REVERSED: 'reversed the start of a claim cycle of a part of …',
  // files
  HANDOFF_CREATED: 'sent … to Documentation', HANDOFF_RESENT: 'sent … to Documentation again', HANDOFF_ACCEPTED: 'accepted … into Documentation', HANDOFF_REJECTED: 'sent … back to Sales',
  DOC_CASE_CREATED: 'opened the file of …', CASE_ID_GENERATED: 'gave a Case ID to …', CASE_RETURNED: 'sent … a step back', CASE_REOPENED: 'reopened the file of …', CASE_CLOSED_NO_DOCS: 'closed the file of … for missing documents',
  DOC_CASE_POLICY_ASSIGNMENT_UPDATED: 'changed the policies of …', COMPONENT_DOCUMENT_MATERIALIZED: 'added the policy documents for …', DOC_MANAGER_OVERRIDE: 'marked … as ready without all documents', MANAGER_REVIEW_COMPLETED: 'reviewed the file of …',
  DOCUMENT_UPLOADED: 'uploaded a document for …', DOCUMENT_REPLACED: 'replaced a document of …', DOCUMENT_REMOVED: 'removed a document of …', DOCUMENT_STATUS_CHANGED: 'checked a document of …', DOC_DOCUMENT_STATUS_CHANGED: 'checked a document of …',
  DOCUMENT_CONTENT_GRANTED: 'opened a document of …', DOCUMENT_CONTENT_VIEWED: 'opened a document of …', DOCUMENT_CONTENT_DENIED_PERMISSION: 'was refused a document of …', DOCUMENT_CONTENT_DENIED_SCOPE: 'was refused a document of …',
  DOCUMENT_CONTENT_STORAGE_MISSING: 'could not open a document of …', DOCUMENT_CONTENT_STORAGE_UNAVAILABLE: 'could not open a document of …', DOCUMENT_CONTENT_RANGE_UNSATISFIABLE: 'could not open a document of …',
  DOCUMENTS_DOWNLOAD_ALL_STARTED: 'started to download all documents of …', DOCUMENTS_DOWNLOAD_ALL_COMPLETED: 'downloaded all documents of …', DOCUMENTS_DOWNLOAD_ALL_FAILED: 'could not download all documents of …',
  DOC_CASE_PROCESS_REVIEW_REQUESTED: 'sent … to Process', PROCESS_HANDOFF_ACCEPTED: 'accepted … into Process', PROCESS_HANDOFF_RETURNED: 'sent … back to Documentation', PROCESS_CASE_ASSIGNED: 'chose who works on …', PROCESS_CASE_COMPLETED: 'finished the file',
  PROCESS_COMPONENT_ASSIGNED: 'chose who works on a part of …', PROCESS_COMPONENTS_BULK_ASSIGNED: 'chose who works on parts of …', PROCESS_COMPONENT_STATUS_CHANGED: 'moved a part of … forward', COMPONENT_DEADLINE_SET: 'set the dates of a part of …', COMPONENT_DEADLINE_CHANGED: 'changed the dates of a part of …',
  COMPONENT_FILING_ENTERED: 'entered the filing of a part of …', COMPONENT_FILING_CHECKED: 'checked the filing of a part of …', COMPONENT_FILING_SENT_BACK: 'sent back the filing of a part of …',
  COMPONENT_STOP_ASKED: 'asked to stop a part of …', COMPONENT_STOP_AGREED: 'agreed to stop a part of …', COMPONENT_STOP_REFUSED: 'did not agree to stop a part of …',
  COMPONENT_NEW_ROUND: 'started a new round of a part of …', PROCESS_CASE_REOPENED: 'opened the file of … again in Process', PROCESS_REQUIREMENT_ANNOTATED: 'noted something on a document of …',
  MANDATE_SENT: 'sent a mandate to …', MANDATE_LINK_REGENERATED: 'sent … a new mandate link', MANDATE_UPLOADED: 'uploaded the signed mandate of …', MANDATE_FIRM_UPLOADED: 'uploaded the signed mandate of …', MANDATE_VERIFIED: 'accepted the mandate of …',
  MANDATE_VERIFIED_RETAINED: 'kept the accepted mandate of …', MANDATE_REJECTED: 'refused the mandate of …', MANDATE_SUPERSEDED: 'replaced the mandate of …', MANDATE_EXPIRED_BATCH: 'closed mandate links that ran out',
  MANDATE_UPLOAD_REJECTED_INFECTED: 'sent an unsafe file for …', MANDATE_FIRM_UPLOAD_REJECTED_INFECTED: 'sent an unsafe file for …',
  PORTAL_ACTIVATED: 'opened the client page for …', PORTAL_AUTO_ACTIVATED: 'opened the client page for …', PORTAL_DEACTIVATED: 'closed the client page for …', PORTAL_PREVIEW_VIEWED: 'looked at the client page of …', PORTAL_SESSION_REVOKED: 'signed … out of the client page',
  PORTAL_CONTACT_CHANGE_REQUESTED: 'asked to change the contact details of …', PORTAL_CONTACT_CHANGE_APPROVED: 'approved the new contact details of …',
  CASE_FIELD_VALUES_UPDATED: 'filled in fields of …', CASE_TYPE_ASSIGNED: 'chose the case type of …', CASE_TYPE_CLEARED: 'removed the case type of …',
  CASE_TIMELINE_CREATED: 'planned the stages of …', CASE_TIMELINE_RECALCULATED: 'planned the stages of … again', CASE_TIMELINE_TARGET_SET: 'set a target date for …', CASE_TIMELINE_TARGET_CLEARED: 'removed the target date of …', CASE_TIMELINE_EXCEPTION_APPROVED: 'approved a delay for …',
  CASE_STAGE_STARTED: 'started a stage of …', CASE_STAGE_COMPLETED: 'finished a stage of …', CASE_STAGE_SKIPPED: 'skipped a stage of …', CASE_STAGE_REOPENED: 'reopened a stage of …', CASE_STAGE_PAUSED: 'paused a stage of …', CASE_STAGE_RESUMED: 'went on with a stage of …', CASE_STAGE_BLOCKED: 'marked a stage of … as blocked', CASE_STAGE_UNBLOCKED: 'cleared a blocked stage of …', CASE_STAGE_DURATION_OVERRIDDEN: 'changed how long a stage of … takes',
  // money
  INVOICE_CREATED: 'wrote the invoice', INVOICE_UPDATED: 'changed the invoice', INVOICE_DELETED: 'deleted the invoice', PAYMENT_CREATED: 'recorded a payment for …', PAYMENT_UPDATED: 'changed a payment for …', PAYMENT_DELETED: 'deleted a payment for …',
  // firm
  FIRM_OPENED: 'opened the firm', FIRM_RENAMED: 'renamed the firm to', FIRM_RENAME_HELD: 'asked to rename the firm to', FIRM_UPDATED: 'changed the firm’s details', FIRM_LOGO_CHANGED: 'changed the logo', FIRM_LOGO_REMOVED: 'removed the logo',
  FIRM_EXPORTED: 'downloaded all', CASE_PREFIX_APPLIED: 'put the new letters on older Case IDs', TENANT_SETTINGS_UPDATED: 'changed the settings', TENANT_ENGINE_FLAG_UPDATED: 'switched case planning on or off',
  DEADLINES_SWITCHED_ON: 'switched deadlines on',
  DEADLINE_PEOPLE_CHANGED: 'changed who stands behind the deadlines', DEADLINE_SAFETY_DAYS_CHANGED: 'changed the safety days', DEADLINE_YEAR_CONFIRMED: 'confirmed the holidays of a year', LEAVE_ADDED: 'added a leave', LEAVE_ENDED: 'ended a leave', DEADLINE_LIST_CLOSED: 'closed the deadline list of the day',
  CASE_CALENDAR_UPDATED: 'changed the working days', CASE_CALENDAR_HOLIDAY_ADDED: 'added a holiday', CASE_CALENDAR_HOLIDAY_REMOVED: 'removed a holiday',
  DOC_PRESET_CREATED: 'added the document list', DOC_PRESET_UPDATED: 'changed the document list', DOC_PRESET_DELETED: 'deleted the document list',
  CASE_TYPE_CREATED: 'added the case type', CASE_TYPE_UPDATED: 'changed the case type', CASE_TYPE_PUBLISHED: 'published the case type', CASE_TYPE_ARCHIVED: 'archived the case type',
  CASE_FIELD_CREATED: 'added the field', CASE_FIELD_UPDATED: 'changed the field', CASE_FIELD_ACTIVATED: 'switched on the field', CASE_FIELD_SET_READ_ONLY: 'locked the field', CASE_FIELD_ARCHIVED: 'archived the field', CASE_FIELD_DELETED: 'deleted the field',
  CASE_FIELD_OPTION_CREATED: 'added a choice to a field', CASE_FIELD_OPTION_UPDATED: 'changed a choice of a field', CASE_FIELD_OPTION_ARCHIVED: 'archived a choice of a field',
  CASE_FIELD_RULE_CREATED: 'added a rule to a field', CASE_FIELD_RULE_UPDATED: 'changed a rule of a field', CASE_FIELD_RULE_ARCHIVED: 'archived a rule of a field',
  CASE_TYPE_PLACEMENT_ADDED: 'put a field into a case type', CASE_TYPE_PLACEMENT_UPDATED: 'moved a field in a case type', CASE_TYPE_PLACEMENT_REMOVED: 'took a field out of a case type',
  CASE_TYPE_COMPONENT_CREATED: 'added a part to a case type', CASE_TYPE_COMPONENT_UPDATED: 'changed a part of a case type',
  CASE_TYPE_COMPONENT_DOCUMENT_CREATED: 'added a document to a case type', CASE_TYPE_COMPONENT_DOCUMENT_UPDATED: 'changed a document of a case type', CASE_TYPE_COMPONENT_DOCUMENT_DELETED: 'removed a document from a case type',
  CASE_STAGE_TEMPLATE_CREATED: 'added a stage to a case type', CASE_STAGE_TEMPLATE_UPDATED: 'changed a stage of a case type', CASE_STAGE_TEMPLATE_REORDERED: 'reordered the stages of a case type', CASE_STAGE_TEMPLATE_ARCHIVED: 'archived a stage of a case type',
};

/** The client, not a colleague, sends these from the upload page. */
const BY_CLIENT = ['MANDATE_UPLOADED', 'MANDATE_UPLOAD_REJECTED_INFECTED'];

/** [who, words, subject, words after it]. An event without a sentence of its own: SOMETHING_NEW becomes "something new". */
export function sentence({ who, eventType, about }: { who: string | null; eventType: string; about: string | null }): [string, string, string, string] {
  const did = Object.hasOwn(DID, eventType) ? DID[eventType]! : eventType.toLowerCase().replaceAll('_', ' '), [before, after] = did.split('…');
  return [who ?? (BY_CLIENT.includes(eventType) ? 'The client' : 'The system'), before!.trim(), about ?? (after === undefined ? '' : 'a deleted record'), after?.trim() ?? ''];
}
