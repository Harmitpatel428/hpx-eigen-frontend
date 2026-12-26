import { HpxPage } from './HpxPage';

/** In place of a page that broke. What went wrong is for the report, not for the reader. */
export const BrokenPage = () => (
  <HpxPage title="Something went wrong" lead="This page stopped working. What you saved is kept. Text you had not saved may be gone.">
    <div className="account-actions">
      <button type="button" className="action" onClick={() => location.reload()}>Reload the page</button>
      <a className="action action-quiet" href="/">Go to the start</a>
    </div>
  </HpxPage>
);
