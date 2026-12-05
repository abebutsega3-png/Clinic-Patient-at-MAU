import { HeartPulse, Leaf, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';

const resources = [
  {
    title: 'Everyday hygiene',
    description: 'Wash hands with soap and clean water and help keep shared campus spaces clean.',
    icon: Sparkles,
  },
  {
    title: 'Preventive care',
    description: 'Ask clinic staff about preventive care and health checks that may suit your needs.',
    icon: ShieldCheck,
  },
  {
    title: 'Mental wellness',
    description: 'Reach out to someone you trust or a qualified health professional when you need support.',
    icon: HeartPulse,
  },
  {
    title: 'Healthy routines',
    description: 'Regular movement, adequate rest, and varied meals can support general wellbeing.',
    icon: Leaf,
  },
];

export default function ClinicResourcesSection() {
  return (
    <section id="health-resources" className="scroll-mt-32 bg-white px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-9 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Wellbeing on campus</p>
            <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
              Health Education and Resources
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
              Everyday health reminders for the university community. For personal medical advice,
              please speak with a qualified clinic professional.
            </p>
          </div>
          <Link
            to="/contact"
            className="inline-flex shrink-0 items-center border-b-2 border-blue-700 pb-1 text-sm font-bold text-blue-800 hover:text-blue-600"
          >
            Contact clinic support
          </Link>
        </div>

        <div className="grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
          {resources.map(({ title, description, icon: Icon }) => (
            <article key={title} className="border-t border-slate-200 pt-5">
              <Icon size={25} className="text-blue-800" strokeWidth={1.8} aria-hidden="true" />
              <h3 className="mt-4 font-serif text-lg font-bold text-[#102f5e]">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
