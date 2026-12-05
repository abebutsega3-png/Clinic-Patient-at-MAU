import { PhoneCall } from 'lucide-react';
import { Link } from 'react-router-dom';
import { clinicServices } from '../../data/clinicServices.js';

export default function ServicesSection({ emergencyPhone }) {
  const phoneHref = emergencyPhone?.replace(/[^\d+]/g, '');

  return (
    <section id="services" className="scroll-mt-32 bg-white px-4 py-16 text-slate-800 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-9 max-w-2xl space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Care and support</p>
          <h2 className="font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Clinic Services
          </h2>
          <p className="text-sm leading-6 text-slate-600 sm:text-base">
            Learn about the services available through the clinic and ask staff for guidance on where to begin.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {clinicServices.map(({ title, description, icon: Icon, emergency }) => (
            <article
              key={title}
              className={`flex gap-4 border-t p-5 ${
                emergency
                  ? 'border-rose-200'
                  : 'border-slate-200'
              }`}
            >
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
                  emergency ? 'bg-rose-50 text-rose-700' : 'bg-blue-50 text-blue-800'
                }`}>
                <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-serif font-bold text-[#102f5e]">{title}</h3>
                  {emergency && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
                      Urgent care
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">{description}</p>
                {emergency && phoneHref && (
                  <a
                    href={`tel:${phoneHref}`}
                    className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-blue-800 hover:text-blue-600"
                  >
                    <PhoneCall size={15} aria-hidden="true" />
                    Call the clinic
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
        <Link
          to="/services"
          className="mt-8 inline-flex items-center gap-2 border-b-2 border-blue-700 pb-1 text-sm font-bold text-blue-800 transition-colors hover:text-blue-600"
        >
          View all healthcare services
        </Link>
      </div>
    </section>
  );
}
