import { useEffect, useState, type ChangeEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_COLOR } from '../../brand/color';
import { InkChoice } from '../../brand/InkChoice';
import { FirmMark } from '../../brand/Seal';
import { Field, Problem } from '../../forms/Field';
import { showPhone } from '../../forms/phone';
import { useForm } from '../../forms/useForm';
import { ClientView } from './ClientView';
import { ask, changes, checked, useFirm, type FirmRecord } from './firm';
import { Page, SaveBar, Waiting } from './parts';

const typed = ({ name, color, casePrefix, contact }: FirmRecord) => ({
  name, color: color ?? DEFAULT_COLOR, casePrefix,
  contactPhone: contact.phone ? showPhone(contact.phone) : '', contactEmail: contact.email ?? '', contactAddress: contact.address ?? '',
});
const base64 = (file: File) => new Promise<string>((ok, no) => { const reader = new FileReader(); reader.onload = () => ok(String(reader.result).split(',')[1] ?? ''); reader.onerror = no; reader.readAsDataURL(file); });

function OtherLetters({ prefix }: { prefix: string }) {
  const store = useQueryClient();
  const { data } = useQuery({ queryKey: ['firm', 'letters', prefix], queryFn: () => ask<{ others: number }>('get', 'firm/case-prefix') });
  const [busy, setBusy] = useState(false);
  if (!data?.others) return null;
  const apply = async () => { setBusy(true); try { await ask('post', 'firm/case-prefix'); await store.invalidateQueries({ queryKey: ['firm', 'letters'] }); } finally { setBusy(false); } };
  return (
    <p className="settings-note">
      {data.others === 1 ? '1 file still starts' : `${data.others} files still start`} with other letters. <button type="button" className="plain-link" aria-busy={busy} onClick={() => void apply()}>Use {prefix} on {data.others === 1 ? 'it' : 'them'} too</button> The IDs your clients already have keep working.
    </p>
  );
}

function Editor({ firm, keep }: { firm: FirmRecord; keep: (firm: FirmRecord) => void }) {
  const [start, setStart] = useState(firm), form = useForm(typed(start)), { values, setValues } = form; // start: the record this form was filled from
  const [saved, setSaved] = useState<boolean | string>(false), [logoProblem, setLogoProblem] = useState('');
  const changed = changes(typed(start), values), waiting = Object.keys(changed).length > 0;
  useEffect(() => { if (waiting) setSaved(false); }, [waiting]);
  const fill = (record: FirmRecord) => { setStart(record); setValues(typed(record)); };
  if (firm !== start && !waiting) fill(firm); // a newer record, and nothing typed yet

  const save = form.run(async () => {
    const next = await ask<FirmRecord>('patch', 'firm', checked(changed));
    keep(next); fill(next);
    setSaved(changed.name !== undefined && next.pendingName ? 'The new name is not live yet. It waits for approval.' : true);
  });
  const logo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setLogoProblem('');
    try { keep(await ask('put', 'firm/logo', { image: await base64(file) })); } catch (error) { setLogoProblem((error as Error).message); }
  };
  const seen: FirmRecord = {
    ...firm, name: values.name.trim() || 'Your firm', color: values.color, casePrefix: values.casePrefix.trim().toUpperCase() || firm.casePrefix,
    contact: { phone: values.contactPhone.trim() || null, email: values.contactEmail.trim() || null, address: values.contactAddress.trim() || null },
    portal: { ...firm.portal, open: true },
  };

  return (
    <div className="settings-split">
      <form ref={form.form} className="settings-form" noValidate onSubmit={save}>
        <Problem>{form.problem}</Problem>
        <section>
          <Field label="Firm’s name" maxLength={100} hint="Your staff, clients and new invoices show it at once. Invoices you already sent keep their name." {...form.bind('name')} />
          {firm.pendingName && (
            <div className="settings-waits" role="status">
              <strong>“{firm.pendingName}” is waiting for approval</strong>
              <p>Names of banks, public offices and HPX Eigen itself are checked first, so that nobody can pretend to be them. Until HPX Eigen has approved it, everyone still sees {firm.name}.</p>
            </div>
          )}
          <div className="settings-logo">
            <FirmMark name={seen.name} color={values.color} logoUrl={firm.logoUrl} size={56} />
            <div>
              <h4>Logo</h4>
              <p>{logoProblem ? <span className="field-error" role="alert">{logoProblem}</span> : firm.logoUrl ? 'PNG or JPEG, up to 256 KB.' : 'PNG or JPEG, up to 256 KB. Without one, the seal drawn from your name stands here.'}</p>
              <p className="settings-buttons">
                <label className="btn btn-secondary">{firm.logoUrl ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg" onChange={(event) => void logo(event)} /></label>
                {firm.logoUrl && <button type="button" className="btn btn-ghost" onClick={() => void ask<FirmRecord>('delete', 'firm/logo').then(keep, (error: Error) => setLogoProblem(error.message))}>Remove</button>}
              </p>
            </div>
          </div>
          <InkChoice value={values.color} onChange={(color) => form.set('color', color)} />
        </section>
        <section>
          <h3>How clients reach you</h3>
          <p>At the end of the client page. Leave empty what you do not want to show.</p>
          <div className="settings-pair">
            <Field label="Phone" type="tel" maxLength={40} {...form.bind('contactPhone')} />
            <Field label="Email" type="email" maxLength={254} {...form.bind('contactEmail')} />
          </div>
          <Field label="Office address" maxLength={200} {...form.bind('contactAddress')} />
        </section>
        <section>
          <h3>Case IDs</h3>
          <Field className="settings-short" label="First letters" maxLength={6} autoCapitalize="characters" spellCheck={false} hint={`As in ${seen.casePrefix}-7K3M-92QD`} {...form.bind('casePrefix')} />
          <OtherLetters prefix={firm.casePrefix} />
        </section>
        <SaveBar busy={form.busy} waiting={waiting} saved={saved} undo={() => { fill(firm); form.clear(); }} />
      </form>
      <aside className="mini" aria-label="What your clients see"><p>What your clients see</p><ClientView firm={seen} /></aside>
    </div>
  );
}

export function FirmSettings() {
  const { firm, keep, isError, refetch } = useFirm();
  return (
    <Page title="Firm" lead="Who your clients and colleagues see. HPX Eigen stays the software around it.">
      {firm ? <Editor firm={firm} keep={keep} /> : <Waiting failed={isError} again={() => void refetch()} />}
    </Page>
  );
}
