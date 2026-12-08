import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import type { CreateDossierRequest } from '../../shared/types';

interface NewDossierModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: CreateDossierRequest) => Promise<void>;
}

export function NewDossierModal({ open, onClose, onCreate }: NewDossierModalProps) {
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setTopic('');
    setDescription('');
    setError(null);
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
    const cleanTitle = title.trim();
    const cleanTopic = topic.trim();
    if (!cleanTitle) {
      setError('Dossier title is required.');
      return;
    }
    if (!cleanTopic) {
      setError('Topic or domain tag is required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        title: cleanTitle,
        topic: cleanTopic,
        description: description.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create dossier.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-dossier-title"
    >
      <div
        className="fixed inset-0 bg-[#141619]/40 backdrop-blur-[1px]"
        onClick={() => !submitting && onClose()}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-lg rounded border border-[#D1CCC2] bg-[#FFFFFF] shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] bg-[#FAF9F6] flex items-center justify-between">
          <div>
            <h2
              id="new-dossier-title"
              className="font-serif-editorial text-lg font-semibold text-[#141619]"
            >
              New Research Dossier
            </h2>
            <p className="text-xs text-[#6C737D] mt-0.5">
              Create a workspace to cross-examine multiple sources on one subject.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="p-1.5 rounded text-[#6C737D] hover:bg-[#EAE7E0] hover:text-[#141619]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="dossier-title"
              className="block text-xs font-medium text-[#141619] mb-1"
            >
              Dossier Title <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="dossier-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Global Grid Storage Cost Trajectories 2025–2030"
              autoFocus
              required
              className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
            />
          </div>

          <div>
            <label
              htmlFor="dossier-topic"
              className="block text-xs font-medium text-[#141619] mb-1"
            >
              Topic / Beat <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="dossier-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g., Energy Policy, Clinical Trials, AI Infrastructure"
              required
              className="w-full h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
            />
          </div>

          <div>
            <label
              htmlFor="dossier-description"
              className="block text-xs font-medium text-[#141619] mb-1"
            >
              Scope &amp; Investigation Notes
            </label>
            <textarea
              id="dossier-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key questions, contested figures, or hypotheses to verify across sources…"
              className="w-full px-3 py-2 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-sm text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619] resize-y"
            />
          </div>

          <div className="pt-2 border-t border-[#E5E2DC] flex items-center justify-end gap-2">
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
              <span>{submitting ? 'Creating…' : 'Create Dossier'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
