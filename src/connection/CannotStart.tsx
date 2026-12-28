import { useAuth } from '../auth/context/AuthContext';
import { HpxMark } from '../components/brand/HpxLogo';

/** Someone who is signed in opened the CRM and nothing answered. The logo stands where it always does. */
export function CannotStart() {
  const { restore } = useAuth();
  return (
    <div className="cannot-start">
      <div className="cannot-start-brand"><HpxMark size={22} />HPX EIGEN CRM</div>
      <main className="not-loaded" role="alert">
        <h1>Couldn’t connect</h1>
        <p>You are still signed in. Please refresh, or check your connection.</p>
        <button type="button" className="btn btn-primary" onClick={restore}>Try again</button>
      </main>
    </div>
  );
}
