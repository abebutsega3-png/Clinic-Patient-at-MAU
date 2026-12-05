import { useEffect, useState } from 'react';
import Navbar from '../components/homedashboared/Navbar.jsx';
import AboutClinicSection from '../components/homedashboared/AboutClinicSection.jsx';
import Footer from '../components/homedashboared/Footer.jsx';

export default function AboutPage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    const loadClinicOverview = async () => {
      try {
        const response = await fetch('/api/public/clinic/overview', { signal: controller.signal });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result.data) {
          throw new Error(result?.message || 'Unable to load clinic information.');
        }
        setOverview(result.data);
      } catch (loadError) {
        if (loadError.name !== 'AbortError') {
          console.error('Failed to load public clinic information:', loadError);
          setError(loadError.message || 'Unable to load clinic information.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void loadClinicOverview();
    return () => controller.abort();
  }, []);

  return (
    <div className="min-h-screen">
      <Navbar />
      <main>
        <AboutClinicSection overview={overview} loading={loading} error={error} />
      </main>
      <Footer />
    </div>
  );
}
