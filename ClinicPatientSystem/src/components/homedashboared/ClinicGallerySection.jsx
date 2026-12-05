import image1 from '../../assets/image1.png';
import image4 from '../../assets/image4.png';
import image5 from '../../assets/image5.png';
import image6 from '../../assets/image6.png';

const galleryImages = [
  { src: image5, alt: 'Buildings and green spaces on the university campus', label: 'Campus buildings' },
  { src: image6, alt: 'A walkway through the university campus', label: 'Campus walkways' },
  { src: image1, alt: 'University buildings and landscaped grounds', label: 'Campus grounds' },
  { src: image4, alt: 'Graduates gathered on the university campus', label: 'University community' },
];

export default function ClinicGallerySection() {
  return (
    <section id="gallery" className="scroll-mt-32 bg-[#f5f8fc] px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Our setting</p>
            <h2 className="mt-2 font-serif text-3xl font-bold text-[#102f5e] sm:text-4xl">
              Around MAU Campus
            </h2>
          </div>
          <p className="max-w-xl text-sm leading-6 text-slate-600">
            A selection of campus photographs from the project&apos;s image collection.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {galleryImages.map(({ src, alt, label }) => (
            <figure key={label} className="group relative min-h-56 overflow-hidden bg-slate-200">
              <img
                src={src}
                alt={alt}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent" />
              <figcaption className="absolute bottom-0 left-0 p-4 text-sm font-semibold text-white">
                {label}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
