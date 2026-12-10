export function HowItWorksPanel() {
  return (
    <section aria-labelledby="how-it-works-heading">
      <div className="section-header">
        <div>
          <h2 id="how-it-works-heading">About &amp; How The Lost &amp; Found Detective Works</h2>
          <p className="muted">
            Transparent multi-agent recovery workflow built with human oversight and strict privacy.
          </p>
        </div>
      </div>

      <div className="grid-cards">
        <article className="card">
          <h3 className="card-title">1. Reporting Lost Items</h3>
          <p style={{ margin: 0 }}>
            Students submit item name, category, color, brand, description, campus zone last seen,
            approximate time, contact preference, and an optional photo. Private contact info is
            never displayed publicly.
          </p>
        </article>

        <article className="card">
          <h3 className="card-title">2. Reporting Found Items</h3>
          <p style={{ margin: 0 }}>
            Finders upload a photo and location found plus an optional hidden verification clue
            (such as a sticker, scratch, or inside item) kept secret on the server to test future
            claimants.
          </p>
        </article>

        <article className="card">
          <h3 className="card-title">3. Attribute-Based AI Matching</h3>
          <p style={{ margin: 0 }}>
            When configured, Google Gemini analyzes uploaded images for visible traits. The Match
            Detective Agent scores candidate pairs across visual attributes (30%), description
            (25%), category (15%), color &amp; brand (10%), location proximity (10%), and date/time
            proximity (10%).
          </p>
        </article>

        <article className="card">
          <h3 className="card-title">4. Private Ownership Verification</h3>
          <p style={{ margin: 0 }}>
            AI matching never proves ownership automatically. Claimants answer private verification
            questions evaluated by the Ownership Verification Agent, which flags uncertain or
            suspicious claims for human review.
          </p>
        </article>

        <article className="card">
          <h3 className="card-title">5. Admin Approval &amp; Safe Recovery</h3>
          <p style={{ margin: 0 }}>
            An authorized campus administrator reviews the claim, approves or rejects handover, and
            issues a one-time handoff code (<code>NIAT-XXXX</code>) for secure pickup at the campus
            desk.
          </p>
        </article>
      </div>
    </section>
  );
}
