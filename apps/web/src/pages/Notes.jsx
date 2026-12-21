// الملاحظات: تُكتب هنا أو تُرسل لبوت الواتساب فيسجلها
import { useEffect, useState } from 'react';
import { StickyNote, Plus, Search, Pin, PinOff, Pencil, Trash2, Check, X, MessageCircle, RotateCw } from 'lucide-react';
import api from '../utils/api.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { errorText } from '../utils/finance.js';
import { fromDb } from '../utils/due.js';
import PageHeader from '../components/ui/PageHeader.jsx';

function dateLabel(stamp) {
  const date = fromDb(stamp);
  if (!date) return '';
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(date);
}

const sortNotes = (notes) =>
  [...notes].sort((a, b) => b.pinned - a.pinned || b.created_at.localeCompare(a.created_at) || b.id - a.id);

export default function Notes() {
  const [notes, setNotes] = useState(null);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState(false);
  const toast = useToast();

  const load = () => {
    setLoadError('');
    api.get('/notes').then(({ data }) => setNotes(data)).catch((err) => setLoadError(errorText(err)));
  };
  useEffect(load, []);

  const add = async () => {
    if (!draft.trim() || adding) return;
    setAdding(true);
    try {
      const { data } = await api.post('/notes', { content: draft });
      // لو التحميل الأول فشل، القائمة فاضية: نعرض الجديدة ونحاول نجيب الباقي
      setNotes((xs) => sortNotes([data, ...(xs || [])]));
      if (!notes) load();
      setDraft('');
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAdding(false);
    }
  };

  const update = async (id, changes) => {
    try {
      const { data } = await api.put(`/notes/${id}`, changes);
      setNotes((xs) => sortNotes((xs || []).map((n) => (n.id === id ? data : n))));
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    }
  };

  const remove = async (id) => {
    if (!confirm('حذف الملاحظة؟')) return;
    try {
      await api.delete(`/notes/${id}`);
      setNotes((xs) => (xs || []).filter((n) => n.id !== id));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const q = query.trim().toLowerCase();
  const shown = notes?.filter((n) => !q || n.content.toLowerCase().includes(q)) ?? [];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader icon={StickyNote} title="الملاحظات" subtitle="اكتبها هنا، أو أرسلها للسكرتير في الواتساب وقل له يسجلها." />

      <div className="glass rounded-xl p-3 space-y-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && add()}
          rows={3}
          placeholder="ملاحظة جديدة…"
          className="w-full px-3 py-2 rounded-lg bg-white/[0.03] border border-white/8 text-base resize-y"
        />
        <div className="flex justify-end">
          <button onClick={add} disabled={!draft.trim() || adding} className="btn-primary h-11 px-5 rounded-lg text-sm flex items-center gap-1.5 disabled:opacity-40">
            <Plus size={15} /> إضافة
          </button>
        </div>
      </div>

      {notes && notes.length > 0 && (
        <div className="relative">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/35" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث في الملاحظات…" className="w-full h-11 pr-9 pl-3 rounded-lg bg-white/[0.03] border border-white/8 text-base" />
        </div>
      )}

      {!notes && loadError ? (
        <div className="glass rounded-xl p-6 text-center space-y-3">
          <p className="text-rose-300 text-sm">ما قدرنا نجيب الملاحظات. {loadError}</p>
          <button onClick={load} className="btn-ghost h-11 px-5 rounded-lg text-sm inline-flex items-center gap-1.5">
            <RotateCw size={15} /> حاول مرة ثانية
          </button>
        </div>
      ) : !notes ? (
        <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>
      ) : notes.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-white/55 text-sm">لا ملاحظات بعد.</div>
      ) : shown.length === 0 ? (
        <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">ما فيه ملاحظة فيها "{query}".</div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {shown.map((note) => (
            <NoteCard key={note.id} note={note} onUpdate={update} onDelete={remove} />
          ))}
        </div>
      )}
    </div>
  );
}

function NoteCard({ note, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(note.content);

  const save = async () => {
    if (await onUpdate(note.id, { content })) setEditing(false);
  };

  return (
    <div className={`glass rounded-xl p-4 flex flex-col gap-3 min-w-0 ${note.pinned ? 'border-brand/30' : ''}`}>
      {editing ? (
        <textarea autoFocus value={content} onChange={(e) => setContent(e.target.value)} rows={4} className="w-full px-3 py-2 rounded-lg bg-white/[0.05] border border-white/10 text-base resize-y" />
      ) : (
        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{note.content}</p>
      )}

      <div className="flex items-center gap-1 mt-auto -mb-2 text-xs text-white/40">
        <span className="tabular">{dateLabel(note.created_at)}</span>
        {note.source === 'whatsapp' && (
          <span className="flex items-center gap-1 text-emerald-400/80"><MessageCircle size={12} /> واتساب</span>
        )}
        <div className="flex-1" />
        {editing ? (
          <>
            <button onClick={save} className="w-10 h-10 flex items-center justify-center rounded-lg text-brand" aria-label="حفظ"><Check size={17} /></button>
            <button onClick={() => { setContent(note.content); setEditing(false); }} className="w-10 h-10 flex items-center justify-center rounded-lg text-white/40" aria-label="إلغاء"><X size={17} /></button>
          </>
        ) : (
          <>
            <button onClick={() => onUpdate(note.id, { pinned: !note.pinned })} className={`w-10 h-10 flex items-center justify-center rounded-lg ${note.pinned ? 'text-brand' : 'text-white/35 hover:text-white'}`} aria-label={note.pinned ? 'إلغاء التثبيت' : 'تثبيت'}>
              {note.pinned ? <PinOff size={16} /> : <Pin size={16} />}
            </button>
            <button onClick={() => setEditing(true)} className="w-10 h-10 flex items-center justify-center rounded-lg text-white/35 hover:text-white" aria-label="تعديل"><Pencil size={16} /></button>
            <button onClick={() => onDelete(note.id)} className="w-10 h-10 flex items-center justify-center rounded-lg text-white/35 hover:text-rose-400" aria-label="حذف"><Trash2 size={16} /></button>
          </>
        )}
      </div>
    </div>
  );
}
