import { Mail, MapPin, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';

const currentYear = new Date().getFullYear();

const quickLinks = [
  { label: 'Home', href: '/' },
  { label: 'Clinic Services', href: '/services' },
  { label: 'Appointments', href: '/appointments' },
  { label: 'About Us', href: '/about' },
  { label: 'Contact Us', href: '/contact' },
];

const clinicLinks = [
  { label: 'Book an Appointment', href: '/appointments' },
  { label: 'Patient Services', href: '/services' },
  { label: 'Patient Portal', href: '/login' },
];

const departmentLinks = [
  { label: 'Card Room', href: '/departments/card-room' },
  { label: 'Examination Room', href: '/departments/examination-room' },
  { label: 'Emergency Room', href: '/departments/emergency-room' },
  { label: 'Laboratory Room', href: '/#department-laboratory-room' },
  { label: 'Dispensary Room', href: '/#department-dispensary-room' },
  { label: 'Injection & Dressing', href: '/#department-injection-and-dressing-room' },
];

const supportLinks = [
  { label: 'Email Support', href: 'mailto:support@clinicmau.org' },
  { label: 'Call the Clinic', href: 'tel:+251583209653' },
  { label: 'Clinic Services', href: '/services' },
  { label: 'Appointments', href: '/appointments' },
];

export default function Footer() {
  return (
    <footer className="bg-[#07152b] text-slate-200">
      <div className="mx-auto grid max-w-7xl gap-x-8 gap-y-9 px-5 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 lg:px-8 xl:grid-cols-6">
        <div id="footer-contact" className="min-w-0 space-y-4 text-sm leading-6">
          <h2 className="text-base font-bold uppercase tracking-wide text-sky-300">Contact Us</h2>
          <p className="font-semibold text-white">MAU Student Clinic</p>
          <p className="flex items-start gap-3">
            <MapPin size={20} className="mt-0.5 shrink-0 text-sky-300" aria-hidden="true" />
            <span>Mekdela Amba University, Ethiopia</span>
          </p>
          <a href="mailto:support@clinicmau.org" className="flex items-center gap-3 hover:text-white">
            <Mail size={20} className="shrink-0 text-sky-300" aria-hidden="true" />
            <span>support@clinicmau.org</span>
          </a>
          <a href="tel:+251583209653" className="flex items-center gap-3 hover:text-white">
            <Phone size={20} className="shrink-0 text-sky-300" aria-hidden="true" />
            <span>+251 583 20 9653</span>
          </a>
        </div>

        <FooterLinkList title="Quick Links" links={quickLinks} />
        <FooterLinkList title="Departments" links={departmentLinks} />
        <FooterLinkList title="Clinic Services" links={clinicLinks} />
        <FooterLinkList title="Help & Support" links={supportLinks} />

        <div className="min-w-0">
          <p className="text-sm leading-6 text-slate-300">
            Our goal is to make accessing clinic services simple, efficient, and patient friendly.
          </p>
          <div className="my-6 border-t border-slate-700" />
          <h2 className="mb-3 text-base font-bold uppercase tracking-wide text-sky-300">Follow Us</h2>
          <p className="text-sm leading-6 text-slate-400">
            Official clinic social media links are not currently available.
          </p>
        </div>
      </div>
      <div className="border-t border-slate-700 px-4 py-4 text-center text-xs text-slate-400">
        © {currentYear} Mekdela Amba University Clinic System. All rights reserved.
      </div>
    </footer>
  );
}

function FooterLinkList({ title, links }) {
  return (
    <nav aria-label={title} className="min-w-0">
      <h2 className="mb-4 text-base font-bold uppercase tracking-wide text-sky-300">{title}</h2>
      <ul className="space-y-2.5 text-sm">
        {links.map(({ label, href }) => (
          <li key={label}>
            {href.startsWith('/') ? (
              <Link to={href} className="transition-colors hover:text-white">
                {label}
              </Link>
            ) : (
              <a href={href} className="transition-colors hover:text-white">
                {label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}