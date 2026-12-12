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

function PrintLogSection({ title, emptyMessage, records }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        <span className="text-xs text-slate-500">{records.length} records</span>
      </div>
      {records.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600">
                <th className="px-2 py-2">Date</th>
                <th className="px-2 py-2">MRN / Student ID</th>
                <th className="px-2 py-2">Patient Name</th>
                <th className="px-2 py-2">Sex</th>
                <th className="px-2 py-2">Department</th>
                <th className="px-2 py-2">Routed Room</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record, index) => (
                <tr
                  key={`${record.patient_record_id || record.mrn}-${record.visit_date}-${record.record_type}-${index}`}
                  className="border-b border-slate-200"
                >
                  <td className="whitespace-nowrap px-2 py-2">{displayDate(record.visit_date)}</td>
                  <td className="px-2 py-2">{record.mrn || '—'} / {record.student_id_no || '—'}</td>
                  <td className="px-2 py-2">{record.full_name || '—'}</td>
                  <td className="px-2 py-2">{record.sex || '—'}</td>
                  <td className="px-2 py-2">{record.department || '—'}</td>
                  <td className="px-2 py-2">{record.room_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          {emptyMessage}
        </p>
      )}
    </section>
  );
}

export default function CardRoomReportPrintView({ report, includePatientLog = true }) {
  if (!report) return null;

  const summary = report.summary || {};
  const preferences = report.preferences || {};
  const records = report.records || [];
  const registrationRows = records.filter((record) => record.record_type === 'Registration');
  const returningVisitRows = records.filter((record) => record.record_type === 'Returning Visit');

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
      <article className="card-room-report-print hidden space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <header className="border-b border-slate-200 pb-4 text-center">
          <p className="text-sm font-bold tracking-wide text-slate-800">{preferences.unitDisplayName || 'Mekdela Amba University'}</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{preferences.clinicHeaderTitle || 'MAU Campus Student Clinic'}</p>
          <h1 className="mt-2 text-lg font-bold uppercase tracking-wide text-slate-900">
            Registration &amp; Returning Visit Report
          </h1>
          <p className="mt-1 text-sm text-slate-600">{report.period?.from} — {report.period?.to}</p>
        </header>

        <section>
          <h2 className="mb-2 text-sm font-bold text-slate-900">Attendance Summary</h2>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['New Registrations', summary.newRegistrations],
              ['Returning Visits', summary.returningStudentVisits],
              ['Combined Total', summary.totalAttendance],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{value ?? 0}</p>
              </div>
            ))}
          </div>
        </section>

        {includePatientLog && (
          <>
            <PrintLogSection
              title="New Registration Log"
              emptyMessage="No new registrations were recorded for this period."
              records={registrationRows}
            />
            <PrintLogSection
              title="Returning Visit Log"
              emptyMessage="No returning visits were recorded for this period."
              records={returningVisitRows}
            />
          </>
        )}

        <footer className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-500">
          {preferences.unitDisplayName || 'Mekdela Amba University'} · {preferences.clinicHeaderTitle || 'MAU Campus Student Clinic'}
        </footer>
      </article>
    </>
  );
}
