import { useEffect, useState, type FormEvent } from 'react';
import { FileText, Globe, Loader2, X } from 'lucide-react';
import type {
  AddSourceRequest,
  IngestUrlRequest,
  SourceType,
} from '../../shared/types';

interface AddSourceModalProps {
  open: boolean;
  onClose: () => void;
  onAddTextSource: (payload: AddSourceRequest, autoAnalyze: boolean) => Promise<void>;
  onAddUrlSource: (payload: IngestUrlRequest, autoAnalyze: boolean) => Promise<void>;
}

type ModalTab = 'text' | 'url';

function reliabilityDescriptor(score: number): { label: string; color: string } {
  if (score >= 85) return { label: 'Primary / Peer-Reviewed', color: 'text-[#0F766E]' };
  if (score >= 70) return { label: 'Established Editorial', color: 'text-[#141619]' };
  if (score >= 50) return { label: 'Secondary / Trade Press', color: 'text-[#B45309]' };
  return { label: 'Unverified / Low Confidence', color: 'text-[#B91C1C]' };
}

export function AddSourceModal({
  open,
  onClose,
  onAddTextSource,
  onAddUrlSource,
}: AddSourceModalProps) {
  const [tab, setTab] = useState<ModalTab>('text');

  // Text tab state
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [publisher, setPublisher] = useState('');
  const [publishedAt, setPublishedAt] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [type, setType] = useState<SourceType>('report');
  const [reliabilityScore, setReliabilityScore] = useState(80);
  const [content, setContent] = useState('');

  // URL tab state
  const [url, setUrl] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [urlType, setUrlType] = useState<SourceType>('url');
  const [urlReliability, setUrlReliability] = useState(75);

  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTitle('');
    setAuthor('');
    setPublisher('');
    setContent('');
    setUrl('');
    setUrlTitle('');
    setReliabilityScore(80);
    setUrlReliability(75);
    setAutoAnalyze(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (tab === 'text') {
      if (!title.trim()) {
        setError('Source title is required.');
        return;
      }
      if (content.trim().length < 20) {
        setError('Please paste at least 20 characters of source text.');
        return;
      }
      setSubmitting(true);
      try {
        await onAddTextSource(
          {
            title: title.trim(),
            author: author.trim() || undefined,
            publisher: publisher.trim() || undefined,
            publishedAt: publishedAt.trim() || undefined,
            type,
            reliabilityScore,
            content: content.trim(),
          },
          autoAnalyze,
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to add source.');
      } finally {
        setSubmitting(false);
      }
    } else {
      const trimmedUrl = url.trim();
      if (!trimmedUrl) {
        setError('Please enter a valid http:// or https:// URL.');
        return;
      }
      setSubmitting(true);
      try {
        await onAddUrlSource(
          {
            url: trimmedUrl,
            title: urlTitle.trim() || undefined,
            type: urlType,
            reliabilityScore: urlReliability,
          },
          autoAnalyze,
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch URL.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  const activeRel = tab === 'text' ? reliabilityScore : urlReliability;
  const relMeta = reliabilityDescriptor(activeRel);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-source-title"
    >
      <div
        className="fixed inset-0 bg-[#141619]/40 backdrop-blur-[1px]"
        onClick={() => !submitting && onClose()}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-xl h-full bg-[#FFFFFF] border-l border-[#D1CCC2] shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-[#E5E2DC] bg-[#FAF9F6] flex items-center justify-between shrink-0">
          <div>
            <h2
              id="add-source-title"
              className="font-serif-editorial text-lg font-semibold text-[#141619]"
            >
              Add Source to Dossier
            </h2>
            <p className="text-xs text-[#6C737D] mt-0.5">
              Ingest primary text or fetch a public web article for claim verification.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close add source drawer"
            className="p-1.5 rounded text-[#6C737D] hover:bg-[#EAE7E0] hover:text-[#141619]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 border-b border-[#E5E2DC] bg-[#FFFFFF] flex items-center gap-4 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab('text');
              setError(null);
            }}
            className={`pb-2.5 text-xs font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors ${
              tab === 'text'
                ? 'border-[#141619] text-[#141619]'
                : 'border-transparent text-[#6C737D] hover:text-[#141619]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Paste Text / Document</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('url');
              setError(null);
            }}
            className={`pb-2.5 text-xs font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors ${
              tab === 'url'
                ? 'border-[#141619] text-[#141619]'
                : 'border-transparent text-[#6C737D] hover:text-[#141619]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Fetch from URL</span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {error && (
              <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                {error}
              </div>
            )}

            {tab === 'text' ? (
              <>
                <div>
                  <label
                    htmlFor="src-title"
                    className="block text-xs font-medium text-[#141619] mb-1"
                  >
                    Document Title <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="src-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., IEA Electricity 2025 Market Report"
                    required
                    className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="src-author"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Author
                    </label>
                    <input
                      id="src-author"
                      type="text"
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      placeholder="e.g., Energy Analysis Division"
                      className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="src-publisher"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Publisher / Organization
                    </label>
                    <input
                      id="src-publisher"
                      type="text"
                      value={publisher}
                      onChange={(e) => setPublisher(e.target.value)}
                      placeholder="e.g., International Energy Agency"
                      className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="src-type"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Source Type
                    </label>
                    <select
                      id="src-type"
                      value={type}
                      onChange={(e) => setType(e.target.value as SourceType)}
                      className="w-full h-9 px-2.5 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] focus:outline-none focus:border-[#141619]"
                    >
                      <option value="report">Report</option>
                      <option value="paper">Academic Paper</option>
                      <option value="article">News Article</option>
                      <option value="note">Field Note / Memo</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="src-date"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Publication Date
                    </label>
                    <input
                      id="src-date"
                      type="date"
                      value={publishedAt}
                      onChange={(e) => setPublishedAt(e.target.value)}
                      className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm font-mono-data text-[#141619] focus:outline-none focus:border-[#141619]"
                    />
                  </div>
                </div>

                {/* Reliability Slider */}
                <div className="rounded border border-[#E5E2DC] bg-[#FAF9F6] p-3">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="src-reliability" className="font-medium text-[#141619]">
                      Source Reliability
                    </label>
                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-medium ${relMeta.color}`}>
                        {relMeta.label}
                      </span>
                      <span className="font-mono-data text-xs font-semibold tabular-nums text-[#141619]">
                        {reliabilityScore}/100
                      </span>
                    </div>
                  </div>
                  <input
                    id="src-reliability"
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={reliabilityScore}
                    onChange={(e) => setReliabilityScore(Number(e.target.value))}
                    className="w-full accent-[#141619] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="src-content"
                      className="block text-xs font-medium text-[#141619]"
                    >
                      Full Source Text <span className="text-[#B91C1C]">*</span>
                    </label>
                    <span className="font-mono-data text-[10px] text-[#6C737D] tabular-nums">
                      {content.length.toLocaleString()} chars
                    </span>
                  </div>
                  <textarea
                    id="src-content"
                    rows={9}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Paste the full excerpt, report text, or transcript here…"
                    required
                    className="w-full px-3 py-2.5 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-[13px] leading-relaxed text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619] resize-y"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="url-input"
                    className="block text-xs font-medium text-[#141619] mb-1"
                  >
                    Public Article or Report URL <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="url-input"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://example.org/research/energy-outlook-2025"
                    required
                    className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm font-mono-data text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
                  />
                  <p className="text-[11px] text-[#6C737D] mt-1">
                    ClaimLens fetches the page server-side, strips scripts and markup, and indexes readable text.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="url-title"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Title Override (optional)
                    </label>
                    <input
                      id="url-title"
                      type="text"
                      value={urlTitle}
                      onChange={(e) => setUrlTitle(e.target.value)}
                      placeholder="Auto-detected from page"
                      className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="url-type"
                      className="block text-xs font-medium text-[#141619] mb-1"
                    >
                      Source Type
                    </label>
                    <select
                      id="url-type"
                      value={urlType}
                      onChange={(e) => setUrlType(e.target.value as SourceType)}
                      className="w-full h-9 px-2.5 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] focus:outline-none focus:border-[#141619]"
                    >
                      <option value="url">Web Page / URL</option>
                      <option value="article">News Article</option>
                      <option value="report">Report</option>
                      <option value="paper">Academic Paper</option>
                    </select>
                  </div>
                </div>

                <div className="rounded border border-[#E5E2DC] bg-[#FAF9F6] p-3">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="url-reliability" className="font-medium text-[#141619]">
                      Source Reliability
                    </label>
                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-medium ${relMeta.color}`}>
                        {relMeta.label}
                      </span>
                      <span className="font-mono-data text-xs font-semibold tabular-nums text-[#141619]">
                        {urlReliability}/100
                      </span>
                    </div>
                  </div>
                  <input
                    id="url-reliability"
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={urlReliability}
                    onChange={(e) => setUrlReliability(Number(e.target.value))}
                    className="w-full accent-[#141619] cursor-pointer"
                  />
                </div>
              </>
            )}

            {/* Auto-analyze toggle */}
            <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoAnalyze}
                onChange={(e) => setAutoAnalyze(e.target.checked)}
                className="mt-0.5 rounded border-[#D1CCC2] accent-[#141619]"
              />
              <span className="text-xs text-[#2C3137] leading-snug">
                <strong className="font-medium text-[#141619]">
                  Run verification automatically
                </strong>{' '}
                after adding this source to extract new claims and check for contradictions.
              </span>
            </label>
          </div>

          {/* Drawer Footer */}
          <div className="px-5 py-3.5 border-t border-[#E5E2DC] bg-[#FAF9F6] flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-9 px-3.5 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-xs font-medium text-[#474D56] hover:bg-[#F4F2EC] btn-press"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-[#141619] text-[#FAF9F6] hover:bg-[#272B30] disabled:opacity-50 text-xs font-medium btn-press"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {submitting
                  ? tab === 'url'
                    ? 'Fetching & Indexing…'
                    : 'Saving…'
                  : tab === 'url'
                    ? 'Fetch & Add Source'
                    : 'Add Source'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
