import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bandage,
  Building2,
  ChevronRight,
  Clock3,
  FlaskConical,
  Mail,
  MapPin,
  Phone,
  Pill,
  Send,
  Siren,
  Stethoscope,
} from 'lucide-react';

const clinicPhone = '+251 583 20 9653';
const clinicEmail = 'support@clinicmau.org';
const clinicAddress = 'Mekdela Amba University, Tulu Awuliya Campus, Ethiopia';
const contactHeroImage =
  'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1800&q=85';

const departments = [
  {
    name: 'Card Room',
    description: 'Patient registration, medical card preparation, and initial routing.',
    icon: Building2,
  },
  {
    name: 'Examination Room',
    description: 'Patient examination, clinical assessment, and next-step guidance.',
    icon: Stethoscope,
  },
  {
    name: 'Laboratory Room',
    description: 'Testing requested by the Examination Room or Emergency Room.',
    icon: FlaskConical,
  },
  {
    name: 'Dispensary Room',
    description: 'Dispensing prescribed medication and providing usage instructions.',
    icon: Pill,
  },
  {
    name: 'Emergency Room',
    description: 'Initial assessment and care for patients routed as emergencies.',
    icon: Siren,
  },
  {
    name: 'Injection and Dressing Room',
    description: 'Authorized injection procedures and wound dressing.',
    icon: Bandage,
  },
  {
    name: 'Clinic Administration',
    description: 'General clinic administration and coordination.',
    icon: Building2,
  },
];

const frequentlyAskedQuestions = [
  {
    question: 'How can I register at the Student Clinic?',
    answer:
      'Start at the Card Room for patient registration and medical card preparation. From there, patients are routed according to their needs.',
  },
  {
    question: 'Where is the Student Clinic located?',
    answer: `${clinicAddress}. A verified map pin is not currently available.`,
  },
  {
    question: 'How can I access emergency services?',
    answer:
      'The clinic workflow routes emergency cases from the Card Room to the Emergency Room for assessment. For emergency contact details, use the published clinic contact information above.',
  },
  {
    question: 'How can I contact the clinic?',
    answer: `Call ${clinicPhone}, email ${clinicEmail}, or send a message using the form on this page.`,
  },
  {
    question: 'What should I bring when visiting the clinic?',
    answer:
      'Bring your clinic medical card if one has already been issued. No additional visitor-document requirements are published here.',
  },
];

const formatScheduleTime = (time) => {
  if (typeof time !== 'string' || !/^\d{2}:\d{2}$/.test(time)) return '—';
  const [hour, minute] = time.split(':').map(Number);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
};

