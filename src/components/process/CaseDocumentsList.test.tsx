import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../auth/storage/tokenStorage', () => ({ tokenStorage: { get: () => ({ accessToken: 't' }) } }));
vi.mock('../../services/http', () => ({ API_BASE_URL: '' }));
vi.mock('../notifications/notify', () => ({ toast: { error: vi.fn() } }));

import userEvent from '@testing-library/user-event';
import { toast } from '../notifications/notify';
import { CaseDocumentsList } from './CaseDocumentsList';
import { caseDocumentRows } from '../../utils/caseDocuments';
import type { CaseDocument, DocCaseDocument } from '../../types';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(toast.error).mockClear(); });

const req = (id: string, name: string, extra: object = {}) =>
  ({ id, name, status: 'REQUESTED', isMandatory: true, receivedAt: null, storageRefs: [], ...extra }) as unknown as DocCaseDocument;
const file = (id: string, requirementId: string | null, createdAt: string, extra: object = {}) =>
  ({ id, requirementId, createdAt, name: `file-${id}`, originalFilename: `${id}.pdf`, status: 'RECEIVED', ...extra }) as unknown as CaseDocument;
const show = (docs: DocCaseDocument[], files: CaseDocument[] = []) =>
  render(<CaseDocumentsList caseId="c1" rows={caseDocumentRows(docs, files)} pendingCount={0} fileCount={files.length} />);
/** Row text without its buttons. */
const text = () => screen.getAllByRole('listitem').map(li => {
  const row = li.cloneNode(true) as HTMLElement;
  row.querySelectorAll('button').forEach(b => b.remove());
  return row.textContent;
});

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
    expect(screen.getByText('General documents')).toBeTruthy();
  });

  it('only loose files: listed, not empty', () => {
    show([], [file('loose', null, '2026-12-05T06:00:00Z')]);
    expect(text()).toHaveLength(1);
    expect(screen.queryByText('No documents yet')).toBeNull();
  });

  it('empty state only with no requirements and no files', () => {
    show([]);
    expect(screen.getByText('No documents yet')).toBeTruthy();
  });

  it('only a row with a stored file can be viewed or downloaded; nothing can be changed', () => {
    show([req('d1', 'PAN'), req('d2', 'GST')], [file('a', 'd1', '2026-12-03T06:00:00Z'), file('loose', null, '2026-12-05T06:00:00Z')]);
    expect(screen.getAllByRole('button').map(b => b.getAttribute('aria-label')))
      .toEqual([null, 'View PAN', 'Download PAN', 'View file-loose', 'Download file-loose']);
  });

  it('View opens the newest file in the viewer tab, through the Process route', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    show([req('d1', 'PAN')], [file('new', 'd1', '2026-12-19T06:00:00Z'), file('old', 'd1', '2026-12-03T06:00:00Z')]);
    fireEvent.click(screen.getByRole('button', { name: 'View PAN' }));
    expect(open).toHaveBeenCalledWith('/documents/process-file/new/preview', '_blank', 'noopener');
  });

  it('a double click on View opens one tab', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-19T06:00:00Z')]);
    await userEvent.dblClick(screen.getByRole('button', { name: 'View PAN' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a long list ends up complete', () => {
    show(Array.from({ length: 400 }, (_, i) => req(`d${i}`, `Doc ${i}`)));
    expect(screen.getAllByRole('listitem')).toHaveLength(400);
  });

  describe('Download', () => {
    const respond = (status: number) => vi.fn(async () => new Response(status === 200 ? 'bytes' : '{}', {
      status, headers: { 'Content-Disposition': "attachment; filename=\"_.docx\"; filename*=UTF-8''%E0%A4%86%E0%A4%B0.docx" },
    }));
    const download = () => fireEvent.click(screen.getByRole('button', { name: 'Download PAN' }));

    it('saves the bytes under the original name, and shows progress meanwhile', async () => {
      const saved: { name: string; blob: Blob }[] = [];
      let blob: Blob;
      Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { blob = b; return 'blob:x'; }), revokeObjectURL: vi.fn() });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob }); });
      const fetchMock = respond(200);
      vi.stubGlobal('fetch', fetchMock);
      show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z')]);
      download();
      expect((screen.getByRole('button', { name: 'Download PAN' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('Downloading…')).toBeTruthy();
      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0].name).toBe('आर.docx');
      expect(saved[0].blob.size).toBe(5);
      expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('/api/v1/process/files/a/content');
      await waitFor(() => expect((screen.getByRole('button', { name: 'Download PAN' }) as HTMLButtonElement).disabled).toBe(false));
      expect(toast.error).not.toHaveBeenCalled();
    });

    it.each([
      [403, 'You do not have permission to view this document.'],
      [404, 'This file is missing or no longer available.'],
      [503, 'Document storage is temporarily unavailable. Please try again shortly.'],
      [500, 'The document could not be loaded. Please try again.'],
    ])('a %i says why, and the button works again', async (status, message) => {
      vi.stubGlobal('fetch', respond(status));
      show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z')]);
      download();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
      await waitFor(() => expect((screen.getByRole('button', { name: 'Download PAN' }) as HTMLButtonElement).disabled).toBe(false));
    });

    it('a web page answered instead of the file is an error, never saved', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })));
      show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z')]);
      download();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The document could not be loaded. Please try again.'));
      expect(click).not.toHaveBeenCalled();
    });

    it('offline: asks to try again', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      show([req('d1', 'PAN')], [file('a', 'd1', '2026-12-03T06:00:00Z')]);
      download();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The document could not be loaded. Please try again.'));
    });
  });
});
