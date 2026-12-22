/** The wording customers agree to. The same words are stored with their record; keep it in step with app/b/actions.ts. */
export function Consent({ business }: { business: string }) {
  return <><label className="check"><input type="checkbox" name="consent" /><span>I agree to receive appointment and marketing texts and emails from {business}, including automated ones. Consent isn&rsquo;t a condition of purchase.</span></label><p className="small soft">Message and data rates may apply. Reply STOP at any time.</p>
    <div aria-hidden="true" style={{ position: "absolute", left: -9999 }}><label>Company<input name="company" tabIndex={-1} autoComplete="off" /></label></div></>;
}
