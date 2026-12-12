import { useState } from 'react';
import { X } from 'lucide-react';
import { updateIndividualFolderAndCard } from '../../services/individualFolderAndCardApi.js';

const errorMessage = (error) =>
  error.response?.data?.message || error.message || 'Unable to update Individual Folder details.';

export default function IndividualFolderAndCardEditModal({ token, folder, onClose, onSaved }) {
  const [form, setForm] = useState({
    phone_number: folder.phone_number || '',
    department: folder.department || '',
    age: folder.age == null ? '' : String(folder.age),
    sex: folder.sex || '',
    region: folder.region || '',
    woreda_subcity: folder.woreda_subcity || '',
    kebele: folder.kebele || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';

  const setField = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await updateIndividualFolderAndCard(token, folder.id, form);
      if (!result?.folder) throw new Error('The updated folder was not returned by the server.');
      onSaved(result.folder, result.message || 'Individual Folder details updated.');
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-[72px] z-20 flex items-center justify-center bg-slate-950/60 p-4 lg:left-64 lg:z-[60]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="individual-folder-edit-title"
        onSubmit={submit}
        className="max-h-[calc(100dvh-6.5rem)] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-7rem)] sm:p-6"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">MRN · {folder.mrn}</p>
            <h2 id="individual-folder-edit-title" className="mt-1 text-xl font-bold text-slate-900">Edit Individual Folder</h2>
            <p className="mt-1 text-sm text-slate-500">Update demographics and contact details. Patient Card encounter history is unchanged.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close edit form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Phone number
            <input name="phone_number" type="tel" maxLength={30} value={form.phone_number} onChange={setField} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Department / Faculty
            <input name="department" maxLength={120} value={form.department} onChange={setField} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Age
            <input name="age" type="number" min={0} max={125} step={1} value={form.age} onChange={setField} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Sex
            <select name="sex" value={form.sex} onChange={setField} className={inputClass}>
              <option value="">Not recorded</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Region
            <input name="region" maxLength={100} value={form.region} onChange={setField} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Woreda / Subcity
            <input name="woreda_subcity" maxLength={100} value={form.woreda_subcity} onChange={setField} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Kebele
            <input name="kebele" maxLength={100} value={form.kebele} onChange={setField} className={inputClass} />
          </label>
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {saving ? 'Saving…' : 'Save Folder Details'}
          </button>
        </div>
      </form>
    </div>
  );
}
