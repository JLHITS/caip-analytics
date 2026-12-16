import { useState } from 'react';
import { Clipboard, Download, FileJson, FileSpreadsheet, Loader2, Printer } from 'lucide-react';
import {
  copyActionList,
  downloadAuditCsv,
  downloadAuditJson,
  downloadAuditPdf,
  downloadAuditWorkbook,
  printAudit,
} from '../../utils/practiceWebsite/exports';
import { Button } from './shared';

const EXPORTS = [
  ['xlsx', 'Excel', FileSpreadsheet, downloadAuditWorkbook, 'Spreadsheet downloaded. It follows the layout of NHS England’s tool.'],
  ['pdf', 'PDF', Download, downloadAuditPdf, 'PDF downloaded.'],
  ['csv', 'CSV', FileSpreadsheet, downloadAuditCsv, 'CSV downloaded.'],
  ['json', 'Audit file (JSON)', FileJson, downloadAuditJson, 'Audit file downloaded. Anyone can open it in the inspector to carry on or compare.'],
  ['print', 'Print', Printer, printAudit, 'Print view opened.'],
  ['copy', 'Copy actions', Clipboard, copyActionList, 'Actions copied, grouped by who can fix them.'],
];

export default function ReportExports({ audit, previous, onExport }) {
  const [working, setWorking] = useState('');
  const [message, setMessage] = useState('');

  const run = async ([id, , , action, done]) => {
    setWorking(id);
    setMessage('');
    try {
      await action(audit, previous);
      onExport?.(id);
      setMessage(done);
    } catch (error) {
      setMessage(error?.message || 'That export could not be created. Please try again.');
    } finally {
      setWorking('');
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Export this audit">
        {EXPORTS.map((item) => (
          <Button key={item[0]} icon={working === item[0] ? Loader2 : item[2]} disabled={Boolean(working)} onClick={() => run(item)}>{item[1]}</Button>
        ))}
      </div>
      <p className="mt-2 min-h-5 text-sm text-slate-600" role="status">{message}</p>
    </div>
  );
}
