const displayDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeZone: 'Africa/Addis_Ababa',
      }).format(date);
};

function Breakdown({ title, items, restricted }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">{title}</h2>
      {restricted ? (
        <p className="mt-2 text-sm text-slate-500">Clinical diagnosis access is restricted for your active role.</p>
      ) : items.length ? (
        <div className="mt-3 divide-y divide-slate-100">
          {items.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="font-medium text-slate-700">{item.label}</span>
              <span className="font-semibold text-slate-900">{item.count}</span>
            </div>
          ))}
        </div>
      ) : <p className="mt-2 text-sm text-slate-500">No diagnosis recorded for this period and filter selection.</p>}
    </section>
  );
}

export default function CardRoomReportPrintView({ report }) {
  if (!report) return null;

  const summary = report.summary || {};
  const restricted = Boolean(report.clinicalRecordsRestricted);
  const metrics = [
    ['Total Visits', summary.totalVisits],
    ['Examination Room', summary.examinationRoomCount],
    ['Emergency Room', summary.emergencyRoomCount],
    ['New Student Visits', summary.newStudentVisits],
    ['Returning Student Visits', summary.returningStudentVisits],
    ['Received & Archived', summary.receivedAndArchivedCount],
    ['Pending Handover', summary.pendingHandoverCount],
    ['Discrepancies', summary.discrepancyCount],
  ];

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .card-room-report-print, .card-room-report-print * { visibility: visible !important; }
          .card-room-report-print { display: block !important; position: absolute; inset: 0 auto auto 0; width: 100%; padding: 16px; }
          .card-room-report-screen-only { display: none !important; }
          .card-room-report-print table { font-size: 9px; }
          .card-room-report-print th, .card-room-report-print td { padding: 5px !important; }
          .card-room-report-print tr { break-inside: avoid; }
        }
      `}</style>
      <article className="card-room-report-print hidden space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <header className="border-b border-slate-200 pb-4 text-center">
          <p className="text-sm font-bold tracking-wide text-slate-800">MEKDELA AMBA UNIVERSITY</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Tulu Awuliya Campus Student Clinic</p>
          <h1 className="mt-2 text-xl font-bold uppercase tracking-wide text-slate-900">Card Room Report</h1>
          <p className="mt-1 text-sm text-slate-600">
            {report.period?.from} — {report.period?.to}
          </p>
        </header>

        <section>
          <h2 className="mb-2 text-sm font-bold text-slate-900">Operational Summary</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {metrics.map(([label, value]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-1 text-lg font-bold text-slate-900">{value ?? 0}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <Breakdown title="HMIS Dx Summary" items={report.hmisBreakdown || []} restricted={restricted} />
          <Breakdown title="Main Dx Summary" items={report.mainDxBreakdown || []} restricted={restricted} />
        </section>

        {restricted && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Clinical diagnoses are omitted because the active role does not have clinical-record viewing permission.
          </p>
        )}

        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">Detailed Visit &amp; Folder Log</h2>
            <span className="text-xs text-slate-500">{report.records?.length || 0} records</span>
          </div>
          {report.records?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-300 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600">
                    <th className="px-2 py-2">Visit Date</th>
                    <th className="px-2 py-2">Student / MRN</th>
                    <th className="px-2 py-2">Sex / Age</th>
                    <th className="px-2 py-2">Department</th>
                    <th className="px-2 py-2">Visit Type</th>
                    <th className="px-2 py-2">Room</th>
                    <th className="px-2 py-2">Main Dx</th>
                    <th className="px-2 py-2">HMIS Dx</th>
                    <th className="px-2 py-2">Handover Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.records.map((record, index) => (
                    <tr key={`${record.mrn}-${record.visit_date}-${index}`} className="border-b border-slate-200 align-top">
                      <td className="whitespace-nowrap px-2 py-2">{displayDate(record.visit_date)}</td>
                      <td className="px-2 py-2">
                        <p className="font-semibold">{record.full_name || '—'}</p>
                        <p className="text-slate-500">{record.student_id_no || '—'} / {record.mrn || '—'}</p>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2">{record.sex || '—'} / {record.age ?? '—'}</td>
                      <td className="px-2 py-2">{record.department || '—'}</td>
                      <td className="whitespace-nowrap px-2 py-2">{record.visit_type || '—'}</td>
                      <td className="px-2 py-2">{record.room_name || '—'}</td>
                      <td className="max-w-40 px-2 py-2 font-semibold">{record.main_dx || '—'}</td>
                      <td className="max-w-40 px-2 py-2 font-semibold">{record.hmis_dx || '—'}</td>
                      <td className="px-2 py-2">{record.handover_status || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No visits or folder records match this report period and its filters.</p>}
        </section>
        <footer className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-500">
          Mekdela Amba University · Tulu Awuliya Campus Student Clinic
        </footer>
      </article>
    </>
  );
}
