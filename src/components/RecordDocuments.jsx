import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { listDocumentsForRecord, resolveArchiveUrl } from '../api/client.js';
import '../attachments.css';

const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

// Old documents from the archive linked to this record. Shows nothing for
// people who cannot see the archive (Staff) or when none are linked.
export default function RecordDocuments({ recordId }) {
  const docs = useQuery({ queryKey: ['record-documents', recordId], queryFn: () => listDocumentsForRecord(recordId), enabled: Boolean(recordId), staleTime: 30_000 });
  if (!docs.data?.length) return null;
  const open = async doc => {
    const win = window.open('', '_blank');
    try { const url = await resolveArchiveUrl(doc); if (win) win.location.href = url; else window.location.href = url; } catch { win?.close(); }
  };
  return <div className="rd-docs">
    <h4>Archived documents ({docs.data.length})</h4>
    <ul>{docs.data.map(doc => <li key={doc.id}>
      <button type="button" onClick={() => open(doc)}><FileText size={16} /><span>{doc.title}{doc.reference ? ` · ${doc.reference}` : ''}</span><small>{[doc.category, shortDate(doc.document_date)].filter(Boolean).join(' · ')}</small></button>
    </li>)}</ul>
  </div>;
}
