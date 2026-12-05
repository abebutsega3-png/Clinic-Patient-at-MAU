import { Bell, CalendarDays } from 'lucide-react';

const updateAreas = [
  {
    title: 'Clinic announcements',
    description: 'Public clinic notices will be shared here when they are available.',
    icon: Bell,
  },
  {
    title: 'Upcoming events',
    description: 'Confirmed health programs and event dates will be listed here once published.',
    icon: CalendarDays,
  },
];

export default function ClinicUpdatesSection() {
  return (
    <section id="updates" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-9 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Stay informed</p>
          <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Clinic Updates
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            Check here for public notices and confirmed health activities from the clinic.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          {updateAreas.map(({ title, description, icon: Icon }) => (
            <article key={title} className="flex gap-4 border-t border-slate-300 py-6">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-blue-800">
                <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-serif text-lg font-bold text-[#102f5e]">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                <p className="mt-3 text-xs font-medium text-slate-500">
                  No public updates are currently displayed.
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
