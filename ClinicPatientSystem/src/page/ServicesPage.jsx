import {
  ArrowRight,
  Bandage,
  BookOpenText,
  Boxes,
  ClipboardCheck,
  ClipboardPlus,
  ExternalLink,
  HeartPulse,
  Pill,
  RefreshCw,
  ShieldCheck,
  Siren,
  Stethoscope,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import Navbar from '../components/homedashboared/Navbar.jsx';
import Footer from '../components/homedashboared/Footer.jsx';
import PatientJourneySection from '../components/homedashboared/PatientJourneySection.jsx';

const serviceHeroImage =
  'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1800&q=85';
const laboratoryImage =
  'https://images.unsplash.com/photo-1579154204601-01588f351e67?auto=format&fit=crop&w=1200&q=85';

const medicalServices = [
  {
    title: 'Student Registration',
    description: 'The Card Room is the starting point for patient registration and medical card support.',
    icon: ClipboardPlus,
    points: [
      'Register students and collect patient information.',
      'Prepare and manage medical cards.',
      'Maintain patient registration records.',
    ],
  },
  {
    title: 'Medical Consultation',
    description: 'The Examination Room assesses health concerns and recommends appropriate next steps.',
    icon: Stethoscope,
    points: [
      'Medical examination and symptom assessment.',
      'Review relevant medical history.',
      'Clinical assessment, diagnosis, and treatment recommendations.',
    ],
  },
  {
    title: 'Emergency Care',
    description: 'Emergency patients are directed to the Emergency Room for initial assessment and care.',
    icon: Siren,
    points: [
      'Initial assessment of emergency patients.',
      'Immediate first aid and necessary emergency care.',
      'Referral when additional treatment is required.',
    ],
  },
  {
    title: 'Injection and Wound Dressing',
    description: 'Nursing procedures are provided according to an authorized medical order and clinical need.',
    icon: Bandage,
    points: [
      'Injections based on authorized medical orders.',
      'Wound cleaning and dressing.',
      'Basic wound care by qualified healthcare professionals.',
    ],
  },
];

const laboratorySteps = [
  'Laboratory test request from the requesting Examination Room or Emergency Room.',
  'Sample collection as required for the requested test.',
  'Laboratory testing and result preparation.',
  'Results returned to the room that requested the tests.',
];

const healthEducationTopics = [
  { title: 'Health awareness', icon: HeartPulse },
  { title: 'Disease prevention', icon: ShieldCheck },
  { title: 'Personal hygiene', icon: ClipboardCheck },
  { title: 'Healthy lifestyle', icon: RefreshCw },
  { title: 'Student health information', icon: BookOpenText },
];

function ServicesHero() {
  return (
    <section className="relative isolate overflow-hidden bg-[#102f5e]">
      <img
        src={serviceHeroImage}
        alt="Healthcare professionals in a clinical setting"
        className="absolute inset-0 h-full w-full object-cover"
        fetchPriority="high"
      />
      <div className="absolute inset-0 bg-[#102f5e]/75" aria-hidden="true" />
      <div className="relative mx-auto flex min-h-[330px] max-w-7xl items-center px-4 py-16 sm:px-6 lg:min-h-[390px] lg:px-8">
        <div className="max-w-3xl text-white">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-sky-200">
            Mekdela Amba University Student Clinic
          </p>
          <h1 className="mt-3 font-serif text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl">
            Our Healthcare Services
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-blue-50 sm:text-lg">
            Supporting the university community with organized, patient-centered healthcare and clear
            guidance through each step of a clinic visit.
          </p>
          <a
            href="#medical-services"
            className="mt-7 inline-flex items-center gap-2 bg-white px-5 py-3 text-sm font-bold text-[#102f5e] transition-colors hover:bg-blue-50"
          >
            Explore services <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}

function ServicesIntroduction() {
  return (
    <section id="laboratory-services" className="scroll-mt-32 bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-14">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Care at MAU</p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            About Our Services
          </h2>
        </div>
        <div className="space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
          <p>
            Mekdela Amba University Student Clinic provides healthcare services for students and the
            university community through its patient registration, examination, laboratory, emergency,
            dispensary, and injection and dressing care processes.
          </p>
          <p>
            Care is guided by the patient&apos;s needs and the clinical team&apos;s assessment. Patients are
            directed only to the services needed for their condition; the sequence can vary from one
            visit to another.
          </p>
        </div>
      </div>
    </section>
  );
}

function MedicalServicesSection() {
  return (
    <section id="medical-services" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Patient Care"
          title="Medical Services"
          description="Services are provided according to clinical assessment, appropriate medical direction, and the patient's needs."
        />
        <div className="mt-8 grid gap-x-10 sm:grid-cols-2">
          {medicalServices.map(({ title, description, icon: Icon, points }, index) => (
            <article key={title} className="border-t border-slate-300 py-6 sm:px-3">
              <div className="flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-blue-800">
                  <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-blue-700">
                    Service {String(index + 1).padStart(2, '0')}
                  </p>
                  <h3 className="mt-1 font-serif text-xl font-bold text-[#102f5e]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                </div>
              </div>
              <ul className="mt-4 space-y-2 pl-16">
                {points.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-sm leading-6 text-slate-700">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-700" aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function LaboratoryServicesSection() {
  return (
    <section className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-14">
        <div className="overflow-hidden bg-blue-50">
          <img
            src={laboratoryImage}
            alt="Laboratory equipment used for clinical testing"
            className="aspect-[4/3] w-full object-cover"
            loading="lazy"
          />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Diagnostic Support</p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Laboratory Services
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            Laboratory services follow a request from the clinical room and support the care decision
            made by the requesting team.
          </p>
          <ol className="mt-6 space-y-4">
            {laboratorySteps.map((step, index) => (
              <li key={step} className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-800">
                  {index + 1}
                </span>
                <span className="pt-0.5 text-sm leading-6 text-slate-700">{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-5 border-l-2 border-blue-300 pl-4 text-sm leading-6 text-slate-600">
            Results return to the Examination Room or Emergency Room that requested the tests.
          </p>
        </div>
      </div>
    </section>
  );
}

function PharmacyServicesSection() {
  return (
    <section id="pharmacy-services" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Medicines and Supply"
          title="Pharmacy and Medicine Store Services"
          description="Patient-facing medication dispensing and internal medicine stock management are separate clinic functions."
        />
        <div className="mt-8 grid gap-8 lg:grid-cols-2">
          <article className="border-t-2 border-blue-700 bg-white p-5 sm:p-7">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-800">
                <Pill size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-blue-700">For patients</p>
                <h3 className="mt-1 font-serif text-xl font-bold text-[#102f5e]">
                  Medication and Dispensing
                </h3>
              </div>
            </div>
            <ul className="mt-5 space-y-3 pl-1">
              <FeatureItem>Dispensing prescribed medicines to patients.</FeatureItem>
              <FeatureItem>Explaining medicine usage instructions.</FeatureItem>
              <FeatureItem>Recording medicine dispensing.</FeatureItem>
            </ul>
          </article>

          <article className="border-t-2 border-slate-400 bg-white p-5 sm:p-7">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <Boxes size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-500">Internal clinic operation</p>
                <h3 className="mt-1 font-serif text-xl font-bold text-[#102f5e]">
                  Medicine Store and Inventory Management
                </h3>
              </div>
            </div>
            <ul className="mt-5 space-y-3 pl-1">
              <FeatureItem>Receive and record medicines.</FeatureItem>
              <FeatureItem>Manage stock quantities and monitor medicine availability.</FeatureItem>
              <FeatureItem>Track expiry dates and low-stock medicines.</FeatureItem>
              <FeatureItem>Organize and store medicines properly.</FeatureItem>
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}

function HealthEducationSection() {
  return (
    <section className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Prevention and Awareness"
          title="Health Education"
          description="Health information supports informed choices and complements care from qualified clinic professionals."
        />
        <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-5">
          {healthEducationTopics.map(({ title, icon: Icon }) => (
            <li key={title} className="border-t border-slate-200 pt-5">
              <Icon size={23} className="text-blue-800" strokeWidth={1.8} aria-hidden="true" />
              <h3 className="mt-3 font-semibold leading-6 text-[#102f5e]">{title}</h3>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ReferralFollowUpSection() {
  return (
    <section className="bg-[#eaf2fb] px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Continuity of Care</p>
          <h2 className="mt-2 font-serif text-2xl font-bold text-[#102f5e] sm:text-3xl">
            Medical Referral and Follow-up
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-700 sm:text-base">
            When additional care is needed, clinic staff may refer a patient to an external hospital
            or specialized healthcare facility. Follow-up visits and review of previous patient
            medical records help inform continuing care.
          </p>
        </div>
        <Link
          to="/departments/examination-room"
          className="inline-flex shrink-0 items-center gap-2 font-semibold text-blue-800 hover:text-blue-600"
        >
          Learn about the Examination Room <ExternalLink size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function FeatureItem({ children }) {
  return (
    <li className="flex items-start gap-2 text-sm leading-6 text-slate-700">
      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-700" aria-hidden="true" />
      {children}
    </li>
  );
}

function SectionHeading({ eyebrow, title, description }) {
  return (
    <header className="max-w-3xl">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">{eyebrow}</p>
      <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">{title}</h2>
      {description && <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">{description}</p>}
    </header>
  );
}

export default function ServicesPage() {
  return (
    <div className="min-h-screen">
      <Navbar />
      <main>
        <ServicesHero />
        <ServicesIntroduction />
        <MedicalServicesSection />
        <LaboratoryServicesSection />
        <PharmacyServicesSection />
        <HealthEducationSection />
        <ReferralFollowUpSection />
        <PatientJourneySection />
      </main>
      <Footer />
    </div>
  );
}
