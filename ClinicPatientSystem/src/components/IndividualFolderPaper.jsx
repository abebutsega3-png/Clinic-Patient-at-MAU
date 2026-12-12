import mauLogo from '../assets/images.jpg';

const displayValue = (value) => {
  if (value === null || value === undefined || value === '') return '';
  return Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value);
};

function PaperField({ label, value, children, className = '' }) {
  return (
    <div className={`flex min-h-11 min-w-0 flex-col justify-end border-b border-slate-500 py-1.5 ${className}`}>
      <dt className="text-[9px] font-semibold uppercase text-slate-700 sm:text-[10px]">{label}</dt>
      <dd className="min-h-5 break-words text-xs font-semibold text-slate-950 sm:text-sm">
        {children || displayValue(value)}
      </dd>
    </div>
  );
}

export default function IndividualFolderPaper({
  className = '',
  universityName = 'MEKDELA AMBA UNIVERSITY',
  folderFormLabel = 'FMOH ver 02/02',
  facilityName,
  registrationDate,
  medicalRecordNumber,
  firstName,
  fatherName,
  grandfatherName,
  sex,
  dobDay,
  dobMonth,
  dobYear,
  dateOfBirth,
  age,
  address,
  region,
  woredaSubcity,
  department,
  kebele,
  studentIdNumber,
  phoneNumber,
}) {
  const hasDobParts = [dobDay, dobMonth, dobYear].some(
    (part) => part !== null && part !== undefined && part !== ''
  );

  return (
    <section className={`individual-folder-paper border-2 border-slate-700 bg-[#fffdf7] p-4 text-slate-950 shadow-sm sm:p-7 ${className}`}>
      <header className="relative grid min-h-20 grid-cols-[1fr_4.5rem] items-center border-b border-slate-500 pb-3">
        <div className="text-center">
          <h3 className="text-sm font-extrabold tracking-wide sm:text-base">{universityName}</h3>
          <p className="mt-2 text-lg font-black tracking-wide text-slate-900">INDIVIDUAL FOLDER</p>
        </div>
        <img
          src={mauLogo}
          alt="Mekdela Amba University logo"
          className="h-16 w-16 object-contain"
        />
      </header>
      <p className="mt-1 text-center text-[10px] font-semibold text-slate-600">{folderFormLabel}</p>

      <dl className="mt-3 grid grid-cols-2 gap-x-6">
        <PaperField label="Name of Facility" value={facilityName} />
        <PaperField label="Date of Registration" value={registrationDate} />
        <PaperField label="Medical Record Number" value={medicalRecordNumber} />
        <PaperField label="" value="" />
        <PaperField label="Name" value={firstName} />
        <PaperField label="Father's Name" value={fatherName} />
        <PaperField label="Grandfather's Name" value={grandfatherName} />
        <PaperField label="Sex" value={sex} />
        <PaperField label="Date of Birth">
          {hasDobParts ? (
            <span className="grid grid-cols-3 gap-2">
              {[['Date', dobDay], ['Month', dobMonth], ['Year', dobYear]].map(([label, value]) => (
                <span key={label} className="border-b border-slate-400">
                  <span className="mr-1 text-[8px] font-normal text-slate-600">{label}</span>
                  {displayValue(value)}
                </span>
              ))}
            </span>
          ) : displayValue(dateOfBirth)}
        </PaperField>
        <PaperField label="Age" value={age} />
        <PaperField label="Address" value={address} />
        <PaperField label="Region" value={region} />
        <PaperField label="Woreda / Subcity" value={woredaSubcity} />
        <PaperField label="Department" value={department} />
        <PaperField label="Kebele" value={kebele} />
        <PaperField label="ID.no." value={studentIdNumber} />
        <PaperField label="Phone Number" value={phoneNumber} />
      </dl>
      <p className="mt-5 text-right text-[9px] font-bold tracking-wide">{folderFormLabel}</p>
    </section>
  );
}
