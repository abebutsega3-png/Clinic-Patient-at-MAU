import { MessageSquareText } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function ClinicCommunitySection() {
  return (
    <section className="bg-white px-4 py-14 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 border-y border-slate-200 py-8 sm:flex-row sm:items-center">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-800">
            <MessageSquareText size={22} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Community</p>
            <h2 className="mt-1 font-serif text-2xl font-bold text-[#102f5e]">
              Student &amp; university community
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              No public testimonials are displayed here. Contact clinic support with questions or feedback.
            </p>
          </div>
        </div>
        <Link
          to="/contact"
          className="inline-flex shrink-0 items-center justify-center border border-blue-800 px-5 py-3 text-sm font-semibold text-blue-800 transition-colors hover:bg-blue-800 hover:text-white"
        >
          Contact clinic support
        </Link>
      </div>
    </section>
  );
}
