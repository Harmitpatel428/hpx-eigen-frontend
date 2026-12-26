import { useEffect, useState } from 'react';
import { Field, Problem } from '../../forms/Field';
import { useForm } from '../../forms/useForm';
import { PortalLink } from '../../portal/PortalLink';
import { ClientView } from './ClientView';
import { ask, changes, checked, useFirm, type FirmRecord } from './firm';
import { Page, SaveBar, Switch, Waiting } from './parts';

const texts = ({ portal, portalUrl }: FirmRecord) => ({ welcome: portal.welcome ?? '', address: portalUrl?.startsWith('/p/') ? portalUrl.slice(3) : '' });
const choices = ({ portal: { welcome: _, ...rest } }: FirmRecord) => rest;

function Editor({ firm, keep }: { firm: FirmRecord; keep: (firm: FirmRecord) => Promise<void> }) {
  const [start, setStart] = useState(firm), form = useForm(texts(start)), { values, setValues } = form; // start: the record this form was filled from
  const [chosen, setChosen] = useState(() => choices(start));
  const [screen, setScreen] = useState<'file' | 'first'>('file'), [saved, setSaved] = useState(false);
  const changed = { ...changes(texts(start), values), ...changes(choices(start), chosen) }, waiting = Object.keys(changed).length > 0;
  useEffect(() => { if (waiting) setSaved(false); }, [waiting]);
  const fill = (record: FirmRecord) => { setStart(record); setValues(texts(record)); setChosen(choices(record)); };
  if (firm !== start && !waiting) fill(firm); // a newer record, and nothing changed here yet
  const choose = (change: Partial<typeof chosen>) => setChosen((all) => ({ ...all, ...change }));

  const save = form.run(async () => {
    const next = await ask<FirmRecord>('patch', 'firm', checked(changed));
    await keep(next); fill(next); setSaved(true);
  });

  return (
    <div className="settings-split">
      <form ref={form.form} className="settings-form" noValidate onSubmit={save}>
        <Problem>{form.problem}</Problem>
        <section>
          {firm.portalUrl ? <PortalLink url={firm.portalUrl} /> : <p className="settings-note">Your client page gets its address once the firm’s name is approved.</p>}
          {values.address !== '' || !firm.portalUrl?.includes('.') ? <Field label="Address" className="settings-address" maxLength={40} autoCapitalize="none" spellCheck={false} hint="Links you already sent keep working after a change." {...form.bind('address')} /> : null}
        </section>
        <section className="switches">
          <Switch label="Client page is open" on={chosen.open} change={(open) => choose({ open })}>Closed, it shows your contact details and no files.</Switch>
          <Switch label="Documents" on={chosen.showDocuments} change={(showDocuments) => choose({ showDocuments })}>The ones your team marked for the client: received, accepted or still to send.</Switch>
          <Switch label="Messages" on={chosen.showUpdates} change={(showUpdates) => choose({ showUpdates })}>The notes your team marked for the client.</Switch>
          <Switch label="Expected date" on={chosen.showExpected} change={(showExpected) => choose({ showExpected })}>The date your team entered for the file. Late files say so.</Switch>
        </section>
        <section>
          <Field label="Welcome line" maxLength={160} hint="On the first page, under your name. Optional." {...form.bind('welcome')} onFocus={() => setScreen('first')} />
          <fieldset className="settings-radio">
            <legend>Language</legend>
            {([['en', 'English'], ['hi', 'हिन्दी']] as const).map(([code, name]) => (
              <label key={code} lang={code}><input type="radio" name="language" checked={chosen.language === code} onChange={() => choose({ language: code })} />{name}</label>
            ))}
            <p>What a client sees first. Everyone can switch on the page.</p>
          </fieldset>
        </section>
        <SaveBar busy={form.busy} waiting={waiting} saved={saved} undo={() => { fill(firm); form.clear(); }} />
      </form>
      <aside className="mini" aria-label="What your clients see">
        <div className="mini-choice" role="group" aria-label="Page to look at">
          {([['file', 'A client’s file'], ['first', 'First page']] as const).map(([key, name]) => <button key={key} type="button" aria-pressed={screen === key} onClick={() => setScreen(key)}>{name}</button>)}
        </div>
        <ClientView whole screen={screen} firm={{ ...firm, portal: { ...chosen, welcome: values.welcome.trim() || null } }} />
      </aside>
    </div>
  );
}

export function ClientPortalSettings() {
  const { firm, keep, isError, refetch } = useFirm();
  return (
    <Page title="Client Portal" lead="The page where your clients follow their files. They open it with their Case ID and full mobile number.">
      {firm ? <Editor firm={firm} keep={keep} /> : <Waiting failed={isError} again={() => void refetch()} />}
    </Page>
  );
}
