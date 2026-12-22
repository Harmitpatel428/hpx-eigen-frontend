import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { CaseDocumentsList } from './CaseDocumentsList';
import { caseDocumentRows } from '../../utils/caseDocuments';
import type { CaseDocument, DocCaseDocument } from '../../types';

afterEach(cleanup);

const req = (id: string, name: string, extra: object = {}) =>
  ({ id, name, status: 'REQUESTED', isMandatory: true, receivedAt: null, storageRefs: [], ...extra }) as unknown as DocCaseDocument;
const file = (id: string, requirementId: string | null, createdAt: string, extra: object = {}) =>
  ({ id, requirementId, createdAt, name: `file-${id}`, originalFilename: `${id}.pdf`, status: 'RECEIVED', ...extra }) as unknown as CaseDocument;
const show = (docs: DocCaseDocument[], files: CaseDocument[] = []) =>
  render(<CaseDocumentsList rows={caseDocumentRows(docs, files)} />);
const text = () => screen.getAllByRole('listitem').map(li => li.textContent);

describe('CaseDocumentsList', () => {
  it('every requirement is listed with its status, even with no files at all', () => {
    show([req('d1', 'GST Certificate', { status: 'APPROVED' }), req('d2', 'PAN')]);
    expect(text()).toEqual(['GST CertificateApprovedNot uploaded', 'PANRequestedNot uploaded']);
  });

  it('upload date is the newest linked file, whatever order they arrive in', () => {
    show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z'), file('b', 'd1', '2026-12-19T06:00:00Z'), file('c', 'd1', '2026-12-08T06:00:00Z')]);
    expect(text()).toEqual(['PANRequestedUploaded 19/12/2026']);
  });

  it('no linked file means "Not uploaded", even with a received date or an old storage reference', () => {
    show([req('d1', 'PAN', { status: 'RECEIVED', receivedAt: '2026-12-01T00:00:00Z', storageRefs: [{ id: 's', createdAt: '2026-12-01T00:00:00Z' }] })]);
    expect(text()[0]).toContain('Not uploaded');
    expect(text()[0]).not.toContain('/12/2026');
  });

  it('a requirement shared by several components is listed once', () => {
    show([req('d1', 'PAN', { componentSources: [{ policyComponentId: 's1' }, { policyComponentId: 's2' }] })]);
    expect(text()).toHaveLength(1);
  });

  it('files tied to no listed requirement come after the requirements', () => {
    show([req('d1', 'PAN')], [file('loose', null, '2026-12-05T06:00:00Z'), file('orphan', 'deleted-req', '2026-12-06T06:00:00Z')]);
    expect(text()).toEqual(['PANRequestedNot uploaded', 'file-looseReceivedUploaded 05/12/2026', 'file-orphanReceivedUploaded 06/12/2026']);
    expect(screen.getByText('Other files')).toBeTruthy();
  });

  it('only loose files: listed, not empty', () => {
    show([], [file('loose', null, '2026-12-05T06:00:00Z')]);
    expect(text()).toHaveLength(1);
    expect(screen.queryByText('No documents')).toBeNull();
  });

  it('empty state only with no requirements and no files', () => {
    show([]);
    expect(screen.getByText('No documents')).toBeTruthy();
  });

  it('is read-only: no links or buttons', () => {
    show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z')]);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
