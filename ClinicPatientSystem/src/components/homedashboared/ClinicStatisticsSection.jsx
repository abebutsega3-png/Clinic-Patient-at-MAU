import { Building2, GraduationCap, Stethoscope, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export default function ClinicStatisticsSection({ overview, loading, error }) {
  const sectionRef = useRef(null);
  const [isVisible, setIsVisible] = useState(false);
  const [animatedValues, setAnimatedValues] = useState({});
  const statistics = [
    { label: 'Registered Students', value: overview?.statistics?.students, icon: GraduationCap },
    { label: "Today's Patients", value: overview?.statistics?.todayPatients, icon: UsersRound },
    { label: 'Medical Staff', value: overview?.statistics?.staff, icon: Stethoscope },
    { label: 'Clinic Departments', value: overview?.statistics?.departments, icon: Building2 },
  ];

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || isVisible) return undefined;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.2 });

    observer.observe(section);
    return () => observer.disconnect();
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible || loading || error) return undefined;

    const targets = [
      ['Registered Students', overview?.statistics?.students],
      ["Today's Patients", overview?.statistics?.todayPatients],
      ['Medical Staff', overview?.statistics?.staff],
      ['Clinic Departments', overview?.statistics?.departments],
    ].map(([label, value]) => [label, Number(value) || 0]);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const frameId = window.requestAnimationFrame(() => {
        setAnimatedValues(Object.fromEntries(targets));
      });
      return () => window.cancelAnimationFrame(frameId);
    }

    let frameId;
    let startTime;
    const duration = 900;
    const animate = (time) => {
      if (startTime === undefined) startTime = time;
      const progress = Math.min((time - startTime) / duration, 1);
      const easedProgress = 1 - ((1 - progress) ** 3);
      setAnimatedValues(Object.fromEntries(
        targets.map(([label, target]) => [label, Math.round(target * easedProgress)])
      ));
      if (progress < 1) frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [error, isVisible, loading, overview]);

  return (
    <section ref={sectionRef} aria-label="Clinic statistics" className="bg-white px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 sm:gap-x-10 lg:grid-cols-4 lg:gap-x-16">
        {statistics.map(({ label, icon: Icon }) => (
          <div key={label} className="flex flex-col items-center text-center">
            <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[#1769aa] text-white sm:h-28 sm:w-28">
              <Icon size={42} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <p className="mt-4 text-3xl font-extrabold tabular-nums text-slate-900 sm:text-4xl" aria-live={loading ? 'polite' : undefined}>
              {loading ? '…' : error ? '—' : (animatedValues[label] ?? 0).toLocaleString()}
            </p>
            <p className="mt-1 text-sm font-medium text-slate-700 sm:text-base">{label}</p>
          </div>
        ))}
      </div>
      {error && (
        <p role="status" className="mx-auto mt-6 max-w-3xl text-center text-sm text-slate-600">
          Clinic statistics are temporarily unavailable. Please try again later.
        </p>
      )}
    </section>
  );
}
