import {
  ArrowRight,
  Bandage,
  ContactRound,
  FlaskConical,
  Package,
  Pill,
  Siren,
  Stethoscope,
} from 'lucide-react';
import { Link } from 'react-router-dom';

const clinicDepartments = [
  {
    name: 'Card Room',
    id: 'department-card-room',
    description: 'Patient registration, clinic cards, and visit records.',
    icon: ContactRound,
    href: '/departments/card-room',
  },
  {
    name: 'Examination Room',
    id: 'department-examination-room',
    description: 'Clinical assessment and consultation for student health concerns.',
    icon: Stethoscope,
    href: '/departments/examination-room',
  },
  {
    name: 'Laboratory Room',
    id: 'department-laboratory-room',
    description: 'Laboratory testing requested as part of clinical care.',
    icon: FlaskConical,
    href: '/services#laboratory-services',
  },
  {
    name: 'Dispensary Room',
    id: 'department-dispensary-room',
    description: 'Prescription dispensing and medication guidance.',
    icon: Package,
    href: '/services#pharmacy-services',
  },
  {
    name: 'Injection and Dressing Room',
    id: 'department-injection-and-dressing-room',
    description: 'Prescribed injections and wound dressing care.',
    icon: Bandage,
    href: '/services#medical-services',
  },
  {
    name: 'Emergency Room',
    id: 'department-emergency-room',
    description: 'Initial assessment and care for urgent medical concerns.',
    icon: Siren,
    href: '/departments/emergency-room',
  },
  {
    name: 'Drug Store',
    id: 'department-drug-store',
    description: 'Clinic medicines and medical supplies.',
    icon: Pill,
  },
];

export default function HomeCareUnitsSection() {
  return (
    <section id="departments" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-9 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Find the right care</p>
            <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
              Clinic Departments
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
              Explore the clinic units and follow the care route recommended by clinic staff.
            </p>
          </div>
          <Link
            to="/services"
            className="inline-flex shrink-0 items-center gap-2 text-sm font-bold text-blue-800 hover:text-blue-600"
          >
            Explore clinic services <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clinicDepartments.map(({ name, id, description, icon: Icon, href }) => (
            <li
              id={id}
              key={name}
              className="flex min-h-52 flex-col border border-slate-200 bg-white p-5 transition-colors hover:border-blue-300 sm:p-6"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-800">
                <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-serif text-lg font-bold text-[#102f5e]">{name}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{description}</p>
              {href && (
                <Link
                  to={href}
                  className="mt-4 inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-blue-800 hover:text-blue-600"
                >
                  Learn More <ArrowRight size={15} aria-hidden="true" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
