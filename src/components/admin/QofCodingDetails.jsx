import { Download, ExternalLink } from 'lucide-react';

export default function QofCodingDetails({ qof }) {
  function downloadCodes() {
    // JSON retains long identifiers as strings, unlike spreadsheet CSV imports.
    const blob = new Blob([JSON.stringify(qof, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `CAIP QOF coding reference ${qof.source.year.replace('/', '-')}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="space-y-5 bg-slate-50 p-5 text-xs text-slate-700">
    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
      <p className="font-semibold text-blue-900">Official {qof.source.nation} {qof.source.year} · {qof.source.release}</p>
      <p className="mt-2 leading-5">Code membership snapshot: {qof.source.codeSnapshotDate}. SNOMED release: {qof.source.snomedReleaseDate}. Rules and indicator mapping: {qof.source.rulesDate} / {qof.source.outputMappingDate}.</p>
      <p className="mt-2 leading-5">{qof.source.areas.map((area) => `${area.name} v${area.version}`).join(' · ')}</p>
      <div className="mt-3 flex flex-wrap gap-4">{qof.source.sourceUrls.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">{index === 0 ? 'NHS business rules' : 'NHS expanded code lists'}<ExternalLink size={12} /></a>)}</div>
    </div>
    {qof.coverage && <section aria-label="Structured coding checks" className="rounded-xl border border-slate-200 bg-white p-4">
      <h4 className="font-semibold text-slate-900">Structured coding checks</h4>
      <p className="mt-2 leading-5">CAIP supplies the source bindings from its field library. The model chooses field IDs and layout.</p>
      {qof.coverage.requiredFieldIds.length > 0 && <>
        <p className="mt-2 font-medium text-slate-900">{qof.coverage.requiredFieldIds.length} required diabetes data entries present.</p>
        <p className="mt-1 text-slate-500">Checklist: {qof.coverage.checklistVersion}</p>
        <p className="mt-2 leading-5">{qof.coverage.addedFieldIds.length ? `CAIP added ${qof.coverage.addedFieldIds.length} ${qof.coverage.addedFieldIds.length === 1 ? 'entry' : 'entries'} omitted by the model: ${qof.coverage.addedFields.map((field) => field.label).join('; ')}. Review their placement in the preview.` : 'The model included every entry in the selected checklist.'}</p>
      </>}
      {qof.coverage.publishedIndicatorIds.length > 0 && <p className="mt-2 leading-5">Published requirements included in the XML: {qof.coverage.publishedIndicatorIds.join(' · ')}.</p>}
      <p className="mt-2 leading-5 text-slate-500">The required-field checklist currently covers diabetes. Field presence does not verify clinical completeness or QOF achievement.</p>
    </section>}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h4 className="font-semibold text-slate-900">Coding references</h4><p className="mt-1 max-w-xl leading-5">SNOMED concepts below are verified members of the selected source cluster. A cluster selector lets you choose a code in SystmOne; it does not preselect this reference concept. Direct SNOMED XML bindings still need a verified export example.</p></div>
      <button type="button" onClick={downloadCodes} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-blue-700 hover:bg-blue-50"><Download size={14} />Download coding reference</button>
    </div>
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[560px] text-left"><caption className="sr-only">Clinical fields, source SNOMED references and XML bindings</caption>
        <thead className="bg-slate-100 text-[11px] text-slate-600"><tr><th scope="col" className="p-3">Clinical field</th><th scope="col" className="p-3">SNOMED reference</th><th scope="col" className="p-3">XML binding</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{qof.codingReferences.map((item, index) => <tr key={`${item.clusterId}-${index}`}>
          <td className="p-3 align-top"><p className="font-medium text-slate-900">{item.label}</p><p className="mt-1 text-[10px] text-slate-500">{item.qofIndicators.join(' · ') || 'No indicator link proposed'}</p></td>
          <td className="p-3 align-top">{item.snomedCode ? <><code className="select-all text-blue-800">{item.snomedCode}</code><p className="mt-1 max-w-xs text-[11px] leading-5">{item.snomedTerm}</p></> : <p className="text-slate-500">Choose a concept from the cluster</p>}<p className="mt-1 text-[10px] text-slate-500">{item.clusterId} · {item.activeConceptCount} active concepts</p></td>
          <td className="p-3 align-top"><p className="font-medium">{item.binding}</p><code className="mt-1 block text-[11px]">{item.controlType === 'qofReadCode' ? `qofClusterId="${item.systmOneClusterId}"` : item.controlType}</code><p className="mt-1 text-[10px] text-amber-700">Import verification pending</p></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div><h4 className="font-semibold text-slate-900">Published indicators and proposed field links</h4><p className="mt-1 leading-5">These links describe the generated plan. They do not verify clinical completeness or calculate QOF achievement. Population, thresholds, timing and existing records still matter.</p>
      <ul className="mt-3 space-y-2">{qof.indicators.map((indicator) => <li key={indicator.id} className={`rounded-lg border p-3 ${indicator.fields.length ? 'border-slate-200 bg-white' : 'border-amber-200 bg-amber-50'}`}><p className="font-semibold text-slate-900">{indicator.id} · {indicator.area}</p><p className="mt-1 leading-5">{indicator.description}</p><p className={`mt-2 text-[11px] ${indicator.fields.length ? 'text-slate-500' : 'font-medium text-amber-800'}`}>{indicator.fields.length ? `Proposed fields: ${indicator.fields.join(' · ')}` : 'No fields linked — review this requirement.'}</p></li>)}</ul>
    </div>
  </div>;
}
