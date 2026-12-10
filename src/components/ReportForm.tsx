import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, ScanSearch, Send } from 'lucide-react';
import type {
  CampusZone,
  ContactPreference,
  ItemCategory,
  ReportKind
} from '../../shared/types.js';
import { createReport } from '../api.js';

interface ReportFormProps {
  zones: CampusZone[];
  categories: Array<{ value: ItemCategory; label: string }>;
  geminiConfigured: boolean;
  onCreated: (message: string, newMatchesCount: number) => Promise<void>;
}

function defaultLocalDateTime(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function ReportForm({
  zones,
  categories,
  geminiConfigured,
  onCreated
}: ReportFormProps) {
  const [kind, setKind] = useState<ReportKind>('lost');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory>(categories[0]?.value ?? 'id_cards');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [locationZone, setLocationZone] = useState(zones[0]?.id ?? 'main-auditorium');
  const [locationDetail, setLocationDetail] = useState('');
  const [occurredAt, setOccurredAt] = useState(defaultLocalDateTime);
  const [contactPreference, setContactPreference] = useState<ContactPreference>('in_app');
  const [secretDetails, setSecretDetails] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    if (!file) {
      setImageFile(null);
      setPreviewUrl(null);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Image must be 4 MB or smaller.');
      setImageFile(null);
      setPreviewUrl(null);
      return;
    }
    setError(null);
    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('kind', kind);
      formData.append('title', title);
      formData.append('category', category);
      formData.append('description', description);
      formData.append('color', color);
      formData.append('brand', brand);
      formData.append('locationZone', locationZone);
      formData.append('locationDetail', locationDetail);
      formData.append('occurredAt', new Date(occurredAt).toISOString());
      formData.append('contactPreference', contactPreference);
      formData.append('secretDetails', secretDetails);
      if (imageFile) {
        formData.append('image', imageFile);
      }

      const result = await createReport(formData);
      setTitle('');
      setDescription('');
      setColor('');
      setBrand('');
      setLocationDetail('');
      setSecretDetails('');
      setImageFile(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }

      const aiNote =
        result.report.aiAnalysis.status === 'analyzed'
          ? ' Gemini Vision extracted visual attributes.'
          : result.report.aiAnalysis.status === 'failed'
            ? ' Gemini image analysis failed; manual report was saved.'
            : ' AI image analysis unavailable; manual details saved.';

      const matchSummary =
        result.newMatches.length > 0
          ? ` Match Detective found ${result.newMatches.length} potential match(es)!`
          : ' Match Detective will notify you if a matching report appears.';

      await onCreated(
        `Report "${result.report.title}" submitted.${aiNote}${matchSummary}`,
        result.newMatches.length
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="report-form-heading">
      <div className="section-header">
        <div>
          <h2 id="report-form-heading">Report a Lost or Found Item</h2>
          <p className="muted">
            {geminiConfigured
              ? 'Upload an item photo for Google Gemini attribute extraction and multi-agent matching.'
              : 'Gemini API key is not configured on the server — manual reporting is active and AI image analysis will be marked unavailable.'}
          </p>
        </div>
      </div>

      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <fieldset className="radio-group">
          <legend>Report Type</legend>
          <label className="radio-option">
            <input
              type="radio"
              name="report-kind"
              value="lost"
              checked={kind === 'lost'}
              onChange={() => setKind('lost')}
            />
            Report Lost Item
          </label>
          <label className="radio-option">
            <input
              type="radio"
              name="report-kind"
              value="found"
              checked={kind === 'found'}
              onChange={() => setKind('found')}
            />
            Report Found Item
          </label>
        </fieldset>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-title">Item Name *</label>
            <input
              id="item-title"
              type="text"
              required
              minLength={3}
              maxLength={120}
              placeholder="e.g., Dell Latitude Laptop Charger or Blue Wallet"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="item-category">Category *</label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ItemCategory)}
            >
              {categories.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-color">Primary Color(s) *</label>
            <input
              id="item-color"
              type="text"
              required
              minLength={2}
              maxLength={60}
              placeholder="e.g., Matte Black, Navy Blue"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="item-brand">Brand / Model (if known)</label>
            <input
              id="item-brand"
              type="text"
              maxLength={60}
              placeholder="e.g., Apple, Samsung, Wildcraft"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="item-description">Description *</label>
          <textarea
            id="item-description"
            rows={3}
            required
            minLength={10}
            maxLength={1500}
            placeholder="Describe visible traits, size, case, or context without revealing secret verification marks..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-zone">
              {kind === 'lost' ? 'Location Last Seen *' : 'Location Found *'}
            </label>
            <select
              id="item-zone"
              value={locationZone}
              onChange={(e) => setLocationZone(e.target.value)}
            >
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name} ({zone.building})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="item-location-detail">Exact Spot *</label>
            <input
              id="item-location-detail"
              type="text"
              required
              minLength={2}
              maxLength={200}
              placeholder="e.g., Desk 12 near charging strip"
              value={locationDetail}
              onChange={(e) => setLocationDetail(e.target.value)}
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-time">Date &amp; Approximate Time *</label>
            <input
              id="item-time"
              type="datetime-local"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="contact-pref">Contact Preference *</label>
            <select
              id="contact-pref"
              value={contactPreference}
              onChange={(e) => setContactPreference(e.target.value as ContactPreference)}
            >
              <option value="in_app">In-App Notifications Only (Private)</option>
              <option value="email">College Email (Unlocked After Admin Approval)</option>
              <option value="phone">Mobile Phone (Unlocked After Admin Approval)</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="item-image">Item Image (JPEG, PNG, WEBP, GIF — max 4 MB)</label>
          <input
            id="item-image"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            aria-describedby="image-hint"
            onChange={handleFileChange}
          />
          <span id="image-hint" className="field-hint">
            Never publicly exposes your private contact details.
          </span>
        </div>

        {previewUrl && (
          <div className="field">
            <span className="field-hint">
              <Camera size={14} aria-hidden="true" /> Photo preview:
            </span>
            <img
              src={previewUrl}
              alt="Preview of uploaded item"
              className="item-thumb"
              style={{ maxWidth: '280px' }}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="secret-details">
            Private Verification Clue ({kind === 'found' ? 'Hidden from claimants' : 'For claim review'})
          </label>
          <input
            id="secret-details"
            type="text"
            maxLength={500}
            aria-describedby="secret-hint"
            placeholder="e.g., Blue sticker inside lid, tiny scratch near hinge, written initials"
            value={secretDetails}
            onChange={(e) => setSecretDetails(e.target.value)}
          />
          <span id="secret-hint" className="field-hint">
            Stored privately on the server and never shown publicly.
          </span>
        </div>

        {submitting && (
          <div className="scanning-pulse" role="status" style={{ marginBottom: '0.85rem' }}>
            <ScanSearch size={18} aria-hidden="true" />
            Running Image Detective &amp; Match Detective agents...
          </div>
        )}

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          <Send size={16} aria-hidden="true" />
          {submitting ? 'Submitting Report...' : 'Submit Report'}
        </button>
      </form>
    </section>
  );
}
