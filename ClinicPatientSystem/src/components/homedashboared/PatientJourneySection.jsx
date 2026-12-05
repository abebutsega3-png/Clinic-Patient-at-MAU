import {
  ArrowDown,
  Bandage,
  ContactRound,
  ExternalLink,
  FlaskConical,
  Pill,
  Siren,
  Stethoscope,
} from 'lucide-react';

const nextDestinations = [
  {
    title: 'Laboratory Room',
    description: 'Complete laboratory tests requested by the clinician.',
    type: 'Internal clinic',
    icon: FlaskConical,
  },
  {
    title: 'Referral',
    description: 'Continue care at an external healthcare facility or with a specialist.',
    type: 'External care',
    icon: ExternalLink,
  },
  {
    title: 'Dispensary Room',
    description: 'Receive prescribed medication and instructions.',
    type: 'Internal clinic',
    icon: Pill,
  },
  {
    title: 'Injection & Dressing Room',
    description: 'Receive prescribed injections, wound dressing, or related nursing care.',
    type: 'Internal clinic',
    icon: Bandage,
  },
];

function DestinationBranches({ room, icon: RoomIcon, tone }) {
  const assessmentDescription = tone === 'emergency'
    ? 'After emergency assessment or treatment'
    : 'After doctor examination';
  const toneStyles = tone === 'emergency'
    ? {
      icon: 'bg-rose-100 text-rose-800',
      line: 'bg-rose-300',
      arrow: 'text-rose-600',
      border: 'border-rose-200',
    }
    : {
      icon: 'bg-blue-100 text-blue-800',
      line: 'bg-blue-300',
      arrow: 'text-blue-700',
      border: 'border-blue-200',
    };

  return (
    <article aria-labelledby={`${tone}-room-title`} className={`border ${toneStyles.border} bg-white`}>
      <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 p-5 sm:p-6">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${toneStyles.icon}`}>
          <RoomIcon size={23} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div className="flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-500">
            {assessmentDescription}
          </p>
          <h3 id={`${tone}-room-title`} className="mt-1 font-serif text-xl font-bold text-[#102f5e] sm:text-2xl">
            {room}
          </h3>
        </div>
        <span className="text-xs font-semibold text-slate-500">Doctor-directed destinations</span>
      </div>

      <ul className="grid gap-x-4 px-4 pb-5 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {nextDestinations.map(({ title, description, type, icon: Icon }) => (
          <li
            key={`${room}-${title}`}
            aria-label={`Route from ${room} to ${title}`}
            className="flex min-w-0 flex-col items-center text-center"
          >
            <span className={`h-6 w-px ${toneStyles.line}`} aria-hidden="true" />
            <ArrowDown size={18} className={`-mt-1 ${toneStyles.arrow}`} aria-hidden="true" />
            <div className="mt-2 flex min-h-40 w-full flex-col items-center border border-slate-200 bg-slate-50 p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-blue-800">
                <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <h4 className="mt-3 font-semibold leading-5 text-[#102f5e]">{title}</h4>
              <p className="mt-2 text-xs leading-5 text-slate-600">{description}</p>
              <span className={`mt-auto pt-3 text-[10px] font-bold uppercase tracking-wider ${
                type === 'External care' ? 'text-amber-700' : 'text-blue-700'
              }`}>
                {type}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

export default function PatientJourneySection() {
  return (
    <section id="how-it-works" className="scroll-mt-32 bg-sky-50 px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">How It Works</p>
          <h2 className="mt-2 font-serif text-3xl font-bold tracking-tight text-[#102f5e] sm:text-4xl">
            Your Clinic Visit, Step by Step
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            Your route depends on your condition and the clinician&apos;s decision. You will only visit the
            services needed for your care.
          </p>
        </header>

        <div className="mx-auto mt-10 max-w-5xl">
          <div className="border border-blue-200 bg-white p-5 sm:p-7">
            <div className="mx-auto flex max-w-md items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-800">
                <ContactRound size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-500">Start here</p>
                <h3 className="mt-1 font-serif text-xl font-bold text-[#102f5e]">Card Room — Registration</h3>
                <p className="mt-1 text-sm leading-5 text-slate-600">
                  Patient registration, medical card preparation, and initial assessment.
                </p>
              </div>
            </div>

            <ol className="mt-5 grid gap-4 sm:grid-cols-2">
              <li aria-label="Normal patient route from Card Room to Examination Room" className="flex flex-col items-center">
                <span className="h-6 w-px bg-blue-300" aria-hidden="true" />
                <ArrowDown size={18} className="-mt-1 text-blue-700" aria-hidden="true" />
                <div className="mt-2 flex w-full items-center gap-3 border border-blue-100 bg-blue-50 p-4">
                  <Stethoscope size={22} className="shrink-0 text-blue-800" aria-hidden="true" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Normal patient</p>
                    <p className="mt-1 font-semibold text-[#102f5e]">Examination Room</p>
                  </div>
                </div>
              </li>
              <li aria-label="Emergency patient route from Card Room to Emergency Room" className="flex flex-col items-center">
                <span className="h-6 w-px bg-rose-300" aria-hidden="true" />
                <ArrowDown size={18} className="-mt-1 text-rose-700" aria-hidden="true" />
                <div className="mt-2 flex w-full items-center gap-3 border border-rose-200 bg-rose-50 p-4">
                  <Siren size={22} className="shrink-0 text-rose-800" aria-hidden="true" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Emergency patient</p>
                    <p className="mt-1 font-semibold text-[#102f5e]">Emergency Room</p>
                  </div>
                </div>
              </li>
            </ol>
          </div>

          <div className="mt-8 space-y-6">
            <DestinationBranches room="Examination Room" icon={Stethoscope} tone="examination" />
            <DestinationBranches room="Emergency Room" icon={Siren} tone="emergency" />
          </div>

          <p className="mt-6 text-center text-xs leading-5 text-slate-600">
            Laboratory results return to the room that requested the tests. Referrals are to external care;
            Dispensary and Injection &amp; Dressing are internal clinic departments. After the required
            care, the patient receives relevant treatment and follow-up instructions.
          </p>
        </div>
      </div>
    </section>
  );
}
