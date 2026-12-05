import {
  Activity,
  ArrowRight,
  Bandage,
  BadgeCheck,
  Building2,
  ClipboardCheck,
  ClipboardPlus,
  ExternalLink,
  FlaskConical,
  HeartHandshake,
  HeartPulse,
  LockKeyhole,
  Pill,
  ShieldCheck,
  Siren,
  Stethoscope,
  Target,
  UsersRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import clinicBuildingImage from '../../assets/image5.png';
import campusWalkImage from '../../assets/image6.png';
import { clinicServices } from '../../data/clinicServices.js';
import PatientJourneySection from './PatientJourneySection.jsx';

const clinicDepartments = [
  {
    name: 'Card Room',
    description: 'Patient registration and medical card management.',
    icon: ClipboardPlus,
  },
  {
    name: 'Examination Room',
    description: 'Patient examination and medical consultation.',
    icon: Stethoscope,
  },
  {
    name: 'Laboratory Room',
    description: 'Laboratory requests, sample collection, and test results.',
    icon: FlaskConical,
  },
  {
    name: 'Dispensary Room',
    description: 'Dispensing prescribed medication.',
    icon: Pill,
  },
  {
    name: 'Emergency Room',
    description: 'Urgent medical assessment and emergency care.',
    icon: Siren,
  },
  {
    name: 'Injection & Dressing Room',
    description: 'Prescribed injections, wound dressing, and related nursing procedures.',
    icon: Bandage,
  },
];

const coreValues = [
  {
    name: 'Compassion',
    description: 'Respond to each person with care and understanding.',
    icon: HeartHandshake,
  },
  {
    name: 'Respect',
    description: 'Treat every patient with dignity and consideration.',
    icon: UsersRound,
  },
  {
    name: 'Professionalism',
    description: 'Provide care with responsibility and professional conduct.',
    icon: BadgeCheck,
  },
  {
    name: 'Confidentiality',
    description: 'Handle personal health information with discretion.',
    icon: LockKeyhole,
  },
  {
    name: 'Patient Safety',
    description: 'Keep safety in mind throughout the care process.',
    icon: ShieldCheck,
  },
  {
    name: 'Accountability',
    description: 'Act responsibly and communicate clearly about care.',
    icon: ClipboardCheck,
  },
];

const healthcareServices = [
  {
    title: 'Patient Registration',
    source: 'Patient Registration',
    icon: ClipboardPlus,
  },
  {
    title: 'Medical Consultation',
    source: 'General Medical Consultation',
    icon: Stethoscope,
  },
  {
    title: 'Laboratory Testing',
    source: 'Laboratory Testing',
    icon: FlaskConical,
  },
  {
    title: 'Emergency Care',
    source: 'Emergency Care',
    icon: Siren,
  },
  {
    title: 'Medication and Dispensing',
    source: 'Medication Service',
    icon: Pill,
  },
  {
    title: 'Injection and Wound Dressing',
    source: 'Injection & Wound Care',
    icon: Bandage,
  },
  {
    title: 'Medical Referral',
    source: 'Referral & Medical Certificate',
    icon: ExternalLink,
  },
].map((service) => ({
  ...service,
  description: clinicServices.find(({ title }) => title === service.source)?.description || '',
}));

const objectives = [
  'Provide accessible healthcare services to the university community.',
  'Improve the organization of patient care.',
  'Support early identification and treatment of health problems.',
  'Maintain accurate and confidential patient medical records.',
  'Improve coordination among clinic departments.',
  'Promote health awareness and disease prevention.',
];

const mission =
  'To provide accessible, quality, timely, and patient-centered healthcare services that support the health and wellbeing of the Mekdela Amba University community.';
const vision =
  'To become a trusted university clinic recognized for quality healthcare, professional service, and commitment to student wellbeing.';

const phoneNumber = '+251583209653';
const clinicEmail = 'support@clinicmau.org';

const formatScheduleTime = (time) => {
  const [hour, minute] = time.split(':').map(Number);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
};

function AboutHero() {
  return (
    <section aria-labelledby="about-title" className="bg-white px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-14">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
            About Our Clinic
          </p>
          <h1 id="about-title" className="mt-3 font-serif text-3xl font-bold leading-tight text-[#102f5e] sm:text-4xl lg:text-5xl">
            About Mekdela Amba University Student Clinic
          </h1>
          <p className="mt-4 text-lg leading-7 text-slate-600">
            Supporting student health and wellbeing through accessible and quality healthcare services.
          </p>
          <p className="mt-4 text-sm leading-7 text-slate-600 sm:text-base">
            Mekdela Amba University Student Clinic is dedicated to supporting the health and wellbeing of
            the university community through organized healthcare services, medical consultation,
            laboratory services, emergency care, and patient-centered support.
          </p>
          <Link
            to="/#departments"
            className="mt-6 inline-flex items-center gap-2 bg-blue-800 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-900"
          >
            Explore clinic departments <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="overflow-hidden bg-blue-50">
          <img
            src={clinicBuildingImage}
            alt="A campus building at Mekdela Amba University"
            className="aspect-[4/3] w-full object-cover"
            fetchPriority="high"
          />
        </div>
      </div>
    </section>
  );
}

function BackgroundSection() {
  return (
    <section className="bg-[#f5f8fc] px-4 py-12 sm:px-6 sm:py-14 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <div className="overflow-hidden bg-blue-50">
          <img
            src={campusWalkImage}
            alt="A walkway on the Mekdela Amba University campus"
            className="aspect-[16/10] w-full object-cover"
            loading="lazy"
          />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Background of the Clinic</p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Supporting health in a university environment
          </h2>
          <div className="mt-4 space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
            <p>
              Access to healthcare is an important part of a supportive university environment.
              Students and members of the university community need a clear way to seek attention
              when health concerns arise.
            </p>
            <p>
              The clinic provides an organized point of access for registration, assessment, and
              appropriate clinical services. Timely attention can help people understand their next
              steps and connect with the care that is available to them.
            </p>
            <p>
              Its approach is centered on accessible services, respectful communication, and
              coordination among the clinic&apos;s departments. No establishment date or historical
              milestones are stated here because verified information was not available.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function MissionVisionObjectivesSection() {
  return (
    <section className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Our Direction</p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Mission, Vision and Objectives
          </h2>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <article className="border border-blue-100 bg-blue-50/60 p-6 sm:p-8">
            <Target size={28} className="text-blue-800" strokeWidth={1.8} aria-hidden="true" />
            <h3 className="mt-4 font-serif text-2xl font-bold text-[#102f5e]">Our Mission</h3>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">{mission}</p>
          </article>
          <article className="border border-slate-200 bg-slate-50 p-6 sm:p-8">
            <Building2 size={28} className="text-blue-800" strokeWidth={1.8} aria-hidden="true" />
            <h3 className="mt-4 font-serif text-2xl font-bold text-[#102f5e]">Our Vision</h3>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">{vision}</p>
          </article>
        </div>
        <div className="mt-8 border-t border-slate-200 pt-7">
          <h3 className="font-serif text-2xl font-bold text-[#102f5e]">Objectives</h3>
          <ul className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {objectives.map((objective) => (
              <li key={objective} className="flex items-start gap-3 text-sm leading-6 text-slate-700">
                <BadgeCheck size={18} className="mt-0.5 shrink-0 text-blue-800" aria-hidden="true" />
                {objective}
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-5 text-xs leading-5 text-slate-500">
          The mission, vision, and objectives above are proposed clinic statements. They are not verified
          official Mekdela Amba University policy statements.
        </p>
      </div>
    </section>
  );
}

function CoreValuesSection() {
  return (
    <section className="bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading eyebrow="What Guides Us" title="Our Core Values" />
        <div className="mt-8 grid gap-x-7 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {coreValues.map(({ name, description, icon: Icon }) => (
            <article key={name} className="flex gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-blue-800">
                <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-serif text-lg font-bold text-[#102f5e]">{name}</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function DepartmentsSection() {
  return (
    <section className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Clinic Organization"
          title="Departments and Organizational Structure"
          description="The Student Clinic coordinates care through six internal departments. This service structure describes the units involved in patient care; it does not imply a staff reporting hierarchy."
        />
        <div className="mx-auto mt-7 flex max-w-md flex-col items-center">
          <div className="flex items-center gap-3 border border-blue-200 bg-blue-50 px-5 py-3 text-center">
            <Building2 size={21} className="shrink-0 text-blue-800" aria-hidden="true" />
            <span className="text-sm font-bold text-[#102f5e]">Mekdela Amba University Student Clinic</span>
          </div>
          <span className="h-7 w-px bg-blue-300" aria-hidden="true" />
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clinicDepartments.map(({ name, description, icon: Icon }) => (
            <article key={name} className="flex gap-4 border-t border-slate-200 py-5 sm:p-5">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-800">
                <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-serif text-lg font-bold text-[#102f5e]">{name}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function HealthcareServicesSection() {
  return (
    <section className="bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Care and Support"
          title="Our Healthcare Services"
          description="Services are provided according to the patient's needs and clinical assessment."
        />
        <div className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {healthcareServices.map(({ title, description, icon: Icon }) => (
            <article key={title} className="flex gap-4 border-t border-slate-200 py-5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-blue-800">
                <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-serif font-bold text-[#102f5e]">{title}</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function StudentWellbeingSection() {
  return (
    <section className="bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
            University Community
          </p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Student wellbeing matters
          </h2>
          <div className="mt-4 space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
            <p>
              Health and learning are closely connected. When students can seek support for health
              concerns, it can help them focus on their studies and participate in campus life.
            </p>
            <p>
              Health awareness and prevention help people make informed choices and recognize when
              to seek professional care. The clinic supports this by providing a point of access to
              healthcare services and guidance for the university community.
            </p>
          </div>
          <Link
            to="/#health-resources"
            className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-blue-800 hover:text-blue-600"
          >
            Explore health resources <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <article className="border border-slate-200 bg-white p-5">
            <HeartPulse size={23} className="text-blue-800" aria-hidden="true" />
            <h3 className="mt-3 font-semibold text-[#102f5e]">Health and learning</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Access to support contributes to a more informed and health-aware campus community.
            </p>
          </article>
          <article className="border border-slate-200 bg-white p-5">
            <Activity size={23} className="text-blue-800" aria-hidden="true" />
            <h3 className="mt-3 font-semibold text-[#102f5e]">Awareness and prevention</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Practical health information can help people know when and where to seek care.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

function ContactLocationSection({ overview, loading, error }) {
  const workingHours = overview?.workingHours;
  const hoursConfigured = Boolean(overview?.workingHoursConfigured);

  return (
    <section id="about-contact" className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Get in Touch"
          title="Contact and Location"
          description="For current service availability or directions, contact the clinic before visiting."
        />
        <div className="mt-8 grid gap-8 lg:grid-cols-2">
          <div className="space-y-5">
            <ContactDetail icon={Building2} label="University">
              Mekdela Amba University
            </ContactDetail>
            <ContactDetail icon={Building2} label="Clinic location">
              Tulu Awuliya Campus, Mekdela Amba University, Ethiopia
            </ContactDetail>
            <ContactDetail icon={HeartPulse} label="Clinic phone">
              <a className="text-blue-800 hover:underline" href={`tel:${phoneNumber}`}>{phoneNumber}</a>
            </ContactDetail>
            <ContactDetail icon={Building2} label="Email">
              <a className="text-blue-800 hover:underline" href={`mailto:${clinicEmail}`}>{clinicEmail}</a>
            </ContactDetail>
            <p className="border-l-2 border-blue-300 pl-3 text-xs leading-5 text-slate-500">
              A verified map location link is not available in the project at this time.
            </p>
          </div>

          <div className="border-t border-slate-200 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
            <h3 className="font-serif text-xl font-bold text-[#102f5e]">Working Hours</h3>
            {loading ? (
              <p role="status" className="mt-4 text-sm text-slate-600">Loading the clinic schedule…</p>
            ) : error ? (
              <p role="status" className="mt-4 text-sm text-slate-600">
                Clinic hours are currently unavailable. Please contact the clinic to confirm.
              </p>
            ) : !hoursConfigured ? (
              <p className="mt-4 text-sm leading-6 text-slate-600">
                Current clinic hours have not been published. Please call to confirm before visiting.
              </p>
            ) : workingHours?.allDayService ? (
              <p className="mt-4 text-sm leading-6 text-slate-600">
                All-day clinic service is configured. Contact the clinic to confirm department availability.
              </p>
            ) : (
              <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
                {workingHours?.days?.map(({ day, open, close, closed }) => (
                  <li key={day} className="flex justify-between gap-3 border-b border-slate-100 py-2 text-sm">
                    <span className="font-medium text-slate-700">{day}</span>
                    <span className="text-right text-slate-600">
                      {closed ? 'Closed' : `${formatScheduleTime(open)} – ${formatScheduleTime(close)}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function ContactDetail({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start gap-3">
      <Icon size={19} className="mt-0.5 shrink-0 text-blue-800" strokeWidth={1.8} aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-[#102f5e]">{label}</p>
        <div className="mt-1 text-sm leading-6 text-slate-600">{children}</div>
      </div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, description }) {
  return (
    <header className="max-w-2xl">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">{eyebrow}</p>
      <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">{title}</h2>
      {description && <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">{description}</p>}
    </header>
  );
}

export default function AboutClinicSection({ compact = false, overview, loading, error }) {
  if (compact) {
    return (
      <section id="about" className="scroll-mt-32 bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-14">
          <div className="relative min-h-64 overflow-hidden sm:min-h-80">
            <img
              src={clinicBuildingImage}
              alt="A university campus building"
              className="absolute inset-0 h-full w-full object-cover"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#102f5e]/55 to-transparent" />
            <span className="absolute bottom-4 left-4 bg-white/95 px-4 py-2 text-sm font-semibold text-[#102f5e]">
              Mekdela Amba University
            </span>
          </div>
          <div className="max-w-xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">About the Clinic</p>
            <h2 className="mt-3 font-serif text-3xl font-bold leading-tight text-[#102f5e] sm:text-4xl">
              Care that supports campus life
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-600">
              The MAU Student Clinic helps students and the university community access registration,
              clinical consultation, and guidance through the care process.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Find clinic departments, learn how a visit works, and contact the clinic for information
              about available services.
            </p>
            <Link
              to="/about"
              className="mt-6 inline-flex items-center gap-2 border-b-2 border-blue-700 pb-1 text-sm font-bold text-blue-800 transition-colors hover:text-blue-600"
            >
              Read more about the clinic <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      <AboutHero />
      <BackgroundSection />
      <MissionVisionObjectivesSection />
      <CoreValuesSection />
      <DepartmentsSection />
      <HealthcareServicesSection />
      <PatientJourneySection />
      <StudentWellbeingSection />
      <ContactLocationSection overview={overview} loading={loading} error={error} />
    </>
  );
}
