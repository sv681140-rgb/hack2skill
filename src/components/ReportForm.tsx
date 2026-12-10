import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Send } from 'lucide-react';
import type { CampusZone, ItemCategory, ReportKind } from '../../shared/types.js';
import { createReport } from '../api.js';

interface ReportFormProps {
  zones: CampusZone[];
  categories: Array<{ value: ItemCategory; label: string }>;
  onCreated: (message: string, newMatchesCount: number) => Promise<void>;
}

function defaultLocalDateTime(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function ReportForm({ zones, categories, onCreated }: ReportFormProps) {
  const [kind, setKind] = useState<ReportKind>('lost');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ItemCategory>(categories[0]?.value ?? 'electronics');
  const [locationZone, setLocationZone] = useState(zones[0]?.id ?? 'main-auditorium');
  const [locationDetail, setLocationDetail] = useState('');
  const [occurredAt, setOccurredAt] = useState(defaultLocalDateTime);
  const [reporterName, setReporterName] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [secretDetails, setSecretDetails] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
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
      formData.append('description', description);
      formData.append('category', category);
      formData.append('locationZone', locationZone);
      formData.append('locationDetail', locationDetail);
      formData.append('occurredAt', new Date(occurredAt).toISOString());
      formData.append('reporterName', reporterName);
      formData.append('reporterContact', reporterContact);
      formData.append('secretDetails', secretDetails);
      if (imageFile) {
        formData.append('image', imageFile);
      }

      const result = await createReport(formData);
      setTitle('');
      setDescription('');
      setLocationDetail('');
      setSecretDetails('');
      setImageFile(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }

      const matchSummary =
        result.newMatches.length > 0
          ? ` Detective AI immediately detected ${result.newMatches.length} potential match(es)!`
          : ' Detective AI logged your case and will alert you as soon as a match appears.';
      await onCreated(`Report "${result.report.title}" submitted.${matchSummary}`, result.newMatches.length);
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
            Upload a photo and clues. Gemini Vision extracts visual evidence and triggers spatial-temporal matching.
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
            I Lost an Item
          </label>
          <label className="radio-option">
            <input
              type="radio"
              name="report-kind"
              value="found"
              checked={kind === 'found'}
              onChange={() => setKind('found')}
            />
            I Found an Item
          </label>
        </fieldset>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-title">Item Name / Summary *</label>
            <input
              id="item-title"
              type="text"
              required
              minLength={3}
              maxLength={120}
              placeholder="e.g., Matte Black Sony Headphones"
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

        <div className="field">
          <label htmlFor="item-description">Detailed Description *</label>
          <textarea
            id="item-description"
            rows={3}
            required
            minLength={10}
            maxLength={1500}
            placeholder="Describe color, brand, size, case, or visible features..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-zone">Campus Location Zone *</label>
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
              placeholder="e.g., Row 4 desk near charging strip"
              value={locationDetail}
              onChange={(e) => setLocationDetail(e.target.value)}
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="item-time">Date &amp; Time {kind === 'lost' ? 'Lost' : 'Found'} *</label>
            <input
              id="item-time"
              type="datetime-local"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="item-image">Photo Evidence (JPEG, PNG, WEBP, max 4 MB)</label>
            <input
              id="item-image"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-describedby="image-hint"
              onChange={handleFileChange}
            />
            <span id="image-hint" className="field-hint">
              Stored securely in cloud storage and analyzed by Gemini Vision.
            </span>
          </div>
        </div>

        {previewUrl && (
          <div className="field">
            <span className="field-hint">
              <Camera size={14} aria-hidden="true" /> Selected photo preview:
            </span>
            <img
              src={previewUrl}
              alt="Preview of uploaded item photo"
              className="item-thumb"
              style={{ maxWidth: '280px' }}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="secret-details">
            Private Verification Clue ({kind === 'found' ? 'Hidden from claimants' : 'Proof of ownership'})
          </label>
          <input
            id="secret-details"
            type="text"
            maxLength={500}
            aria-describedby="secret-hint"
            placeholder={
              kind === 'found'
                ? 'e.g., Blue sticker inside lid, engraving initials "AS"'
                : 'e.g., Unique sticker, wallpaper, or hidden serial mark'
            }
            value={secretDetails}
            onChange={(e) => setSecretDetails(e.target.value)}
          />
          <span id="secret-hint" className="field-hint">
            Never shown on public listings. Used exclusively by the Ownership Verification Agent.
          </span>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="reporter-name">Your Name *</label>
            <input
              id="reporter-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="reporter-contact">Contact Email or Phone *</label>
            <input
              id="reporter-contact"
              type="text"
              required
              minLength={5}
              maxLength={120}
              aria-describedby="contact-hint"
              placeholder="name@example.edu or +91-..."
              value={reporterContact}
              onChange={(e) => setReporterContact(e.target.value)}
            />
            <span id="contact-hint" className="field-hint">
              Kept private until ownership verification succeeds.
            </span>
          </div>
        </div>

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          <Send size={16} aria-hidden="true" />
          {submitting ? 'Analyzing & Scanning...' : 'Submit Report to Detective AI'}
        </button>
      </form>
    </section>
  );
}
