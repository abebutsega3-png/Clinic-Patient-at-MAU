import { useEffect, useState } from 'react';
import Navbar from '../components/homedashboared/Navbar.jsx';
import Hero from '../components/homedashboared/Hero.jsx';
import AboutClinicSection from '../components/homedashboared/AboutClinicSection.jsx';
import ClinicStatisticsSection from '../components/homedashboared/ClinicStatisticsSection.jsx';
import HomeCareUnitsSection from '../components/homedashboared/HomeCareUnitsSection.jsx';
import ServicesSection from '../components/homedashboared/ServicesSection.jsx';
import PatientJourneySection from '../components/homedashboared/PatientJourneySection.jsx';
import ClinicUpdatesSection from '../components/homedashboared/ClinicUpdatesSection.jsx';
import ClinicResourcesSection from '../components/homedashboared/ClinicResourcesSection.jsx';
import ClinicGallerySection from '../components/homedashboared/ClinicGallerySection.jsx';
import ClinicCommunitySection from '../components/homedashboared/ClinicCommunitySection.jsx';
import ContactUs from '../components/homedashboared/Contact us.jsx';
import Footer from '../components/homedashboared/Footer.jsx';

export default function HomePage() {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    const loadOverview = async () => {
      try {
        const response = await fetch('/api/public/clinic/overview', { signal: controller.signal });
        const result = await response.json().catch(() => null);
        const statistics = result?.data?.statistics;
        const hasAllCounts = statistics
          && ['students', 'todayPatients', 'staff', 'departments']
            .every((key) => Number.isFinite(statistics[key]));
        if (!response.ok || !result?.success || !hasAllCounts) {
          throw new Error(result?.message || 'Unable to load clinic statistics.');
        }
        setOverview(result.data);
        setError('');
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          console.error('Failed to load public clinic statistics:', loadError);
          setError(loadError.message || 'Unable to load clinic statistics.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void loadOverview();
    return () => controller.abort();
  }, []);

  return (
    <div className="min-h-screen">
      <Navbar />
      <main>
        <Hero />
        <AboutClinicSection compact />
        <ClinicStatisticsSection overview={overview} loading={loading} error={error} />
        <HomeCareUnitsSection />
        <ServicesSection emergencyPhone={overview?.emergencyPhone} />
        <PatientJourneySection />
        <ClinicUpdatesSection />
        <ClinicResourcesSection />
        <ClinicGallerySection />
        <ClinicCommunitySection />
        <ContactUs compact overview={overview} loading={loading} error={error} />
      </main>
      <Footer />
    </div>
  );
}
