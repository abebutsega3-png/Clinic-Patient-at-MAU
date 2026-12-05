import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, Mail, Menu, Phone, ShieldPlus, UserRound, X } from 'lucide-react';

const departments = [
  { label: 'Card Room', id: 'department-card-room', href: '/departments/card-room' },
  { label: 'Emergency Room', id: 'department-emergency-room', href: '/departments/emergency-room' },
  { label: 'Examination Room', id: 'department-examination-room', href: '/departments/examination-room' },
  { label: 'Laboratory Room', id: 'department-laboratory-room' },
  { label: 'Injection and Dressing Room', id: 'department-injection-and-dressing-room' },
  { label: 'Dispensary Room', id: 'department-dispensary-room' },
  { label: 'Drug Store', id: 'department-drug-store' },
];

export default function Navbar() {
  const { pathname, hash } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [departmentsOpen, setDepartmentsOpen] = useState(false);
  const [activeSection, setActiveSection] = useState(hash.slice(1));

  useEffect(() => {
    const updateActiveSection = () => {
      if (pathname !== '/') {
        setActiveSection('');
        return;
      }

      const headerHeight = document.querySelector('header')?.offsetHeight || 0;
      const activationLine = window.scrollY + headerHeight + 24;
      const sections = ['departments', 'services', 'contact']
        .map((id) => document.getElementById(id))
        .filter(Boolean);
      const currentSection = sections
        .filter((section) => section.getBoundingClientRect().top + window.scrollY <= activationLine)
        .at(-1);

      setActiveSection(currentSection?.id || '');
    };

    updateActiveSection();
    window.addEventListener('scroll', updateActiveSection, { passive: true });
    window.addEventListener('resize', updateActiveSection);
    return () => {
      window.removeEventListener('scroll', updateActiveSection);
      window.removeEventListener('resize', updateActiveSection);
    };
  }, [hash, pathname]);

  const isActive = (href) => {
    if (href === '/') return pathname === '/' && !activeSection;
    if (href === '/about') return pathname === '/about';
    if (href === '/services') return pathname === '/services';
    if (href === '/contact') return pathname === '/contact';
    if (href === '/#departments') return pathname === '/' && activeSection === 'departments';
    if (href === '/#services') return pathname === '/' && activeSection === 'services';
    if (href === '/#contact') return pathname === '/' && activeSection === 'contact';
    return false;
  };

  return (
    <header className="sticky top-0 z-50">
      <div className="bg-[#58a5f5] text-white">
        <div className="mx-auto flex min-h-8 max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 text-[11px] sm:px-6 sm:text-xs lg:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:gap-x-5">
            <a href="tel:+251583209653" className="inline-flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-blue-950">
              <Phone size={13} aria-hidden="true" />
              +251 583 20 9653
            </a>
            <a href="mailto:support@clinicmau.org" className="inline-flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-blue-950">
              <Mail size={13} aria-hidden="true" />
              support@clinicmau.org
            </a>
          </div>
          <div className="ml-auto flex items-center gap-4">
            <Link to="/login" className="inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-blue-950">
              <UserRound size={15} aria-hidden="true" />
              <span>Staff Login</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="relative border-b border-slate-100 bg-white">
        <div className="mx-auto flex min-h-[84px] max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:gap-6 lg:px-8">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-3"
            aria-label="Mekdela Amba University Clinic home"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
              <ShieldPlus size={27} aria-hidden="true" />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-bold text-[#102f5e] sm:text-base">
                Mekdela Amba University
              </span>
              <span className="block text-xs font-medium text-sky-600 sm:text-sm">Student Clinic System</span>
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-4 lg:flex xl:gap-6">
            <Link
              to="/"
              aria-current={isActive('/') ? 'page' : undefined}
              className={`border-b-2 px-0.5 py-2 text-sm transition-colors hover:border-blue-600 hover:text-blue-700 ${
                isActive('/')                 ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-slate-700'
              }`}
            >
              Home
            </Link>
            <Link
              to="/about"
              aria-current={isActive('/about') ? 'page' : undefined}
              className={`border-b-2 px-0.5 py-2 text-sm transition-colors hover:border-blue-600 hover:text-blue-700 ${
                isActive('/about') ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-slate-700'
              }`}
            >
              About Us
            </Link>
            <div className="relative">
              <button
                type="button"
                aria-expanded={departmentsOpen}
                onClick={() => setDepartmentsOpen((open) => !open)}
                className={`inline-flex items-center gap-1 border-b-2 px-0.5 py-2 text-sm transition-colors hover:border-blue-600 hover:text-blue-700 ${
                  isActive('/#departments') ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-slate-700'
                }`}
              >
                Departments
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              {departmentsOpen && (
                <div className="absolute left-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                  {departments.map(({ label, id, href }) => (
                    href ? (
                      <Link
                        key={id}
                        to={href}
                        onClick={() => setDepartmentsOpen(false)}
                        className="block rounded-lg px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700"
                      >
                        {label}
                      </Link>
                    ) : (
                      <a
                        key={id}
                        href={`/#${id}`}
                        onClick={() => setDepartmentsOpen(false)}
                        className="block rounded-lg px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700"
                      >
                        {label}
                      </a>
                    )
                  ))}
                </div>
              )}
            </div>
            <Link
              to="/services"
              aria-current={isActive('/services') ? 'page' : undefined}
              className={`border-b-2 px-0.5 py-2 text-sm transition-colors hover:border-blue-600 hover:text-blue-700 ${
                isActive('/services') ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-slate-700'
              }`}
            >
              Services
            </Link>
            <Link
              to="/contact"
              aria-current={isActive('/contact') ? 'page' : undefined}
              className={`border-b-2 px-0.5 py-2 text-sm transition-colors hover:border-blue-600 hover:text-blue-700 ${
                isActive('/contact') ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-slate-700'
              }`}
            >
              Contact Us
            </Link>
          </nav>

          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="rounded-lg p-2 text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700 lg:hidden"
          >
            {mobileMenuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          </button>

          {mobileMenuOpen && (
            <nav
              aria-label="Mobile navigation"
              className="absolute left-0 right-0 top-full flex flex-col border-t border-blue-100 bg-white px-4 py-3 shadow-lg lg:hidden"
            >
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-blue-50 hover:text-blue-700 ${isActive('/') ? 'text-blue-700' : 'text-slate-700'}`}
              >
                Home
              </Link>
              <Link
                to="/about"
                aria-current={isActive('/about') ? 'page' : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-blue-50 hover:text-blue-700 ${isActive('/about') ? 'text-blue-700' : 'text-slate-700'}`}
              >
                About Us
              </Link>
              <button
                type="button"
                aria-expanded={departmentsOpen}
                onClick={() => setDepartmentsOpen((open) => !open)}
                className="flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                Departments
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              {departmentsOpen && (
                <div className="ml-3 border-l border-blue-100 pl-2">
                  {departments.map(({ label, id, href }) => (
                    href ? (
                      <Link
                        key={id}
                        to={href}
                        onClick={() => {
                          setDepartmentsOpen(false);
                          setMobileMenuOpen(false);
                        }}
                        className="block rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                      >
                        {label}
                      </Link>
                    ) : (
                      <a
                        key={id}
                        href={`/#${id}`}
                        onClick={() => {
                          setDepartmentsOpen(false);
                          setMobileMenuOpen(false);
                        }}
                        className="block rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                      >
                        {label}
                      </a>
                    )
                  ))}
                </div>
              )}
              <Link
                to="/services"
                aria-current={isActive('/services') ? 'page' : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-blue-50 hover:text-blue-700 ${isActive('/services') ? 'text-blue-700' : 'text-slate-700'}`}
              >
                Services
              </Link>
              <Link
                to="/contact"
                aria-current={isActive('/contact') ? 'page' : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-blue-50 hover:text-blue-700 ${isActive('/contact') ? 'text-blue-700' : 'text-slate-700'}`}
              >
                Contact Us
              </Link>
            </nav>
          )}
        </div>
      </div>
    </header>
  );
}