function ContactHero() {
  return (
    <section className="relative isolate overflow-hidden bg-[#102f5e]">
      <img
        src={contactHeroImage}
        alt="Healthcare professionals in a clinical setting"
        className="absolute inset-0 h-full w-full object-cover object-center"
        fetchPriority="high"
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[#102f5e]/70" />
      <div className="relative mx-auto flex min-h-[300px] max-w-7xl items-center px-4 py-14 sm:px-6 sm:py-16 lg:min-h-[360px] lg:px-8">
        <div className="max-w-3xl text-white">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-200">
            Mekdela Amba University Student Clinic
          </p>
          <h1 className="mt-3 font-serif text-4xl font-bold tracking-tight sm:text-5xl">
            Contact Us
          </h1>
          <p className="mt-4 text-base leading-7 text-blue-50 sm:text-lg">
            We are here to support your health and wellbeing.
          </p>
        </div>
      </div>
    </section>
  );
}

function ContactInformation({ overview, loading, error }) {
  const workingHours = overview?.workingHours;

  return (
    <section aria-labelledby="contact-information-title" className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Reach the clinic</p>
          <h2 id="contact-information-title" className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Contact Information
          </h2>
        </header>

        <dl className="mt-8 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex items-start gap-4 border-t border-slate-200 py-5">
            <Phone size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <dt className="font-semibold text-[#102f5e]">Phone Number</dt>
              <dd className="mt-1 text-sm leading-6 text-slate-600">
                <a href={`tel:${clinicPhone.replace(/[^\d+]/g, '')}`} className="text-blue-800 hover:underline">
                  {clinicPhone}
                </a>
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-4 border-t border-slate-200 py-5">
            <Mail size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <dt className="font-semibold text-[#102f5e]">Official Email Address</dt>
              <dd className="mt-1 text-sm leading-6 text-slate-600">
                <a href={`mailto:${clinicEmail}`} className="text-blue-800 hover:underline">{clinicEmail}</a>
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-4 border-t border-slate-200 py-5">
            <MapPin size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <dt className="font-semibold text-[#102f5e]">Physical Address</dt>
              <dd className="mt-1 text-sm leading-6 text-slate-600">{clinicAddress}</dd>
            </div>
          </div>

          <div className="flex items-start gap-4 border-t border-slate-200 py-5">
            <Clock3 size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <dt className="font-semibold text-[#102f5e]">Office Working Hours</dt>
              <dd className="mt-1 text-sm leading-6 text-slate-600">
                {loading ? (
                  <span role="status">Loading published clinic hours…</span>
                ) : error ? (
                  <span>Clinic hours are temporarily unavailable.</span>
                ) : overview?.workingHoursConfigured ? (
                  workingHours?.allDayService ? (
                    <span>All-day clinic service is configured.</span>
                  ) : (
                    <ul className="space-y-1">
                      {workingHours?.days?.map(({ day, open, close, closed }) => (
                        <li key={day} className="flex justify-between gap-4">
                          <span>{day}</span>
                          <span>{closed ? 'Closed' : `${formatScheduleTime(open)} – ${formatScheduleTime(close)}`}</span>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <span>Current clinic hours have not been published. Please call to confirm before visiting.</span>
                )}
              </dd>
              <Link to="/working-hours" className="mt-2 inline-flex text-sm font-semibold text-blue-800 hover:underline">
                View working hours
              </Link>
            </div>
          </div>

          <div className="flex items-start gap-4 border-t border-slate-200 py-5">
            <Siren size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <div>
              <dt className="font-semibold text-[#102f5e]">Emergency Contact Information</dt>
              <dd className="mt-1 text-sm leading-6 text-slate-600">
                A separate emergency number is not published. Please call the clinic’s main number above for current assistance.
              </dd>
            </div>
          </div>
        </dl>
      </div>
    </section>
  );
}

function ContactMessageForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState('');
  const [submitError, setSubmitError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const formData = new FormData(form);
    const value = (key) => String(formData.get(key) || '').trim();
    const payload = {
      fullName: value('fullName'),
      studentId: value('studentId') || null,
      email: value('email'),
      phone: value('phone') || null,
      subject: value('subject'),
      message: value('message'),
    };

    setIsSubmitting(true);
    setSubmitError('');
    setSuccess('');

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || `Your message could not be sent (HTTP ${response.status}).`);
      }

      form.reset();
      setSuccess(result.message || 'Your message was sent successfully. The clinic team will review it.');
    } catch (error) {
      setSubmitError(error instanceof TypeError
        ? 'We could not connect to the clinic. Please try again later.'
        : error instanceof Error
          ? error.message
          : 'We could not send your message. Please try again later.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="contact-form-title" className="bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Send us a message</p>
          <h2 id="contact-form-title" className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            How can we help?
          </h2>
          <p className="mt-4 max-w-md text-sm leading-7 text-slate-600">
            Send a general question to the clinic team. Please do not include diagnoses or other sensitive medical information.
          </p>
        </div>

        <form onSubmit={handleSubmit} onChange={() => { setSuccess(''); setSubmitError(''); }} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Full Name <span aria-hidden="true">*</span>
              <input
                name="fullName"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                maxLength={120}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Student ID <span className="font-normal text-slate-500">(Optional)</span>
              <input
                name="studentId"
                type="text"
                autoComplete="off"
                maxLength={50}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Email Address <span aria-hidden="true">*</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Phone Number <span className="font-normal text-slate-500">(Optional)</span>
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                maxLength={30}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              />
            </label>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Subject <span aria-hidden="true">*</span>
            <input
              name="subject"
              type="text"
              required
              minLength={3}
              maxLength={160}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Message <span aria-hidden="true">*</span>
            <textarea
              name="message"
              required
              minLength={5}
              maxLength={4000}
              rows={6}
              className="mt-1.5 w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            />
          </label>

          <p className="text-xs leading-5 text-slate-500">
            This form is for general enquiries. Do not send sensitive medical details or urgent requests.
          </p>
          {submitError && <p role="alert" className="text-sm font-medium text-rose-700">{submitError}</p>}
          {success && <p role="status" className="text-sm font-medium text-emerald-700">{success}</p>}
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center justify-center gap-2 bg-blue-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send size={16} aria-hidden="true" />
            {isSubmitting ? 'Sending…' : 'Send Message'}
          </button>
        </form>
      </div>
    </section>
  );
}

function ClinicLocation() {
  return (
    <section aria-labelledby="clinic-location-title" className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-2 lg:gap-14">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Visit the clinic</p>
          <h2 id="clinic-location-title" className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Our Location
          </h2>
          <p className="mt-4 flex items-start gap-3 text-sm leading-7 text-slate-600">
            <MapPin size={20} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
            <span>{clinicAddress}</span>
          </p>
        </div>
        <div className="flex min-h-56 flex-col items-center justify-center border border-dashed border-slate-300 bg-[#f5f8fc] px-6 py-8 text-center">
          <MapPin size={28} className="text-blue-800" aria-hidden="true" />
          <h3 className="mt-3 font-semibold text-[#102f5e]">Map location not yet verified</h3>
          <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
            A precise clinic map pin and directions link will be added when an official location is confirmed.
          </p>
        </div>
      </div>
    </section>
  );
}

function DepartmentContacts() {
  return (
    <section aria-labelledby="department-contacts-title" className="bg-[#f5f8fc] px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Clinic units</p>
          <h2 id="department-contacts-title" className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
            Department Contact Information
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Separate department phone numbers and email addresses are not published. Please use the clinic contact information above.
          </p>
        </header>
        <ul className="mt-8 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          {departments.map(({ name, description, icon: Icon }) => (
            <li key={name} className="flex items-start gap-4 border-t border-slate-300 py-5">
              <Icon size={21} className="mt-1 shrink-0 text-blue-800" aria-hidden="true" />
              <div>
                <h3 className="font-semibold text-[#102f5e]">{name}</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ContactFaq() {
  return (
    <section aria-labelledby="contact-faq-title" className="bg-white px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Helpful information</p>
        <h2 id="contact-faq-title" className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
          Frequently Asked Questions
        </h2>
        <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
          {frequentlyAskedQuestions.map(({ question, answer }) => (
            <details key={question} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-[#102f5e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
                {question}
                <ChevronRight size={18} className="shrink-0 text-blue-700 transition-transform group-open:rotate-90" aria-hidden="true" />
              </summary>
              <p className="mt-3 pr-8 text-sm leading-6 text-slate-600">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function SocialMedia() {
  return (
    <section aria-labelledby="social-media-title" className="bg-[#eaf2fb] px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <h2 id="social-media-title" className="font-serif text-2xl font-bold text-[#102f5e]">
          Social Media
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          No verified official clinic social media accounts are currently listed.
        </p>
      </div>
    </section>
  );
}

export default function ContactUs({ compact = false, overview, loading, error }) {
  const [pageOverview, setPageOverview] = useState(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState('');

  useEffect(() => {
    if (compact) return undefined;
    const controller = new AbortController();

    const loadOverview = async () => {
      try {
        const response = await fetch('/api/public/clinic/overview', { signal: controller.signal });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result.data) {
          throw new Error(result?.message || 'Unable to load public clinic information.');
        }
        setPageOverview(result.data);
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          setPageError(loadError.message || 'Unable to load public clinic information.');
        }
      } finally {
        if (!controller.signal.aborted) setPageLoading(false);
      }
    };

    void loadOverview();
    return () => controller.abort();
  }, [compact]);

  if (compact) {
    const phoneNumber = overview?.emergencyPhone || clinicPhone;
    const workingHours = overview?.workingHours;

    return (
      <section id="contact" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-8 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Plan your visit</p>
            <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
              Contact &amp; Location
            </h2>
          </div>

          <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
            <div className="space-y-5">
              <p className="max-w-xl text-sm leading-6 text-slate-600">
                Reach the clinic for information about services or visiting the Tulu Awuliya Campus.
              </p>
              <div className="flex items-start gap-3">
                <MapPin size={20} className="mt-0.5 shrink-0 text-blue-800" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102f5e]">Location</p>
                  <p className="mt-1 text-sm text-slate-600">{clinicAddress}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Phone size={20} className="mt-0.5 shrink-0 text-blue-800" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102f5e]">Clinic phone</p>
                  <a href={`tel:${phoneNumber.replace(/[^\d+]/g, '')}`} className="mt-1 block text-sm text-blue-800 hover:underline">
                    {phoneNumber}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Mail size={20} className="mt-0.5 shrink-0 text-blue-800" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102f5e]">Email</p>
                  <a href={`mailto:${clinicEmail}`} className="mt-1 block text-sm text-blue-800 hover:underline">
                    {clinicEmail}
                  </a>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-300 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <div className="flex items-center gap-2">
                <Clock3 size={19} className="text-blue-800" aria-hidden="true" />
                <h3 className="font-serif text-xl font-bold text-[#102f5e]">Working hours</h3>
              </div>
              {loading ? (
                <p role="status" className="mt-4 text-sm text-slate-600">Loading the clinic schedule…</p>
              ) : error ? (
                <p role="status" className="mt-4 text-sm text-slate-600">Clinic hours are currently unavailable.</p>
              ) : overview?.workingHoursConfigured ? (
                workingHours?.allDayService ? (
                  <p className="mt-4 text-sm font-medium text-slate-700">All-day clinic service is configured.</p>
                ) : (
                  <ul className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                    {workingHours?.days?.map(({ day, open, close, closed }) => (
                      <li key={day} className="flex justify-between gap-4 border-b border-slate-200 py-2">
                        <span className="font-medium text-slate-700">{day}</span>
                        <span className="text-right text-slate-600">
                          {closed ? 'Closed' : `${formatScheduleTime(open)} – ${formatScheduleTime(close)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  Current clinic hours have not been published. Please call to confirm before visiting.
                </p>
              )}
              <Link to="/working-hours" className="mt-5 inline-flex text-sm font-semibold text-blue-800 hover:text-blue-600">
                View working hours page <span aria-hidden="true" className="ml-1">→</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <main>
      <ContactHero />
      <ContactInformation overview={pageOverview} loading={pageLoading} error={pageError} />
      <ContactMessageForm />
      <ClinicLocation />
      <DepartmentContacts />
      <ContactFaq />
      <SocialMedia />
    </main>
  );
}
